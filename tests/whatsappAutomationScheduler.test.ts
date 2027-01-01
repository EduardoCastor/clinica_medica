import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CoreAutomationTrigger,
  adjustToAllowedWindow,
  buildExecutionIdempotencyKey,
  buildMegaApiSendCandidatesServer,
  buildMegaApiStatusCandidatesServer,
  computeRetryBackoffMinutes,
  evaluateMegaApiConnectionPayload,
  formatLocalDateBr,
  formatLocalTimeBr,
  getLocalDateParts,
  isPatientBirthdayOnLocalDate,
  isRetryableProviderStatus,
  normalizeBrazilianWhatsAppPhone,
  parseBirthDateMonthDay,
  planAutomationSteps,
  redactSensitiveText,
  renderWhatsAppTemplate,
  resolveSafeTimezone,
  validateMegaApiBaseUrl,
  zonedLocalToUtc,
} from '../supabase/functions/_shared/whatsappAutomationCore.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function makeTrigger(overrides: Partial<CoreAutomationTrigger>): CoreAutomationTrigger {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    organizationId: '22222222-2222-4222-8222-222222222222',
    branchId: null,
    triggerCode: null,
    name: 'Gatilho Teste',
    category: 'reminder',
    eventType: 'appointment_upcoming',
    templateId: '33333333-3333-4333-8333-333333333333',
    templateCategory: 'reminder_24h',
    status: 'active',
    totalSends: 1,
    intervalValue: 24,
    intervalUnit: 'hours',
    maxDurationDays: 2,
    scheduleMode: 'relative',
    leadTimeValue: 24,
    leadTimeUnit: 'hours',
    preferredSendTime: '09:00',
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    windowStart: '08:00',
    windowEnd: '20:00',
    timezone: 'America/Sao_Paulo',
    outsideWindowPolicy: 'next_allowed_window',
    smartRules: {
      requireValidPhone: true,
      skipCancelledAppointments: true,
      stopOnAppointmentCancel: true,
      stopOnAppointmentConfirm: false,
      respectAppointmentStatus: true,
      respectOriginBranch: true,
      respectOrganizationIsolation: true,
      minIntervalMinutesPerPatient: 120,
      dailyLimitPerPatient: 3,
      retryOnFailure: true,
      maxRetries: 3,
      preventDuplicates: true,
    },
    stepSchedule: [],
    ...overrides,
  };
}

test('Fuso America/Sao_Paulo converte horários sem offset fixo e sem virada incorreta de dia', () => {
  assert.equal(resolveSafeTimezone('America/Sao_Paulo'), 'America/Sao_Paulo');
  assert.equal(resolveSafeTimezone('Invalid/Zone'), 'America/Sao_Paulo');

  // 2026-12-30 22:30 BRT = 2026-12-31 01:30 UTC
  const utcDate = zonedLocalToUtc(2026, 12, 30, 22, 30, 'America/Sao_Paulo');
  assert.equal(utcDate.toISOString(), '2026-12-31T01:30:00.000Z');
  assert.equal(formatLocalDateBr(utcDate, 'America/Sao_Paulo'), '30/12/2026');
  assert.equal(formatLocalTimeBr(utcDate, 'America/Sao_Paulo'), '22:30');

  // Outro fuso futuro continua funcionando dinamicamente (ex: America/Manaus = UTC-4)
  const manausDate = zonedLocalToUtc(2026, 12, 30, 22, 30, 'America/Manaus');
  assert.equal(manausDate.toISOString(), '2026-12-31T02:30:00.000Z');
  assert.equal(formatLocalTimeBr(manausDate, 'America/Manaus'), '22:30');
});

test('Lembrete 48h e Lembrete 24h calculam disparo correto e bloqueiam consultas passadas ou atrasadas demais', () => {
  const trig48 = makeTrigger({
    triggerCode: 'confirmation_48h',
    leadTimeValue: 48,
    leadTimeUnit: 'hours',
    smartRules: { stopOnAppointmentConfirm: true },
  });
  const trig24 = makeTrigger({
    triggerCode: 'reminder_24h',
    leadTimeValue: 24,
    leadTimeUnit: 'hours',
  });

  // Consulta: quarta 2027-01-06 14:00 BRT (17:00 UTC)
  const aptStart = zonedLocalToUtc(2027, 1, 6, 14, 0, 'America/Sao_Paulo');
  const now48hBefore = zonedLocalToUtc(2027, 1, 4, 13, 55, 'America/Sao_Paulo');

  const res48 = planAutomationSteps({ trigger: trig48, nowUtc: now48hBefore, appointmentStartUtc: aptStart });
  assert.equal(res48.steps.length, 1);
  assert.equal(formatLocalDateBr(res48.steps[0].scheduledFor, 'America/Sao_Paulo'), '04/01/2027');
  assert.equal(formatLocalTimeBr(res48.steps[0].scheduledFor, 'America/Sao_Paulo'), '14:00');

  const res24 = planAutomationSteps({ trigger: trig24, nowUtc: now48hBefore, appointmentStartUtc: aptStart });
  assert.equal(res24.steps.length, 1);
  assert.equal(formatLocalDateBr(res24.steps[0].scheduledFor, 'America/Sao_Paulo'), '05/01/2027');
  assert.equal(formatLocalTimeBr(res24.steps[0].scheduledFor, 'America/Sao_Paulo'), '14:00');

  // Consulta passada NUNCA gera lembrete
  const pastApt = zonedLocalToUtc(2027, 1, 3, 10, 0, 'America/Sao_Paulo');
  assert.equal(
    planAutomationSteps({ trigger: trig24, nowUtc: now48hBefore, appointmentStartUtc: pastApt }).steps.length,
    0
  );

  // Ativação tardia: consulta já está a 10h, lembrete de 48h já atrasou 38h -> NÃO dispara retroativamente
  const lateNow = zonedLocalToUtc(2027, 1, 6, 4, 0, 'America/Sao_Paulo');
  assert.equal(
    planAutomationSteps({ trigger: trig48, nowUtc: lateNow, appointmentStartUtc: aptStart }).steps.length,
    0
  );
});

test('Lembrete no dia da consulta agenda às 08:00 local e ajusta janela respeitando dia permitido', () => {
  const trigDay = makeTrigger({
    triggerCode: 'day_reminder',
    scheduleMode: 'fixed_time',
    leadTimeValue: 0,
    leadTimeUnit: 'days',
    preferredSendTime: '08:00',
    windowStart: '07:30',
    windowEnd: '12:00',
    outsideWindowPolicy: 'skip',
  });
  // Consulta segunda 2027-01-04 às 15:00 BRT
  const aptStart = zonedLocalToUtc(2027, 1, 4, 15, 0, 'America/Sao_Paulo');
  const nowMorning = zonedLocalToUtc(2027, 1, 4, 7, 45, 'America/Sao_Paulo');
  const res = planAutomationSteps({ trigger: trigDay, nowUtc: nowMorning, appointmentStartUtc: aptStart });
  assert.equal(res.steps.length, 1);
  assert.equal(formatLocalDateBr(res.steps[0].scheduledFor, 'America/Sao_Paulo'), '04/01/2027');
  assert.equal(formatLocalTimeBr(res.steps[0].scheduledFor, 'America/Sao_Paulo'), '08:00');

  // Fora da janela com policy=skip -> ignora
  const sunday = zonedLocalToUtc(2027, 1, 3, 10, 0, 'America/Sao_Paulo');
  const skipRes = adjustToAllowedWindow(sunday, {
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    windowStart: '08:00',
    windowEnd: '20:00',
    timezone: 'America/Sao_Paulo',
    outsideWindowPolicy: 'skip',
  });
  assert.equal(skipRes.adjusted, null);

  // Fora da janela com policy=next_allowed_window -> move para segunda 08:00 BRT
  const shiftRes = adjustToAllowedWindow(sunday, {
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    windowStart: '08:00',
    windowEnd: '20:00',
    timezone: 'America/Sao_Paulo',
    outsideWindowPolicy: 'next_allowed_window',
  });
  assert.ok(shiftRes.adjusted);
  assert.equal(formatLocalDateBr(shiftRes.adjusted!, 'America/Sao_Paulo'), '04/01/2027');
  assert.equal(formatLocalTimeBr(shiftRes.adjusted!, 'America/Sao_Paulo'), '08:00');
});

test('Aniversário compara DATE sem desvio UTC, trata 29/02 e gera chave única anual', () => {
  assert.deepEqual(parseBirthDateMonthDay('1990-12-30'), { year: 1990, month: 12, day: 30 });
  assert.equal(isPatientBirthdayOnLocalDate('1990-12-30', { year: 2026, month: 12, day: 30 }), true);
  assert.equal(isPatientBirthdayOnLocalDate('1990-12-30', { year: 2026, month: 12, day: 29 }), false);

  // 29/02 em ano não bissexto (2026) -> celebra em 28/02
  assert.equal(isPatientBirthdayOnLocalDate('2000-02-29', { year: 2026, month: 2, day: 28 }), true);
  assert.equal(isPatientBirthdayOnLocalDate('2000-02-29', { year: 2028, month: 2, day: 28 }), false);
  assert.equal(isPatientBirthdayOnLocalDate('2000-02-29', { year: 2028, month: 2, day: 29 }), true);

  const bdayTrigger = makeTrigger({
    triggerCode: 'patient_birthday',
    category: 'birthday',
    eventType: 'patient_birthday',
    scheduleMode: 'fixed_time',
    preferredSendTime: '09:00',
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    windowStart: '08:00',
    windowEnd: '18:00',
    outsideWindowPolicy: 'skip',
  });

  // 2026-12-30 22:00 BRT ainda é 30/12 no Brasil (embora já seja 31/12 UTC), mas fora da janela (18:00)
  const lateNightBrt = zonedLocalToUtc(2026, 12, 30, 22, 0, 'America/Sao_Paulo');
  assert.equal(getLocalDateParts(lateNightBrt, 'America/Sao_Paulo').ymd, '2026-12-30');
  assert.equal(planAutomationSteps({ trigger: bdayTrigger, nowUtc: lateNightBrt }).steps.length, 0);

  // 2026-12-30 09:05 BRT -> agenda 09:00 do dia local com chave anual bday:2026
  const morningBrt = zonedLocalToUtc(2026, 12, 30, 9, 5, 'America/Sao_Paulo');
  const planned = planAutomationSteps({ trigger: bdayTrigger, nowUtc: morningBrt });
  assert.equal(planned.steps.length, 1);
  assert.equal(planned.steps[0].sourceEventRef, 'bday:2026');

  const key1 = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: 'trig-bday',
    appointmentId: null,
    patientId: 'pat-1',
    patientPhone: '5522999999999',
    stepNumber: 1,
    sourceEventRef: planned.steps[0].sourceEventRef,
  });
  const key2 = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: 'trig-bday',
    appointmentId: null,
    patientId: 'pat-1',
    patientPhone: '5522999999999',
    stepNumber: 1,
    sourceEventRef: 'bday:2026',
  });
  const keyNextYear = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: 'trig-bday',
    appointmentId: null,
    patientId: 'pat-1',
    patientPhone: '5522999999999',
    stepNumber: 1,
    sourceEventRef: 'bday:2027',
  });
  assert.equal(key1, key2);
  assert.notEqual(key1, keyNextYear);
});

test('Pós-atendimento multi-etapas respeita janela recente e evita envio retroativo de consultas antigas', () => {
  const followUp = makeTrigger({
    triggerCode: 'post_follow_up',
    category: 'post_care',
    eventType: 'post_care',
    totalSends: 3,
    intervalValue: 7,
    intervalUnit: 'days',
    maxDurationDays: 21,
    scheduleMode: 'fixed_time',
    leadTimeValue: 7,
    leadTimeUnit: 'days',
    preferredSendTime: '10:00',
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    windowStart: '09:00',
    windowEnd: '18:00',
    stepSchedule: [
      { stepNumber: 1, offsetMinutes: 10080 },
      { stepNumber: 2, offsetMinutes: 20160 },
      { stepNumber: 3, offsetMinutes: 30240 },
    ],
  });

  const completedAt = zonedLocalToUtc(2027, 1, 4, 15, 0, 'America/Sao_Paulo');
  const nowSoon = zonedLocalToUtc(2027, 1, 4, 16, 0, 'America/Sao_Paulo');
  const res = planAutomationSteps({
    trigger: followUp,
    nowUtc: nowSoon,
    appointmentEventUtc: completedAt,
  });
  assert.equal(res.steps.length, 3);
  assert.equal(formatLocalDateBr(res.steps[0].scheduledFor, 'America/Sao_Paulo'), '11/01/2027');
  assert.equal(formatLocalDateBr(res.steps[1].scheduledFor, 'America/Sao_Paulo'), '18/01/2027');
  assert.equal(formatLocalDateBr(res.steps[2].scheduledFor, 'America/Sao_Paulo'), '25/01/2027');

  // Chave de idempotência deve permanecer estável mesmo se updated_at mudar (edição de nota, clique duplo, reabertura)
  const completedLater = zonedLocalToUtc(2027, 1, 5, 11, 23, 'America/Sao_Paulo');
  const resLater = planAutomationSteps({
    trigger: followUp,
    nowUtc: completedLater,
    appointmentEventUtc: completedLater,
  });
  assert.equal(res.steps[0].sourceEventRef, 'post_care');
  assert.equal(resLater.steps[0].sourceEventRef, 'post_care');
  const keyFirst = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: followUp.id,
    appointmentId: 'apt-123',
    patientId: 'pat-123',
    patientPhone: '5522999089122',
    stepNumber: 1,
    sourceEventRef: res.steps[0].sourceEventRef,
  });
  const keySecond = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: followUp.id,
    appointmentId: 'apt-123',
    patientId: 'pat-123',
    patientPhone: '5522999089122',
    stepNumber: 1,
    sourceEventRef: resLater.steps[0].sourceEventRef,
  });
  assert.equal(keyFirst, keySecond);

  // Orientações Pós-Atendimento imediato (leadTime = 0) dentro da janela permitida
  const immediatePostCare = makeTrigger({
    triggerCode: 'post_care',
    category: 'post_care',
    eventType: 'appointment_completed',
    totalSends: 1,
    intervalValue: 0,
    intervalUnit: 'hours',
    maxDurationDays: 1,
    scheduleMode: 'relative',
    leadTimeValue: 0,
    leadTimeUnit: 'hours',
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    windowStart: '08:00',
    windowEnd: '20:00',
  });
  const midDay = zonedLocalToUtc(2027, 1, 4, 14, 0, 'America/Sao_Paulo');
  const immRes = planAutomationSteps({
    trigger: immediatePostCare,
    nowUtc: midDay,
    appointmentEventUtc: midDay,
  });
  assert.equal(immRes.steps.length, 1);
  assert.equal(immRes.steps[0].sourceEventRef, 'appointment_completed');
  assert.equal(immRes.steps[0].scheduledFor.getTime(), midDay.getTime());

  // Consulta finalizada há 10 dias -> bloqueada para não disparar em massa ao ativar o scheduler
  const oldCompleted = zonedLocalToUtc(2026, 12, 20, 15, 0, 'America/Sao_Paulo');
  assert.equal(
    planAutomationSteps({
      trigger: followUp,
      nowUtc: nowSoon,
      appointmentEventUtc: oldCompleted,
    }).steps.length,
    0
  );
});

test('Validação de telefone, template, SSRF guard, backoff e redação de segredos funcionam corretamente', () => {
  assert.deepEqual(normalizeBrazilianWhatsAppPhone('(22) 99908-9122'), {
    valid: true,
    digits: '5522999089122',
  });
  assert.equal(normalizeBrazilianWhatsAppPhone('00000000000').valid, false);
  assert.equal(normalizeBrazilianWhatsAppPhone('').valid, false);

  const rendered = renderWhatsAppTemplate(
    'Olá, {{nome_paciente}}! ({{primeiro_nome}}) Consulta em {data_consulta} às {horario_consulta} na {{nome_clinica}}.',
    {
      nome_paciente: 'Maria Silva',
      data_consulta: '06/01/2027',
      horario_consulta: '14:00',
      nome_clinica: 'Clínica Alternativa',
    }
  );
  assert.equal(
    rendered,
    'Olá, Maria Silva! (Maria) Consulta em 06/01/2027 às 14:00 na Clínica Alternativa.'
  );

  // SSRF guard
  assert.equal(validateMegaApiBaseUrl('https://apibusiness1.megaapi.com.br').valid, true);
  assert.equal(validateMegaApiBaseUrl('http://apibusiness1.megaapi.com.br').valid, false);
  assert.equal(validateMegaApiBaseUrl('https://127.0.0.1/rest').valid, false);
  assert.equal(validateMegaApiBaseUrl('https://169.254.169.254/latest').valid, false);
  assert.equal(validateMegaApiBaseUrl('https://10.0.0.1/rest').valid, false);
  assert.equal(validateMegaApiBaseUrl('https://localhost:3000').valid, false);

  const candidates = buildMegaApiSendCandidatesServer(
    'https://apibusiness1.megaapi.com.br',
    '5522999089122',
    'Teste',
    'megabusiness-ABC123'
  );
  assert.equal(candidates[0].endpoint, 'https://apibusiness1.megaapi.com.br/rest/sendMessage/megabusiness-ABC123/text');

  // Backoff & retry classification
  assert.equal(computeRetryBackoffMinutes(1), 5);
  assert.equal(computeRetryBackoffMinutes(2), 15);
  assert.equal(computeRetryBackoffMinutes(3), 45);
  assert.equal(isRetryableProviderStatus(500), true);
  assert.equal(isRetryableProviderStatus(429), true);
  assert.equal(isRetryableProviderStatus(undefined), true);
  assert.equal(isRetryableProviderStatus(401), false);
  assert.equal(isRetryableProviderStatus(400), false);

  // Secret redaction
  const redacted = redactSensitiveText(
    'Falha Bearer secret-tok-999999 com key instkey-123456',
    ['secret-tok-999999', 'instkey-123456']
  );
  assert.doesNotMatch(redacted, /secret-tok-999999/);
  assert.doesNotMatch(redacted, /instkey-123456/);
  assert.match(redacted, /\[REDACTED\]/);
});

test('Migration e Edge Function preservam dados existentes, isolamento multi-tenant e locking seguro', () => {
  const migration = read('supabase/migrations/20261230000000_whatsapp_automation_scheduler_and_hardening.sql');
  const executableSql = migration
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  assert.doesNotMatch(executableSql, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(executableSql, /\bTRUNCATE\b/i);
  assert.doesNotMatch(executableSql, /\bDELETE\s+FROM\b/i);
  assert.doesNotMatch(executableSql, /DISABLE\s+ROW\s+LEVEL\s+SECURITY/i);
  assert.match(executableSql, /FOR UPDATE OF e SKIP LOCKED/i);
  assert.match(executableSql, /REVOKE ALL ON FUNCTION public\.nexclin_claim_whatsapp_executions/i);
  assert.match(executableSql, /GRANT EXECUTE ON FUNCTION public\.nexclin_claim_whatsapp_executions/i);
  assert.match(executableSql, /TO service_role/i);
  assert.doesNotMatch(executableSql, /megaapi_token/i, 'View/RPC não deve expor megaapi_token');

  const edgeFn = read('supabase/functions/whatsapp-automation-scheduler/index.ts');
  assert.match(
    edgeFn,
    /import\s*\{\s*createClient,\s*SupabaseClient\s*\}\s*from\s*['"]https:\/\/esm\.sh\/@supabase\/supabase-js@2\.49\.8['"];/
  );
  assert.doesNotMatch(
    edgeFn,
    /\bfrom\s+['"]\.\.?\//,
    'Edge Function deve ser autocontida (sem imports relativos) para compatibilidade com Dashboard/CLI/bundler isolado'
  );
  const sharedCore = read('supabase/functions/_shared/whatsappAutomationCore.ts').trimEnd();
  const beginMarker = '// BEGIN SHARED CORE: supabase/functions/_shared/whatsappAutomationCore.ts\n';
  const endMarker = '\n// END SHARED CORE: supabase/functions/_shared/whatsappAutomationCore.ts';
  const beginIdx = edgeFn.indexOf(beginMarker);
  const endIdx = edgeFn.indexOf(endMarker);
  assert.ok(beginIdx !== -1 && endIdx > beginIdx, 'Bloco compartilhado demarcado deve existir em index.ts');
  const embeddedCore = edgeFn.slice(beginIdx + beginMarker.length, endIdx);
  assert.equal(
    embeddedCore,
    sharedCore,
    'O núcleo embutido em whatsapp-automation-scheduler/index.ts deve permanecer idêntico a _shared/whatsappAutomationCore.ts'
  );
  assert.match(edgeFn, /timingSafeEqualStrings/);
  assert.match(edgeFn, /WHATSAPP_SCHEDULER_SECRET/);
  assert.match(edgeFn, /WHATSAPP_NOT_CONFIGURED/);
  assert.match(edgeFn, /validateMegaApiBaseUrl/);
  assert.match(edgeFn, /redactSensitiveText/);
  assert.match(edgeFn, /dryRun/);
  assert.match(edgeFn, /nexclin_claim_whatsapp_executions/);
  assert.match(edgeFn, /nexclin_cancel_superseded_appointment_executions/);
  assert.match(edgeFn, /action === 'enqueue_appointment_event'/);
  assert.match(edgeFn, /\.eq\('user_id',\s*userData\.user\.id\)/, 'authorizeUserForOrg deve usar coluna user_id de user_profiles');
  assert.doesNotMatch(edgeFn, /\.eq\('auth_user_id'/);
  assert.match(edgeFn, /providerFlaggedError/);
  assert.match(edgeFn, /processClaimedExecution/);
  assert.match(edgeFn, /eventType === 'appointment_completed' \|\| eventType === 'post_care'/);
  assert.doesNotMatch(edgeFn, /drnewtonmureb|Alternativa/i, 'Código deve ser 100% agnóstico e multi-tenant');

  // storage.ts dispara enqueue_appointment_event após confirmação de conclusão no banco
  const storageSrc = read('src/services/storage.ts');
  assert.match(storageSrc, /newStatus === 'completed'\s*\?\s*'appointment_completed'/);
  assert.match(storageSrc, /if \(lifecycleEventType && updatedRow\?\.id\)/);
  assert.match(storageSrc, /action:\s*'enqueue_appointment_event'/);
  assert.match(storageSrc, /return \{ executions: \[\], source: 'cloud' \}/);

  // megaApiService bloqueia fallback cruzado entre clínicas
  const megaSrc = read('src/services/megaApiService.ts');
  assert.match(megaSrc, /isDifferentOrg/);
  assert.match(megaSrc, /allowStoredFallback/);

  // AutomationExecutionsPanel corrige filtro "Hoje" para America/Sao_Paulo
  const panelSrc = read('src/modules/communication/AutomationExecutionsPanel.tsx');
  assert.match(panelSrc, /timeZone:\s*'America\/Sao_Paulo'/);
  assert.doesNotMatch(panelSrc, /new Date\(\)\.toISOString\(\)\.slice\(0,\s*10\)/);
});

test('Lembretes 24h/48h em modo horário fixo respeitam preferredSendTime no dia anterior', () => {
  const trig24Fixed = makeTrigger({
    triggerCode: 'reminder_24h',
    scheduleMode: 'fixed_time',
    leadTimeValue: 24,
    leadTimeUnit: 'hours',
    preferredSendTime: '09:00',
    windowStart: '08:00',
    windowEnd: '20:00',
  });
  const trig48Fixed = makeTrigger({
    triggerCode: 'confirmation_48h',
    scheduleMode: 'fixed_time',
    leadTimeValue: 48,
    leadTimeUnit: 'hours',
    preferredSendTime: '10:30',
    windowStart: '08:00',
    windowEnd: '20:00',
  });

  // Consulta quarta 06/01/2027 às 16:45 BRT
  const aptStart = zonedLocalToUtc(2027, 1, 6, 16, 45, 'America/Sao_Paulo');
  const nowRef = zonedLocalToUtc(2027, 1, 4, 8, 0, 'America/Sao_Paulo');

  const res24 = planAutomationSteps({ trigger: trig24Fixed, nowUtc: nowRef, appointmentStartUtc: aptStart });
  assert.equal(res24.steps.length, 1);
  assert.equal(formatLocalDateBr(res24.steps[0].scheduledFor, 'America/Sao_Paulo'), '05/01/2027');
  assert.equal(formatLocalTimeBr(res24.steps[0].scheduledFor, 'America/Sao_Paulo'), '09:00');

  const res48 = planAutomationSteps({ trigger: trig48Fixed, nowUtc: nowRef, appointmentStartUtc: aptStart });
  assert.equal(res48.steps.length, 1);
  assert.equal(formatLocalDateBr(res48.steps[0].scheduledFor, 'America/Sao_Paulo'), '04/01/2027');
  assert.equal(formatLocalTimeBr(res48.steps[0].scheduledFor, 'America/Sao_Paulo'), '10:30');
});

test('Emojis UTF-8, acentos, negrito e quebras de linha são preservados de ponta a ponta', () => {
  const rawTemplate =
    'Olá, {{nome_paciente}}! 👋\n\n✅ *Consulta confirmada!*\n🩺 {{servico}} com {{nome_profissional}}\n📅 {{data_consulta}} às ⏰ {{horario_consulta}}\n📍 {{endereco_filial}}\n\nCuidando de você com carinho! 💚✨🎉';

  const rendered = renderWhatsAppTemplate(rawTemplate, {
    nome_paciente: 'João da Conceição',
    servico: 'Avaliação Clínica',
    nome_profissional: 'Dra. Ana Paula',
    data_consulta: '06/01/2027',
    horario_consulta: '14:30',
    endereco_filial: 'Unidade Centro — São Paulo/SP',
  });

  for (const token of ['👋', '✅', '🩺', '📅', '⏰', '📍', '💚', '✨', '🎉', '*Consulta confirmada!*', '\n\n', 'João da Conceição']) {
    assert.ok(rendered.includes(token), `Template renderizado perdeu o trecho: ${token}`);
  }

  const candidates = buildMegaApiSendCandidatesServer(
    'https://apibusiness1.megaapi.com.br',
    '5522999089122',
    rendered,
    'inst-key-test'
  );
  const serialized = JSON.stringify(candidates[0].body);
  const parsed = JSON.parse(serialized) as { messageData?: { text?: string } };
  assert.equal(parsed.messageData?.text, rendered);
});

test('Regressões de eventos, status MegaAPI, categorias de modelo e regras de cancelamento estão corrigidas', () => {
  const edgeFn = read('supabase/functions/whatsapp-automation-scheduler/index.ts');
  assert.match(edgeFn, /eventType === 'appointment_no_show' && aptStatus !== 'no_show'/);
  assert.match(edgeFn, /eventType === 'appointment_cancelled' && aptStatus !== 'cancelled'/);

  const storageSrc = read('src/services/storage.ts');
  assert.match(storageSrc, /next_attempt_at:\s*null/);
  assert.match(storageSrc, /export function renderWhatsAppTemplateLocal/);
  assert.match(storageSrc, /\.eq\('trigger_code',\s*'immediate_confirmation'\)/);
  assert.match(storageSrc, /rendered_message:\s*confirmationText/);
  assert.match(storageSrc, /keepSourceRef/);
  assert.match(storageSrc, /'appointment_no_show'/);
  assert.match(storageSrc, /'appointment_cancelled'/);
  assert.doesNotMatch(
    storageSrc,
    /Confirmamos seu agendamento \(\$\{appointmentObj\.serviceName\}\)/,
    'Confirmação imediata não deve usar texto fixo sem emojis'
  );

  const megaSrc = read('src/services/megaApiService.ts');
  assert.match(megaSrc, /providerFlaggedError/);
  assert.match(megaSrc, /msgData\?\.key\?\.id/);
  assert.match(megaSrc, /respData\?\.key\?\.id/);
  assert.doesNotMatch(megaSrc, /status:\s*'delivered'/);

  const commSrc = read('src/modules/communication/CommunicationModule.tsx');
  assert.match(commSrc, /<option value="immediate_confirmation">/);
  assert.match(commSrc, /<option value="soon_reminder">/);
  assert.match(commSrc, /<option value="follow_up">/);
  assert.match(commSrc, /fetchMessagesFromCloud\(activeTenantOrgId\)/);
  assert.match(commSrc, /falhou ao sincronizar no banco remoto/);

  const formSrc = read('src/modules/communication/AutomationTriggerForm.tsx');
  assert.match(formSrc, /skipCancelledAppointments:\s*false/);
  assert.match(formSrc, /stopOnAppointmentCancel:\s*false/);

  const aptsSrc = read('src/modules/appointments/AppointmentsModule.tsx');
  assert.match(aptsSrc, /renderWhatsAppTemplateLocal/);
  assert.match(aptsSrc, /megaCreds\.isConfigured && megaCreds\.hasInstanceKey/);
});

test('post_care (2h) corrige contradição com stepSchedule offset 0 e permanece independente de post_follow_up (7/14/21d)', () => {
  const completedAt = zonedLocalToUtc(2027, 1, 5, 14, 0, 'America/Sao_Paulo');

  // Cenário real da Clínica Alternativa: interval_value=2h, total_sends=1, lead_time_value=0 e step_schedule legado com offsetMinutes=0
  const postCareContradictory = makeTrigger({
    id: 'trig-post-care-1',
    triggerCode: 'post_care',
    category: 'post_care',
    eventType: 'appointment_completed',
    scheduleMode: 'relative',
    totalSends: 1,
    intervalValue: 2,
    intervalUnit: 'hours',
    maxDurationDays: 1,
    leadTimeValue: 0,
    leadTimeUnit: 'hours',
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    windowStart: '08:00',
    windowEnd: '20:00',
    stepSchedule: [{ stepNumber: 1, offsetMinutes: 0, label: '1º envio imediato' }],
  });

  const plannedPostCare = planAutomationSteps({
    trigger: postCareContradictory,
    nowUtc: completedAt,
    appointmentEventUtc: completedAt,
  });
  assert.equal(plannedPostCare.steps.length, 1);
  assert.equal(plannedPostCare.steps[0].sourceEventRef, 'appointment_completed');
  assert.equal(formatLocalDateBr(plannedPostCare.steps[0].scheduledFor, 'America/Sao_Paulo'), '05/01/2027');
  assert.equal(formatLocalTimeBr(plannedPostCare.steps[0].scheduledFor, 'America/Sao_Paulo'), '16:00');

  // post_follow_up (7, 14 e 21 dias) com stepSchedule vazio e leadTimeValue=0 -> 10080, 20160, 30240 min
  const postFollowUpNoLead = makeTrigger({
    id: 'trig-post-followup-1',
    triggerCode: 'post_follow_up',
    category: 'post_care',
    eventType: 'post_care',
    scheduleMode: 'fixed_time',
    totalSends: 3,
    intervalValue: 7,
    intervalUnit: 'days',
    maxDurationDays: 21,
    leadTimeValue: 0,
    leadTimeUnit: 'days',
    preferredSendTime: '10:00',
    allowedDays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    windowStart: '09:00',
    windowEnd: '18:00',
    stepSchedule: [],
  });

  const plannedFollowUp = planAutomationSteps({
    trigger: postFollowUpNoLead,
    nowUtc: completedAt,
    appointmentEventUtc: completedAt,
  });
  assert.equal(plannedFollowUp.steps.length, 3);
  assert.equal(plannedFollowUp.steps[0].sourceEventRef, 'post_care');
  assert.equal(formatLocalDateBr(plannedFollowUp.steps[0].scheduledFor, 'America/Sao_Paulo'), '12/01/2027');
  assert.equal(formatLocalDateBr(plannedFollowUp.steps[1].scheduledFor, 'America/Sao_Paulo'), '19/01/2027');
  assert.equal(formatLocalDateBr(plannedFollowUp.steps[2].scheduledFor, 'America/Sao_Paulo'), '26/01/2027');
  assert.equal(formatLocalTimeBr(plannedFollowUp.steps[0].scheduledFor, 'America/Sao_Paulo'), '10:00');

  // Chaves de idempotência independentes entre post_care e post_follow_up, e entre atendimentos diferentes do mesmo paciente
  const keyPostCareApt1 = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: postCareContradictory.id,
    appointmentId: 'apt-1',
    patientId: 'pat-1',
    patientPhone: '5522999089122',
    stepNumber: 1,
    sourceEventRef: plannedPostCare.steps[0].sourceEventRef,
  });
  const keyFollowUpApt1Step1 = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: postFollowUpNoLead.id,
    appointmentId: 'apt-1',
    patientId: 'pat-1',
    patientPhone: '5522999089122',
    stepNumber: 1,
    sourceEventRef: plannedFollowUp.steps[0].sourceEventRef,
  });
  const keyPostCareApt2 = buildExecutionIdempotencyKey({
    organizationId: 'org-a',
    triggerId: postCareContradictory.id,
    appointmentId: 'apt-2',
    patientId: 'pat-1',
    patientPhone: '5522999089122',
    stepNumber: 1,
    sourceEventRef: plannedPostCare.steps[0].sourceEventRef,
  });
  assert.notEqual(keyPostCareApt1, keyFollowUpApt1Step1);
  assert.notEqual(keyPostCareApt1, keyPostCareApt2);
});

test('Validação real da conexão MegaAPI, isolamento de despacho por organização e separação do prontuário', () => {
  // Endpoints oficiais de status (espelham src/services/megaApiService.ts)
  const statusCandidates = buildMegaApiStatusCandidatesServer(
    'https://apibusiness1.megaapi.com.br',
    'megabusiness-TESTKEY'
  );
  assert.equal(statusCandidates[0], 'https://apibusiness1.megaapi.com.br/rest/instance/megabusiness-TESTKEY');
  assert.ok(statusCandidates.some((u) => u.includes('/rest/instance/connectionState/megabusiness-TESTKEY')));

  // Classificação de estados reais (nunca assume conectado por campos preenchidos)
  assert.equal(evaluateMegaApiConnectionPayload(200, { instance: { status: 'connected', user: { id: '5522999089122@s.whatsapp.net' } } }).connected, true);
  assert.equal(evaluateMegaApiConnectionPayload(200, { instance: { status: 'disconnected' } }).state, 'disconnected');
  assert.equal(evaluateMegaApiConnectionPayload(200, { instance: { status: 'close' } }).connected, false);
  assert.equal(evaluateMegaApiConnectionPayload(200, { instance: { status: 'qrcode', qrcode: 'data:image/png;base64,abc' } }).state, 'qrcode_required');
  assert.equal(evaluateMegaApiConnectionPayload(200, { error: true, message: 'Instance offline' }).connected, false);
  assert.equal(evaluateMegaApiConnectionPayload(401, { message: 'Unauthorized' }).state, 'auth_failed');

  // Scheduler isola despacho por organização, suspende desconectada e expõe claimErrors
  const edgeFn = read('supabase/functions/whatsapp-automation-scheduler/index.ts');
  assert.match(edgeFn, /checkMegaApiConnectionServer/);
  assert.match(edgeFn, /suspendedOrganizations/);
  assert.match(edgeFn, /claimErrors/);
  assert.match(edgeFn, /p_organization_id:\s*orgId/);
  assert.match(edgeFn, /outcome:\s*'suspended'/);
  assert.match(edgeFn, /\.neq\('id',\s*execId\)/);
  assert.match(edgeFn, /isCriticalLifecycleEvent/);

  // AutomationTriggerForm não grava mais offsetMinutes=0 contraditório para 1 envio relativo com intervalValue > 0
  const formSrc = read('src/modules/communication/AutomationTriggerForm.tsx');
  assert.match(formSrc, /usesSingleRelativeInterval/);
  assert.match(formSrc, /usesPostCareFollowUpInterval/);

  // Assinatura do prontuário NÃO conclui agendamento na agenda nem dispara enqueue_appointment_event
  const medDir = path.join(ROOT, 'src/modules/medical-records');
  if (fs.existsSync(medDir)) {
    const medFiles = fs.readdirSync(medDir).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
    for (const file of medFiles) {
      const src = fs.readFileSync(path.join(medDir, file), 'utf8');
      assert.doesNotMatch(src, /updateAppointmentStatusInCloud|enqueue_appointment_event/);
    }
  }
});


