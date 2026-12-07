import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripSqlLineComments(sql: string): string {
  return sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function setupMockBrowserEnv() {
  const memStorage = createMemoryStorage();
  const win = {
    localStorage: memStorage,
    dispatchEvent() {
      return true;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  (globalThis as unknown as Record<string, unknown>).window = win;
  (globalThis as unknown as Record<string, unknown>).localStorage = memStorage;
  if (typeof globalThis.Event === 'undefined') {
    (globalThis as unknown as Record<string, unknown>).Event = class {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    };
  }
  return { memStorage };
}

const MIGRATION_SQL = readProjectFile(
  'supabase/migrations/20261212000000_medical_specialties_module_and_rbac.sql'
);
const MIGRATION_STATEMENTS = stripSqlLineComments(MIGRATION_SQL);
const SPECIALTIES_SERVICE_SRC = readProjectFile('src/services/specialtiesCloudService.ts');
const TEAM_CLOUD_SRC = readProjectFile('src/services/teamCloudService.ts');
const SERVICES_CLOUD_SRC = readProjectFile('src/services/servicesCloudService.ts');
const STORAGE_SRC = readProjectFile('src/services/storage.ts');
const SPECIALTIES_MODULE_SRC = readProjectFile('src/modules/specialties/SpecialtiesModule.tsx');
const SPECIALTY_SELECTOR_SRC = readProjectFile('src/components/SpecialtyMultiSelector.tsx');
const TEAM_MODULE_SRC = readProjectFile('src/modules/clinic/TeamManagement.tsx');
const SERVICES_MODULE_SRC = readProjectFile('src/modules/services/ServicesModule.tsx');
const APPOINTMENT_MODAL_SRC = readProjectFile('src/modules/appointments/AppointmentFormModal.tsx');
const APPOINTMENTS_MODULE_SRC = readProjectFile('src/modules/appointments/AppointmentsModule.tsx');
const SIDEBAR_SRC = readProjectFile('src/components/Sidebar.tsx');
const APP_SRC = readProjectFile('src/App.tsx');

test('Cenário A: Catálogo brasileiro possui 59 especialidades/áreas únicas, sem duplicatas e protegido contra edição/exclusão por clínicas', async () => {
  setupMockBrowserEnv();
  const {
    BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG,
    SpecialtiesCloudService,
    mapDbSpecialtyRow,
  } = await import('../src/services/specialtiesCloudService.ts');

  assert.equal(BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG.length, 59);

  const normalizedNames = BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG.map((item) =>
    item.name.trim().toLowerCase()
  );
  assert.equal(
    new Set(normalizedNames).size,
    BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG.length,
    'Não pode haver especialidades duplicadas no catálogo inicial'
  );

  const codes = BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG.map((item) => item.code.trim().toUpperCase());
  assert.equal(new Set(codes).size, BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG.length);

  const specialtiesCount = BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG.filter(
    (item) => item.classification === 'specialty'
  ).length;
  const practiceAreasCount = BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG.filter(
    (item) => item.classification === 'practice_area'
  ).length;
  assert.equal(specialtiesCount, 54);
  assert.equal(practiceAreasCount, 5);

  const globalItem = mapDbSpecialtyRow({
    id: '00000000-0000-4000-8000-000000000001',
    organization_id: null,
    name: 'Cardiologia',
    code: 'BR-CAR',
    classification: 'specialty',
    is_global_catalog: true,
    branch_scope: 'all_branches',
    is_active: true,
  });

  assert.equal(globalItem.isGlobalCatalog, true);
  assert.equal(globalItem.organizationId, null);

  const orgA = '11111111-1111-4111-8111-111111111111';

  const toggleAttempt = await SpecialtiesCloudService.toggleSpecialtyStatusInCloud(
    globalItem,
    orgA,
    false
  );
  assert.equal(toggleAttempt.success, false);
  assert.match(toggleAttempt.error || '', /catálogo padrão global/i);

  const deleteAttempt = await SpecialtiesCloudService.deleteSpecialtyInCloud(globalItem, orgA);
  assert.equal(deleteAttempt.success, false);
  assert.equal(deleteAttempt.blockedByUsage, true);
  assert.match(deleteAttempt.error || '', /catálogo padrão global/i);

  // saveSpecialtyToCloud verifica is_global_catalog === true || organization_id === null quando conectado
  assert.match(
    SPECIALTIES_SERVICE_SRC,
    /existingRow\.is_global_catalog === true \|\| existingRow\.organization_id === null/
  );

  // Garante que a migration também protege catálogo global no banco via índice único, RLS e triggers
  assert.match(MIGRATION_SQL, /uq_specialties_global_catalog_name/);
  assert.match(MIGRATION_SQL, /is_global_catalog = false/);
  assert.match(MIGRATION_SQL, /GLOBAL_CATALOG_READONLY/);
});

test('Cenário B: Isolamento multi-tenant garante visibilidade restrita por organização e bloqueia vínculo cross-tenant', async () => {
  setupMockBrowserEnv();
  const {
    isSpecialtyVisibleToOrgAndBranch,
    validateSpecialtyAssociationIntegrity,
    mapDbSpecialtyRow,
  } = await import('../src/services/specialtiesCloudService.ts');

  const orgA = '11111111-1111-4111-8111-111111111111';
  const orgB = '22222222-2222-4222-8222-222222222222';
  const branchA1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const branchB1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

  const globalSpec = mapDbSpecialtyRow({
    id: '10000000-0000-4000-8000-000000000001',
    organization_id: null,
    name: 'Dermatologia',
    is_global_catalog: true,
    branch_scope: 'all_branches',
    is_active: true,
  });

  const customOrgA = mapDbSpecialtyRow({
    id: '10000000-0000-4000-8000-000000000002',
    organization_id: orgA,
    name: 'Medicina Integrativa Personalizada',
    is_global_catalog: false,
    branch_scope: 'all_branches',
    is_active: true,
  });

  assert.equal(isSpecialtyVisibleToOrgAndBranch(globalSpec, orgA, branchA1), true);
  assert.equal(isSpecialtyVisibleToOrgAndBranch(globalSpec, orgB, branchB1), true);
  assert.equal(isSpecialtyVisibleToOrgAndBranch(customOrgA, orgA, branchA1), true);
  assert.equal(isSpecialtyVisibleToOrgAndBranch(customOrgA, orgB, branchB1), false);

  const crossTenantValidation = validateSpecialtyAssociationIntegrity({
    specialty: customOrgA,
    organizationId: orgB,
    targetBranchIds: [branchB1],
    isNewAssociation: true,
  });
  assert.equal(crossTenantValidation.valid, false);
  assert.match(crossTenantValidation.reason || '', /isolamento|outra organização/i);

  // StorageService.getSpecialties isola por organização e bloqueia org vazia (fail-closed)
  const { StorageService } = await import('../src/services/storage.ts');
  StorageService.replaceSpecialtiesCache([globalSpec, customOrgA]);
  assert.deepEqual(StorageService.getSpecialties(''), []);
  const orgASpecs = StorageService.getSpecialties(orgA);
  const orgBSpecs = StorageService.getSpecialties(orgB);
  assert.equal(orgASpecs.some((s) => s.id === customOrgA.id), true);
  assert.equal(orgASpecs.some((s) => s.id === globalSpec.id), true);
  assert.equal(orgBSpecs.some((s) => s.id === customOrgA.id), false);
  assert.equal(orgBSpecs.some((s) => s.id === globalSpec.id), true);
});

test('Cenário C: Escopo por filial (all_branches vs specific_branches) respeita visibilidade e compatibilidade com profissional', async () => {
  setupMockBrowserEnv();
  const {
    isSpecialtyVisibleToOrgAndBranch,
    validateSpecialtyAssociationIntegrity,
    mapDbSpecialtyRow,
  } = await import('../src/services/specialtiesCloudService.ts');

  const orgId = '11111111-1111-4111-8111-111111111111';
  const branch1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const branch2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
  const specId1 = '20000000-0000-4000-8000-000000000001';

  const branchMap = new Map<string, string[]>([[specId1, [branch1]]]);

  const branch1OnlySpec = mapDbSpecialtyRow(
    {
      id: specId1,
      organization_id: orgId,
      name: 'Medicina Aeroespacial Filial Centro',
      is_global_catalog: false,
      branch_scope: 'specific_branches',
      is_active: true,
    },
    branchMap
  );

  const allBranchesSpec = mapDbSpecialtyRow({
    id: '20000000-0000-4000-8000-000000000002',
    organization_id: orgId,
    name: 'Cardiologia Clínica',
    is_global_catalog: false,
    branch_scope: 'all_branches',
    is_active: true,
  });

  assert.equal(isSpecialtyVisibleToOrgAndBranch(branch1OnlySpec, orgId, branch1), true);
  assert.equal(isSpecialtyVisibleToOrgAndBranch(branch1OnlySpec, orgId, branch2), false);
  assert.equal(isSpecialtyVisibleToOrgAndBranch(branch1OnlySpec, orgId, 'all'), true);
  assert.equal(isSpecialtyVisibleToOrgAndBranch(allBranchesSpec, orgId, branch2), true);

  // Profissional que atende apenas na Filial 2 não pode receber especialidade restrita à Filial 1
  const mismatchCheck = validateSpecialtyAssociationIntegrity({
    specialty: branch1OnlySpec,
    organizationId: orgId,
    targetBranchIds: [branch2],
    isNewAssociation: true,
  });
  assert.equal(mismatchCheck.valid, false);
  assert.match(mismatchCheck.reason || '', /restrita a outras filiais/i);

  // Profissional que atende na Filial 1 pode receber a especialidade restrita
  const matchRestricted = validateSpecialtyAssociationIntegrity({
    specialty: branch1OnlySpec,
    organizationId: orgId,
    targetBranchIds: [branch1, branch2],
    isNewAssociation: true,
  });
  assert.equal(matchRestricted.valid, true);

  const matchGlobal = validateSpecialtyAssociationIntegrity({
    specialty: allBranchesSpec,
    organizationId: orgId,
    targetBranchIds: [branch2],
    isNewAssociation: true,
  });
  assert.equal(matchGlobal.valid, true);
});

test('Cenário D: Associação N:N, preservação de vínculo histórico inativo e proteção contra exclusão em uso', async () => {
  setupMockBrowserEnv();
  const {
    getProfessionalSpecialtyIds,
    getProfessionalSpecialtyNames,
    isSpecialtySelectableForProfessional,
    validateSpecialtyAssociationIntegrity,
    mapDbSpecialtyRow,
  } = await import('../src/services/specialtiesCloudService.ts');

  const orgId = '11111111-1111-4111-8111-111111111111';
  const branch1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

  const specActive1 = mapDbSpecialtyRow({
    id: '30000000-0000-4000-8000-000000000001',
    organization_id: null,
    name: 'Cardiologia',
    is_global_catalog: true,
    branch_scope: 'all_branches',
    is_active: true,
  });
  const specActive2 = mapDbSpecialtyRow({
    id: '30000000-0000-4000-8000-000000000002',
    organization_id: null,
    name: 'Clínica Médica',
    is_global_catalog: true,
    branch_scope: 'all_branches',
    is_active: true,
  });
  const specInactive = mapDbSpecialtyRow({
    id: '30000000-0000-4000-8000-000000000003',
    organization_id: orgId,
    name: 'Antiga Subespecialidade',
    is_global_catalog: false,
    branch_scope: 'all_branches',
    is_active: false,
  });

  const prof = {
    id: 'prof-1',
    organizationId: orgId,
    fullName: 'Dra. Helena Costa',
    councilNumber: 'CRM-SP 998877',
    specialtyId: specActive1.id,
    specialtyIds: [specActive1.id, specActive2.id],
    branchIds: [branch1],
    phone: '',
    email: 'helena@clinica.com.br',
    bio: '',
    color: '#0284c7',
    isActive: true,
  };

  const ids = getProfessionalSpecialtyIds(prof);
  assert.deepEqual(ids, [specActive1.id, specActive2.id]);
  const names = getProfessionalSpecialtyNames(prof, [specActive1, specActive2, specInactive]);
  assert.deepEqual(names, ['Cardiologia', 'Clínica Médica']);

  // Especialidade inativa não pode ser selecionada em novos vínculos
  assert.equal(isSpecialtySelectableForProfessional(specInactive, orgId, [branch1], []), false);
  // Mas se já estava vinculada historicamente ao profissional editado, permanece preservada
  assert.equal(
    isSpecialtySelectableForProfessional(specInactive, orgId, [branch1], [specInactive.id]),
    true
  );

  // Validação no save rejeita nova associação com inativa, mas aceita preservação histórica
  const newInactiveAttempt = validateSpecialtyAssociationIntegrity({
    specialty: specInactive,
    organizationId: orgId,
    targetBranchIds: [branch1],
    isNewAssociation: true,
  });
  assert.equal(newInactiveAttempt.valid, false);
  assert.match(newInactiveAttempt.reason || '', /inativa/i);

  const preserveHistorical = validateSpecialtyAssociationIntegrity({
    specialty: specInactive,
    organizationId: orgId,
    targetBranchIds: [branch1],
    isNewAssociation: false,
  });
  assert.equal(preserveHistorical.valid, true);

  // Proteção contra exclusão em uso no service e na migration SQL
  assert.match(SPECIALTIES_SERVICE_SRC, /SPECIALTY_IN_USE/);
  assert.match(MIGRATION_SQL, /medsync_prevent_used_specialty_delete/);
});

test('Cenário E: RBAC completo para todas as roles, controle de acesso por filial e validação SQL/RLS', async () => {
  const {
    ALL_USER_ROLES,
    MENU_DEFINITIONS,
    DEFAULT_ROLE_PERMISSIONS,
    resolveEffectivePermissions,
  } = await import('../src/services/rbacConfig.ts');

  const specialtiesMenu = MENU_DEFINITIONS.find((m) => m.key === 'specialties');
  assert.ok(specialtiesMenu, "Menu 'specialties' deve estar registrado em MENU_DEFINITIONS");
  assert.equal(specialtiesMenu?.label, 'Especialidades Médicas');

  for (const role of ALL_USER_ROLES) {
    const perms = DEFAULT_ROLE_PERMISSIONS[role];
    assert.ok(perms, `Role ${role} deve existir em DEFAULT_ROLE_PERMISSIONS`);
    assert.ok(
      perms.specialties,
      `Role ${role} deve possuir entrada para 'specialties' em DEFAULT_ROLE_PERMISSIONS`
    );
  }

  const clinicAdminSpecs = resolveEffectivePermissions('clinic_admin').specialties;
  assert.equal(clinicAdminSpecs.canView, true);
  assert.equal(clinicAdminSpecs.canCreate, true);
  assert.equal(clinicAdminSpecs.canEdit, true);
  assert.equal(clinicAdminSpecs.canDelete, true);

  const branchAdminSpecs = resolveEffectivePermissions('branch_admin').specialties;
  assert.equal(branchAdminSpecs.canView, true);
  assert.equal(branchAdminSpecs.canEdit, true);
  assert.equal(branchAdminSpecs.canDelete, false);

  const doctorSpecs = resolveEffectivePermissions('doctor').specialties;
  assert.equal(doctorSpecs.canView, true);
  assert.equal(doctorSpecs.canCreate, false);

  const receptionistSpecs = resolveEffectivePermissions('receptionist').specialties;
  assert.equal(receptionistSpecs.canView, true);
  assert.equal(receptionistSpecs.canEdit, false);

  const patientSpecs = resolveEffectivePermissions('patient').specialties;
  assert.equal(patientSpecs.canView, false);

  // Migration e Sidebar/App
  assert.match(MIGRATION_SQL, /'specialties'/);
  assert.match(MIGRATION_SQL, /medsync_resolve_active_clinic_profile_id\(\)/);
  assert.match(MIGRATION_SQL, /medsync_user_has_branch_access/);
  assert.match(SIDEBAR_SRC, /id:\s*'specialties'/);
  assert.match(APP_SRC, /activeClinicTab === 'specialties'/);
  assert.match(SPECIALTIES_MODULE_SRC, /canCreateInMenu\('specialties'\)/);
  assert.match(SPECIALTIES_MODULE_SRC, /canEditInMenu\('specialties'\)/);
  assert.match(SPECIALTIES_MODULE_SRC, /canDeleteInMenu\('specialties'\)/);
});

test('Cenário F: Compatibilidade com profissionais/serviços legados sem especialidade e preservação de Agenda/Google Calendar', async () => {
  const { getCompatibleProfessionalsForService, resolveProfessionalSelectionOnServiceChange } =
    await import('../src/services/servicesCloudService.ts');
  const { getProfessionalSpecialtyIds } = await import('../src/services/specialtiesCloudService.ts');

  const legacyDoctor = {
    id: 'prof-newton',
    organizationId: 'org-newton',
    fullName: 'Dr. Newton Mureb',
    councilNumber: 'CRM-RJ 52000',
    specialtyId: '',
    specialtyIds: [],
    branchIds: ['branch-centro'],
    phone: '',
    email: 'admin@drnewtonmureb.com.br',
    bio: '',
    color: '#0284c7',
    isActive: true,
  };

  const legacyService = {
    id: 'srv-consulta',
    organizationId: 'org-newton',
    name: 'Consulta Clínica',
    category: 'Consultas',
    durationMinutes: 50,
    price: 450,
    isActive: true,
    professionalIds: [],
    specialtyIds: [],
  };

  assert.deepEqual(getProfessionalSpecialtyIds(legacyDoctor), []);

  const compatible = getCompatibleProfessionalsForService(legacyService, [legacyDoctor]);
  assert.equal(compatible.length, 1);
  assert.equal(compatible[0].id, 'prof-newton');

  const resolved = resolveProfessionalSelectionOnServiceChange(
    legacyService,
    [legacyDoctor],
    'prof-newton'
  );
  assert.equal(resolved.selectedProfessionalId, 'prof-newton');
  assert.equal(resolved.compatibleProfessionals.length, 1);

  // AppointmentFormModal e AppointmentsModule usam filtro OPCIONAL por especialidade
  assert.match(APPOINTMENT_MODAL_SRC, /Filtrar Profissional por Especialidade \(opcional\)/);
  assert.match(APPOINTMENT_MODAL_SRC, /specialtyFilter === 'all'/);
  assert.match(APPOINTMENTS_MODULE_SRC, /Todas as Especialidades/);
  assert.match(APPOINTMENTS_MODULE_SRC, /selectedSpecialty !== 'all'/);

  // TeamCloudService mantém specialty_id legado sincronizado com a primeira especialidade e limpa tabela N:N quando []
  assert.match(TEAM_CLOUD_SRC, /specialty_id:\s*resolvedSpecId/);
  assert.match(TEAM_CLOUD_SRC, /syncProfessionalSpecialtiesInCloud/);
  assert.match(SPECIALTIES_SERVICE_SRC, /specialty_id:\s*primarySpecialtyId \|\| null/);
  assert.match(SERVICES_CLOUD_SRC, /service_specialties/);

  // UI do seletor e módulos integrados
  assert.match(SPECIALTY_SELECTOR_SRC, /SpecialtyMultiSelector/);
  assert.match(TEAM_MODULE_SRC, /<SpecialtyMultiSelector/);
  assert.match(SERVICES_MODULE_SRC, /<SpecialtyMultiSelector/);
});

test('Cenário G: Integridade da migration SQL (zero destrutivo) e projeto Supabase correto ihebxlhbrihgzrjvwdwb', () => {
  // Zero comandos destrutivos nos statements SQL da migration
  assert.doesNotMatch(MIGRATION_STATEMENTS, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(MIGRATION_STATEMENTS, /\bDROP\s+COLUMN\b/i);
  assert.doesNotMatch(MIGRATION_STATEMENTS, /\bTRUNCATE\b/i);
  assert.doesNotMatch(MIGRATION_STATEMENTS, /DELETE\s+FROM\s+public\.professionals\b/i);
  assert.doesNotMatch(MIGRATION_STATEMENTS, /DELETE\s+FROM\s+public\.appointments\b/i);
  assert.doesNotMatch(MIGRATION_STATEMENTS, /DELETE\s+FROM\s+public\.services\b/i);
  assert.doesNotMatch(
    MIGRATION_STATEMENTS,
    /DELETE\s+FROM\s+public\.professional_google_calendars\b/i
  );

  // Backfill aditivo e não destrutivo de professionals.specialty_id -> professional_specialties
  assert.match(MIGRATION_SQL, /INSERT INTO public\.professional_specialties/);
  assert.match(MIGRATION_SQL, /ON CONFLICT \(professional_id, specialty_id\) DO NOTHING/);

  // Verificação estrita contra referência ao projeto antigo knmzzndugadmklzzgtaa em arquivos da feature
  const featureFiles = [
    MIGRATION_SQL,
    SPECIALTIES_SERVICE_SRC,
    SPECIALTIES_MODULE_SRC,
    SPECIALTY_SELECTOR_SRC,
    TEAM_CLOUD_SRC,
    SERVICES_CLOUD_SRC,
    STORAGE_SRC,
    TEAM_MODULE_SRC,
    SERVICES_MODULE_SRC,
    APPOINTMENT_MODAL_SRC,
    APPOINTMENTS_MODULE_SRC,
  ];
  for (const content of featureFiles) {
    assert.doesNotMatch(content, /knmzzndugadmklzzgtaa/);
  }
});
