import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildAvailableSlotSuggestions,
  calculateEndTimeFromStart,
  evaluateLocalSlotAvailability,
  getCompatibleProfessionalsForService,
  resolveProfessionalSelectionOnServiceChange,
} from '../src/services/servicesCloudService.ts';
import type {
  Appointment,
  Professional,
  ProfessionalAvailabilityRule,
  Service,
} from '../src/types/index.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const CLINIC_LOGO_SRC = read('src/components/ClinicBrandLogo.tsx');
const LANDING_SRC = read('src/modules/landing/LandingPage.tsx');
const INDEX_HTML_SRC = read('index.html');
const MIGRATION_SRC = read(
  'supabase/migrations/20261214000000_multiprofessional_scheduling_integrity.sql'
);
const EDGE_FN_SRC = read('supabase/functions/google-calendar-sync/index.ts');
const STORAGE_SRC = read('src/services/storage.ts');
const N8N_SRC = read('src/services/n8nService.ts');
const MODAL_SRC = read('src/modules/appointments/AppointmentFormModal.tsx');
const PORTAL_SRC = read('src/modules/patient-portal/PatientPortal.tsx');

const makeProf = (overrides: Partial<Professional>): Professional => ({
  id: 'prof-1',
  organizationId: 'org-1',
  fullName: 'Dr. Teste',
  councilNumber: 'CRM-RJ 12345',
  specialtyId: '',
  branchIds: ['br-1'],
  phone: '',
  email: 'teste@clinica.com.br',
  bio: '',
  color: '#0284c7',
  isActive: true,
  ...overrides,
});

const makeService = (overrides: Partial<Service>): Service => ({
  id: 'srv-1',
  organizationId: 'org-1',
  name: 'Consulta',
  durationMinutes: 30,
  price: 300,
  isActive: true,
  professionalIds: [],
  ...overrides,
});

test('Frente 1: ampliação da logo impressa é exclusiva da Clínica Dr. Newton Mureb', () => {
  assert.match(CLINIC_LOGO_SRC, /isNewtonPrintHeaderBoost/);
  assert.match(
    CLINIC_LOGO_SRC,
    /variant === 'print' && isNewtonMureb && isOfficialNavy && isRectLogo && hideText && shape === 'rectangular'/
  );
  assert.match(CLINIC_LOGO_SRC, /print:h-\[21\.5mm\]/);
  assert.match(CLINIC_LOGO_SRC, /print:max-w-\[38mm\]/);
});

test('Frente 2: landing institucional NexClin usa assets validados, destaque Google Calendar e contato honesto', () => {
  assert.match(LANDING_SRC, /nexclin_doctor_consultation_1798034996415\.jpg/);
  assert.match(LANDING_SRC, /nexclin_multiprofessional_team_1798034996442\.jpg/);
  assert.doesNotMatch(LANDING_SRC, /nexclin_hero_clinic_1798034996241\.jpg/);
  assert.match(LANDING_SRC, /Google Calendar/);
  assert.match(LANDING_SRC, /fetchPublicPlansStrict/);
  assert.match(LANDING_SRC, /registerTrialClinic/);
  assert.match(INDEX_HTML_SRC, /Google Calendar/);
});

test('Frente 3A: filtro por filial não vaza profissionais de outra filial', () => {
  const profs = [
    makeProf({ id: 'p-br1', fullName: 'Dra. Filial 1', branchIds: ['br-1'] }),
    makeProf({ id: 'p-br2', fullName: 'Dr. Filial 2', branchIds: ['br-2'] }),
  ];
  const service = makeService({ professionalIds: ['p-br1', 'p-br2'] });

  const inBr1 = getCompatibleProfessionalsForService(service, profs, 'br-1');
  assert.deepEqual(
    inBr1.map((p) => p.id),
    ['p-br1']
  );

  const inBr3 = getCompatibleProfessionalsForService(service, profs, 'br-3');
  assert.deepEqual(inBr3, []);
});

test('Frente 3B: seleção explícita obrigatória por padrão e seleção única apenas quando autoSelectEnabled = true', () => {
  const profs = [
    makeProf({ id: 'p-1', fullName: 'Dra. Um', branchIds: ['br-1'] }),
    makeProf({ id: 'p-2', fullName: 'Dr. Dois', branchIds: ['br-1'] }),
  ];
  const multiSrv = makeService({ professionalIds: ['p-1', 'p-2'] });
  const singleSrv = makeService({ professionalIds: ['p-2'] });

  const singleManualRes = resolveProfessionalSelectionOnServiceChange(singleSrv, profs, '', 'br-1', {
    requireExplicitSelection: true,
    autoSelectEnabled: false,
  });
  assert.equal(singleManualRes.selectedProfessionalId, '');
  assert.equal(singleManualRes.isAutoSelectedSingle, false);

  const singleAutoRes = resolveProfessionalSelectionOnServiceChange(singleSrv, profs, '', 'br-1', {
    requireExplicitSelection: false,
    autoSelectEnabled: true,
  });
  assert.equal(singleAutoRes.selectedProfessionalId, 'p-2');
  assert.equal(singleAutoRes.isAutoSelectedSingle, true);

  const multiEmptyRes = resolveProfessionalSelectionOnServiceChange(multiSrv, profs, '', 'br-1', {
    requireExplicitSelection: true,
  });
  assert.equal(multiEmptyRes.selectedProfessionalId, '');
  assert.equal(multiEmptyRes.isAutoSelectedSingle, false);

  const multiInvalidRes = resolveProfessionalSelectionOnServiceChange(
    multiSrv,
    profs,
    'p-999',
    'br-1',
    { requireExplicitSelection: true }
  );
  assert.equal(multiInvalidRes.selectedProfessionalId, '');

  const multiKeepRes = resolveProfessionalSelectionOnServiceChange(
    multiSrv,
    profs,
    'p-2',
    'br-1',
    { requireExplicitSelection: true }
  );
  assert.equal(multiKeepRes.selectedProfessionalId, 'p-2');
});

test('Frente 3C: reservas pendentes expiradas não bloqueiam e reservas válidas bloqueiam', () => {
  const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
  const slot = calculateEndTimeFromStart('2026-12-21', '10:00', 30);
  const mondayRules: ProfessionalAvailabilityRule[] = [
    {
      id: 'rule-mon',
      organizationId: 'org-1',
      branchId: 'br-1',
      professionalId: 'p-1',
      dayOfWeek: 1,
      startTime: '08:00',
      endTime: '18:00',
      slotIntervalMinutes: 30,
      isActive: true,
    },
  ];

  const expiredReservation: Appointment = {
    id: 'apt-exp',
    organizationId: 'org-1',
    branchId: 'br-1',
    patientId: 'pat-1',
    patientName: 'Paciente Expirado',
    patientPhone: '11999990000',
    professionalId: 'p-1',
    professionalName: 'Dra. Um',
    startTime: slot.startIso,
    endTime: slot.endIso,
    status: 'scheduled',
    appointmentType: 'presencial',
    googleSyncStatus: 'pending_reservation',
    reservationExpiresAt: new Date(nowMs - 60_000).toISOString(),
    createdAt: new Date(nowMs - 600_000).toISOString(),
  };

  const expiredCheck = evaluateLocalSlotAvailability({
    branchId: 'br-1',
    professionalId: 'p-1',
    startIso: slot.startIso,
    endIso: slot.endIso,
    nowMs,
    appointments: [expiredReservation],
    availabilityRules: mondayRules,
    timeBlocks: [],
  });
  assert.equal(expiredCheck.available, true);

  const activeReservation: Appointment = {
    ...expiredReservation,
    id: 'apt-active-res',
    reservationExpiresAt: new Date(nowMs + 300_000).toISOString(),
  };
  const activeCheck = evaluateLocalSlotAvailability({
    branchId: 'br-1',
    professionalId: 'p-1',
    startIso: slot.startIso,
    endIso: slot.endIso,
    nowMs,
    appointments: [activeReservation],
    availabilityRules: mondayRules,
    timeBlocks: [],
  });
  assert.equal(activeCheck.available, false);
  assert.equal(activeCheck.code, 'APPOINTMENT_CONFLICT');
});

test('Frente 3D: slotIntervalMinutes respeitado e ausência de regras não gera horários fictícios', () => {
  const rules: ProfessionalAvailabilityRule[] = [
    {
      id: 'rule-30',
      organizationId: 'org-1',
      branchId: 'br-1',
      professionalId: 'p-1',
      dayOfWeek: 1,
      startTime: '08:00',
      endTime: '10:00',
      slotIntervalMinutes: 30,
      isActive: true,
    },
  ];
  const mondaySlots = buildAvailableSlotSuggestions({
    dateYmd: '2026-12-21', // Segunda-feira
    branchId: 'br-1',
    professionalId: 'p-1',
    durationMinutes: 30,
    appointments: [],
    availabilityRules: rules,
    timeBlocks: [],
  });
  assert.deepEqual(
    mondaySlots.map((s) => s.hora),
    ['08:00', '08:30', '09:00', '09:30']
  );

  // Sem regras cadastradas: nenhum horário padrão silencioso (domingo ou sábado)
  const sundaySlots = buildAvailableSlotSuggestions({
    dateYmd: '2026-12-20', // Domingo
    branchId: 'br-1',
    professionalId: 'p-no-rules',
    durationMinutes: 30,
    appointments: [],
    availabilityRules: [],
    timeBlocks: [],
  });
  assert.deepEqual(sundaySlots, []);

  const saturdaySlots = buildAvailableSlotSuggestions({
    dateYmd: '2026-12-19', // Sábado
    branchId: 'br-1',
    professionalId: 'p-no-rules',
    durationMinutes: 60,
    appointments: [],
    availabilityRules: [],
    timeBlocks: [],
  });
  assert.deepEqual(saturdaySlots, []);
});

test('Frente 3E: migration SQL e Edge Function preservam segurança, transferência segura e avisos Google', () => {
  assert.doesNotMatch(MIGRATION_SRC, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(MIGRATION_SRC, /\bTRUNCATE\b/i);
  assert.match(MIGRATION_SRC, /slot_interval_minutes/);
  assert.match(MIGRATION_SRC, /public\.professional_branches/);
  assert.match(MIGRATION_SRC, /PROFESSIONAL_REQUIRED/);
  assert.match(MIGRATION_SRC, /medsync_appointments_snapshot_and_guard/);
  assert.match(MIGRATION_SRC, /TG_OP = 'UPDATE'/);

  assert.match(EDGE_FN_SRC, /callerCanAccessBranch/);
  assert.match(EDGE_FN_SRC, /googleEventsAvailable/);
  assert.match(EDGE_FN_SRC, /googleWarning/);
  assert.match(EDGE_FN_SRC, /n8n_cancel_appointment/);
  assert.match(EDGE_FN_SRC, /transfer_appointment_event/);
});

test('Frente 3F: app e portal não possuem fallbacks silenciosos de profissional ou paciente', () => {
  assert.doesNotMatch(STORAGE_SRC, /professionals\.find\(\(p\) => p\.id === input\.professionalId\) \|\| professionals\[0\]/);
  assert.match(STORAGE_SRC, /rpcErr && rpcErr\.code !== '42883'/);
  assert.match(STORAGE_SRC, /updatedApt\.professional_name_snapshot/);

  assert.match(N8N_SRC, /isOverbook:\s*false/);
  assert.match(N8N_SRC, /googleEventsAvailable/);
  assert.match(N8N_SRC, /googleWarning/);

  assert.match(MODAL_SRC, /fetchActiveProfessionalsFromCloud/);
  assert.match(MODAL_SRC, /externalSlotsLoaded/);
  assert.match(MODAL_SRC, /Selecione o profissional\.\.\./);

  assert.doesNotMatch(PORTAL_SRC, /patients\.find\(\(p\) => p\.email === currentUser\.email\) \|\| patients\[0\]/);
  assert.doesNotMatch(PORTAL_SRC, /defaultProf/);
  assert.match(PORTAL_SRC, /Selecione o especialista\.\.\./);
});
