import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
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
  const dispatched: string[] = [];
  const win = {
    localStorage: memStorage,
    dispatchEvent(ev: { type?: string }) {
      if (ev?.type) dispatched.push(ev.type);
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
  return { memStorage, dispatched };
}

const SQL_MIGRATION = readProjectFile(
  'supabase/migrations/20261211000000_multi_tenant_appointments_isolation_and_rbac_fix.sql'
);
const STORAGE_SRC = readProjectFile('src/services/storage.ts');
const CLINICAL_SRC = readProjectFile('src/services/clinicalCloudService.ts');
const SERVICES_SRC = readProjectFile('src/services/servicesCloudService.ts');
const FINANCIAL_SRC = readProjectFile('src/services/financialCloudService.ts');
const N8N_SRC = readProjectFile('src/services/n8nService.ts');
const APPOINTMENTS_UI = readProjectFile('src/modules/appointments/AppointmentsModule.tsx');
const APPOINTMENT_MODAL_UI = readProjectFile('src/modules/appointments/AppointmentFormModal.tsx');
const WAITLIST_MODAL_UI = readProjectFile('src/modules/appointments/WaitlistModal.tsx');
const DASHBOARD_UI = readProjectFile('src/modules/clinic/ClinicDashboard.tsx');
const CALL_PANEL_UI = readProjectFile('src/modules/call-panel/CallPanelModule.tsx');
const PUBLIC_DISPLAY_UI = readProjectFile('src/modules/call-panel/PublicAttendanceDisplayPage.tsx');
const SYNC_FN = readProjectFile('supabase/functions/google-calendar-sync/index.ts');

test('Cenário A1: Serviços operacionais nunca usam fallback para dr-newton-mureb ou organizations.limit(1)', () => {
  const filesToAudit = [
    { name: 'storage.ts', content: STORAGE_SRC },
    { name: 'clinicalCloudService.ts', content: CLINICAL_SRC },
    { name: 'servicesCloudService.ts', content: SERVICES_SRC },
    { name: 'financialCloudService.ts', content: FINANCIAL_SRC },
    { name: 'n8nService.ts', content: N8N_SRC },
  ];

  for (const file of filesToAudit) {
    assert.doesNotMatch(
      file.content,
      /dr-newton-mureb/,
      `${file.name} não deve conter fallback hardcoded para 'dr-newton-mureb'`
    );
    assert.doesNotMatch(
      file.content,
      /\.from\(\s*['"]organizations['"]\s*\)\s*\.select\(\s*['"]id['"]\s*\)\s*\.limit\(\s*1\s*\)/,
      `${file.name} não deve usar fallback para a primeira organização via .limit(1)`
    );
  }

  assert.doesNotMatch(
    N8N_SRC,
    /branch_cf_centro/,
    'n8nService.ts não deve usar branch_cf_centro como fallback'
  );
});

test('Cenário A2: fetchAppointmentsFromCloudDetailed exige organization_id válido (fail-closed) e filtra appointments + patients fallback', async () => {
  setupMockBrowserEnv();
  const { StorageService } = await import('../src/services/storage.ts');

  const noOrgResult = await StorageService.fetchAppointmentsFromCloudDetailed(undefined, {
    organizationId: '',
  });
  assert.equal(noOrgResult.appointments.length, 0);

  // Garante presença de .eq('organization_id', orgId) nas 3 tentativas + patients fallback em fetchAppointmentsFromCloudDetailed
  const fetchFnSlice = STORAGE_SRC.slice(
    STORAGE_SRC.indexOf('fetchAppointmentsFromCloudDetailed: async'),
    STORAGE_SRC.indexOf('fetchAppointmentsFromCloud: async')
  );
  const orgEqMatches = fetchFnSlice.match(/\.eq\('organization_id',\s*orgId\)/g) || [];
  assert.ok(
    orgEqMatches.length >= 4,
    `Esperado >= 4 filtros .eq('organization_id', orgId) em fetchAppointmentsFromCloudDetailed (encontrado ${orgEqMatches.length})`
  );
  assert.match(fetchFnSlice, /String\(row\.organization_id \|\| ''\) === orgId/);

  // Garante filtro explícito em waitlist e billable appointments
  const waitlistSlice = STORAGE_SRC.slice(
    STORAGE_SRC.indexOf('fetchWaitlistFromCloudDetailed: async'),
    STORAGE_SRC.indexOf('fetchWaitlistFromCloud: async')
  );
  assert.match(waitlistSlice, /\.eq\('organization_id',\s*orgId\)/);
  assert.match(FINANCIAL_SRC, /if \(!orgId\)\s*\{\s*return \{ items: \[\], error:/);
});

test('Cenário B & C: Migration SQL corrige medsync_can_access_org, medsync_has_menu_permission e remove SELECT público is_active=true sem destruir Newton Mureb', () => {
  assert.match(SQL_MIGRATION, /CREATE OR REPLACE FUNCTION public\.medsync_can_access_org/);
  assert.match(SQL_MIGRATION, /user_active_organizations/);
  assert.match(SQL_MIGRATION, /CREATE OR REPLACE FUNCTION public\.medsync_has_menu_permission/);
  assert.match(SQL_MIGRATION, /medsync_resolve_active_clinic_profile_id\(\)/);
  assert.match(SQL_MIGRATION, /DROP POLICY IF EXISTS "Branches tenant read" ON public\.branches/);
  assert.match(
    SQL_MIGRATION,
    /DROP POLICY IF EXISTS "Professionals tenant read" ON public\.professionals/
  );
  assert.match(
    SQL_MIGRATION,
    /DROP POLICY IF EXISTS "Specialties read" ON public\.specialties/
  );
  assert.doesNotMatch(SQL_MIGRATION, /OR\s*\(?\s*is_active\s*=\s*true/i);
  // Segurança: não remove nem altera agenda protegida nem apaga dados
  assert.doesNotMatch(SQL_MIGRATION, /DELETE FROM public\.appointments/i);
  assert.doesNotMatch(SQL_MIGRATION, /TRUNCATE/i);
  assert.match(SYNC_FN, /organizationId/);
  assert.match(SYNC_FN, /professional_google_calendars/);
});

test('Cenário D & C: Agenda Visual isola por clínica, filtra por filial e profissionalId exato, diferencia cores e escopa Realtime', () => {
  assert.match(APPOINTMENTS_UI, /appointments-realtime-\$\{organization\.id\}/);
  assert.match(APPOINTMENTS_UI, /filter:\s*`organization_id=eq\.\$\{organization\.id\}`/);
  assert.match(APPOINTMENTS_UI, /aria-label="Filtrar por Filial"/);
  assert.match(APPOINTMENTS_UI, /aria-label="Filtrar por Profissional"/);
  assert.match(
    APPOINTMENTS_UI,
    /selectedProfessional !== 'all' && apt\.professionalId !== selectedProfessional/
  );
  const profDropdownFilterSlice = APPOINTMENTS_UI.slice(
    APPOINTMENTS_UI.indexOf("if (selectedProfessional !== 'all'"),
    APPOINTMENTS_UI.indexOf("if (selectedStatus !== 'all'")
  );
  assert.doesNotMatch(
    profDropdownFilterSlice,
    /professionalName\.toLowerCase\(\)\.includes/,
    'Filtro de profissional não deve usar substring matching no nome'
  );
  assert.match(APPOINTMENTS_UI, /getProfessionalTheme/);
  assert.match(APPOINTMENTS_UI, /\{durationMinutes\} min/);

  // Todos os consumidores de agenda e waitlist repassam organizationId explicitamente
  assert.match(APPOINTMENT_MODAL_UI, /organizationId:\s*organization\.id/);
  assert.match(WAITLIST_MODAL_UI, /fetchWaitlistFromCloudDetailed\(activeBranchId,\s*organization\.id\)/);
  assert.match(DASHBOARD_UI, /fetchAppointmentsFromCloudDetailed\(undefined,\s*\{\s*organizationId:\s*organization\.id/);
  assert.match(CALL_PANEL_UI, /fetchAppointmentsFromCloudDetailed\(undefined,\s*\{\s*organizationId:\s*organization\.id/);
  assert.match(PUBLIC_DISPLAY_UI, /fetchAppointmentsFromCloudDetailed\(undefined,\s*\{\s*organizationId:\s*resolvedOrgId/);
});

test('Cenário F: Troca de organização no StorageService limpa caches operacionais da clínica anterior e isola getters', async () => {
  const { memStorage } = setupMockBrowserEnv();
  const { StorageService } = await import('../src/services/storage.ts');

  const orgA = '11111111-1111-4111-8111-111111111111';
  const orgB = '22222222-2222-4222-8222-222222222222';

  StorageService.updateOrganizationCache({
    id: orgA,
    name: 'Clínica Dr. Newton Mureb',
    slug: 'dr-newton-mureb',
    planId: 'enterprise',
    status: 'active',
    trialEndsAt: new Date().toISOString(),
    subscriptionRenewsAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  });

  StorageService.saveAppointment({
    id: 'apt-a-1',
    organizationId: orgA,
    branchId: 'branch-a-1',
    patientId: 'pat-a-1',
    patientName: 'Paciente Clínica A',
    patientPhone: '(21) 99999-0001',
    professionalId: 'prof-a-1',
    professionalName: 'Dr. Newton Mureb',
    startTime: '2026-12-10T10:00:00.000Z',
    endTime: '2026-12-10T10:50:00.000Z',
    status: 'scheduled',
    appointmentType: 'presencial',
    createdAt: new Date().toISOString(),
  });

  StorageService.saveProfessional({
    id: 'prof-a-1',
    organizationId: orgA,
    fullName: 'Dr. Newton Mureb',
    councilNumber: 'CRM-RJ 12345',
    specialtyId: 'spec-1',
    branchIds: ['branch-a-1'],
    phone: '',
    email: 'admin@drnewtonmureb.com.br',
    bio: '',
    color: '#0284c7',
    isActive: true,
  });

  assert.equal(StorageService.getAppointments(undefined, orgA).length, 1);
  assert.equal(StorageService.getAppointments(undefined, orgB).length, 0);
  assert.equal(StorageService.getProfessionals(orgB).length, 0);

  // Simula troca para Clínica B: caches operacionais e estruturais da Clínica A devem ser expurgados
  StorageService.updateOrganizationCache({
    id: orgB,
    name: 'Clínica Aurora Saúde',
    slug: 'clinica-aurora',
    planId: 'basic',
    status: 'active',
    trialEndsAt: new Date().toISOString(),
    subscriptionRenewsAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  });

  assert.equal(memStorage.getItem('medsync_appointments'), null);
  assert.equal(memStorage.getItem('medsync_professionals'), null);
  assert.equal(StorageService.getAppointments(undefined, orgB).length, 0);
  assert.equal(StorageService.getProfessionals(orgB).length, 0);
  assert.equal(StorageService.getAppointments(undefined, '').length, 0);
});
