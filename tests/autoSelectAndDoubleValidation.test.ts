import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildAvailableSlotSuggestions,
  calculateEndTimeFromStart,
  evaluateLocalSlotAvailability,
  resolveProfessionalSelectionOnServiceChange,
} from '../src/services/servicesCloudService.ts';
import type { Professional, ProfessionalAvailabilityRule, Service } from '../src/types/index.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const MIGRATION_SRC = read(
  'supabase/migrations/20261224000000_auto_select_professional_and_double_validation.sql'
);
const EDGE_FN_SRC = read('supabase/functions/google-calendar-sync/index.ts');
const TYPES_SRC = read('src/types/index.ts');
const STORAGE_SRC = read('src/services/storage.ts');
const SETTINGS_SRC = read('src/modules/clinic/ClinicSettings.tsx');
const N8N_SRC = read('src/services/n8nService.ts');
const WEBSITE_SERVICE_SRC = read('src/services/websiteTemplateService.ts');
const MODAL_SRC = read('src/modules/appointments/AppointmentFormModal.tsx');
const PORTAL_SRC = read('src/modules/patient-portal/PatientPortal.tsx');

const makeProf = (overrides: Partial<Professional>): Professional => ({
  id: 'prof-1',
  organizationId: 'org-1',
  fullName: 'Dr. Teste',
  councilNumber: 'CRM-RJ 12345',
  specialtyId: 'spec-1',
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
  name: 'Consulta Clínica',
  durationMinutes: 30,
  price: 300,
  isActive: true,
  professionalIds: [],
  ...overrides,
});

test('SQL migration: default false, guarda RBAC, RPCs públicas e sem ações destrutivas', () => {
  assert.doesNotMatch(MIGRATION_SRC, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(MIGRATION_SRC, /\bTRUNCATE\b/i);
  assert.doesNotMatch(MIGRATION_SRC, /knmzzndugadmklzzgtaa/i);

  // Coluna padrão desabilitada
  assert.match(
    MIGRATION_SRC,
    /ADD COLUMN IF NOT EXISTS auto_select_professional BOOLEAN NOT NULL DEFAULT false/
  );

  // Trigger RBAC estrita
  assert.match(MIGRATION_SRC, /trg_clinics_guard_auto_select_setting/);
  assert.match(MIGRATION_SRC, /medsync_guard_clinic_auto_select_setting/);
  assert.match(MIGRATION_SRC, /42501/);

  // Exposta nas duas RPCs públicas de identidade/website
  assert.match(MIGRATION_SRC, /CREATE OR REPLACE FUNCTION public\.medsync_get_public_clinic_identity/);
  assert.match(MIGRATION_SRC, /CREATE OR REPLACE FUNCTION public\.medsync_resolve_public_website_by_hostname/);
  const occurrences = MIGRATION_SRC.match(
    /'auto_select_professional',\s*COALESCE\(v_clinic\.auto_select_professional,\s*false\)/g
  );
  assert.ok(occurrences && occurrences.length >= 2);

  // Mensagem obrigatória sem agenda aberta
  assert.match(MIGRATION_SRC, /Profissional sem agenda aberta para o período desejado/);

  // Concorrência preservada por organização + profissional
  assert.match(
    MIGRATION_SRC,
    /pg_advisory_xact_lock\(\s*hashtext\('medsync_appt:' \|\| v_org_id::text \|\| ':' \|\| v_prof\.id::text\)\s*\)/
  );

  // 8 parâmetros em medsync_get_google_availability_context (com p_specialty_id)
  assert.match(
    MIGRATION_SRC,
    /DROP FUNCTION IF EXISTS public\.medsync_get_google_availability_context\(UUID, TEXT, UUID, UUID, UUID, DATE, TEXT\)/
  );
  assert.match(MIGRATION_SRC, /p_specialty_id\s+UUID\s+DEFAULT\s+NULL/);
  assert.match(MIGRATION_SRC, /'selectionMode',\s*'auto_candidates'/);
  assert.match(MIGRATION_SRC, /'PROFESSIONAL_REQUIRED'/);
});

test('Edge Function: sem fallback 08:00-18:00, critério determinístico e fail-closed Google', () => {
  // Mensagens exatas acordadas com o usuário
  assert.match(EDGE_FN_SRC, /Profissional sem agenda aberta para o período desejado/);
  assert.match(EDGE_FN_SRC, /A agenda deverá aguardar confirmação/);

  // Código explícito sem agenda configurada
  assert.match(EDGE_FN_SRC, /NO_SCHEDULE_CONFIGURED/);

  // Não pode mais gerar expediente silencioso padrão 08:00-18:00 em computeSlots
  assert.doesNotMatch(EDGE_FN_SRC, /effectiveRules\s*=\s*[\s\S]{0,120}'08:00'[\s\S]{0,60}'18:00'/);

  // Critério determinístico: earliest slot -> fewest active appointments -> fullName ASC -> id ASC
  assert.match(EDGE_FN_SRC, /selectBestAutoCandidate/);
  assert.match(EDGE_FN_SRC, /earliestSlotMs/);
  assert.match(EDGE_FN_SRC, /activeAppointmentsCount/);
  assert.match(EDGE_FN_SRC, /localeCompare/);

  // Fail-closed e compensação de reserva temporária em n8n_reserve_appointment
  assert.match(EDGE_FN_SRC, /GOOGLE_CALENDAR_NOT_LINKED/);
  assert.match(EDGE_FN_SRC, /GOOGLE_DISCONNECTED/);
  assert.match(EDGE_FN_SRC, /GOOGLE_UNAVAILABLE/);
  assert.match(EDGE_FN_SRC, /GOOGLE_CONFLICT/);
  assert.match(EDGE_FN_SRC, /requiresConfirmation:\s*true/);
  assert.match(EDGE_FN_SRC, /findGoogleIntervalConflict/);
  assert.match(EDGE_FN_SRC, /medsync_release_appointment_reservation/);
});

test('Regras locais: sem regras ativas retorna NO_SCHEDULE_CONFIGURED e lista vazia', () => {
  const slot = calculateEndTimeFromStart('2026-12-21', '09:00', 30);

  const check = evaluateLocalSlotAvailability({
    branchId: 'br-1',
    professionalId: 'prof-1',
    startIso: slot.startIso,
    endIso: slot.endIso,
    appointments: [],
    availabilityRules: [],
    timeBlocks: [],
  });

  assert.equal(check.available, false);
  assert.equal(check.code, 'NO_SCHEDULE_CONFIGURED');
  assert.match(check.reason || '', /Profissional sem agenda aberta para o período desejado/);

  const suggestions = buildAvailableSlotSuggestions({
    dateYmd: '2026-12-21',
    branchId: 'br-1',
    professionalId: 'prof-1',
    durationMinutes: 30,
    appointments: [],
    availabilityRules: [],
    timeBlocks: [],
  });
  assert.deepEqual(suggestions, []);

  // Com regra ativa no mesmo dia, gera horários normalmente
  const mondayRule: ProfessionalAvailabilityRule[] = [
    {
      id: 'rule-1',
      organizationId: 'org-1',
      branchId: 'br-1',
      professionalId: 'prof-1',
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '10:00',
      slotIntervalMinutes: 30,
      isActive: true,
    },
  ];
  const withRule = evaluateLocalSlotAvailability({
    branchId: 'br-1',
    professionalId: 'prof-1',
    startIso: slot.startIso,
    endIso: slot.endIso,
    appointments: [],
    availabilityRules: mondayRule,
    timeBlocks: [],
  });
  assert.equal(withRule.available, true);
});

test('Seleção de profissional: desabilitada por padrão mesmo com único candidato compatível', () => {
  const prof = makeProf({ id: 'p-only', fullName: 'Dr. Único', branchIds: ['br-1'] });
  const service = makeService({ professionalIds: ['p-only'] });

  const manualDefault = resolveProfessionalSelectionOnServiceChange(service, [prof], '', 'br-1', {
    requireExplicitSelection: true,
    autoSelectEnabled: false,
  });
  assert.equal(manualDefault.selectedProfessionalId, '');
  assert.equal(manualDefault.isAutoSelectedSingle, false);

  const autoEnabled = resolveProfessionalSelectionOnServiceChange(service, [prof], '', 'br-1', {
    requireExplicitSelection: false,
    autoSelectEnabled: true,
  });
  assert.equal(autoEnabled.selectedProfessionalId, 'p-only');
  assert.equal(autoEnabled.isAutoSelectedSingle, true);
});

test('Configuração, hidratação e serviços propagam autoSelectProfessional corretamente', () => {
  assert.match(TYPES_SRC, /autoSelectProfessional\?:\s*boolean/);
  assert.match(STORAGE_SRC, /autoSelectProfessional:\s*Boolean\(clinicRow\.auto_select_professional\)/);
  assert.match(STORAGE_SRC, /auto_select_professional:\s*Boolean\(merged\.autoSelectProfessional\)/);
  assert.match(WEBSITE_SERVICE_SRC, /autoSelectProfessional:\s*Boolean\(clinicRaw\.auto_select_professional\)/);

  assert.match(SETTINGS_SRC, /Seleção automática de profissional pela especialidade/);
  assert.match(SETTINGS_SRC, /Desabilitado \(Padrão\)/);
  assert.match(SETTINGS_SRC, /autoSelectProfessional:\s*Boolean\(autoSelectProfessional\)/);

  assert.match(N8N_SRC, /requiresConfirmation\?:\s*boolean/);
  assert.match(N8N_SRC, /autoSelected\?:\s*boolean/);
  assert.match(N8N_SRC, /selectionCriterion\?:\s*string/);
  assert.match(N8N_SRC, /A agenda deverá aguardar confirmação/);
});

test('AppointmentFormModal e PatientPortal respeitam toggle, fail-closed Google e mensagens exatas', () => {
  // Modal interno
  assert.match(MODAL_SRC, /const autoSelectEnabled = Boolean\(clinic\.autoSelectProfessional\)/);
  assert.match(MODAL_SRC, /Seleção automática/);
  assert.match(MODAL_SRC, /A agenda deverá aguardar confirmação/);
  assert.match(MODAL_SRC, /Profissional sem agenda aberta para o período desejado/);
  assert.match(MODAL_SRC, /status === 'confirmed'/);
  assert.match(MODAL_SRC, /'scheduled'/);

  // Portal do paciente (estritamente fail-closed)
  assert.match(PORTAL_SRC, /const autoSelectEnabled = Boolean\(clinic\.autoSelectProfessional\)/);
  assert.match(PORTAL_SRC, /Seleção automática \(primeiro horário disponível\)/);
  assert.match(PORTAL_SRC, /Selecione o especialista\.\.\./);
  assert.match(PORTAL_SRC, /A agenda deverá aguardar confirmação/);
  assert.match(PORTAL_SRC, /Profissional sem agenda aberta para o período desejado/);
  assert.match(PORTAL_SRC, /GOOGLE_CALENDAR_NOT_LINKED/);
  assert.match(PORTAL_SRC, /GOOGLE_DISCONNECTED/);
  assert.match(PORTAL_SRC, /GOOGLE_UNAVAILABLE/);
});
