// Supabase Edge Function: whatsapp-automation-scheduler
// Motor server-side multi-tenant para geração idempotente e processamento automático
// dos envios programados da Central de WhatsApp (48h, 24h, dia da consulta, 2h antes,
// pós-atendimento, acompanhamento periódico, aniversário e resgate de falta).
//
// Segurança & Isolamento:
// - NÃO depende de navegador aberto nem de sessão de usuário.
// - Credenciais MegaAPI são lidas estritamente por organization_id via service_role
//   e NUNCA são expostas em respostas, views ou logs.
// - Execução do ciclo automático (`run_cycle`) exige header `x-nexclin-cron-secret`
//   validado em tempo constante contra WHATSAPP_SCHEDULER_SECRET.
// - Ação `diagnostics` e `cancel_superseded` aceitam cron secret OU JWT autenticado
//   de usuário pertencente à própria organização solicitada.
// - Clínicas sem credenciais MegaAPI configuradas (ex.: ainda não ativadas) são
//   ignoradas silenciosamente, sem interferir nas demais.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';
import {
  CoreAutomationTrigger,
  CoreWeekday,
  buildExecutionIdempotencyKey,
  buildMegaApiSendCandidatesServer,
  computeRetryBackoffMinutes,
  extractMegaApiInstanceKeyFromUrl,
  formatLocalDateBr,
  formatLocalTimeBr,
  getLocalDateParts,
  isPatientBirthdayOnLocalDate,
  isRetryableProviderStatus,
  isUuid,
  normalizeBrazilianWhatsAppPhone,
  planAutomationSteps,
  redactSensitiveText,
  renderWhatsAppTemplate,
  resolveSafeTimezone,
  validateMegaApiBaseUrl,
} from '../_shared/whatsappAutomationCore.ts';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-nexclin-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function mapTriggerRow(row: Record<string, unknown>): CoreAutomationTrigger {
  const smart =
    row.smart_rules && typeof row.smart_rules === 'object'
      ? (row.smart_rules as CoreAutomationTrigger['smartRules'])
      : {};
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    branchId: row.branch_id ? String(row.branch_id) : null,
    triggerCode: row.trigger_code ? String(row.trigger_code) : null,
    name: String(row.name || 'Automação WhatsApp'),
    category: String(row.category || 'custom'),
    eventType: String(row.event_type || 'custom'),
    templateId: row.template_id ? String(row.template_id) : null,
    templateCategory: row.template_category ? String(row.template_category) : null,
    status: String(row.status || 'paused'),
    totalSends: Number(row.total_sends || 1),
    intervalValue: Number(row.interval_value ?? 24),
    intervalUnit: (String(row.interval_unit || 'hours') as CoreAutomationTrigger['intervalUnit']),
    maxDurationDays: Number(row.max_duration_days ?? 7),
    scheduleMode: (String(row.schedule_mode || 'relative') as CoreAutomationTrigger['scheduleMode']),
    leadTimeValue: Number(row.lead_time_value ?? 0),
    leadTimeUnit: (String(row.lead_time_unit || 'hours') as CoreAutomationTrigger['leadTimeUnit']),
    preferredSendTime: String(row.preferred_send_time || '09:00'),
    allowedDays: Array.isArray(row.allowed_days)
      ? (row.allowed_days as CoreWeekday[])
      : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
    windowStart: String(row.window_start || '08:00'),
    windowEnd: String(row.window_end || '20:00'),
    timezone: resolveSafeTimezone(row.timezone ? String(row.timezone) : 'America/Sao_Paulo'),
    outsideWindowPolicy:
      row.outside_window_policy === 'skip' ? 'skip' : 'next_allowed_window',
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
      ...smart,
    },
    stepSchedule: Array.isArray(row.step_schedule)
      ? (row.step_schedule as CoreAutomationTrigger['stepSchedule'])
      : [],
  };
}

interface ClinicCreds {
  clinicId: string;
  tradeName: string;
  phone: string;
  instanceUrl: string;
  instanceKey: string;
  token: string;
  configured: boolean;
}

function parseClinicCreds(row: Record<string, unknown> | null): ClinicCreds | null {
  if (!row) return null;
  const rawUrl = String(row.megaapi_instance_url || '').trim();
  const rawToken = String(row.megaapi_token || '').trim();
  const rawKey = String(row.megaapi_instance_key || '').trim();
  const urlCheck = validateMegaApiBaseUrl(rawUrl);
  const instanceKey = rawKey || (urlCheck.valid ? extractMegaApiInstanceKeyFromUrl(urlCheck.normalizedUrl) : '');
  const configured = Boolean(urlCheck.valid && rawToken && instanceKey);
  return {
    clinicId: String(row.id || ''),
    tradeName: String(row.trade_name || 'Clínica'),
    phone: String(row.whatsapp || row.phone || ''),
    instanceUrl: urlCheck.valid ? urlCheck.normalizedUrl : '',
    instanceKey,
    token: rawToken,
    configured,
  };
}

async function authorizeUserForOrg(
  admin: SupabaseClient,
  supabaseUrl: string,
  anonKey: string,
  authHeader: string | null,
  targetOrgId: string
): Promise<{ ok: boolean; status: number; error?: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Autenticação obrigatória.' };
  }
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user?.id) {
    return { ok: false, status: 401, error: 'Sessão inválida ou expirada.' };
  }
  const { data: profile } = await admin
    .from('user_profiles')
    .select('id, organization_id, is_active')
    .eq('auth_user_id', userData.user.id)
    .eq('organization_id', targetOrgId)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();
  if (!profile?.id) {
    return { ok: false, status: 403, error: 'Usuário sem vínculo ativo nesta clínica.' };
  }
  return { ok: true, status: 200 };
}

function buildBranchAddress(branch: Record<string, unknown> | null): string {
  if (!branch) return '';
  const streetPart = [branch.street, branch.number].filter(Boolean).join(', ');
  const cityPart = [branch.city, branch.state].filter(Boolean).join('/');
  return [streetPart, branch.neighborhood, cityPart].filter(Boolean).join(' - ');
}

interface EnqueueSummary {
  organizationId: string;
  skippedReason?: string;
  enqueued: number;
  duplicatesIgnored: number;
  cancelledSuperseded: number;
  plannedDryRun: number;
  byEventType: Record<string, number>;
}

async function enqueueForOrganization(params: {
  admin: SupabaseClient;
  organizationId: string;
  orgTimezone: string;
  clinic: ClinicCreds;
  nowUtc: Date;
  dryRun: boolean;
  maxOverdueMinutes: number;
  maxEventAgeHours: number;
  upcomingHorizonHours: number;
}): Promise<EnqueueSummary> {
  const { admin, organizationId, orgTimezone, clinic, nowUtc, dryRun } = params;
  const summary: EnqueueSummary = {
    organizationId,
    enqueued: 0,
    duplicatesIgnored: 0,
    cancelledSuperseded: 0,
    plannedDryRun: 0,
    byEventType: {},
  };

  if (!clinic.configured) {
    summary.skippedReason = 'WHATSAPP_NOT_CONFIGURED';
    return summary;
  }

  const { data: triggerRows, error: trigErr } = await admin
    .from('whatsapp_automation_triggers')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('status', 'active');

  if (trigErr || !triggerRows || triggerRows.length === 0) {
    summary.skippedReason = trigErr ? 'TRIGGER_QUERY_ERROR' : 'NO_ACTIVE_TRIGGERS';
    return summary;
  }

  const triggers = (triggerRows as Array<Record<string, unknown>>).map(mapTriggerRow);

  const upcomingTriggers = triggers.filter(
    (t) => t.eventType === 'appointment_upcoming' || t.eventType === 'appointment_soon'
  );
  const birthdayTriggers = triggers.filter((t) => t.eventType === 'patient_birthday');
  const postEventTriggers = triggers.filter(
    (t) =>
      t.eventType === 'appointment_completed' ||
      t.eventType === 'post_care' ||
      t.eventType === 'appointment_cancelled' ||
      t.eventType === 'appointment_no_show'
  );

  // Load templates strictly scoped to this organization
  const { data: tplRows } = await admin
    .from('message_templates')
    .select('id, name, category, content, is_active')
    .eq('organization_id', organizationId);
  const templates = (tplRows || []) as Array<Record<string, unknown>>;

  const hasActiveTemplate = (trig: CoreAutomationTrigger): boolean => {
    const byId = trig.templateId
      ? templates.find((t) => String(t.id) === trig.templateId)
      : undefined;
    const byCat = trig.templateCategory
      ? templates.find((t) => String(t.category) === trig.templateCategory && t.is_active !== false)
      : undefined;
    const matched = byId || byCat;
    return Boolean(matched && matched.is_active !== false && String(matched.content || '').trim());
  };

  const rowsToInsert: Array<Record<string, unknown>> = [];

  // 1. Upcoming appointment reminders (48h, 24h, same day, 2h before)
  if (upcomingTriggers.length > 0) {
    const horizonIso = new Date(
      nowUtc.getTime() + params.upcomingHorizonHours * 60 * 60 * 1000
    ).toISOString();
    const { data: aptRows } = await admin
      .from('appointments')
      .select(
        'id, organization_id, branch_id, patient_id, start_time, end_time, status, updated_at, patients!inner(id, full_name, phone, whatsapp, is_active)'
      )
      .eq('organization_id', organizationId)
      .gt('start_time', nowUtc.toISOString())
      .lte('start_time', horizonIso)
      .in('status', ['scheduled', 'confirmed']);

    for (const rawApt of (aptRows || []) as Array<Record<string, unknown>>) {
      const patient = rawApt.patients as Record<string, unknown> | null;
      if (!patient || patient.is_active === false) continue;

      const phoneCheck = normalizeBrazilianWhatsAppPhone(
        String(patient.whatsapp || patient.phone || '')
      );
      if (!phoneCheck.valid) continue;

      const startUtc = new Date(String(rawApt.start_time));
      if (Number.isNaN(startUtc.getTime())) continue;
      const currentStartRef = `apt:${Math.floor(startUtc.getTime() / 1000)}`;

      if (!dryRun) {
        // Cancel any pending reminders belonging to a previous start_time (rescheduled consultation)
        const { data: cancelledCount } = await admin.rpc(
          'nexclin_cancel_superseded_appointment_executions',
          {
            p_organization_id: organizationId,
            p_appointment_id: String(rawApt.id),
            p_reason: 'Consulta reagendada para novo horário.',
            p_keep_source_ref: currentStartRef,
          }
        );
        summary.cancelledSuperseded += Number(cancelledCount || 0);
      }

      for (const trig of upcomingTriggers) {
        if (!hasActiveTemplate(trig)) continue;
        if (trig.branchId && String(rawApt.branch_id || '') !== trig.branchId) continue;
        if (trig.smartRules.stopOnAppointmentConfirm && rawApt.status === 'confirmed') continue;

        const planned = planAutomationSteps({
          trigger: trig,
          nowUtc,
          orgTimezone,
          appointmentStartUtc: startUtc,
          maxOverdueMinutes: params.maxOverdueMinutes,
          upcomingHorizonHours: params.upcomingHorizonHours,
        });
        for (const step of planned.steps) {
          const idempotencyKey = buildExecutionIdempotencyKey({
            organizationId,
            triggerId: trig.id,
            appointmentId: String(rawApt.id),
            patientId: String(patient.id),
            patientPhone: phoneCheck.digits,
            stepNumber: step.stepNumber,
            sourceEventRef: step.sourceEventRef,
          });
          rowsToInsert.push({
            organization_id: organizationId,
            branch_id: rawApt.branch_id ? String(rawApt.branch_id) : null,
            trigger_id: trig.id,
            patient_id: String(patient.id),
            appointment_id: String(rawApt.id),
            patient_name: String(patient.full_name || 'Paciente'),
            patient_phone: phoneCheck.digits,
            step_number: step.stepNumber,
            scheduled_for: step.scheduledFor.toISOString(),
            status: 'pending',
            attempt_count: 0,
            max_attempts: Math.min(Math.max(Number(trig.smartRules.maxRetries) || 3, 1), 10),
            idempotency_key: idempotencyKey,
            event_type: trig.eventType,
            source_event_ref: step.sourceEventRef,
          });
          summary.byEventType[trig.eventType] = (summary.byEventType[trig.eventType] || 0) + 1;
        }
      }
    }
  }

  // 2. Patient birthdays (pure YYYY-MM-DD local comparison, 1 send per year)
  if (birthdayTriggers.length > 0) {
    const { data: patRows } = await admin
      .from('patients')
      .select('id, origin_branch_id, full_name, birth_date, phone, whatsapp, is_active')
      .eq('organization_id', organizationId)
      .eq('is_active', true)
      .not('birth_date', 'is', null);

    for (const trig of birthdayTriggers) {
      if (!hasActiveTemplate(trig)) continue;
      const tz = resolveSafeTimezone(trig.timezone || orgTimezone);
      const localToday = getLocalDateParts(nowUtc, tz);
      const planned = planAutomationSteps({
        trigger: trig,
        nowUtc,
        orgTimezone: tz,
      });
      if (planned.steps.length === 0) continue;
      const step = planned.steps[0];

      for (const pat of (patRows || []) as Array<Record<string, unknown>>) {
        if (trig.branchId && String(pat.origin_branch_id || '') !== trig.branchId) continue;
        if (!isPatientBirthdayOnLocalDate(String(pat.birth_date || ''), localToday)) continue;

        const phoneCheck = normalizeBrazilianWhatsAppPhone(
          String(pat.whatsapp || pat.phone || '')
        );
        if (!phoneCheck.valid) continue;

        const idempotencyKey = buildExecutionIdempotencyKey({
          organizationId,
          triggerId: trig.id,
          appointmentId: null,
          patientId: String(pat.id),
          patientPhone: phoneCheck.digits,
          stepNumber: step.stepNumber,
          sourceEventRef: step.sourceEventRef,
        });
        rowsToInsert.push({
          organization_id: organizationId,
          branch_id: pat.origin_branch_id ? String(pat.origin_branch_id) : null,
          trigger_id: trig.id,
          patient_id: String(pat.id),
          appointment_id: null,
          patient_name: String(pat.full_name || 'Paciente'),
          patient_phone: phoneCheck.digits,
          step_number: step.stepNumber,
          scheduled_for: step.scheduledFor.toISOString(),
          status: 'pending',
          attempt_count: 0,
          max_attempts: Math.min(Math.max(Number(trig.smartRules.maxRetries) || 3, 1), 10),
          idempotency_key: idempotencyKey,
          event_type: trig.eventType,
          source_event_ref: step.sourceEventRef,
        });
        summary.byEventType[trig.eventType] = (summary.byEventType[trig.eventType] || 0) + 1;
      }
    }
  }

  // 3. Post-event triggers (completed, post_care, cancelled, no_show) within safe recent window
  if (postEventTriggers.length > 0) {
    const lookbackIso = new Date(
      nowUtc.getTime() - params.maxEventAgeHours * 60 * 60 * 1000
    ).toISOString();
    const { data: recentApts } = await admin
      .from('appointments')
      .select(
        'id, organization_id, branch_id, patient_id, start_time, end_time, status, updated_at, patients!inner(id, full_name, phone, whatsapp, is_active)'
      )
      .eq('organization_id', organizationId)
      .in('status', ['completed', 'cancelled', 'no_show'])
      .gte('updated_at', lookbackIso);

    for (const rawApt of (recentApts || []) as Array<Record<string, unknown>>) {
      const patient = rawApt.patients as Record<string, unknown> | null;
      if (!patient || patient.is_active === false) continue;

      const phoneCheck = normalizeBrazilianWhatsAppPhone(
        String(patient.whatsapp || patient.phone || '')
      );
      if (!phoneCheck.valid) continue;

      const aptStatus = String(rawApt.status || '');
      const eventDate = new Date(String(rawApt.updated_at || rawApt.end_time || rawApt.start_time));
      if (Number.isNaN(eventDate.getTime())) continue;

      for (const trig of postEventTriggers) {
        if (!hasActiveTemplate(trig)) continue;
        if (trig.branchId && String(rawApt.branch_id || '') !== trig.branchId) continue;

        const matchesStatus =
          (trig.eventType === 'appointment_completed' && aptStatus === 'completed') ||
          (trig.eventType === 'post_care' && aptStatus === 'completed') ||
          (trig.eventType === 'appointment_cancelled' &&
            aptStatus === 'cancelled' &&
            trig.smartRules.skipCancelledAppointments === false) ||
          (trig.eventType === 'appointment_no_show' && aptStatus === 'no_show');
        if (!matchesStatus) continue;

        const planned = planAutomationSteps({
          trigger: trig,
          nowUtc,
          orgTimezone,
          appointmentEventUtc: eventDate,
          maxOverdueMinutes: params.maxOverdueMinutes,
          maxEventAgeHours: params.maxEventAgeHours,
        });
        for (const step of planned.steps) {
          const idempotencyKey = buildExecutionIdempotencyKey({
            organizationId,
            triggerId: trig.id,
            appointmentId: String(rawApt.id),
            patientId: String(patient.id),
            patientPhone: phoneCheck.digits,
            stepNumber: step.stepNumber,
            sourceEventRef: step.sourceEventRef,
          });
          rowsToInsert.push({
            organization_id: organizationId,
            branch_id: rawApt.branch_id ? String(rawApt.branch_id) : null,
            trigger_id: trig.id,
            patient_id: String(patient.id),
            appointment_id: String(rawApt.id),
            patient_name: String(patient.full_name || 'Paciente'),
            patient_phone: phoneCheck.digits,
            step_number: step.stepNumber,
            scheduled_for: step.scheduledFor.toISOString(),
            status: 'pending',
            attempt_count: 0,
            max_attempts: Math.min(Math.max(Number(trig.smartRules.maxRetries) || 3, 1), 10),
            idempotency_key: idempotencyKey,
            event_type: trig.eventType,
            source_event_ref: step.sourceEventRef,
          });
          summary.byEventType[trig.eventType] = (summary.byEventType[trig.eventType] || 0) + 1;
        }
      }
    }
  }

  if (dryRun) {
    summary.plannedDryRun = rowsToInsert.length;
    return summary;
  }

  if (rowsToInsert.length > 0) {
    const { data: insertedRows, error: insertErr } = await admin
      .from('whatsapp_automation_executions')
      .upsert(rowsToInsert, { onConflict: 'idempotency_key', ignoreDuplicates: true })
      .select('id');

    if (insertErr) {
      summary.skippedReason = 'ENQUEUE_ERROR';
    } else {
      const insertedCount = insertedRows?.length || 0;
      summary.enqueued = insertedCount;
      summary.duplicatesIgnored = Math.max(0, rowsToInsert.length - insertedCount);
    }
  }

  return summary;
}

interface DispatchSummary {
  claimed: number;
  sent: number;
  failed: number;
  retried: number;
  skipped: number;
  cancelled: number;
  deferred: number;
}

async function sendViaMegaApiServer(params: {
  clinic: ClinicCreds;
  cleanPhone: string;
  message: string;
}): Promise<{
  ok: boolean;
  externalMessageId?: string;
  statusCode?: number;
  errorCode?: string;
  error?: string;
}> {
  const { clinic, cleanPhone, message } = params;
  const candidates = buildMegaApiSendCandidatesServer(
    clinic.instanceUrl,
    cleanPhone,
    message,
    clinic.instanceKey
  );
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${clinic.token}`,
    instancekey: clinic.instanceKey,
    key: clinic.instanceKey,
  };

  let lastStatus: number | undefined;
  let lastError = 'Nenhum endpoint da MegaAPI respondeu.';

  for (const { endpoint, body } of candidates) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      lastStatus = response.status;

      if (response.status === 404) {
        lastError = `Endpoint MegaAPI não encontrado (HTTP 404).`;
        continue;
      }

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const providerMsg = String(data.message || data.error || `HTTP ${response.status}`);
        return {
          ok: false,
          statusCode: response.status,
          errorCode: response.status === 401 || response.status === 403 ? 'AUTH_FAILED' : `HTTP_${response.status}`,
          error: redactSensitiveText(providerMsg, [clinic.token, clinic.instanceKey]),
        };
      }

      const extId =
        (data.id as string | undefined) ||
        (data.messageId as string | undefined) ||
        ((data.key as { id?: string } | undefined)?.id) ||
        undefined;

      return {
        ok: true,
        statusCode: response.status,
        externalMessageId: extId,
      };
    } catch (err) {
      lastError = redactSensitiveText(
        err instanceof Error ? err.message : String(err),
        [clinic.token, clinic.instanceKey]
      );
      return {
        ok: false,
        statusCode: undefined,
        errorCode: 'NETWORK_ERROR',
        error: lastError,
      };
    }
  }

  return {
    ok: false,
    statusCode: lastStatus || 404,
    errorCode: 'ENDPOINT_NOT_FOUND',
    error: redactSensitiveText(lastError, [clinic.token, clinic.instanceKey]),
  };
}

async function dispatchClaimedQueue(params: {
  admin: SupabaseClient;
  workerId: string;
  batchLimit: number;
  organizationId?: string | null;
  clinicCache: Map<string, ClinicCreds>;
  nowUtc: Date;
}): Promise<DispatchSummary> {
  const { admin, workerId, batchLimit, organizationId, clinicCache, nowUtc } = params;
  const summary: DispatchSummary = {
    claimed: 0,
    sent: 0,
    failed: 0,
    retried: 0,
    skipped: 0,
    cancelled: 0,
    deferred: 0,
  };

  const { data: claimedRows, error: claimErr } = await admin.rpc(
    'nexclin_claim_whatsapp_executions',
    {
      p_worker_id: workerId,
      p_limit: batchLimit,
      p_organization_id: organizationId || null,
      p_stale_lock_minutes: 10,
    }
  );

  if (claimErr || !Array.isArray(claimedRows) || claimedRows.length === 0) {
    return summary;
  }

  summary.claimed = claimedRows.length;

  const finalizeRow = async (
    executionId: string,
    patch: Record<string, unknown>
  ): Promise<void> => {
    await admin
      .from('whatsapp_automation_executions')
      .update({
        ...patch,
        locked_at: null,
        locked_by: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', executionId);
  };

  for (const row of claimedRows as Array<Record<string, unknown>>) {
    const execId = String(row.execution_id);
    const orgId = String(row.organization_id);
    const triggerTz = resolveSafeTimezone(
      row.trigger_timezone ? String(row.trigger_timezone) : 'America/Sao_Paulo'
    );
    const smartRules =
      row.trigger_smart_rules && typeof row.trigger_smart_rules === 'object'
        ? (row.trigger_smart_rules as Record<string, unknown>)
        : {};
    const attemptCount = Number(row.attempt_count || 1);
    const maxAttempts = Number(row.max_attempts || 3);

    // Strictly load credentials ONLY for this execution's organization_id
    let clinic = clinicCache.get(orgId);
    if (!clinic) {
      const { data: clinicRow } = await admin
        .from('clinics')
        .select('id, trade_name, phone, whatsapp, megaapi_instance_url, megaapi_instance_key, megaapi_token')
        .eq('organization_id', orgId)
        .limit(1)
        .maybeSingle();
      const parsed = parseClinicCreds((clinicRow as Record<string, unknown> | null) || null);
      if (parsed) {
        clinicCache.set(orgId, parsed);
        clinic = parsed;
      }
    }

    if (!clinic || !clinic.configured) {
      await finalizeRow(execId, {
        status: 'skipped',
        provider_error_code: 'WHATSAPP_NOT_CONFIGURED',
        error_message: 'Credenciais MegaAPI não configuradas para esta clínica.',
      });
      summary.skipped += 1;
      continue;
    }

    // Re-verify patient is still active and belongs to the exact same tenant
    const patientId = row.patient_id ? String(row.patient_id) : null;
    if (patientId) {
      const { data: patRow } = await admin
        .from('patients')
        .select('id, full_name, phone, whatsapp, is_active')
        .eq('id', patientId)
        .eq('organization_id', orgId)
        .maybeSingle();
      if (!patRow || patRow.is_active === false) {
        await finalizeRow(execId, {
          status: 'cancelled',
          provider_error_code: 'PATIENT_INACTIVE_OR_MISSING',
          error_message: 'Paciente inativo ou removido antes do disparo.',
        });
        summary.cancelled += 1;
        continue;
      }
    }

    // Re-verify appointment status & branch context if linked
    const appointmentId = row.appointment_id ? String(row.appointment_id) : null;
    let appointmentData: Record<string, unknown> | null = null;
    let professionalName = '';
    let serviceName = '';

    if (appointmentId) {
      const { data: aptRow } = await admin
        .from('appointments')
        .select(
          'id, start_time, end_time, status, branch_id, service_name_snapshot, professionals(full_name)'
        )
        .eq('id', appointmentId)
        .eq('organization_id', orgId)
        .maybeSingle();
      if (!aptRow) {
        await finalizeRow(execId, {
          status: 'cancelled',
          provider_error_code: 'APPOINTMENT_NOT_FOUND',
          error_message: 'Agendamento não encontrado antes do disparo.',
        });
        summary.cancelled += 1;
        continue;
      }
      appointmentData = aptRow as Record<string, unknown>;
      const profObj = appointmentData.professionals as { full_name?: string } | null;
      professionalName = String(profObj?.full_name || '');
      serviceName = String(appointmentData.service_name_snapshot || 'Consulta');

      const aptStatus = String(appointmentData.status || '');
      const eventType = String(row.event_type || row.trigger_event_type || '');

      if (
        (smartRules.stopOnAppointmentCancel !== false &&
          aptStatus === 'cancelled' &&
          eventType !== 'appointment_cancelled') ||
        (eventType === 'appointment_upcoming' && !['scheduled', 'confirmed'].includes(aptStatus)) ||
        (eventType === 'appointment_soon' && !['scheduled', 'confirmed'].includes(aptStatus))
      ) {
        await finalizeRow(execId, {
          status: 'cancelled',
          provider_error_code: 'APPOINTMENT_STATUS_CHANGED',
          error_message: `Envio cancelado porque o status atual da consulta é "${aptStatus}".`,
        });
        summary.cancelled += 1;
        continue;
      }

      if (smartRules.stopOnAppointmentConfirm === true && aptStatus === 'confirmed') {
        await finalizeRow(execId, {
          status: 'skipped',
          provider_error_code: 'ALREADY_CONFIRMED',
          error_message: 'Consulta já confirmada pelo paciente.',
        });
        summary.skipped += 1;
        continue;
      }

      // Skip reminders if appointment already started
      if (eventType === 'appointment_upcoming' || eventType === 'appointment_soon') {
        const startDt = new Date(String(appointmentData.start_time));
        if (!Number.isNaN(startDt.getTime()) && startDt.getTime() <= nowUtc.getTime()) {
          await finalizeRow(execId, {
            status: 'skipped',
            provider_error_code: 'APPOINTMENT_ALREADY_STARTED',
            error_message: 'Horário da consulta já passou.',
          });
          summary.skipped += 1;
          continue;
        }
      }
    }

    // Per-patient anti-spam throttling (minimum interval & daily cap)
    const phoneCheck = normalizeBrazilianWhatsAppPhone(String(row.patient_phone || ''));
    if (!phoneCheck.valid) {
      await finalizeRow(execId, {
        status: 'failed',
        provider_error_code: 'INVALID_PHONE',
        error_message: phoneCheck.reason || 'Número de WhatsApp inválido.',
      });
      summary.failed += 1;
      continue;
    }

    const dailyLimit = Number(smartRules.dailyLimitPerPatient ?? 0);
    const minIntervalMins = Number(smartRules.minIntervalMinutesPerPatient ?? 0);
    if (patientId && (dailyLimit > 0 || minIntervalMins > 0)) {
      const lookback24h = new Date(nowUtc.getTime() - 24 * 60 * 60 * 1000).toISOString();
      const { data: recentSent } = await admin
        .from('whatsapp_automation_executions')
        .select('executed_at')
        .eq('organization_id', orgId)
        .eq('patient_id', patientId)
        .in('status', ['sent', 'delivered'])
        .gte('executed_at', lookback24h)
        .order('executed_at', { ascending: false })
        .limit(10);

      const sentList = (recentSent || []) as Array<{ executed_at?: string }>;
      if (dailyLimit > 0 && sentList.length >= dailyLimit) {
        await finalizeRow(execId, {
          status: 'skipped',
          provider_error_code: 'DAILY_PATIENT_LIMIT',
          error_message: `Limite diário de ${dailyLimit} envio(s) automáticos atingido para este paciente.`,
        });
        summary.skipped += 1;
        continue;
      }
      if (minIntervalMins > 0 && sentList[0]?.executed_at) {
        const lastMs = Date.parse(sentList[0].executed_at);
        const minWaitMs = minIntervalMins * 60 * 1000;
        if (!Number.isNaN(lastMs) && nowUtc.getTime() - lastMs < minWaitMs) {
          const deferUntil = new Date(lastMs + minWaitMs).toISOString();
          await finalizeRow(execId, {
            status: 'pending',
            attempt_count: Math.max(0, attemptCount - 1),
            next_attempt_at: deferUntil,
            provider_error_code: 'THROTTLED_DEFERRED',
            error_message: 'Adiado para respeitar intervalo mínimo entre mensagens ao paciente.',
          });
          summary.deferred += 1;
          continue;
        }
      }
    }

    // Load template strictly from this organization
    let templateContent = row.rendered_message ? String(row.rendered_message) : '';
    if (!templateContent) {
      const tplId = row.trigger_template_id ? String(row.trigger_template_id) : '';
      const tplCat = row.trigger_template_category ? String(row.trigger_template_category) : '';
      let tplRow: Record<string, unknown> | null = null;
      if (tplId) {
        const { data } = await admin
          .from('message_templates')
          .select('content, is_active')
          .eq('organization_id', orgId)
          .eq('id', tplId)
          .maybeSingle();
        tplRow = data as Record<string, unknown> | null;
      }
      if ((!tplRow || tplRow.is_active === false) && tplCat) {
        const { data } = await admin
          .from('message_templates')
          .select('content, is_active')
          .eq('organization_id', orgId)
          .eq('category', tplCat)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle();
        tplRow = data as Record<string, unknown> | null;
      }
      if (!tplRow || tplRow.is_active === false || !String(tplRow.content || '').trim()) {
        await finalizeRow(execId, {
          status: 'skipped',
          provider_error_code: 'TEMPLATE_INACTIVE_OR_MISSING',
          error_message: 'Modelo de mensagem inativo ou ausente para este gatilho.',
        });
        summary.skipped += 1;
        continue;
      }
      templateContent = String(tplRow.content);
    }

    // Load branch strictly from this organization
    let branchRow: Record<string, unknown> | null = null;
    const branchId = (appointmentData?.branch_id || row.branch_id)
      ? String(appointmentData?.branch_id || row.branch_id)
      : null;
    if (branchId) {
      const { data } = await admin
        .from('branches')
        .select('name, street, number, neighborhood, city, state, phone')
        .eq('id', branchId)
        .eq('organization_id', orgId)
        .maybeSingle();
      branchRow = data as Record<string, unknown> | null;
    }

    const startDt = appointmentData?.start_time
      ? new Date(String(appointmentData.start_time))
      : null;
    const renderedMessage = row.rendered_message
      ? String(row.rendered_message)
      : renderWhatsAppTemplate(templateContent, {
          nome_paciente: String(row.patient_name || 'Paciente'),
          nome_clinica: clinic.tradeName,
          nome_profissional: professionalName || 'Equipe Clínica',
          data_consulta: startDt && !Number.isNaN(startDt.getTime()) ? formatLocalDateBr(startDt, triggerTz) : '',
          horario_consulta: startDt && !Number.isNaN(startDt.getTime()) ? formatLocalTimeBr(startDt, triggerTz) : '',
          nome_filial: branchRow ? String(branchRow.name || '') : '',
          endereco_filial: buildBranchAddress(branchRow),
          telefone_clinica: String(branchRow?.phone || clinic.phone || ''),
          servico: serviceName,
        });

    // Dispatch through the clinic's OWN MegaAPI credentials
    const sendRes = await sendViaMegaApiServer({
      clinic,
      cleanPhone: phoneCheck.digits,
      message: renderedMessage,
    });

    if (sendRes.ok) {
      const executedAtIso = new Date().toISOString();
      await finalizeRow(execId, {
        status: 'sent',
        executed_at: executedAtIso,
        rendered_message: renderedMessage,
        external_message_id: sendRes.externalMessageId || null,
        provider_status_code: sendRes.statusCode || 200,
        provider_error_code: null,
        error_message: null,
        next_attempt_at: null,
      });

      // Record outbound audit history in public.messages (strictly tenant-scoped)
      await admin.from('messages').insert({
        organization_id: orgId,
        branch_id: branchId,
        patient_id: patientId,
        appointment_id: appointmentId,
        channel: 'whatsapp',
        recipient_phone: phoneCheck.digits,
        direction: 'outbound',
        content: renderedMessage,
        status: 'sent',
        sent_at: executedAtIso,
      });

      summary.sent += 1;
    } else {
      const retryAllowed =
        smartRules.retryOnFailure !== false &&
        isRetryableProviderStatus(sendRes.statusCode) &&
        attemptCount < maxAttempts;

      if (retryAllowed) {
        const backoffMins = computeRetryBackoffMinutes(attemptCount);
        const nextAttempt = new Date(Date.now() + backoffMins * 60 * 1000).toISOString();
        await finalizeRow(execId, {
          status: 'pending',
          rendered_message: renderedMessage,
          next_attempt_at: nextAttempt,
          provider_status_code: sendRes.statusCode || null,
          provider_error_code: sendRes.errorCode || 'PROVIDER_ERROR',
          error_message: sendRes.error || 'Falha temporária ao enviar mensagem.',
        });
        summary.retried += 1;
      } else {
        await finalizeRow(execId, {
          status: 'failed',
          rendered_message: renderedMessage,
          next_attempt_at: null,
          provider_status_code: sendRes.statusCode || null,
          provider_error_code: sendRes.errorCode || 'PROVIDER_ERROR',
          error_message: sendRes.error || 'Falha definitiva ao enviar mensagem.',
        });
        summary.failed += 1;
      }
    }
  }

  return summary;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const cronSecret = (Deno.env.get('WHATSAPP_SCHEDULER_SECRET') || '').trim();

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Configuração do servidor incompleta.' }, 500);
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || 'run_cycle').trim();
  const providedCronSecret = (req.headers.get('x-nexclin-cron-secret') || '').trim();
  const hasValidCronSecret = Boolean(
    cronSecret && providedCronSecret && timingSafeEqualStrings(providedCronSecret, cronSecret)
  );

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === 'diagnostics') {
    const orgId = isUuid(body.organizationId) ? body.organizationId.trim() : null;
    if (!hasValidCronSecret) {
      if (!orgId) {
        return jsonResponse({ error: 'organizationId obrigatório.' }, 400);
      }
      const auth = await authorizeUserForOrg(
        admin,
        supabaseUrl,
        anonKey,
        req.headers.get('authorization'),
        orgId
      );
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);
    }

    const { data: rows, error } = await admin.rpc('nexclin_whatsapp_queue_diagnostics', {
      p_organization_id: orgId,
    });
    if (error) {
      return jsonResponse({ error: 'Falha ao consultar diagnóstico da fila.' }, 500);
    }

    let configured = false;
    if (orgId) {
      const { data: cRow } = await admin
        .from('clinics')
        .select('id, trade_name, phone, whatsapp, megaapi_instance_url, megaapi_instance_key, megaapi_token')
        .eq('organization_id', orgId)
        .limit(1)
        .maybeSingle();
      configured = Boolean(parseClinicCreds((cRow as Record<string, unknown> | null) || null)?.configured);
    }

    return jsonResponse({
      success: true,
      organizationId: orgId,
      whatsappConfigured: orgId ? configured : undefined,
      diagnostics: rows || [],
    });
  }

  if (action === 'cancel_superseded') {
    const orgId = isUuid(body.organizationId) ? body.organizationId.trim() : '';
    const aptId = isUuid(body.appointmentId) ? body.appointmentId.trim() : '';
    if (!orgId || !aptId) {
      return jsonResponse({ error: 'organizationId e appointmentId válidos são obrigatórios.' }, 400);
    }
    if (!hasValidCronSecret) {
      const auth = await authorizeUserForOrg(
        admin,
        supabaseUrl,
        anonKey,
        req.headers.get('authorization'),
        orgId
      );
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);
    }
    const { data: cancelled, error } = await admin.rpc(
      'nexclin_cancel_superseded_appointment_executions',
      {
        p_organization_id: orgId,
        p_appointment_id: aptId,
        p_reason: String(body.reason || 'Agendamento alterado ou cancelado.'),
        p_keep_source_ref: body.keepSourceRef ? String(body.keepSourceRef) : null,
      }
    );
    if (error) {
      return jsonResponse({ error: 'Falha ao cancelar pendências substituídas.' }, 500);
    }
    return jsonResponse({ success: true, cancelled: Number(cancelled || 0) });
  }

  if (action !== 'run_cycle') {
    return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
  }

  // Automatic dispatch cycle MUST be authenticated by server-to-server cron secret
  if (!hasValidCronSecret) {
    return jsonResponse({ error: 'Acesso não autorizado ao agendador.' }, 401);
  }

  const targetOrgId = isUuid(body.organizationId) ? body.organizationId.trim() : null;
  const dryRun = body.dryRun === true;
  const batchLimit = Math.min(Math.max(Number(body.batchLimit) || 50, 1), 100);
  const maxOverdueMinutes = Math.min(Math.max(Number(body.maxOverdueMinutes) || 360, 15), 1440);
  const maxEventAgeHours = Math.min(Math.max(Number(body.maxEventAgeHours) || 72, 1), 168);
  const upcomingHorizonHours = Math.min(Math.max(Number(body.upcomingHorizonHours) || 96, 24), 168);
  const nowUtc = new Date();
  const workerId = `edge-${crypto.randomUUID().slice(0, 8)}`;

  let orgQuery = admin
    .from('organizations')
    .select('id, timezone, status')
    .in('status', ['trial', 'active', 'grace_period', 'overdue']);
  if (targetOrgId) {
    orgQuery = orgQuery.eq('id', targetOrgId);
  }

  const { data: orgRows, error: orgErr } = await orgQuery;
  if (orgErr) {
    return jsonResponse({ error: 'Erro ao listar organizações elegíveis.' }, 500);
  }

  const clinicCache = new Map<string, ClinicCreds>();
  const enqueueResults: EnqueueSummary[] = [];

  for (const org of (orgRows || []) as Array<Record<string, unknown>>) {
    const orgId = String(org.id);
    const orgTz = resolveSafeTimezone(org.timezone ? String(org.timezone) : 'America/Sao_Paulo');

    const { data: clinicRow } = await admin
      .from('clinics')
      .select('id, trade_name, phone, whatsapp, megaapi_instance_url, megaapi_instance_key, megaapi_token')
      .eq('organization_id', orgId)
      .limit(1)
      .maybeSingle();

    const parsedClinic = parseClinicCreds((clinicRow as Record<string, unknown> | null) || null);
    if (!parsedClinic) {
      enqueueResults.push({
        organizationId: orgId,
        skippedReason: 'CLINIC_NOT_FOUND',
        enqueued: 0,
        duplicatesIgnored: 0,
        cancelledSuperseded: 0,
        plannedDryRun: 0,
        byEventType: {},
      });
      continue;
    }

    clinicCache.set(orgId, parsedClinic);
    const res = await enqueueForOrganization({
      admin,
      organizationId: orgId,
      orgTimezone: orgTz,
      clinic: parsedClinic,
      nowUtc,
      dryRun,
      maxOverdueMinutes,
      maxEventAgeHours,
      upcomingHorizonHours,
    });
    enqueueResults.push(res);
  }

  const dispatch = dryRun
    ? {
        claimed: 0,
        sent: 0,
        failed: 0,
        retried: 0,
        skipped: 0,
        cancelled: 0,
        deferred: 0,
      }
    : await dispatchClaimedQueue({
        admin,
        workerId,
        batchLimit,
        organizationId: targetOrgId,
        clinicCache,
        nowUtc,
      });

  return jsonResponse({
    success: true,
    dryRun,
    workerId,
    executedAt: nowUtc.toISOString(),
    organizationsChecked: enqueueResults.length,
    enqueue: enqueueResults,
    dispatch,
  });
});
