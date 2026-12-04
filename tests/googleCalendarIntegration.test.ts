import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  NEWTON_MUREB_ADMIN_EMAIL,
  PROTECTED_AGENDA_CLINICA_NAME,
  buildGoogleCalendarEventPayload,
  buildProfessionalCalendarName,
  computeMultiTenantAvailableSlots,
  decryptSecretAesGcm,
  encryptSecretAesGcm,
  isProtectedNewtonMurebProfessional,
  maskCalendarIdForDisplay,
  resolveExistingCalendarMatch,
  signOAuthState,
  verifyOAuthState,
} from '../src/services/googleCalendarCore.ts';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const MIGRATION_SQL = readProjectFile(
  'supabase/migrations/20261209000000_multi_tenant_google_calendar.sql'
);
const OAUTH_FN = readProjectFile('supabase/functions/google-calendar-oauth/index.ts');
const SYNC_FN = readProjectFile('supabase/functions/google-calendar-sync/index.ts');
const N8N_WORKFLOW_RAW = readProjectFile('docs/n8n/Atendimento Clínica - Supabase.json');
const N8N_WORKFLOW = JSON.parse(N8N_WORKFLOW_RAW) as {
  nodes: Array<Record<string, unknown>>;
  connections: Record<string, unknown>;
};

test('Cenário 1: Clínica conecta conta Google via OAuth e salva refresh_token criptografado em vault service_role-only', async () => {
  const masterKey = 'nexclin-test-encryption-key-32bytes';
  const refreshToken = '1//0gTEST_REFRESH_TOKEN_CLINICA_A';

  const encrypted = await encryptSecretAesGcm(refreshToken, masterKey);
  assert.notEqual(encrypted.ciphertextBase64, refreshToken);
  assert.ok(encrypted.ivBase64.length > 10);

  const decrypted = await decryptSecretAesGcm(
    encrypted.ciphertextBase64,
    encrypted.ivBase64,
    masterKey
  );
  assert.equal(decrypted, refreshToken);

  assert.match(MIGRATION_SQL, /CREATE TABLE IF NOT EXISTS public\.google_calendar_oauth_secrets/);
  assert.match(
    MIGRATION_SQL,
    /REVOKE ALL ON TABLE public\.google_calendar_oauth_secrets FROM PUBLIC, anon, authenticated/
  );
  assert.match(OAUTH_FN, /encrypted_refresh_token/);
  assert.match(OAUTH_FN, /access_type', 'offline'/);
});

test('Cenário 2: Profissional novo é cadastrado e recebe agenda individual automática (AGENDA - NOME)', () => {
  const calName = buildProfessionalCalendarName('Dra. Mariana Albuquerque', {
    centralGoogleEmail: 'agenda@clinicaaurora.com.br',
  });
  assert.equal(calName, 'AGENDA - DRA. MARIANA ALBUQUERQUE');

  const teamUi = readProjectFile('src/modules/clinic/TeamManagement.tsx');
  assert.match(teamUi, /GoogleCalendarService\.syncOrganizationCalendars/);
  assert.match(SYNC_FN, /sync_organization_calendars/);
});

test('Cenário 3: Dois profissionais da mesma clínica possuem agendas separadas e não colidem entre si', () => {
  const drACal = buildProfessionalCalendarName('Dr. Carlos Silva', {
    centralGoogleEmail: 'contato@clinicabeta.com.br',
  });
  const drBCal = buildProfessionalCalendarName('Dra. Beatriz Lima', {
    centralGoogleEmail: 'contato@clinicabeta.com.br',
  });
  assert.notEqual(drACal, drBCal);
  assert.match(
    MIGRATION_SQL,
    /CONSTRAINT uq_prof_google_cal_org_prof UNIQUE \(organization_id, professional_id\)/
  );

  const commonRule = {
    branchId: 'br-1',
    dayOfWeek: 1, // Segunda-feira
    startTime: '09:00',
    endTime: '11:00',
    slotIntervalMinutes: 60,
    isActive: true,
  };

  // Dr. Carlos ocupado às 09:00 no Google; Dra. Beatriz livre às 09:00
  const slotsCarlos = computeMultiTenantAvailableSlots({
    dateYmd: '2099-03-02', // Segunda futura
    branchId: 'br-1',
    professionalId: 'prof-a',
    durationMinutes: 60,
    timeZone: 'America/Sao_Paulo',
    availabilityRules: [{ ...commonRule, professionalId: 'prof-a' }],
    timeBlocks: [],
    appointments: [],
    googleEvents: [
      {
        id: 'ev-a1',
        status: 'confirmed',
        start: { dateTime: '2099-03-02T09:00:00-03:00' },
        end: { dateTime: '2099-03-02T10:00:00-03:00' },
      },
    ],
  });

  const slotsBeatriz = computeMultiTenantAvailableSlots({
    dateYmd: '2099-03-02',
    branchId: 'br-1',
    professionalId: 'prof-b',
    durationMinutes: 60,
    timeZone: 'America/Sao_Paulo',
    availabilityRules: [{ ...commonRule, professionalId: 'prof-b' }],
    timeBlocks: [],
    appointments: [],
    googleEvents: [],
  });

  assert.deepEqual(
    slotsCarlos.slots.map((s) => s.hora),
    ['10:00']
  );
  assert.deepEqual(
    slotsBeatriz.slots.map((s) => s.hora),
    ['09:00', '10:00']
  );
});

test('Cenário 4: Duas clínicas diferentes conectam contas Google independentes sem vazamento entre tenants', () => {
  const clinicA = buildProfessionalCalendarName('Dr. João Souza', {
    centralGoogleEmail: 'clinicaa@gmail.com',
  });
  const clinicB = buildProfessionalCalendarName('Dr. João Souza', {
    centralGoogleEmail: 'clinicab@workspace.com',
  });
  assert.equal(clinicA, 'AGENDA - DR. JOÃO SOUZA');
  assert.equal(clinicB, 'AGENDA - DR. JOÃO SOUZA');
  assert.match(MIGRATION_SQL, /trg_prof_google_cal_guard/);
  assert.match(
    MIGRATION_SQL,
    /CONSTRAINT uq_prof_google_cal_org_cal UNIQUE \(organization_id, calendar_id\)/
  );
  assert.match(SYNC_FN, /eq\('organization_id', params\.organizationId\)/);
});

test('Cenário 5: Clínica Dr. Newton Mureb mantém admin@drnewtonmureb.com.br e AGENDA CLÍNICA sem renomear nem duplicar', () => {
  assert.equal(
    isProtectedNewtonMurebProfessional({
      centralGoogleEmail: NEWTON_MUREB_ADMIN_EMAIL,
      professionalName: 'Dr. Newton Mureb',
    }),
    true
  );

  const calName = buildProfessionalCalendarName('Dr. Newton Mureb', {
    centralGoogleEmail: NEWTON_MUREB_ADMIN_EMAIL,
  });
  assert.equal(calName, PROTECTED_AGENDA_CLINICA_NAME);

  const matched = resolveExistingCalendarMatch(
    [
      { id: 'cal-other', summary: 'Feriados no Brasil' },
      { id: 'cal-newton-legacy-id', summary: 'AGENDA CLÍNICA', primary: true },
    ],
    {
      professionalFullName: 'Dr. Newton Mureb',
      centralGoogleEmail: NEWTON_MUREB_ADMIN_EMAIL,
    }
  );
  assert.equal(matched?.id, 'cal-newton-legacy-id');
  assert.equal(matched?.primary, true);
  assert.match(MIGRATION_SQL, /medsync_link_protected_newton_mureb_calendar/);
});

test('Cenário 6: Segundo profissional da Clínica Dr. Newton Mureb recebe nova agenda sem afetar AGENDA CLÍNICA', () => {
  const matchedSecond = resolveExistingCalendarMatch(
    [{ id: 'cal-newton-legacy-id', summary: 'AGENDA CLÍNICA', primary: true }],
    {
      professionalFullName: 'Dra. Juliana Mendes',
      centralGoogleEmail: NEWTON_MUREB_ADMIN_EMAIL,
    }
  );
  assert.equal(matchedSecond, null);

  const secondName = buildProfessionalCalendarName('Dra. Juliana Mendes', {
    centralGoogleEmail: NEWTON_MUREB_ADMIN_EMAIL,
  });
  assert.equal(secondName, 'AGENDA - DRA. JULIANA MENDES');
});

test('Cenário 7: Disponibilidade consolida expediente + intervalo + bloqueios + agendamentos NexClin + eventos Google', () => {
  const res = computeMultiTenantAvailableSlots({
    dateYmd: '2099-03-03', // Terça-feira futura
    branchId: 'br-cf',
    professionalId: 'prof-newton',
    durationMinutes: 60,
    timeZone: 'America/Sao_Paulo',
    availabilityRules: [
      {
        branchId: 'br-cf',
        professionalId: 'prof-newton',
        dayOfWeek: 2,
        startTime: '08:00',
        endTime: '17:00',
        breakStartTime: '12:00', // intervalo almoço 12:00-13:00
        breakEndTime: '13:00',
        slotIntervalMinutes: 60,
        isActive: true,
      },
    ],
    timeBlocks: [
      {
        branchId: 'br-cf',
        professionalId: 'prof-newton',
        startTime: '2099-03-03T10:00:00-03:00',
        endTime: '2099-03-03T11:00:00-03:00',
        isActive: true,
      },
    ],
    appointments: [
      {
        id: 'apt-1',
        branchId: 'br-bz', // Outra filial também bloqueia o profissional
        professionalId: 'prof-newton',
        startTime: '2099-03-03T14:00:00-03:00',
        endTime: '2099-03-03T15:00:00-03:00',
        status: 'confirmed',
      },
    ],
    googleEvents: [
      {
        id: 'gcal-ev-busy',
        status: 'confirmed',
        start: { dateTime: '2099-03-03T15:00:00-03:00' },
        end: { dateTime: '2099-03-03T16:00:00-03:00' },
      },
      {
        id: 'gcal-ev-free',
        status: 'confirmed',
        transparency: 'transparent', // Evento "Disponível" não deve bloquear
        start: { dateTime: '2099-03-03T16:00:00-03:00' },
        end: { dateTime: '2099-03-03T17:00:00-03:00' },
      },
    ],
  });

  // Esperado: 08:00, 09:00, 11:00, 13:00, 16:00 (10h block, 12h break, 14h NexClin, 15h Google busy)
  assert.deepEqual(
    res.slots.map((s) => s.hora),
    ['08:00', '09:00', '11:00', '13:00', '16:00']
  );
});

test('Cenário 8: Bloqueio criado diretamente no Google Calendar (ex: dia inteiro) impede horário no NexClin/Portal', () => {
  const res = computeMultiTenantAvailableSlots({
    dateYmd: '2099-03-04',
    branchId: 'br-1',
    professionalId: 'prof-1',
    durationMinutes: 30,
    timeZone: 'America/Sao_Paulo',
    availabilityRules: [
      {
        branchId: 'br-1',
        professionalId: 'prof-1',
        dayOfWeek: 3,
        startTime: '08:00',
        endTime: '12:00',
        slotIntervalMinutes: 30,
        isActive: true,
      },
    ],
    timeBlocks: [],
    appointments: [],
    googleEvents: [
      {
        id: 'gcal-all-day-congress',
        status: 'confirmed',
        start: { date: '2099-03-04' },
        end: { date: '2099-03-05' },
      },
    ],
  });

  assert.equal(res.slots.length, 0);
  assert.equal(res.blockedReason, 'Nenhum horário disponível nesta data.');
});

test('Cenário 9: Agendamento realizado no ERP NexClin gera evento na agenda Google correta sem dados clínicos sensíveis', () => {
  const payload = buildGoogleCalendarEventPayload({
    appointmentId: 'apt-uuid-123',
    patientName: 'Maria Clara Oliveira',
    serviceName: 'Primeira Consulta',
    professionalName: 'Dr. Newton Mureb',
    branchName: 'Unidade Cabo Frio',
    branchAddress: 'Av. Assunção, 100 - Cabo Frio/RJ',
    appointmentType: 'presencial',
    patientPhone: '(22) 99999-8888',
    startTime: '2099-03-05T09:00:00-03:00',
    endTime: '2099-03-05T09:50:00-03:00',
    timeZone: 'America/Sao_Paulo',
  });

  assert.equal(payload.summary, 'Atendimento - Maria Clara Oliveira');
  assert.equal(payload.extendedProperties.private.nexclin_appointment_id, 'apt-uuid-123');
  assert.equal(/cpf|prontuário|cid/i.test(payload.description), false);

  const storageSrc = readProjectFile('src/services/storage.ts');
  assert.match(storageSrc, /GoogleCalendarService\.syncAppointmentEvent/);
  assert.match(storageSrc, /already_persisted_in_supabase: true/);
});

test('Cenário 10: Agendamento via Portal Online grava no Supabase, cria evento no Google e envia WhatsApp sem duplicar', () => {
  const portalSrc = readProjectFile('src/modules/patient-portal/PatientPortal.tsx');
  const n8nSvcSrc = readProjectFile('src/services/n8nService.ts');

  assert.match(portalSrc, /organizationId: organization\.id/);
  assert.match(portalSrc, /professionalId: selectedProfId/);
  assert.match(portalSrc, /serviceId: matchedService\?\.id/);
  assert.match(n8nSvcSrc, /fetchPublicAvailabilityFromEdge/);
  assert.match(n8nSvcSrc, /let syncedSupabase = Boolean\(n8nAppointmentId\)/);
});

test('Cenário 11: Fluxo n8n preserva webhooks e reserva no Supabase ANTES de criar evento no Google + envia WhatsApp', () => {
  const nodeNames = N8N_WORKFLOW.nodes.map((n) => String(n.name || ''));
  assert.ok(nodeNames.includes('Webhook Disponibilidade (GET /agendadisp)'));
  assert.ok(nodeNames.includes('Webhook Agendamento (POST /agendaclinica)'));
  assert.ok(nodeNames.includes('Reservar Horario no Supabase (Antes do Google)'));
  assert.ok(nodeNames.includes('Criar Evento no Google Calendar'));
  assert.ok(nodeNames.includes('Confirmar Google Event ID no Supabase'));
  assert.ok(nodeNames.includes('Enviar Notificacao WhatsApp'));

  assert.match(
    N8N_WORKFLOW_RAW,
    /https:\/\/n8n\.srv1352561\.hstgr\.cloud\/webhook\/medsync-enviar-mensagem/
  );
  assert.match(MIGRATION_SQL, /medsync_reserve_appointment_slot/);
});

test('Cenário 12: Concorrência no mesmo horário é bloqueada por lock transacional e índice único parcial', () => {
  assert.match(
    MIGRATION_SQL,
    /CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_org_google_event_active/
  );
  assert.match(MIGRATION_SQL, /pg_advisory_xact_lock/);
  assert.match(MIGRATION_SQL, /APPOINTMENT_CONFLICT/);
});

test('Cenário 13: Falha ao criar evento no Google Calendar após reserva executa compensação automática no Supabase', () => {
  const nodeNames = N8N_WORKFLOW.nodes.map((n) => String(n.name || ''));
  assert.ok(nodeNames.includes('Liberar Reserva no Supabase (Compensacao)'));
  assert.ok(nodeNames.includes('Responder Erro Sincronizacao Google'));
  assert.match(SYNC_FN, /n8n_release_reservation/);
  assert.match(MIGRATION_SQL, /medsync_release_appointment_reservation/);
});

test('Cenário 14: Alteração de horário ou de profissional atualiza/move evento no Google sem duplicação', () => {
  assert.match(SYNC_FN, /previousCalId !== ensured\.calendarId/);
  assert.match(SYNC_FN, /method: 'PATCH'/);
  assert.match(SYNC_FN, /google_event_id/);
});

test('Cenário 15: Cancelamento no NexClin remove evento da agenda Google do profissional', () => {
  const storageSrc = readProjectFile('src/services/storage.ts');
  assert.match(storageSrc, /GoogleCalendarService\.cancelAppointmentEvent/);
  assert.match(SYNC_FN, /action === 'cancel_appointment_event'/);
  assert.match(SYNC_FN, /method: 'DELETE'/);
});

test('Cenário 16: Profissional inativo não cria agendas automáticas e preserva histórico', () => {
  assert.match(SYNC_FN, /prof\.is_active === false/);
  assert.match(SYNC_FN, /sync_status: 'inactive_professional'/);
  assert.match(MIGRATION_SQL, /'inactive_professional'/);
});

test('Cenário 17: Reautorização/revogação OAuth atualiza status seguro e valida state HMAC anti-CSRF', async () => {
  const hmacSecret = 'state-hmac-secret-test';
  const now = Date.now();
  const signed = await signOAuthState(
    {
      organizationId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      returnOrigin: 'https://app.nexclin.com.br',
      iat: now,
      exp: now + 600000,
      nonce: 'abc123',
    },
    hmacSecret
  );

  const verified = await verifyOAuthState(signed, hmacSecret);
  assert.equal(verified.valid, true);
  assert.equal(verified.payload?.organizationId, '11111111-1111-4111-8111-111111111111');

  const tampered = `${signed}x`;
  const rejected = await verifyOAuthState(tampered, hmacSecret);
  assert.equal(rejected.valid, false);
  assert.match(SYNC_FN, /isRevoked = errCode === 'invalid_grant'/);
});

test('Cenário 18: Paciente inativo permanece bloqueado para novos agendamentos na reserva transacional', () => {
  assert.match(MIGRATION_SQL, /PATIENT_INACTIVE/);
  assert.match(MIGRATION_SQL, /v_patient\.is_active IS NOT TRUE/);
});

test('Cenário 19: Usuário sem permissão administrativa é bloqueado de alterar OAuth ou reassociar agendas', () => {
  assert.match(OAUTH_FN, /Permissão de edição em Configurações necessária/);
  assert.match(SYNC_FN, /Permissão administrativa necessária para gerenciar agendas Google/);
  assert.match(SYNC_FN, /requiresManage/);
  assert.equal(
    maskCalendarIdForDisplay('abc1234567890xyz@group.calendar.google.com'),
    'abc1***yz@group.calendar.google.com'
  );
});

test('Cenário 20: Nenhuma credencial OAuth, token, client_secret ou AGENDA CLÍNICA hardcoded vaza em frontend, .env ou JSON n8n', () => {
  const envExample = readProjectFile('.env.example');
  assert.equal(/^GOOGLE_OAUTH_CLIENT_SECRET=\S+/m.test(envExample), false);
  assert.equal(/^GOOGLE_TOKENS_ENCRYPTION_KEY=\S+/m.test(envExample), false);
  assert.equal(/^NEXCLIN_GOOGLE_N8N_SECRET=\S+/m.test(envExample), false);
  assert.equal(/VITE_GOOGLE_/.test(envExample), false);

  assert.equal(/ya29\.|1\/\/0|GOCSPX-/i.test(N8N_WORKFLOW_RAW), false);
  assert.equal(/AGENDA CLÍNICA/i.test(N8N_WORKFLOW_RAW), false);
  assert.equal(/admin@drnewtonmureb/i.test(N8N_WORKFLOW_RAW), false);
  assert.match(N8N_WORKFLOW_RAW, /\$env\.NEXCLIN_GOOGLE_N8N_SECRET/);

  const settingsUi = readProjectFile('src/modules/clinic/ClinicSettings.tsx');
  assert.equal(/refresh_token|client_secret/i.test(settingsUi), false);
});
