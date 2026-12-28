import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_ROLE_PERMISSIONS,
  applyRoleChangePreservingOverrides,
  buildUnionRoleTemplate,
  canActorAssignRole,
  countActiveClinicAdmins,
  getAllUserRoles,
  normalizeAdditionalRoles,
  resolveEffectivePermissions,
  rolesInclude,
  sanitizePermissionsForActor,
  userHasAnyClinicalRole,
  wouldRemoveLastClinicAdmin,
} from '../src/services/rbacConfig';
import { UserProfile } from '../src/types';

const ROOT = process.cwd();
const readRepoFile = (relPath: string): string =>
  fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const stripSqlComments = (sql: string): string =>
  sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');

const MIGRATION_PATH =
  'supabase/migrations/20261228000000_multi_role_accumulation_and_admin_self_management.sql';
const EDGE_FN_PATH = 'supabase/functions/admin-team-management/index.ts';
const TEAM_UI_PATH = 'src/modules/clinic/TeamManagement.tsx';
const TEAM_SVC_PATH = 'src/services/teamCloudService.ts';
const AUTH_CTX_PATH = 'src/contexts/AuthContext.tsx';

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    id: overrides.id || 'usr-1',
    organizationId: overrides.organizationId || 'org-1',
    fullName: overrides.fullName || 'Usuário Teste',
    email: overrides.email || 'teste@nexclin.com.br',
    phone: overrides.phone || '',
    role: overrides.role || 'receptionist',
    additionalRoles: overrides.additionalRoles || [],
    isActive: overrides.isActive !== false,
    permissions: overrides.permissions,
  };
}

// =============================================================================
// CENÁRIO A: Administrador + Médico
// =============================================================================
test('Cenário A: Administrador + Médico acumula gestão administrativa e prontuário clínico', () => {
  const roles = getAllUserRoles('clinic_admin', ['doctor']);
  assert.deepEqual(roles, ['clinic_admin', 'doctor']);
  assert.equal(rolesInclude('clinic_admin', ['doctor'], 'clinic_admin'), true);
  assert.equal(rolesInclude('clinic_admin', ['doctor'], 'doctor'), true);
  assert.equal(userHasAnyClinicalRole('clinic_admin', ['doctor']), true);

  const effective = resolveEffectivePermissions(
    'clinic_admin',
    DEFAULT_ROLE_PERMISSIONS,
    undefined,
    ['doctor']
  );

  // Mantém poderes administrativos completos
  assert.equal(effective.users.canView, true);
  assert.equal(effective.users.canCreate, true);
  assert.equal(effective.users.canEdit, true);
  assert.equal(effective.users.canAdmin, true);
  assert.equal(effective.settings.canAdmin, true);
  assert.equal(effective.financial.canAdmin, true);

  // Recebe permissões clínicas pelo papel médico acumulado
  assert.equal(effective.medical_records.canView, true);
  assert.equal(effective.medical_records.canConsult, true);
  assert.equal(effective.medical_records.canCreate, true);
  assert.equal(effective.medical_records.canEdit, true);

  // Ordem inversa (doctor + clinic_admin) resulta na mesma união
  const reversed = resolveEffectivePermissions(
    'doctor',
    DEFAULT_ROLE_PERMISSIONS,
    undefined,
    ['clinic_admin']
  );
  assert.equal(reversed.users.canAdmin, true);
  assert.equal(reversed.medical_records.canCreate, true);
  assert.equal(reversed.medical_records.canEdit, true);
  assert.equal(canActorAssignRole('doctor', 'receptionist', ['clinic_admin']), true);
  assert.equal(canActorAssignRole('doctor', 'super_admin', ['clinic_admin']), false);
});

// =============================================================================
// CENÁRIO B: Administrador sem função clínica NÃO recebe acesso automático a prontuários
// =============================================================================
test('Cenário B: clinic_admin isolado não recebe acesso automático a medical_records', () => {
  assert.equal(DEFAULT_ROLE_PERMISSIONS.clinic_admin.medical_records.canView, false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.clinic_admin.medical_records.canConsult, false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.clinic_admin.medical_records.canCreate, false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.clinic_admin.medical_records.canEdit, false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.clinic_admin.medical_records.canAdmin, false);
  assert.equal(userHasAnyClinicalRole('clinic_admin', []), false);

  const effective = resolveEffectivePermissions('clinic_admin', DEFAULT_ROLE_PERMISSIONS);
  assert.equal(effective.medical_records.canView, false);
  assert.equal(effective.medical_records.canConsult, false);
  assert.equal(effective.medical_records.canCreate, false);
  assert.equal(effective.medical_records.canEdit, false);
  assert.equal(effective.users.canAdmin, true);

  // Permissão explícita individual continua funcionando quando atribuída intencionalmente
  const withExplicitOverride = resolveEffectivePermissions('clinic_admin', DEFAULT_ROLE_PERMISSIONS, {
    medical_records: {
      menuKey: 'medical_records',
      canView: true,
      canConsult: true,
      canCreate: false,
      canEdit: false,
      canDelete: false,
      canAdmin: false,
      isCustomOverride: true,
    },
  });
  assert.equal(withExplicitOverride.medical_records.canView, true);
  assert.equal(withExplicitOverride.medical_records.canConsult, true);
  assert.equal(withExplicitOverride.medical_records.canCreate, false);
});

// =============================================================================
// CENÁRIO C: Administrador + Recepcionista
// =============================================================================
test('Cenário C: Administrador + Recepcionista acumula funções operacionais sem acesso clínico automático', () => {
  const effective = resolveEffectivePermissions(
    'clinic_admin',
    DEFAULT_ROLE_PERMISSIONS,
    undefined,
    ['receptionist']
  );

  assert.equal(effective.users.canAdmin, true);
  assert.equal(effective.appointments.canCreate, true);
  assert.equal(effective.patients.canCreate, true);
  assert.equal(effective.communication.canCreate, true);
  assert.equal(userHasAnyClinicalRole('clinic_admin', ['receptionist']), false);
  assert.equal(effective.medical_records.canView, false);
  assert.equal(effective.medical_records.canCreate, false);
});

// =============================================================================
// CENÁRIO D: Administrador editando outro usuário e gerenciando próprias permissões
// =============================================================================
test('Cenário D: clinic_admin consegue atribuir permissões clínicas e preservar exceções ao acumular funções', () => {
  const adminPerms = resolveEffectivePermissions('clinic_admin', DEFAULT_ROLE_PERMISSIONS);
  const doctorTargetPerms = resolveEffectivePermissions(
    'clinic_admin',
    DEFAULT_ROLE_PERMISSIONS,
    undefined,
    ['doctor']
  );

  // sanitizePermissionsForActor não deve zerar medical_records quando o ator é clinic_admin
  const sanitized = sanitizePermissionsForActor(
    'clinic_admin',
    adminPerms,
    doctorTargetPerms
  );
  assert.equal(sanitized.medical_records.canView, true);
  assert.equal(sanitized.medical_records.canCreate, true);
  assert.equal(sanitized.medical_records.canEdit, true);
  assert.equal(sanitized.users.canAdmin, true);

  // Também funciona quando clinic_admin é papel acumulado (ex.: doctor + clinic_admin)
  const sanitizedFromAccumulated = sanitizePermissionsForActor(
    'doctor',
    adminPerms,
    doctorTargetPerms,
    ['clinic_admin']
  );
  assert.equal(sanitizedFromAccumulated.medical_records.canEdit, true);
  assert.equal(sanitizedFromAccumulated.financial.canAdmin, true);

  // Ao adicionar papel médico preservando exceções individuais explícitas
  const updated = applyRoleChangePreservingOverrides(
    'clinic_admin',
    {
      financial: {
        menuKey: 'financial',
        canView: true,
        canConsult: true,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canAdmin: false,
        isCustomOverride: true,
      },
    },
    DEFAULT_ROLE_PERMISSIONS,
    ['doctor']
  );
  assert.equal(updated.financial.isCustomOverride, true);
  assert.equal(updated.financial.canCreate, false);
  assert.equal(updated.medical_records.canView, true);
  assert.equal(updated.medical_records.canCreate, true);
  assert.equal(updated.medical_records.isCustomOverride, false);
});

// =============================================================================
// CENÁRIO E: Proteção do último Administrador da Clínica ativo
// =============================================================================
test('Cenário E: impede remover ou desativar o último clinic_admin ativo (principal ou acumulado)', () => {
  const onlyAdmin = makeUser({ id: 'adm-1', role: 'clinic_admin', isActive: true });
  const doctor = makeUser({ id: 'doc-1', role: 'doctor', isActive: true });
  const singleAdminOrg = [onlyAdmin, doctor];

  assert.equal(countActiveClinicAdmins(singleAdminOrg), 1);
  // Tentar trocar único admin para doctor sem manter clinic_admin acumulado
  assert.equal(wouldRemoveLastClinicAdmin(singleAdminOrg, 'adm-1', 'doctor', [], true), true);
  // Tentar desativar único admin
  assert.equal(
    wouldRemoveLastClinicAdmin(singleAdminOrg, 'adm-1', 'clinic_admin', [], false),
    true
  );
  // Trocar papel principal para doctor MAS manter clinic_admin acumulado é PERMITIDO
  assert.equal(
    wouldRemoveLastClinicAdmin(singleAdminOrg, 'adm-1', 'doctor', ['clinic_admin'], true),
    false
  );

  // Com um segundo admin (mesmo acumulado), remover o primeiro é permitido
  const secondAdmin = makeUser({
    id: 'adm-2',
    role: 'doctor',
    additionalRoles: ['clinic_admin'],
    isActive: true,
  });
  const twoAdminOrg = [onlyAdmin, secondAdmin];
  assert.equal(countActiveClinicAdmins(twoAdminOrg), 2);
  assert.equal(wouldRemoveLastClinicAdmin(twoAdminOrg, 'adm-1', 'doctor', [], true), false);
  assert.equal(
    wouldRemoveLastClinicAdmin(twoAdminOrg, 'adm-2', 'doctor', [], true),
    false
  );
});

// =============================================================================
// CENÁRIO F: Usuário sem autorização / branch_admin bloqueado de elevar privilégios
// =============================================================================
test('Cenário F: branch_admin e papéis sem autorização não conseguem elevar privilégios ou atribuir super_admin', () => {
  assert.equal(canActorAssignRole('clinic_admin', 'super_admin'), false);
  assert.equal(canActorAssignRole('clinic_admin', 'doctor'), true);
  assert.equal(canActorAssignRole('clinic_admin', 'branch_admin'), true);

  assert.equal(canActorAssignRole('branch_admin', 'clinic_admin'), false);
  assert.equal(canActorAssignRole('branch_admin', 'branch_admin'), false);
  assert.equal(canActorAssignRole('branch_admin', 'super_admin'), false);
  assert.equal(canActorAssignRole('branch_admin', 'receptionist'), true);
  assert.equal(canActorAssignRole('branch_admin', 'doctor'), true);

  assert.equal(canActorAssignRole('doctor', 'clinic_admin'), false);
  assert.equal(canActorAssignRole('receptionist', 'doctor'), false);

  // normalizeAdditionalRoles nunca permite super_admin nem duplicação do papel principal
  assert.deepEqual(
    normalizeAdditionalRoles('clinic_admin', [
      'clinic_admin',
      'super_admin',
      'doctor',
      'doctor',
    ]),
    ['doctor']
  );

  // Teto estrito para branch_admin em sanitizePermissionsForActor
  const branchAdminPerms = resolveEffectivePermissions('branch_admin', DEFAULT_ROLE_PERMISSIONS);
  const fullPerms = resolveEffectivePermissions('clinic_admin', DEFAULT_ROLE_PERMISSIONS, undefined, [
    'doctor',
  ]);
  const capped = sanitizePermissionsForActor('branch_admin', branchAdminPerms, fullPerms);
  assert.equal(capped.settings.canView, false);
  assert.equal(capped.medical_records.canView, false);
  assert.equal(capped.users.canAdmin, false);
  assert.equal(capped.website_builder.canView, false);
});

// =============================================================================
// CENÁRIO G: Isolamento multi-tenant e regras de segurança na migration SQL
// =============================================================================
test('Cenário G: migration SQL implementa user_profile_roles, RLS multi-tenant, autogerenciamento e auditoria', () => {
  const rawSql = readRepoFile(MIGRATION_PATH);
  const sql = stripSqlComments(rawSql);

  // Não executa operações destrutivas em tabelas ou registros
  assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
  assert.doesNotMatch(sql, /DISABLE\s+ROW\s+LEVEL\s+SECURITY/i);

  // Cria tabela N:N com constraints de segurança e backfill idempotente
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.user_profile_roles/i);
  assert.match(sql, /CHECK\s*\(\s*role_code\s*<>\s*'super_admin'\s*\)/i);
  assert.match(sql, /UNIQUE\s*\(\s*user_profile_id\s*,\s*role_code\s*\)/i);
  assert.match(sql, /trg_user_profile_roles_validate_org/i);
  assert.match(sql, /ALTER TABLE public\.user_profile_roles ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /ON CONFLICT\s*\(\s*user_profile_id\s*,\s*role_code\s*\)\s*DO NOTHING/i);

  // Remove medical_records automático apenas do template global de clinic_admin
  assert.match(
    sql,
    /UPDATE public\.role_permissions[\s\S]*organization_id IS NULL[\s\S]*role_code\s*=\s*'clinic_admin'[\s\S]*menu_key\s*=\s*'medical_records'/i
  );

  // medsync_has_menu_permission soma todas as funções acumuladas (bool_or)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.medsync_has_menu_permission/i);
  assert.match(sql, /FROM public\.user_profile_roles upr/i);
  assert.match(sql, /bool_or/i);

  // RLS "User menu permissions write" remove bloqueio de autoedição e mantém isolamento multi-tenant
  const policyMatch = sql.match(
    /CREATE POLICY "User menu permissions write"[\s\S]*?;\s*\n/i
  );
  assert.ok(policyMatch, 'Política "User menu permissions write" deve existir');
  assert.doesNotMatch(
    policyMatch[0],
    /user_profile_id\s*<>\s*public\.medsync_current_user_profile_id\(\)/i
  );
  assert.match(policyMatch[0], /medsync_can_access_org\(organization_id\)/i);
  assert.match(policyMatch[0], /medsync_user_has_role\('clinic_admin'\)/i);
  assert.match(policyMatch[0], /target\.role_code\s*<>\s*'super_admin'/i);

  // RPC medsync_save_user_rbac: assinatura única de 9 args com DEFAULT NULL
  assert.match(sql, /p_additional_roles\s+TEXT\[\]\s+DEFAULT\s+NULL/i);
  assert.doesNotMatch(
    sql,
    /IF v_target\.id = v_actor\.id AND \(p_role_code IS DISTINCT FROM/i
  );
  assert.match(sql, /v_target\.id = v_actor\.id AND v_next_is_active = false/i);
  assert.match(sql, /v_other_active_clinic_admins\s*=\s*0/i);
  assert.match(sql, /'is_self_edit'/i);
  assert.match(sql, /'previous_additional_roles'/i);
  assert.match(sql, /'new_additional_roles'/i);

  // medsync_get_my_session_context retorna additional_roles
  assert.match(sql, /'additional_roles',\s*v_additional_roles/i);
});

// =============================================================================
// CENÁRIO H: Regressão em Edge Function, Services, AuthContext e TeamManagement
// =============================================================================
test('Cenário H: Edge Function, serviços e interface integram acúmulo de funções e autogerenciamento', () => {
  const edgeFn = readRepoFile(EDGE_FN_PATH);
  assert.match(edgeFn, /from\('user_profile_roles'\)/);
  assert.match(edgeFn, /callerIsClinicAdmin/);
  assert.match(edgeFn, /callerIsBranchAdminOnly/);
  assert.match(edgeFn, /rawAdditionalRoles\.includes\('super_admin'\)/);
  assert.match(edgeFn, /additional_roles:\s*cleanAdditionalRoles/);

  const teamSvc = readRepoFile(TEAM_SVC_PATH);
  assert.match(teamSvc, /payload\.additional_roles/);
  assert.match(teamSvc, /p_additional_roles/);
  assert.match(teamSvc, /from\('user_profile_roles'\)/);

  const authCtx = readRepoFile(AUTH_CTX_PATH);
  assert.match(authCtx, /currentUser\.additionalRoles/);
  assert.match(authCtx, /rolesInclude\(ctx\.profile\.role, ctx\.profile\.additionalRoles, 'clinic_admin'\)/);

  const teamUi = readRepoFile(TEAM_UI_PATH);
  // Não deve mais travar o select de papel quando editingUser.id === currentUser.id
  assert.doesNotMatch(
    teamUi,
    /disabled=\{editingUser\.id === currentUser\.id && currentRole !== 'super_admin'\}/
  );
  // Deve manter proteção contra autodesativação e último admin
  assert.match(teamUi, /disabled=\{editingUser\.id === currentUser\.id\}/);
  assert.match(teamUi, /wouldRemoveLastClinicAdmin/);
  assert.match(teamUi, /Funções Acumuladas/);
  assert.match(teamUi, /buildUnionRoleTemplate/);
  assert.match(teamUi, /await refreshSessionProfile\(\)/);

  // União de templates preserva supportsDelete / supportsAdmin corretamente
  const union = buildUnionRoleTemplate(['clinic_admin', 'doctor'], DEFAULT_ROLE_PERMISSIONS);
  assert.equal(union.medical_records.canDelete, false);
  assert.equal(union.medical_records.canCreate, true);
  assert.equal(union.users.canAdmin, true);
});
