// Supabase Edge Function: google-calendar-sync
// Motor multi-tenant de sincronização entre NexClin (ERP / Portal / n8n) e Google Agenda.
//
// Suporta dois modos de autenticação estritamente separados:
// 1. Sessão JWT autenticada (usuários da clínica / admins no NexClin):
//    - get_integration_status
//    - sync_organization_calendars
//    - test_professional_calendar
//    - reassociate_professional_calendar
//    - sync_appointment_event
//    - cancel_appointment_event
//    - link_existing_newton_mureb_calendar
//    - get_consolidated_availability
// 2. Broker Server-to-Server n8n (header x-nexclin-n8n-secret validado em tempo constante):
//    - n8n_resolve_context (retorna access_token de curta duração, calendarId, regras e slots consolidados)
//    - n8n_reserve_appointment (reserva atômica no Supabase ANTES do evento no Google)
//    - n8n_confirm_google_event (persiste google_event_id e confirma sync)
//    - n8n_release_reservation (compensação em caso de falha na criação no Google)
//    - n8n_cancel_appointment
// 3. Consulta pública de slots disponíveis (sem tokens e sem PII):
//    - public_availability

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

const NEWTON_MUREB_ADMIN_EMAIL = 'admin@drnewtonmureb.com.br';
const PROTECTED_AGENDA_CLINICA_NAME = 'AGENDA CLÍNICA';
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-nexclin-n8n-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isUuid(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())
  );
}

function normalizeText(value: string | null | undefined): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function isProtectedAgendaClinicaName(summary: string | null | undefined): boolean {
  return normalizeText(summary) === 'AGENDA CLINICA';
}

function buildProfessionalCalendarName(
  fullName: string,
  options?: { centralEmail?: string | null; existingName?: string | null; isProtected?: boolean }
): string {
  const email = String(options?.centralEmail || '').trim().toLowerCase();
  if (
    options?.isProtected ||
    isProtectedAgendaClinicaName(options?.existingName) ||
    (email === NEWTON_MUREB_ADMIN_EMAIL && normalizeText(fullName).includes('NEWTON MUREB'))
  ) {
    return options?.existingName?.trim() || PROTECTED_AGENDA_CLINICA_NAME;
  }
  const cleanName = String(fullName || '').replace(/\s+/g, ' ').trim().toUpperCase();
  return `AGENDA - ${cleanName || 'PROFISSIONAL'}`;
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

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function deriveAesKey(masterSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(masterSecret.trim())
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptAesGcm(
  plaintext: string,
  masterSecret: string
): Promise<{ ciphertext: string; iv: string }> {
  const key = await deriveAesKey(masterSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
    iv: bytesToBase64(iv),
  };
}

async function decryptAesGcm(
  ciphertext: string,
  iv: string,
  masterSecret: string
): Promise<string> {
  const key = await deriveAesKey(masterSecret);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(base64ToBytes(iv)) },
    key,
    new Uint8Array(base64ToBytes(ciphertext))
  );
  return new TextDecoder().decode(plain);
}

// ============================================================================
// CONSOLIDAÇÃO DE DISPONIBILIDADE + PAYLOAD PRIVADO DE EVENTO
// ============================================================================

function getDatePartsInTimeZone(epochMs: number, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date(epochMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return {
    year: map.year || 1970,
    month: map.month || 1,
    day: map.day || 1,
    hour: map.hour === 24 ? 0 : map.hour || 0,
    minute: map.minute || 0,
    second: map.second || 0,
  };
}

function getTimeZoneOffsetMinutes(epochMs: number, timeZone: string): number {
  const p = getDatePartsInTimeZone(epochMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - epochMs) / 60000);
}

function zonedDateTimeToUtcMs(dateYmd: string, timeHm: string, timeZone = DEFAULT_TIMEZONE): number {
  const [y, m, d] = dateYmd.split('-').map(Number);
  const [hh, mm] = timeHm.split(':').map(Number);
  const wallUtc = Date.UTC(y || 1970, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  const offsetMin = getTimeZoneOffsetMinutes(wallUtc, timeZone);
  let utcMs = wallUtc - offsetMin * 60000;
  const adjustedOffsetMin = getTimeZoneOffsetMinutes(utcMs, timeZone);
  if (adjustedOffsetMin !== offsetMin) {
    utcMs = wallUtc - adjustedOffsetMin * 60000;
  }
  return utcMs;
}

function formatIsoWithOffset(dateYmd: string, timeHm: string, timeZone = DEFAULT_TIMEZONE): string {
  const utcMs = zonedDateTimeToUtcMs(dateYmd, timeHm, timeZone);
  const offsetMin = getTimeZoneOffsetMinutes(utcMs, timeZone);
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const offH = String(Math.floor(absMin / 60)).padStart(2, '0');
  const offM = String(absMin % 60).padStart(2, '0');
  const [hh, mm] = timeHm.split(':');
  return `${dateYmd}T${String(hh || '00').padStart(2, '0')}:${String(mm || '00').padStart(2, '0')}:00${sign}${offH}:${offM}`;
}

function hmToMinutes(hm: string): number {
  const [hh, mm] = hm.split(':').map(Number);
  return (hh || 0) * 60 + (mm || 0);
}

function minutesToHm(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

interface GoogleEventRow {
  id?: string;
  status?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

function parseGoogleEventMs(event: GoogleEventRow, timeZone: string): { startMs: number; endMs: number } | null {
  if (!event || event.status === 'cancelled' || event.transparency === 'transparent') return null;
  if (event.start?.dateTime && event.end?.dateTime) {
    const startMs = Date.parse(event.start.dateTime);
    const endMs = Date.parse(event.end.dateTime);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      return { startMs, endMs };
    }
  }
  if (event.start?.date && event.end?.date) {
    const startMs = zonedDateTimeToUtcMs(event.start.date, '00:00', timeZone);
    const endMs = zonedDateTimeToUtcMs(event.end.date, '00:00', timeZone);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      return { startMs, endMs };
    }
  }
  return null;
}

function computeSlots(params: {
  dateYmd: string;
  branchId?: string | null;
  professionalId: string;
  durationMinutes: number;
  timeZone: string;
  rules: Array<Record<string, unknown>>;
  blocks: Array<Record<string, unknown>>;
  appointments: Array<Record<string, unknown>>;
  googleEvents: GoogleEventRow[];
}) {
  const [y, m, d] = params.dateYmd.split('-').map(Number);
  const dow = new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1, 12, 0, 0)).getUTCDay();
  const duration = Math.max(5, params.durationMinutes || 30);

  const matchingRules = params.rules.filter(
    (r) =>
      r.isActive !== false &&
      String(r.professionalId || '') === params.professionalId &&
      Number(r.dayOfWeek) === dow &&
      (!r.branchId || !params.branchId || String(r.branchId) === params.branchId)
  );

  // Sem fallback implícito (ex: 08:00-18:00): exige agenda aberta configurada para o profissional/período
  if (matchingRules.length === 0) {
    return {
      slots: [],
      code: 'NO_SCHEDULE_CONFIGURED' as const,
      mensagem: 'Profissional sem agenda aberta para o período desejado.',
    };
  }

  const effectiveRules = matchingRules;

  const busy: Array<{ startMs: number; endMs: number }> = [];

  for (const b of params.blocks) {
    if (b.isActive === false) continue;
    if (b.branchId && params.branchId && String(b.branchId) !== params.branchId) continue;
    const s = Date.parse(String(b.startTime || ''));
    const e = Date.parse(String(b.endTime || ''));
    if (!Number.isNaN(s) && !Number.isNaN(e) && e > s) busy.push({ startMs: s, endMs: e });
  }

  // Conflitos de agendamentos consideram TODAS as filiais do profissional (ignora cancelados e reservas expiradas)
  const nowMsForFilter = Date.now();
  for (const a of params.appointments) {
    if (String(a.status || '') === 'cancelled') continue;
    if (String(a.googleSyncStatus || '') === 'pending_reservation' && a.reservationExpiresAt) {
      const expMs = Date.parse(String(a.reservationExpiresAt));
      if (!Number.isNaN(expMs) && expMs < nowMsForFilter) continue;
    }
    const s = Date.parse(String(a.startTime || ''));
    const e = Date.parse(String(a.endTime || ''));
    if (!Number.isNaN(s) && !Number.isNaN(e) && e > s) busy.push({ startMs: s, endMs: e });
  }

  for (const ge of params.googleEvents) {
    const parsed = parseGoogleEventMs(ge, params.timeZone);
    if (parsed) busy.push(parsed);
  }

  const nowMs = Date.now();
  const slotsMap = new Map<string, { inicio: string; fim: string; hora: string; horaFim: string }>();

  for (const rule of effectiveRules) {
    const startMin = hmToMinutes(String(rule.startTime || '08:00'));
    const endMin = hmToMinutes(String(rule.endTime || '18:00'));
    const breakStart = rule.breakStartTime ? hmToMinutes(String(rule.breakStartTime)) : null;
    const breakEnd = rule.breakEndTime ? hmToMinutes(String(rule.breakEndTime)) : null;
    const step = Math.max(5, Number(rule.slotIntervalMinutes) || duration);

    for (let t = startMin; t + duration <= endMin; t += step) {
      const slotEnd = t + duration;
      if (
        breakStart !== null &&
        breakEnd !== null &&
        breakEnd > breakStart &&
        intervalsOverlap(t, slotEnd, breakStart, breakEnd)
      ) {
        continue;
      }

      const hora = minutesToHm(t);
      const horaFim = minutesToHm(slotEnd);
      const slotStartMs = zonedDateTimeToUtcMs(params.dateYmd, hora, params.timeZone);
      const slotEndMs = slotStartMs + duration * 60000;

      if (slotStartMs < nowMs) continue;

      const conflict = busy.some((b) => intervalsOverlap(slotStartMs, slotEndMs, b.startMs, b.endMs));
      if (conflict) continue;

      if (!slotsMap.has(hora)) {
        slotsMap.set(hora, {
          inicio: formatIsoWithOffset(params.dateYmd, hora, params.timeZone),
          fim: formatIsoWithOffset(params.dateYmd, horaFim, params.timeZone),
          hora,
          horaFim,
        });
      }
    }
  }

  const slots = Array.from(slotsMap.values()).sort((a, b) => a.hora.localeCompare(b.hora));
  return {
    slots,
    ...(slots.length === 0 ? { code: 'NO_SLOTS_AVAILABLE' as const } : {}),
    mensagem: slots.length === 0 ? 'Nenhum horário disponível nesta data.' : '',
  };
}

const NO_OPEN_SCHEDULE_MESSAGE = 'Profissional sem agenda aberta para o período desejado.';
const AWAITING_CONFIRMATION_SUFFIX = 'A agenda deverá aguardar confirmação.';

interface AutoCandidateInput {
  professional: Record<string, unknown>;
  professionalCalendar: Record<string, unknown> | null;
  activeAppointmentsCount: number;
  availabilityRules: Array<Record<string, unknown>>;
  timeBlocks: Array<Record<string, unknown>>;
  appointments: Array<Record<string, unknown>>;
}

interface EvaluatedAutoCandidate extends AutoCandidateInput {
  slots: Array<{ inicio: string; fim: string; hora: string; horaFim: string }>;
  googleEvents: GoogleEventRow[];
  earliestSlotMs: number;
}

function selectBestAutoCandidate(
  candidates: EvaluatedAutoCandidate[]
): EvaluatedAutoCandidate | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => {
    if (a.earliestSlotMs !== b.earliestSlotMs) return a.earliestSlotMs - b.earliestSlotMs;
    if (a.activeAppointmentsCount !== b.activeAppointmentsCount) {
      return a.activeAppointmentsCount - b.activeAppointmentsCount;
    }
    const nameA = normalizeText(String(a.professional.fullName || ''));
    const nameB = normalizeText(String(b.professional.fullName || ''));
    if (nameA !== nameB) return nameA.localeCompare(nameB);
    return String(a.professional.id || '').localeCompare(String(b.professional.id || ''));
  });
  return sorted[0];
}

function findGoogleIntervalConflict(
  googleEvents: GoogleEventRow[],
  startIso: string,
  endIso: string,
  timeZone: string
): GoogleEventRow | null {
  const sMs = Date.parse(startIso);
  const eMs = Date.parse(endIso);
  if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= sMs) return null;
  for (const ge of googleEvents) {
    const parsed = parseGoogleEventMs(ge, timeZone);
    if (parsed && intervalsOverlap(sMs, eMs, parsed.startMs, parsed.endMs)) {
      return ge;
    }
  }
  return null;
}

function buildSafeEventPayload(params: {
  appointmentId: string;
  patientName: string;
  serviceName?: string;
  professionalName?: string;
  branchName?: string;
  branchAddress?: string;
  appointmentType?: string;
  patientPhone?: string;
  startTime: string;
  endTime: string;
  timeZone: string;
}) {
  const modality = params.appointmentType === 'telemedicina' ? 'Telemedicina' : 'Presencial';
  const lines = [
    'Atendimento agendado via NexClin',
    `Procedimento: ${params.serviceName || 'Consulta Médica'}`,
    `Profissional: ${params.professionalName || 'Profissional'}`,
    `Modalidade: ${modality}`,
  ];
  if (params.branchName) lines.push(`Unidade: ${params.branchName}`);
  if (params.patientPhone) lines.push(`Contato: ${params.patientPhone}`);

  const location =
    params.appointmentType === 'telemedicina'
      ? 'Atendimento Online (Telemedicina)'
      : params.branchAddress || params.branchName || undefined;

  return {
    summary: `Atendimento - ${String(params.patientName || 'Paciente').replace(/\s+/g, ' ').trim()}`,
    description: lines.join('\n'),
    ...(location ? { location } : {}),
    start: { dateTime: params.startTime, timeZone: params.timeZone },
    end: { dateTime: params.endTime, timeZone: params.timeZone },
    extendedProperties: {
      private: { nexclin_appointment_id: params.appointmentId },
    },
  };
}

// ============================================================================
// GOOGLE API HELPERS (SERVER-SIDE ONLY)
// ============================================================================

async function getValidOrgAccessToken(
  adminClient: SupabaseClient,
  organizationId: string,
  env: { clientId: string; clientSecret: string; encryptionKey: string }
): Promise<{
  ok: boolean;
  accessToken?: string;
  googleAccountEmail?: string;
  error?: string;
}> {
  const [{ data: integration }, { data: secretRow }] = await Promise.all([
    adminClient
      .from('google_calendar_integrations')
      .select('google_account_email, connection_status, oauth_status')
      .eq('organization_id', organizationId)
      .maybeSingle(),
    adminClient
      .from('google_calendar_oauth_secrets')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle(),
  ]);

  if (!secretRow?.encrypted_refresh_token || !secretRow?.encryption_iv) {
    return {
      ok: false,
      error: 'Clínica não possui conta Google conectada ou autorizada.',
    };
  }

  if (!env.clientId || !env.clientSecret || !env.encryptionKey) {
    return { ok: false, error: 'Segredos Google OAuth não configurados no servidor.' };
  }

  const googleEmail = integration?.google_account_email
    ? String(integration.google_account_email).toLowerCase()
    : undefined;

  // Reusar access_token em cache se ainda tiver >= 2 minutos de validade
  if (
    secretRow.encrypted_access_token &&
    secretRow.access_token_iv &&
    secretRow.token_expires_at &&
    Date.parse(String(secretRow.token_expires_at)) > Date.now() + 120000
  ) {
    try {
      const cached = await decryptAesGcm(
        String(secretRow.encrypted_access_token),
        String(secretRow.access_token_iv),
        env.encryptionKey
      );
      return { ok: true, accessToken: cached, googleAccountEmail: googleEmail };
    } catch {
      // força refresh abaixo
    }
  }

  try {
    const refreshToken = await decryptAesGcm(
      String(secretRow.encrypted_refresh_token),
      String(secretRow.encryption_iv),
      env.encryptionKey
    );

    const form = new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok || !data.access_token) {
      const errCode = String(data.error || 'token_refresh_failed');
      const errDesc = String(data.error_description || 'Falha ao renovar access token Google.');
      const isRevoked = errCode === 'invalid_grant';
      await adminClient
        .from('google_calendar_integrations')
        .update({
          connection_status: isRevoked ? 'revoked' : 'error',
          oauth_status: isRevoked ? 'revoked' : 'error',
          last_error: `${errCode}: ${errDesc}`,
        })
        .eq('organization_id', organizationId);
      return { ok: false, error: `${errCode}: ${errDesc}` };
    }

    const accessToken = String(data.access_token);
    const expiresIn = Number(data.expires_in || 3500);
    const encryptedAccess = await encryptAesGcm(accessToken, env.encryptionKey);

    await adminClient
      .from('google_calendar_oauth_secrets')
      .update({
        encrypted_access_token: encryptedAccess.ciphertext,
        access_token_iv: encryptedAccess.iv,
        token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      })
      .eq('organization_id', organizationId);

    return { ok: true, accessToken, googleAccountEmail: googleEmail };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao renovar credencial Google.',
    };
  }
}

async function listGoogleCalendars(accessToken: string) {
  const list: Array<{
    id: string;
    summary: string;
    timeZone?: string;
    primary?: boolean;
    accessRole?: string;
  }> = [];
  let pageToken = '';
  for (let i = 0; i < 10; i += 1) {
    const url = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList');
    url.searchParams.set('minAccessRole', 'writer');
    url.searchParams.set('maxResults', '250');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(
        String((data.error as Record<string, unknown>)?.message || 'Erro ao consultar agendas no Google.')
      );
    }
    const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    for (const item of items) {
      if (item.id && item.summary) {
        list.push({
          id: String(item.id),
          summary: String(item.summary),
          timeZone: item.timeZone ? String(item.timeZone) : undefined,
          primary: Boolean(item.primary),
          accessRole: item.accessRole ? String(item.accessRole) : undefined,
        });
      }
    }
    pageToken = data.nextPageToken ? String(data.nextPageToken) : '';
    if (!pageToken) break;
  }
  return list;
}

async function fetchGoogleEventsWindow(
  accessToken: string,
  calendarId: string,
  dateYmd: string,
  timeZone: string
): Promise<GoogleEventRow[]> {
  const startMs = zonedDateTimeToUtcMs(dateYmd, '00:00', timeZone) - 12 * 3600000;
  const endMs = zonedDateTimeToUtcMs(dateYmd, '23:59', timeZone) + 12 * 3600000;
  const url = new URL(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`
  );
  url.searchParams.set('timeMin', new Date(startMs).toISOString());
  url.searchParams.set('timeMax', new Date(endMs).toISOString());
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('orderBy', 'startTime');
  url.searchParams.set('timeZone', timeZone);
  url.searchParams.set('maxResults', '250');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      String((data.error as Record<string, unknown>)?.message || 'Erro ao consultar eventos no Google Agenda.')
    );
  }
  return Array.isArray(data.items) ? (data.items as GoogleEventRow[]) : [];
}

async function ensureProfessionalCalendar(
  adminClient: SupabaseClient,
  params: {
    organizationId: string;
    professionalId: string;
    accessToken: string;
    googleAccountEmail: string;
    timezone: string;
  }
): Promise<{
  calendarId: string;
  calendarName: string;
  isPrimaryCalendar: boolean;
  isProtectedMapping: boolean;
  created: boolean;
}> {
  const [{ data: prof }, { data: existing }, googleCalendars] = await Promise.all([
    adminClient
      .from('professionals')
      .select('id, full_name, is_active')
      .eq('id', params.professionalId)
      .eq('organization_id', params.organizationId)
      .single(),
    adminClient
      .from('professional_google_calendars')
      .select('*')
      .eq('organization_id', params.organizationId)
      .eq('professional_id', params.professionalId)
      .maybeSingle(),
    listGoogleCalendars(params.accessToken),
  ]);

  if (!prof?.id) throw new Error('Profissional não encontrado nesta clínica.');

  const profName = String(prof.full_name || 'Profissional');
  const isNewtonProtected =
    (params.googleAccountEmail.toLowerCase() === NEWTON_MUREB_ADMIN_EMAIL &&
      normalizeText(profName).includes('NEWTON MUREB')) ||
    Boolean(existing?.is_protected_mapping) ||
    isProtectedAgendaClinicaName(existing?.calendar_name ? String(existing.calendar_name) : '');

  if (isNewtonProtected) {
    const agendaClinica = googleCalendars.find((c) => isProtectedAgendaClinicaName(c.summary));
    const existingById = existing?.calendar_id
      ? googleCalendars.find((c) => c.id === String(existing.calendar_id))
      : undefined;
    const target = agendaClinica || existingById;
    if (target || existing?.calendar_id) {
      const calId = target?.id || String(existing?.calendar_id);
      const calName = target?.summary || String(existing?.calendar_name || PROTECTED_AGENDA_CLINICA_NAME);
      await adminClient.rpc('medsync_link_protected_newton_mureb_calendar', {
        p_organization_id: params.organizationId,
        p_professional_id: params.professionalId,
        p_calendar_id: calId,
        p_calendar_name: calName,
        p_google_account_email: params.googleAccountEmail,
        p_branch_id: existing?.branch_id ? String(existing.branch_id) : null,
      });
      return {
        calendarId: calId,
        calendarName: calName,
        isPrimaryCalendar: true,
        isProtectedMapping: true,
        created: false,
      };
    }
  }

  if (existing?.calendar_id) {
    const byId = googleCalendars.find((c) => c.id === String(existing.calendar_id));
    if (byId) {
      await adminClient
        .from('professional_google_calendars')
        .update({
          google_account_email: params.googleAccountEmail,
          calendar_name: byId.summary,
          calendar_timezone: byId.timeZone || params.timezone,
          sync_status: prof.is_active === false ? 'inactive_professional' : 'synced',
          last_sync_at: new Date().toISOString(),
          last_error: null,
        })
        .eq('id', existing.id);
      return {
        calendarId: byId.id,
        calendarName: byId.summary,
        isPrimaryCalendar: Boolean(existing.is_primary_calendar),
        isProtectedMapping: Boolean(existing.is_protected_mapping),
        created: false,
      };
    }
  }

  const expectedName = buildProfessionalCalendarName(profName, {
    centralEmail: params.googleAccountEmail,
    existingName: existing?.calendar_name ? String(existing.calendar_name) : undefined,
    isProtected: Boolean(existing?.is_protected_mapping),
  });

  let matched = googleCalendars.find((c) => normalizeText(c.summary) === normalizeText(expectedName));
  let created = false;

  if (!matched) {
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: expectedName,
        timeZone: params.timezone,
        description: `Agenda individual de ${profName} integrada ao NexClin`,
      }),
    });
    const createdData = (await res.json()) as Record<string, unknown>;
    if (!res.ok || !createdData.id) {
      throw new Error(
        String(
          (createdData.error as Record<string, unknown>)?.message ||
            'Falha ao criar agenda individual do profissional no Google Calendar.'
        )
      );
    }
    matched = {
      id: String(createdData.id),
      summary: String(createdData.summary || expectedName),
      timeZone: String(createdData.timeZone || params.timezone),
      primary: false,
    };
    created = true;
  }

  await adminClient.from('professional_google_calendars').upsert(
    {
      organization_id: params.organizationId,
      professional_id: params.professionalId,
      google_account_email: params.googleAccountEmail,
      calendar_id: matched.id,
      calendar_name: matched.summary,
      calendar_timezone: matched.timeZone || params.timezone,
      is_primary_calendar: Boolean(matched.primary),
      is_protected_mapping: false,
      sync_status: prof.is_active === false ? 'inactive_professional' : 'synced',
      last_sync_at: new Date().toISOString(),
      last_error: null,
    },
    { onConflict: 'organization_id,professional_id' }
  );

  return {
    calendarId: matched.id,
    calendarName: matched.summary,
    isPrimaryCalendar: Boolean(matched.primary),
    isProtectedMapping: false,
    created,
  };
}

async function authorizeCaller(
  adminClient: SupabaseClient,
  authClient: SupabaseClient,
  organizationId: string,
  requireManage: boolean
) {
  const { data: userRes, error: userErr } = await authClient.auth.getUser();
  const user = userRes?.user;
  if (userErr || !user) {
    return { ok: false, status: 401, error: 'Sessão inválida ou expirada.' };
  }

  const { data: profileRows } = await adminClient
    .from('user_profiles')
    .select('id, organization_id, default_branch_id, role_code, is_active, email')
    .eq('user_id', user.id)
    .eq('is_active', true);

  const profiles = (profileRows || []) as Array<Record<string, unknown>>;
  const orgProfile = profiles.find((p) => String(p.organization_id || '') === organizationId);
  const superAdminProfile = profiles.find((p) => String(p.role_code || '') === 'super_admin');
  if (!orgProfile && !superAdminProfile) {
    return { ok: false, status: 403, error: 'Sem acesso a esta clínica.' };
  }

  const activeProfile = orgProfile || superAdminProfile;
  const roleCode = String(activeProfile?.role_code || '');
  if (roleCode === 'patient') {
    return { ok: false, status: 403, error: 'Operação não permitida para perfil de paciente.' };
  }

  if (!requireManage || roleCode === 'super_admin' || roleCode === 'clinic_admin' || roleCode === 'branch_admin') {
    return {
      ok: true,
      userId: user.id,
      profileId: activeProfile?.id ? String(activeProfile.id) : undefined,
      defaultBranchId: activeProfile?.default_branch_id ? String(activeProfile.default_branch_id) : undefined,
      email: user.email || String(activeProfile?.email || ''),
      roleCode,
    };
  }

  if (orgProfile?.id) {
    const { data: permRows } = await adminClient
      .from('user_menu_permissions')
      .select('menu_key, can_edit, can_admin, is_custom_override')
      .eq('user_profile_id', orgProfile.id)
      .in('menu_key', ['settings', 'users', 'appointments']);
    const hasCustomAllow = (permRows || []).some(
      (p) => p.is_custom_override && (p.can_edit || p.can_admin)
    );
    if (hasCustomAllow) {
      return {
        ok: true,
        userId: user.id,
        profileId: String(orgProfile.id),
        defaultBranchId: orgProfile.default_branch_id ? String(orgProfile.default_branch_id) : undefined,
        email: user.email || '',
        roleCode,
      };
    }
  }

  return {
    ok: false,
    status: 403,
    error: 'Permissão administrativa necessária para gerenciar agendas Google.',
  };
}

async function callerCanAccessBranch(
  adminClient: SupabaseClient,
  caller: { profileId?: string; defaultBranchId?: string; roleCode?: string },
  organizationId: string,
  branchId?: string | null
): Promise<boolean> {
  if (!branchId || caller.roleCode === 'super_admin' || caller.roleCode === 'clinic_admin') {
    return true;
  }
  if (!caller.profileId) return false;
  if (caller.defaultBranchId && caller.defaultBranchId === branchId) return true;
  const { data: branchRows, error: branchErr } = await adminClient
    .from('user_branch_access')
    .select('branch_id')
    .eq('organization_id', organizationId)
    .eq('user_profile_id', caller.profileId);
  if (branchErr) return false;
  if (!branchRows || branchRows.length === 0) return false;
  return branchRows.some((b) => String(b.branch_id) === branchId);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const clientId = (Deno.env.get('GOOGLE_OAUTH_CLIENT_ID') || '').trim();
  const clientSecret = (Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET') || '').trim();
  const encryptionKey = (Deno.env.get('GOOGLE_TOKENS_ENCRYPTION_KEY') || '').trim();
  const n8nSecret = (Deno.env.get('NEXCLIN_GOOGLE_N8N_SECRET') || '').trim();

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Ambiente Supabase não configurado.' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'JSON inválido.' }, 400);
  }

  const action = String(body.action || '').trim();
  const envCreds = { clientId, clientSecret, encryptionKey };

  // ==========================================================================
  // ROTA 1: CONSULTA PÚBLICA DE DISPONIBILIDADE (SEM TOKENS, SEM PII)
  // ==========================================================================
  if (action === 'public_availability') {
    const orgId = isUuid(body.organizationId) ? body.organizationId : null;
    const tenantSlug = typeof body.tenantSlug === 'string' ? body.tenantSlug.trim() : null;
    const branchId = isUuid(body.branchId) ? body.branchId : null;
    const professionalId = isUuid(body.professionalId) ? body.professionalId : null;
    const serviceId = isUuid(body.serviceId) ? body.serviceId : null;
    const specialtyId = isUuid(body.specialtyId) ? body.specialtyId : null;
    const dateYmd = String(body.dateYmd || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
      return jsonResponse({ error: 'Data inválida. Utilize YYYY-MM-DD.' }, 400);
    }

    const { data: ctx, error: ctxErr } = await adminClient.rpc(
      'medsync_get_google_availability_context',
      {
        p_organization_id: orgId,
        p_tenant_slug: tenantSlug,
        p_branch_id: branchId,
        p_professional_id: professionalId,
        p_service_id: serviceId,
        p_date_ymd: dateYmd,
        p_timezone: typeof body.timezone === 'string' ? body.timezone : null,
        p_specialty_id: specialtyId,
      }
    );

    if (ctxErr || !ctx || !(ctx as Record<string, unknown>).success) {
      return jsonResponse(
        {
          slots: [],
          code: (ctx as Record<string, unknown>)?.code || 'CONTEXT_ERROR',
          autoSelectEnabled:
            typeof (ctx as Record<string, unknown>)?.autoSelectEnabled === 'boolean'
              ? (ctx as Record<string, unknown>).autoSelectEnabled
              : false,
          mensagem: String(
            (ctx as Record<string, unknown>)?.error || ctxErr?.message || 'Não foi possível consultar disponibilidade.'
          ),
        },
        200
      );
    }

    const context = ctx as Record<string, unknown>;
    const resolvedOrg = context.organization as Record<string, unknown>;
    const resolvedService = (context.service as Record<string, unknown> | null) || null;
    const resolvedBranch = (context.branch as Record<string, unknown> | null) || null;
    const timeZone = String(resolvedOrg.timezone || DEFAULT_TIMEZONE);
    const durationMinutes = Number(body.durationMinutes || resolvedService?.durationMinutes || 30);

    // MODO SELEÇÃO AUTOMÁTICA (avalia todos os candidatos elegíveis com validação dupla estrita)
    if (context.selectionMode === 'auto_candidates') {
      const rawCandidates = Array.isArray(context.candidates)
        ? (context.candidates as AutoCandidateInput[])
        : [];

      if (rawCandidates.length === 0) {
        return jsonResponse({
          success: true,
          date: dateYmd,
          timeZone,
          autoSelectEnabled: true,
          autoSelected: false,
          slots: [],
          code: 'NO_ELIGIBLE_PROFESSIONAL',
          googleEventsAvailable: false,
          mensagem: 'Nenhum profissional disponível para a especialidade e unidade selecionadas.',
        });
      }

      const tok = await getValidOrgAccessToken(adminClient, String(resolvedOrg.id), envCreds);
      if (!tok.ok || !tok.accessToken) {
        const msg = `${tok.error || 'Conta Google Agenda desconectada.'} ${AWAITING_CONFIRMATION_SUFFIX}`;
        return jsonResponse({
          success: true,
          date: dateYmd,
          timeZone,
          autoSelectEnabled: true,
          autoSelected: false,
          slots: [],
          code: 'GOOGLE_DISCONNECTED',
          requiresConfirmation: true,
          googleEventsAvailable: false,
          googleWarning: msg,
          mensagem: msg,
        });
      }

      const evaluated: EvaluatedAutoCandidate[] = [];
      let hadGoogleFailure = false;
      let hadNoSchedule = false;

      for (const cand of rawCandidates) {
        const candProf = cand.professional || {};
        const candProfId = String(candProf.id || '');
        const candCal = cand.professionalCalendar || null;
        if (!candProfId || !candCal?.calendarId) {
          hadGoogleFailure = true;
          continue;
        }
        const candRules = Array.isArray(cand.availabilityRules) ? cand.availabilityRules : [];
        if (candRules.length === 0) {
          hadNoSchedule = true;
          continue;
        }

        let candGoogleEvents: GoogleEventRow[] = [];
        try {
          candGoogleEvents = await fetchGoogleEventsWindow(
            tok.accessToken,
            String(candCal.calendarId),
            dateYmd,
            timeZone
          );
        } catch {
          hadGoogleFailure = true;
          continue;
        }

        const candComputed = computeSlots({
          dateYmd,
          branchId: resolvedBranch?.id ? String(resolvedBranch.id) : branchId,
          professionalId: candProfId,
          durationMinutes,
          timeZone,
          rules: candRules,
          blocks: Array.isArray(cand.timeBlocks) ? cand.timeBlocks : [],
          appointments: Array.isArray(cand.appointments) ? cand.appointments : [],
          googleEvents: candGoogleEvents,
        });

        if (candComputed.code === 'NO_SCHEDULE_CONFIGURED') {
          hadNoSchedule = true;
          continue;
        }

        if (candComputed.slots.length > 0) {
          const earliestSlotMs = Date.parse(candComputed.slots[0].inicio);
          evaluated.push({
            ...cand,
            slots: candComputed.slots,
            googleEvents: candGoogleEvents,
            earliestSlotMs: Number.isNaN(earliestSlotMs) ? Number.MAX_SAFE_INTEGER : earliestSlotMs,
          });
        }
      }

      const winner = selectBestAutoCandidate(evaluated);
      if (!winner) {
        if (hadGoogleFailure) {
          const msg = `Não foi possível validar o Google Agenda dos profissionais disponíveis no momento. ${AWAITING_CONFIRMATION_SUFFIX}`;
          return jsonResponse({
            success: true,
            date: dateYmd,
            timeZone,
            autoSelectEnabled: true,
            autoSelected: false,
            slots: [],
            code: 'GOOGLE_UNAVAILABLE',
            requiresConfirmation: true,
            googleEventsAvailable: false,
            googleWarning: msg,
            mensagem: msg,
          });
        }
        return jsonResponse({
          success: true,
          date: dateYmd,
          timeZone,
          autoSelectEnabled: true,
          autoSelected: false,
          slots: [],
          code: hadNoSchedule ? 'NO_SCHEDULE_CONFIGURED' : 'NO_AVAILABLE_PROFESSIONAL',
          googleEventsAvailable: true,
          mensagem: hadNoSchedule
            ? NO_OPEN_SCHEDULE_MESSAGE
            : 'Nenhum profissional disponível para a especialidade selecionada nesta data.',
        });
      }

      return jsonResponse({
        success: true,
        date: dateYmd,
        timeZone,
        autoSelectEnabled: true,
        autoSelected: true,
        selectionCriterion: 'earliest_slot_then_least_busy_then_name',
        selectedProfessional: winner.professional,
        slots: winner.slots,
        mensagem: '',
        googleEventsAvailable: true,
        requiresConfirmation: false,
      });
    }

    // MODO PROFISSIONAL EXPLÍCITO (fail-closed estrito quando Google indisponível/desconectado)
    const resolvedProf = context.professional as Record<string, unknown>;
    const profCal = (context.professionalCalendar as Record<string, unknown> | null) || null;
    const rules = Array.isArray(context.availabilityRules)
      ? (context.availabilityRules as Array<Record<string, unknown>>)
      : [];

    if (rules.length === 0) {
      return jsonResponse({
        success: true,
        date: dateYmd,
        timeZone,
        autoSelectEnabled: Boolean(context.autoSelectEnabled),
        slots: [],
        code: 'NO_SCHEDULE_CONFIGURED',
        mensagem: NO_OPEN_SCHEDULE_MESSAGE,
        googleEventsAvailable: false,
      });
    }

    if (!profCal?.calendarId) {
      const msg = `Agenda Google não vinculada para este profissional. ${AWAITING_CONFIRMATION_SUFFIX}`;
      return jsonResponse({
        success: true,
        date: dateYmd,
        timeZone,
        autoSelectEnabled: Boolean(context.autoSelectEnabled),
        slots: [],
        code: 'GOOGLE_CALENDAR_NOT_LINKED',
        requiresConfirmation: true,
        googleEventsAvailable: false,
        googleWarning: msg,
        mensagem: msg,
      });
    }

    const tok = await getValidOrgAccessToken(adminClient, String(resolvedOrg.id), envCreds);
    if (!tok.ok || !tok.accessToken) {
      const msg = `${tok.error || 'Conta Google Agenda desconectada.'} ${AWAITING_CONFIRMATION_SUFFIX}`;
      return jsonResponse({
        success: true,
        date: dateYmd,
        timeZone,
        autoSelectEnabled: Boolean(context.autoSelectEnabled),
        slots: [],
        code: 'GOOGLE_DISCONNECTED',
        requiresConfirmation: true,
        googleEventsAvailable: false,
        googleWarning: msg,
        mensagem: msg,
      });
    }

    let googleEvents: GoogleEventRow[] = [];
    try {
      googleEvents = await fetchGoogleEventsWindow(
        tok.accessToken,
        String(profCal.calendarId),
        dateYmd,
        timeZone
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'erro inesperado';
      const msg = `Google Agenda temporariamente indisponível (${detail}). ${AWAITING_CONFIRMATION_SUFFIX}`;
      return jsonResponse({
        success: true,
        date: dateYmd,
        timeZone,
        autoSelectEnabled: Boolean(context.autoSelectEnabled),
        slots: [],
        code: 'GOOGLE_UNAVAILABLE',
        requiresConfirmation: true,
        googleEventsAvailable: false,
        googleWarning: msg,
        mensagem: msg,
      });
    }

    const computed = computeSlots({
      dateYmd,
      branchId: resolvedBranch?.id ? String(resolvedBranch.id) : branchId,
      professionalId: String(resolvedProf.id),
      durationMinutes,
      timeZone,
      rules,
      blocks: Array.isArray(context.timeBlocks) ? (context.timeBlocks as Array<Record<string, unknown>>) : [],
      appointments: Array.isArray(context.appointments) ? (context.appointments as Array<Record<string, unknown>>) : [],
      googleEvents,
    });

    return jsonResponse({
      success: true,
      date: dateYmd,
      timeZone,
      autoSelectEnabled: Boolean(context.autoSelectEnabled),
      selectedProfessional: resolvedProf,
      slots: computed.slots,
      ...(computed.code ? { code: computed.code } : {}),
      mensagem: computed.mensagem,
      googleEventsAvailable: true,
      requiresConfirmation: false,
    });
  }

  // ==========================================================================
  // ROTA 2: BROKER SERVER-TO-SERVER N8N (REQUER NEXCLIN_GOOGLE_N8N_SECRET)
  // ==========================================================================
  if (action.startsWith('n8n_')) {
    const providedSecret = (req.headers.get('x-nexclin-n8n-secret') || '').trim();
    if (!n8nSecret || !providedSecret || !timingSafeEqualStrings(providedSecret, n8nSecret)) {
      return jsonResponse({ error: 'Segredo n8n ausente ou inválido.' }, 401);
    }

    if (action === 'n8n_resolve_context') {
      const orgId = isUuid(body.organization_id || body.organizationId)
        ? String(body.organization_id || body.organizationId)
        : null;
      const tenantSlug = String(body.tenant_slug || body.tenantSlug || body.tenant || '').trim() || null;
      const branchId = isUuid(body.branch_id || body.branchId)
        ? String(body.branch_id || body.branchId)
        : null;
      const professionalId = isUuid(body.professional_id || body.professionalId)
        ? String(body.professional_id || body.professionalId)
        : null;
      const serviceId = isUuid(body.service_id || body.serviceId)
        ? String(body.service_id || body.serviceId)
        : null;
      const specialtyId = isUuid(body.specialty_id || body.specialtyId)
        ? String(body.specialty_id || body.specialtyId)
        : null;
      const dateYmd = String(body.date || body.data || '').trim() || null;

      const { data: ctx, error: ctxErr } = await adminClient.rpc(
        'medsync_get_google_availability_context',
        {
          p_organization_id: orgId,
          p_tenant_slug: tenantSlug,
          p_branch_id: branchId,
          p_professional_id: professionalId,
          p_service_id: serviceId,
          p_date_ymd: dateYmd,
          p_timezone: typeof body.timezone === 'string' ? body.timezone : null,
          p_specialty_id: specialtyId,
        }
      );

      if (ctxErr || !ctx || !(ctx as Record<string, unknown>).success) {
        return jsonResponse(
          {
            success: false,
            code: (ctx as Record<string, unknown>)?.code || 'CONTEXT_ERROR',
            autoSelectEnabled:
              typeof (ctx as Record<string, unknown>)?.autoSelectEnabled === 'boolean'
                ? (ctx as Record<string, unknown>).autoSelectEnabled
                : false,
            error: String((ctx as Record<string, unknown>)?.error || ctxErr?.message || 'Contexto indisponível.'),
          },
          400
        );
      }

      const context = ctx as Record<string, unknown>;
      const resolvedOrg = context.organization as Record<string, unknown>;
      const resolvedService = (context.service as Record<string, unknown> | null) || null;
      const resolvedBranch = (context.branch as Record<string, unknown> | null) || null;
      const timeZone = String(resolvedOrg.timezone || DEFAULT_TIMEZONE);
      const durationMinutes = Number(
        body.duration_minutes || body.durationMinutes || resolvedService?.durationMinutes || 30
      );
      const dayStartIso = dateYmd ? formatIsoWithOffset(dateYmd, '00:00', timeZone) : null;
      const dayEndIso = dateYmd ? formatIsoWithOffset(dateYmd, '23:59', timeZone) : null;

      const tok = await getValidOrgAccessToken(adminClient, String(resolvedOrg.id), envCreds);

      // MODO AUTO-CANDIDATES PARA N8N (validação dupla estrita)
      if (context.selectionMode === 'auto_candidates') {
        const rawCandidates = Array.isArray(context.candidates)
          ? (context.candidates as AutoCandidateInput[])
          : [];

        if (!tok.ok || !tok.accessToken) {
          const msg = `${tok.error || 'Conta Google Agenda desconectada.'} ${AWAITING_CONFIRMATION_SUFFIX}`;
          return jsonResponse({
            success: true,
            organization_id: resolvedOrg.id,
            tenant_slug: resolvedOrg.slug,
            timeZone,
            branch: resolvedBranch,
            service: resolvedService,
            autoSelectEnabled: true,
            autoSelected: false,
            googleConnected: false,
            googleEventsAvailable: false,
            requiresConfirmation: true,
            code: 'GOOGLE_DISCONNECTED',
            googleWarning: msg,
            slots: [],
            mensagem: msg,
          });
        }

        const evaluated: EvaluatedAutoCandidate[] = [];
        let hadGoogleFailure = false;
        let hadNoSchedule = false;

        if (dateYmd && /^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
          for (const cand of rawCandidates) {
            const candProfId = String(cand.professional?.id || '');
            const candCal = cand.professionalCalendar || null;
            const candRules = Array.isArray(cand.availabilityRules) ? cand.availabilityRules : [];
            if (!candProfId || !candCal?.calendarId) {
              hadGoogleFailure = true;
              continue;
            }
            if (candRules.length === 0) {
              hadNoSchedule = true;
              continue;
            }
            try {
              const candGoogleEvents = await fetchGoogleEventsWindow(
                tok.accessToken,
                String(candCal.calendarId),
                dateYmd,
                timeZone
              );
              const candComputed = computeSlots({
                dateYmd,
                branchId: resolvedBranch?.id ? String(resolvedBranch.id) : branchId,
                professionalId: candProfId,
                durationMinutes,
                timeZone,
                rules: candRules,
                blocks: Array.isArray(cand.timeBlocks) ? cand.timeBlocks : [],
                appointments: Array.isArray(cand.appointments) ? cand.appointments : [],
                googleEvents: candGoogleEvents,
              });
              if (candComputed.code === 'NO_SCHEDULE_CONFIGURED') {
                hadNoSchedule = true;
                continue;
              }
              if (candComputed.slots.length > 0) {
                const earliestSlotMs = Date.parse(candComputed.slots[0].inicio);
                evaluated.push({
                  ...cand,
                  slots: candComputed.slots,
                  googleEvents: candGoogleEvents,
                  earliestSlotMs: Number.isNaN(earliestSlotMs) ? Number.MAX_SAFE_INTEGER : earliestSlotMs,
                });
              }
            } catch {
              hadGoogleFailure = true;
            }
          }
        }

        const winner = selectBestAutoCandidate(evaluated);
        if (!winner) {
          const msg = hadGoogleFailure
            ? `Não foi possível validar o Google Agenda dos profissionais disponíveis. ${AWAITING_CONFIRMATION_SUFFIX}`
            : hadNoSchedule
              ? NO_OPEN_SCHEDULE_MESSAGE
              : 'Nenhum profissional disponível para a especialidade selecionada nesta data.';
          return jsonResponse({
            success: true,
            organization_id: resolvedOrg.id,
            tenant_slug: resolvedOrg.slug,
            timeZone,
            branch: resolvedBranch,
            service: resolvedService,
            autoSelectEnabled: true,
            autoSelected: false,
            googleConnected: true,
            googleEventsAvailable: !hadGoogleFailure,
            ...(hadGoogleFailure ? { requiresConfirmation: true, googleWarning: msg } : {}),
            code: hadGoogleFailure
              ? 'GOOGLE_UNAVAILABLE'
              : hadNoSchedule
                ? 'NO_SCHEDULE_CONFIGURED'
                : 'NO_AVAILABLE_PROFESSIONAL',
            slots: [],
            mensagem: msg,
          });
        }

        return jsonResponse({
          success: true,
          organization_id: resolvedOrg.id,
          tenant_slug: resolvedOrg.slug,
          timeZone,
          branch: resolvedBranch,
          professional: winner.professional,
          service: resolvedService,
          autoSelectEnabled: true,
          autoSelected: true,
          selectionCriterion: 'earliest_slot_then_least_busy_then_name',
          calendarId: winner.professionalCalendar?.calendarId || null,
          calendarName: winner.professionalCalendar?.calendarName || null,
          googleAccountEmail:
            tok.googleAccountEmail || winner.professionalCalendar?.googleAccountEmail || null,
          accessToken: tok.accessToken,
          googleConnected: true,
          googleEventsAvailable: true,
          requiresConfirmation: false,
          timeMin: dayStartIso,
          timeMax: dayEndIso,
          availabilityRules: winner.availabilityRules,
          timeBlocks: winner.timeBlocks,
          appointments: winner.appointments,
          googleEvents: winner.googleEvents,
          slots: winner.slots,
          mensagem: '',
        });
      }

      // MODO PROFISSIONAL EXPLÍCITO
      const resolvedProf = context.professional as Record<string, unknown>;
      let profCal = (context.professionalCalendar as Record<string, unknown> | null) || null;
      const rules = Array.isArray(context.availabilityRules)
        ? (context.availabilityRules as Array<Record<string, unknown>>)
        : [];

      if (tok.ok && tok.accessToken && tok.googleAccountEmail && !profCal?.calendarId) {
        try {
          const ensured = await ensureProfessionalCalendar(adminClient, {
            organizationId: String(resolvedOrg.id),
            professionalId: String(resolvedProf.id),
            accessToken: tok.accessToken,
            googleAccountEmail: tok.googleAccountEmail,
            timezone: timeZone,
          });
          profCal = {
            calendarId: ensured.calendarId,
            calendarName: ensured.calendarName,
            calendarTimezone: timeZone,
            googleAccountEmail: tok.googleAccountEmail,
            isPrimaryCalendar: ensured.isPrimaryCalendar,
            isProtectedMapping: ensured.isProtectedMapping,
            syncStatus: 'synced',
          };
        } catch (err) {
          const detail = err instanceof Error ? err.message : 'erro inesperado';
          const msg = `Falha ao vincular/acessar agenda Google (${detail}). ${AWAITING_CONFIRMATION_SUFFIX}`;
          return jsonResponse({
            success: true,
            organization_id: resolvedOrg.id,
            tenant_slug: resolvedOrg.slug,
            timeZone,
            branch: resolvedBranch,
            professional: resolvedProf,
            service: resolvedService,
            calendarId: null,
            calendarName: null,
            googleAccountEmail: tok.googleAccountEmail || null,
            accessToken: null,
            googleConnected: false,
            googleEventsAvailable: false,
            requiresConfirmation: true,
            code: 'GOOGLE_CALENDAR_NOT_LINKED',
            googleWarning: msg,
            timeMin: dayStartIso,
            timeMax: dayEndIso,
            availabilityRules: rules,
            timeBlocks: context.timeBlocks,
            appointments: context.appointments,
            googleEvents: [],
            slots: [],
            mensagem: msg,
          });
        }
      }

      let googleEvents: GoogleEventRow[] = [];
      let googleEventsAvailable = false;
      let googleWarning: string | undefined;
      let requiresConfirmation = false;
      let responseCode: string | undefined;
      let availableSlots: Array<{ inicio: string; fim: string; hora: string; horaFim: string }> = [];
      let mensagem = '';

      if (dateYmd && /^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
        if (rules.length === 0) {
          responseCode = 'NO_SCHEDULE_CONFIGURED';
          mensagem = NO_OPEN_SCHEDULE_MESSAGE;
        } else if (!tok.ok || !tok.accessToken) {
          requiresConfirmation = true;
          responseCode = 'GOOGLE_DISCONNECTED';
          googleWarning = `${tok.error || 'Conta Google Agenda desconectada.'} ${AWAITING_CONFIRMATION_SUFFIX}`;
          mensagem = googleWarning;
        } else if (!profCal?.calendarId) {
          requiresConfirmation = true;
          responseCode = 'GOOGLE_CALENDAR_NOT_LINKED';
          googleWarning = `Agenda Google não vinculada para este profissional. ${AWAITING_CONFIRMATION_SUFFIX}`;
          mensagem = googleWarning;
        } else {
          try {
            googleEvents = await fetchGoogleEventsWindow(
              tok.accessToken,
              String(profCal.calendarId),
              dateYmd,
              timeZone
            );
            googleEventsAvailable = true;
            const computed = computeSlots({
              dateYmd,
              branchId: resolvedBranch?.id ? String(resolvedBranch.id) : branchId,
              professionalId: String(resolvedProf.id),
              durationMinutes,
              timeZone,
              rules,
              blocks: Array.isArray(context.timeBlocks)
                ? (context.timeBlocks as Array<Record<string, unknown>>)
                : [],
              appointments: Array.isArray(context.appointments)
                ? (context.appointments as Array<Record<string, unknown>>)
                : [],
              googleEvents,
            });
            availableSlots = computed.slots;
            responseCode = computed.code;
            mensagem = computed.mensagem;
          } catch (err) {
            requiresConfirmation = true;
            responseCode = 'GOOGLE_UNAVAILABLE';
            const detail = err instanceof Error ? err.message : 'erro inesperado';
            googleWarning = `Falha ao consultar eventos no Google Agenda (${detail}). ${AWAITING_CONFIRMATION_SUFFIX}`;
            mensagem = googleWarning;
          }
        }
      }

      return jsonResponse({
        success: true,
        organization_id: resolvedOrg.id,
        tenant_slug: resolvedOrg.slug,
        timeZone,
        branch: resolvedBranch,
        professional: resolvedProf,
        service: resolvedService,
        autoSelectEnabled: Boolean(context.autoSelectEnabled),
        calendarId: profCal?.calendarId || null,
        calendarName: profCal?.calendarName || null,
        googleAccountEmail: tok.googleAccountEmail || profCal?.googleAccountEmail || null,
        accessToken: tok.ok ? tok.accessToken : null,
        googleConnected: Boolean(tok.ok && tok.accessToken),
        googleEventsAvailable,
        requiresConfirmation,
        ...(responseCode ? { code: responseCode } : {}),
        ...(googleWarning ? { googleWarning } : {}),
        timeMin: dayStartIso,
        timeMax: dayEndIso,
        availabilityRules: rules,
        timeBlocks: context.timeBlocks,
        appointments: context.appointments,
        googleEvents,
        slots: availableSlots,
        mensagem,
      });
    }

    if (action === 'n8n_reserve_appointment') {
      const orgId = isUuid(body.organization_id || body.organizationId)
        ? String(body.organization_id || body.organizationId)
        : null;
      const tenantSlug = String(body.tenant_slug || body.tenantSlug || '').trim() || null;
      const branchId = isUuid(body.branch_id || body.branchId)
        ? String(body.branch_id || body.branchId)
        : null;
      const professionalId = isUuid(body.professional_id || body.professionalId)
        ? String(body.professional_id || body.professionalId)
        : null;
      const serviceId = isUuid(body.service_id || body.serviceId)
        ? String(body.service_id || body.serviceId)
        : null;

      const startTime = String(body.start_time || body.inicio || '').trim();
      let endTime = String(body.end_time || body.fim || '').trim();
      const durationMinutes = Number(body.duration_minutes || 30);
      if (!endTime && startTime) {
        const sMs = Date.parse(startTime);
        if (!Number.isNaN(sMs)) {
          endTime = new Date(sMs + Math.max(5, durationMinutes) * 60000).toISOString();
        }
      }

      const { data: reserveRes, error: reserveErr } = await adminClient.rpc(
        'medsync_reserve_appointment_slot',
        {
          p_organization_id: orgId,
          p_tenant_slug: tenantSlug,
          p_branch_id: branchId,
          p_professional_id: professionalId,
          p_service_id: serviceId,
          p_full_name: String(body.full_name || body.nome || '').trim(),
          p_document_cpf: String(body.document_cpf || body.cpf || '').trim(),
          p_phone: String(body.phone || body.celular || '').trim(),
          p_email: String(body.email || '').trim(),
          p_start_time: startTime,
          p_end_time: endTime,
          p_appointment_type: String(body.appointment_type || 'presencial'),
          p_notes: body.notes || body.assunto ? String(body.notes || body.assunto) : null,
          p_booking_origin: String(body.booking_origin || 'n8n'),
          p_google_calendar_id: body.google_calendar_id ? String(body.google_calendar_id) : null,
          p_reservation_token: null,
          p_is_overbook: Boolean(body.is_overbook),
        }
      );

      if (reserveErr || !reserveRes || !(reserveRes as Record<string, unknown>).success) {
        return jsonResponse(
          {
            success: false,
            code: (reserveRes as Record<string, unknown>)?.code || 'RESERVATION_FAILED',
            error: String(
              (reserveRes as Record<string, unknown>)?.error ||
                reserveErr?.message ||
                'Não foi possível reservar o horário no Supabase.'
            ),
          },
          409
        );
      }

      const reserved = reserveRes as Record<string, unknown>;
      const resolvedOrgId = String(reserved.organization_id);
      const resolvedProfId = String(reserved.professional_id);
      const reservedApptId = String(reserved.appointment_id);
      const reservedToken = reserved.reservation_token ? String(reserved.reservation_token) : null;

      const { data: orgRow } = await adminClient
        .from('organizations')
        .select('timezone')
        .eq('id', resolvedOrgId)
        .maybeSingle();
      const timeZone = String(orgRow?.timezone || DEFAULT_TIMEZONE);

      // Revalidação dupla obrigatória contra o Google Calendar ANTES de confirmar a reserva
      const tok = await getValidOrgAccessToken(adminClient, resolvedOrgId, envCreds);
      if (!tok.ok || !tok.accessToken || !tok.googleAccountEmail) {
        const msg = `${tok.error || 'Conta Google Agenda desconectada.'} ${AWAITING_CONFIRMATION_SUFFIX}`;
        await adminClient.rpc('medsync_release_appointment_reservation', {
          p_appointment_id: reservedApptId,
          p_reservation_token: reservedToken,
          p_reason: msg,
        });
        return jsonResponse(
          {
            success: false,
            code: 'GOOGLE_DISCONNECTED',
            requiresConfirmation: true,
            error: msg,
          },
          503
        );
      }

      let calendarId: string;
      let calendarName: string;
      try {
        const ensured = await ensureProfessionalCalendar(adminClient, {
          organizationId: resolvedOrgId,
          professionalId: resolvedProfId,
          accessToken: tok.accessToken,
          googleAccountEmail: tok.googleAccountEmail,
          timezone: timeZone,
        });
        calendarId = ensured.calendarId;
        calendarName = ensured.calendarName;
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'erro inesperado';
        const msg = `Agenda Google do profissional indisponível (${detail}). ${AWAITING_CONFIRMATION_SUFFIX}`;
        await adminClient.rpc('medsync_release_appointment_reservation', {
          p_appointment_id: reservedApptId,
          p_reservation_token: reservedToken,
          p_reason: msg,
        });
        return jsonResponse(
          {
            success: false,
            code: 'GOOGLE_CALENDAR_NOT_LINKED',
            requiresConfirmation: true,
            error: msg,
          },
          503
        );
      }

      const reservedDateYmd = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(String(reserved.start_time)));

      try {
        const googleEvents = await fetchGoogleEventsWindow(
          tok.accessToken,
          calendarId,
          reservedDateYmd,
          timeZone
        );
        const conflictEvent = findGoogleIntervalConflict(
          googleEvents,
          String(reserved.start_time),
          String(reserved.end_time),
          timeZone
        );
        if (conflictEvent) {
          const msg = 'Conflito de horário detectado no Google Agenda. Selecione outro horário.';
          await adminClient.rpc('medsync_release_appointment_reservation', {
            p_appointment_id: reservedApptId,
            p_reservation_token: reservedToken,
            p_reason: msg,
          });
          return jsonResponse(
            {
              success: false,
              code: 'GOOGLE_CONFLICT',
              error: msg,
            },
            409
          );
        }
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'erro inesperado';
        const msg = `Não foi possível revalidar o Google Agenda (${detail}). ${AWAITING_CONFIRMATION_SUFFIX}`;
        await adminClient.rpc('medsync_release_appointment_reservation', {
          p_appointment_id: reservedApptId,
          p_reservation_token: reservedToken,
          p_reason: msg,
        });
        return jsonResponse(
          {
            success: false,
            code: 'GOOGLE_UNAVAILABLE',
            requiresConfirmation: true,
            error: msg,
          },
          503
        );
      }

      const { data: branchRow } = await adminClient
        .from('branches')
        .select('name, street, number, neighborhood, city, state')
        .eq('id', String(reserved.branch_id))
        .maybeSingle();

      const branchAddr = branchRow
        ? [branchRow.street, branchRow.number, branchRow.neighborhood, branchRow.city, branchRow.state]
            .filter(Boolean)
            .join(', ')
        : undefined;

      const googleEventPayload = buildSafeEventPayload({
        appointmentId: reservedApptId,
        patientName: String(reserved.patient_name || body.nome || 'Paciente'),
        serviceName: reserved.service_name ? String(reserved.service_name) : String(body.tipo_atendimento || 'Consulta'),
        professionalName: reserved.professional_name ? String(reserved.professional_name) : undefined,
        branchName: branchRow?.name ? String(branchRow.name) : undefined,
        branchAddress: branchAddr,
        appointmentType: String(body.appointment_type || 'presencial'),
        patientPhone: String(body.phone || body.celular || ''),
        startTime: String(reserved.start_time),
        endTime: String(reserved.end_time),
        timeZone,
      });

      return jsonResponse({
        success: true,
        ...reserved,
        timeZone,
        calendarId,
        calendarName,
        accessToken: tok.accessToken,
        googleEventPayload,
      });
    }

    if (action === 'n8n_confirm_google_event') {
      const appointmentId = String(body.appointment_id || body.appointmentId || '').trim();
      if (!isUuid(appointmentId)) {
        return jsonResponse({ error: 'appointment_id inválido.' }, 400);
      }

      const { data: resData, error: resErr } = await adminClient.rpc(
        'medsync_confirm_google_appointment_sync',
        {
          p_appointment_id: appointmentId,
          p_reservation_token: body.reservation_token ? String(body.reservation_token) : null,
          p_google_calendar_id: body.google_calendar_id ? String(body.google_calendar_id) : null,
          p_google_event_id: body.google_event_id ? String(body.google_event_id) : null,
          p_sync_status: String(body.sync_status || 'synced'),
          p_error_message: body.error_message ? String(body.error_message) : null,
        }
      );

      if (resErr || !(resData as Record<string, unknown>)?.success) {
        return jsonResponse(
          { error: resErr?.message || String((resData as Record<string, unknown>)?.error || 'Erro ao confirmar sync.') },
          400
        );
      }

      const { data: appt } = await adminClient
        .from('appointments')
        .select('organization_id, professional_id')
        .eq('id', appointmentId)
        .maybeSingle();

      if (appt?.organization_id) {
        await adminClient.from('google_calendar_sync_logs').insert({
          organization_id: appt.organization_id,
          professional_id: appt.professional_id,
          appointment_id: appointmentId,
          action: 'n8n_confirm_google_event',
          status: 'success',
          details: {
            google_calendar_id: body.google_calendar_id || null,
            google_event_id: body.google_event_id || null,
          },
        });
      }

      return jsonResponse({ success: true, appointment_id: appointmentId });
    }

    if (action === 'n8n_release_reservation') {
      const appointmentId = String(body.appointment_id || body.appointmentId || '').trim();
      if (!isUuid(appointmentId)) {
        return jsonResponse({ error: 'appointment_id inválido.' }, 400);
      }
      const reason = String(
        body.reason || 'Falha ao criar evento no Google Calendar durante agendamento n8n.'
      );

      const { data: relData, error: relErr } = await adminClient.rpc(
        'medsync_release_appointment_reservation',
        {
          p_appointment_id: appointmentId,
          p_reservation_token: body.reservation_token ? String(body.reservation_token) : null,
          p_reason: reason,
        }
      );

      const { data: appt } = await adminClient
        .from('appointments')
        .select('organization_id, professional_id')
        .eq('id', appointmentId)
        .maybeSingle();

      if (appt?.organization_id) {
        await adminClient.from('google_calendar_sync_logs').insert({
          organization_id: appt.organization_id,
          professional_id: appt.professional_id,
          appointment_id: appointmentId,
          action: 'n8n_release_reservation',
          status: 'error',
          error_message: reason,
        });
      }

      if (relErr) {
        return jsonResponse({ error: relErr.message }, 500);
      }

      return jsonResponse({ success: true, released: true, detail: relData });
    }

    if (action === 'n8n_cancel_appointment') {
      const appointmentId = String(body.appointment_id || body.appointmentId || '').trim();
      const orgId = isUuid(body.organization_id || body.organizationId)
        ? String(body.organization_id || body.organizationId)
        : null;
      if (!isUuid(appointmentId)) {
        return jsonResponse({ error: 'appointment_id inválido.' }, 400);
      }

      let aptQuery = adminClient
        .from('appointments')
        .select('id, organization_id, professional_id, status, google_calendar_id, google_event_id')
        .eq('id', appointmentId);
      if (orgId) aptQuery = aptQuery.eq('organization_id', orgId);
      const { data: apt } = await aptQuery.maybeSingle();

      if (!apt) {
        return jsonResponse({ error: 'Agendamento não encontrado.' }, 404);
      }

      const reason = String(body.reason || 'Cancelado via automação n8n.');
      const { error: updErr } = await adminClient
        .from('appointments')
        .update({
          status: 'cancelled',
          cancellation_reason: reason,
          reservation_expires_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', appointmentId);

      if (updErr) {
        return jsonResponse({ error: updErr.message }, 500);
      }

      let googleSyncStatus = 'skipped';
      let googleError: string | undefined;
      if (apt.google_calendar_id && apt.google_event_id) {
        const tok = await getValidOrgAccessToken(adminClient, String(apt.organization_id), envCreds);
        if (tok.ok && tok.accessToken) {
          const delRes = await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
              String(apt.google_calendar_id)
            )}/events/${encodeURIComponent(String(apt.google_event_id))}`,
            { method: 'DELETE', headers: { Authorization: `Bearer ${tok.accessToken}` } }
          );
          if (delRes.ok || delRes.status === 404 || delRes.status === 410) {
            googleSyncStatus = 'cancelled_external';
            await adminClient
              .from('appointments')
              .update({
                google_sync_status: 'cancelled_external',
                google_sync_error: null,
                google_synced_at: new Date().toISOString(),
              })
              .eq('id', appointmentId);
          } else {
            googleSyncStatus = 'sync_failed';
            googleError = (await delRes.text()).slice(0, 300);
            await adminClient
              .from('appointments')
              .update({ google_sync_status: 'sync_failed', google_sync_error: googleError })
              .eq('id', appointmentId);
          }
        } else {
          googleSyncStatus = 'sync_failed';
          googleError = tok.error || 'Conta Google indisponível para remover evento.';
        }
      }

      await adminClient.from('google_calendar_sync_logs').insert({
        organization_id: apt.organization_id,
        professional_id: apt.professional_id,
        appointment_id: appointmentId,
        action: 'n8n_cancel_appointment',
        status: googleSyncStatus === 'sync_failed' ? 'warning' : 'success',
        error_message: googleError || null,
        details: {
          reason,
          google_calendar_id: apt.google_calendar_id || null,
          google_event_id: apt.google_event_id || null,
          google_sync_status: googleSyncStatus,
        },
      });

      return jsonResponse({
        success: true,
        appointment_id: appointmentId,
        google_sync_status: googleSyncStatus,
        ...(googleError ? { google_error: googleError } : {}),
      });
    }

    return jsonResponse({ error: `Ação n8n desconhecida: ${action}` }, 400);
  }

  // ==========================================================================
  // ROTA 3: AÇÕES AUTENTICADAS DO ERP NEXCLIN (JWT DO USUÁRIO)
  // ==========================================================================
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sessão não autenticada.' }, 401);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const organizationId = String(body.organizationId || '').trim();
  if (!isUuid(organizationId)) {
    return jsonResponse({ error: 'organizationId obrigatório e inválido.' }, 400);
  }

  const requiresManage = [
    'sync_organization_calendars',
    'reassociate_professional_calendar',
    'link_existing_newton_mureb_calendar',
  ].includes(action);

  const caller = await authorizeCaller(adminClient, authClient, organizationId, requiresManage);
  if (!caller.ok || !caller.userId) {
    return jsonResponse({ error: caller.error || 'Acesso negado.' }, caller.status || 403);
  }

  if (action === 'get_integration_status') {
    const [{ data: integration }, { data: profCalendars }, { data: syncLogs }] = await Promise.all([
      adminClient
        .from('google_calendar_integrations')
        .select('*')
        .eq('organization_id', organizationId)
        .maybeSingle(),
      adminClient
        .from('professional_google_calendars')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: true }),
      adminClient
        .from('google_calendar_sync_logs')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    return jsonResponse({
      success: true,
      integration: integration || null,
      professionalCalendars: profCalendars || [],
      syncLogs: syncLogs || [],
    });
  }

  if (action === 'sync_organization_calendars') {
    const tok = await getValidOrgAccessToken(adminClient, organizationId, envCreds);
    if (!tok.ok || !tok.accessToken || !tok.googleAccountEmail) {
      return jsonResponse({ error: tok.error || 'Conecte a conta Google da clínica primeiro.' }, 400);
    }

    const [{ data: orgRow }, { data: profRows }] = await Promise.all([
      adminClient.from('organizations').select('timezone').eq('id', organizationId).maybeSingle(),
      adminClient
        .from('professionals')
        .select('id, full_name, is_active')
        .eq('organization_id', organizationId),
    ]);

    const timezone = String(orgRow?.timezone || DEFAULT_TIMEZONE);
    let syncedCount = 0;
    let createdCount = 0;
    let inactiveMarked = 0;

    for (const prof of (profRows || []) as Array<Record<string, unknown>>) {
      const profId = String(prof.id);
      if (prof.is_active === false) {
        const { data: existingInactive } = await adminClient
          .from('professional_google_calendars')
          .select('id')
          .eq('organization_id', organizationId)
          .eq('professional_id', profId)
          .maybeSingle();
        if (existingInactive?.id) {
          await adminClient
            .from('professional_google_calendars')
            .update({ sync_status: 'inactive_professional', last_sync_at: new Date().toISOString() })
            .eq('id', existingInactive.id);
          inactiveMarked += 1;
        }
        continue;
      }

      const ensured = await ensureProfessionalCalendar(adminClient, {
        organizationId,
        professionalId: profId,
        accessToken: tok.accessToken,
        googleAccountEmail: tok.googleAccountEmail,
        timezone,
      });
      syncedCount += 1;
      if (ensured.created) createdCount += 1;
    }

    await adminClient
      .from('google_calendar_integrations')
      .update({ last_sync_at: new Date().toISOString(), last_error: null })
      .eq('organization_id', organizationId);

    await adminClient.from('google_calendar_sync_logs').insert({
      organization_id: organizationId,
      action: 'sync_organization_calendars',
      status: 'success',
      details: { syncedCount, createdCount, inactiveMarked },
      actor_user_id: caller.userId,
      actor_email: caller.email || null,
    });

    const { data: updatedCalendars } = await adminClient
      .from('professional_google_calendars')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true });

    return jsonResponse({
      success: true,
      syncedCount,
      createdCount,
      inactiveMarked,
      professionalCalendars: updatedCalendars || [],
    });
  }

  if (action === 'test_professional_calendar') {
    const professionalId = String(body.professionalId || '').trim();
    if (!isUuid(professionalId)) {
      return jsonResponse({ error: 'professionalId inválido.' }, 400);
    }

    const tok = await getValidOrgAccessToken(adminClient, organizationId, envCreds);
    if (!tok.ok || !tok.accessToken) {
      return jsonResponse({ error: tok.error || 'Conta Google da clínica não conectada.' }, 400);
    }

    const { data: mapping } = await adminClient
      .from('professional_google_calendars')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('professional_id', professionalId)
      .maybeSingle();

    if (!mapping?.calendar_id) {
      return jsonResponse({ error: 'Este profissional ainda não possui agenda Google vinculada.' }, 404);
    }

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(String(mapping.calendar_id))}`,
      { headers: { Authorization: `Bearer ${tok.accessToken}` } }
    );
    const calData = (await res.json()) as Record<string, unknown>;

    if (!res.ok) {
      const msg = String((calData.error as Record<string, unknown>)?.message || 'Agenda não encontrada no Google.');
      await adminClient
        .from('professional_google_calendars')
        .update({
          sync_status: res.status === 404 ? 'missing_external' : 'error',
          last_tested_at: new Date().toISOString(),
          last_error: msg,
        })
        .eq('id', mapping.id);
      return jsonResponse({ error: msg }, 400);
    }

    await adminClient
      .from('professional_google_calendars')
      .update({
        calendar_name: calData.summary ? String(calData.summary) : mapping.calendar_name,
        calendar_timezone: calData.timeZone ? String(calData.timeZone) : mapping.calendar_timezone,
        sync_status: 'synced',
        last_tested_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('id', mapping.id);

    await adminClient.from('google_calendar_sync_logs').insert({
      organization_id: organizationId,
      professional_id: professionalId,
      action: 'test_professional_calendar',
      status: 'success',
      details: { calendar_id: mapping.calendar_id, calendar_name: calData.summary || mapping.calendar_name },
      actor_user_id: caller.userId,
      actor_email: caller.email || null,
    });

    return jsonResponse({
      success: true,
      calendarId: mapping.calendar_id,
      calendarName: calData.summary || mapping.calendar_name,
      timeZone: calData.timeZone || mapping.calendar_timezone,
    });
  }

  if (action === 'reassociate_professional_calendar') {
    const professionalId = String(body.professionalId || '').trim();
    const calendarId = String(body.calendarId || '').trim();
    if (!isUuid(professionalId) || !calendarId) {
      return jsonResponse({ error: 'professionalId e calendarId são obrigatórios.' }, 400);
    }

    const tok = await getValidOrgAccessToken(adminClient, organizationId, envCreds);
    if (!tok.ok || !tok.accessToken || !tok.googleAccountEmail) {
      return jsonResponse({ error: tok.error || 'Conta Google da clínica não conectada.' }, 400);
    }

    const googleCalendars = await listGoogleCalendars(tok.accessToken);
    const chosen = googleCalendars.find((c) => c.id === calendarId);
    if (!chosen) {
      return jsonResponse(
        { error: 'Agenda selecionada não pertence à conta Google conectada desta clínica.' },
        403
      );
    }

    const { data: existing } = await adminClient
      .from('professional_google_calendars')
      .select('is_protected_mapping, calendar_name')
      .eq('organization_id', organizationId)
      .eq('professional_id', professionalId)
      .maybeSingle();

    if (existing?.is_protected_mapping) {
      return jsonResponse(
        {
          error: `A agenda "${existing.calendar_name}" está protegida contra substituição acidental para preservar os dados existentes.`,
        },
        409
      );
    }

    const { data: updated, error: upErr } = await adminClient
      .from('professional_google_calendars')
      .upsert(
        {
          organization_id: organizationId,
          professional_id: professionalId,
          google_account_email: tok.googleAccountEmail,
          calendar_id: chosen.id,
          calendar_name: chosen.summary,
          calendar_timezone: chosen.timeZone || DEFAULT_TIMEZONE,
          is_primary_calendar: Boolean(chosen.primary),
          is_protected_mapping: isProtectedAgendaClinicaName(chosen.summary),
          sync_status: 'synced',
          last_sync_at: new Date().toISOString(),
          last_error: null,
        },
        { onConflict: 'organization_id,professional_id' }
      )
      .select('*')
      .single();

    if (upErr) {
      return jsonResponse({ error: upErr.message }, 400);
    }

    await adminClient.from('google_calendar_sync_logs').insert({
      organization_id: organizationId,
      professional_id: professionalId,
      action: 'reassociate_professional_calendar',
      status: 'success',
      details: { calendar_id: chosen.id, calendar_name: chosen.summary },
      actor_user_id: caller.userId,
      actor_email: caller.email || null,
    });

    return jsonResponse({ success: true, professionalCalendar: updated });
  }

  if (action === 'link_existing_newton_mureb_calendar') {
    const professionalId = String(body.professionalId || '').trim();
    const calendarId = String(body.calendarId || '').trim();
    const calendarName = String(body.calendarName || PROTECTED_AGENDA_CLINICA_NAME).trim();
    if (!isUuid(professionalId) || !calendarId) {
      return jsonResponse({ error: 'professionalId e calendarId são obrigatórios.' }, 400);
    }

    const { data: rpcRes, error: rpcErr } = await adminClient.rpc(
      'medsync_link_protected_newton_mureb_calendar',
      {
        p_organization_id: organizationId,
        p_professional_id: professionalId,
        p_calendar_id: calendarId,
        p_calendar_name: calendarName,
        p_google_account_email: String(body.googleAccountEmail || NEWTON_MUREB_ADMIN_EMAIL),
        p_branch_id: isUuid(body.branchId) ? body.branchId : null,
      }
    );

    if (rpcErr) return jsonResponse({ error: rpcErr.message }, 400);
    return jsonResponse({ success: true, result: rpcRes });
  }

  if (action === 'sync_appointment_event') {
    const appointmentId = String(body.appointmentId || '').trim();
    if (!isUuid(appointmentId)) {
      return jsonResponse({ error: 'appointmentId inválido.' }, 400);
    }

    const { data: apt } = await adminClient
      .from('appointments')
      .select(
        `
        *,
        patient:patients (full_name, phone, whatsapp),
        professional:professionals (id, full_name),
        branch:branches (name, street, number, neighborhood, city, state),
        service:services (name)
      `
      )
      .eq('id', appointmentId)
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (!apt) {
      return jsonResponse({ error: 'Agendamento não encontrado nesta organização.' }, 404);
    }

    const canAccessBranch = await callerCanAccessBranch(
      adminClient,
      caller,
      organizationId,
      apt.branch_id ? String(apt.branch_id) : null
    );
    if (!canAccessBranch) {
      return jsonResponse({ error: 'Sem permissão para sincronizar agendamentos desta filial.' }, 403);
    }

    // Se consulta está cancelada, delega ao cancelamento de evento
    if (apt.status === 'cancelled') {
      if (apt.google_event_id && apt.google_calendar_id) {
        const tok = await getValidOrgAccessToken(adminClient, organizationId, envCreds);
        if (tok.ok && tok.accessToken) {
          await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
              String(apt.google_calendar_id)
            )}/events/${encodeURIComponent(String(apt.google_event_id))}`,
            { method: 'DELETE', headers: { Authorization: `Bearer ${tok.accessToken}` } }
          );
          await adminClient
            .from('appointments')
            .update({ google_sync_status: 'cancelled_external', google_synced_at: new Date().toISOString() })
            .eq('id', appointmentId);
        }
      }
      return jsonResponse({ success: true, status: 'cancelled_external' });
    }

    const tok = await getValidOrgAccessToken(adminClient, organizationId, envCreds);
    if (!tok.ok || !tok.accessToken || !tok.googleAccountEmail) {
      await adminClient
        .from('appointments')
        .update({
          google_sync_status: 'not_linked',
          google_sync_error: tok.error || 'Conta Google não conectada nesta clínica.',
        })
        .eq('id', appointmentId);
      return jsonResponse({
        success: false,
        skipped: true,
        error: tok.error || 'Conta Google não conectada nesta clínica.',
      });
    }

    const { data: orgRow } = await adminClient
      .from('organizations')
      .select('timezone')
      .eq('id', organizationId)
      .maybeSingle();
    const timeZone = String(orgRow?.timezone || DEFAULT_TIMEZONE);

    try {
      const ensured = await ensureProfessionalCalendar(adminClient, {
        organizationId,
        professionalId: String(apt.professional_id),
        accessToken: tok.accessToken,
        googleAccountEmail: tok.googleAccountEmail,
        timezone: timeZone,
      });

      const pat = (Array.isArray(apt.patient) ? apt.patient[0] : apt.patient) as Record<string, unknown> | null;
      const prof = (Array.isArray(apt.professional) ? apt.professional[0] : apt.professional) as Record<string, unknown> | null;
      const br = (Array.isArray(apt.branch) ? apt.branch[0] : apt.branch) as Record<string, unknown> | null;
      const srv = (Array.isArray(apt.service) ? apt.service[0] : apt.service) as Record<string, unknown> | null;

      const branchAddress = br
        ? [br.street, br.number, br.neighborhood, br.city, br.state].filter(Boolean).join(', ')
        : undefined;

      const eventPayload = buildSafeEventPayload({
        appointmentId,
        patientName: String(pat?.full_name || 'Paciente'),
        serviceName: String(apt.service_name_snapshot || srv?.name || 'Consulta Médica'),
        professionalName: String(apt.professional_name_snapshot || prof?.full_name || 'Profissional'),
        branchName: br?.name ? String(br.name) : undefined,
        branchAddress,
        appointmentType: String(apt.appointment_type || 'presencial'),
        patientPhone: String(pat?.whatsapp || pat?.phone || ''),
        startTime: String(apt.start_time),
        endTime: String(apt.end_time),
        timeZone,
      });

      let eventId = apt.google_event_id ? String(apt.google_event_id) : '';
      const previousCalId = apt.google_calendar_id ? String(apt.google_calendar_id) : '';
      const isTransfer = Boolean(eventId && previousCalId && previousCalId !== ensured.calendarId);
      const oldEventIdToDelete = isTransfer ? eventId : '';

      // Transferência segura: cria na nova agenda PRIMEIRO e somente depois remove da agenda anterior
      if (isTransfer) {
        eventId = '';
      }

      if (eventId) {
        const patchRes = await fetch(
          `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
            ensured.calendarId
          )}/events/${encodeURIComponent(eventId)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${tok.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(eventPayload),
          }
        );

        if (patchRes.status === 404 || patchRes.status === 410) {
          eventId = '';
        } else if (!patchRes.ok) {
          const errJson = (await patchRes.json()) as Record<string, unknown>;
          throw new Error(
            String((errJson.error as Record<string, unknown>)?.message || 'Erro ao atualizar evento no Google Calendar.')
          );
        }
      }

      if (!eventId) {
        const createRes = await fetch(
          `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
            ensured.calendarId
          )}/events`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${tok.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(eventPayload),
          }
        );
        const createdEvent = (await createRes.json()) as Record<string, unknown>;
        if (!createRes.ok || !createdEvent.id) {
          throw new Error(
            String((createdEvent.error as Record<string, unknown>)?.message || 'Erro ao criar evento no Google Calendar.')
          );
        }
        eventId = String(createdEvent.id);
      }

      await adminClient
        .from('appointments')
        .update({
          google_calendar_id: ensured.calendarId,
          google_event_id: eventId,
          google_sync_status: 'synced',
          google_sync_error: null,
          google_synced_at: new Date().toISOString(),
        })
        .eq('id', appointmentId);

      // Agora que o novo evento existe e foi persistido, remove o evento antigo com auditoria
      let transferCleanupWarning: string | undefined;
      if (isTransfer && oldEventIdToDelete) {
        const oldDelRes = await fetch(
          `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
            previousCalId
          )}/events/${encodeURIComponent(oldEventIdToDelete)}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${tok.accessToken}` } }
        );
        if (!oldDelRes.ok && oldDelRes.status !== 404 && oldDelRes.status !== 410) {
          transferCleanupWarning = `Evento antigo (${oldEventIdToDelete}) não pôde ser removido da agenda anterior (HTTP ${oldDelRes.status}).`;
        }
      }

      await adminClient.from('google_calendar_sync_logs').insert({
        organization_id: organizationId,
        professional_id: apt.professional_id,
        appointment_id: appointmentId,
        action: isTransfer ? 'transfer_appointment_event' : 'sync_appointment_event',
        status: transferCleanupWarning ? 'warning' : 'success',
        error_message: transferCleanupWarning || null,
        details: {
          calendar_id: ensured.calendarId,
          google_event_id: eventId,
          ...(isTransfer
            ? { previous_calendar_id: previousCalId, previous_event_id: oldEventIdToDelete }
            : {}),
        },
        actor_user_id: caller.userId,
        actor_email: caller.email || null,
      });

      return jsonResponse({
        success: true,
        googleCalendarId: ensured.calendarId,
        googleEventId: eventId,
        googleSyncStatus: 'synced',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao sincronizar evento no Google Agenda.';
      await adminClient
        .from('appointments')
        .update({
          google_sync_status: 'sync_failed',
          google_sync_error: msg,
        })
        .eq('id', appointmentId);

      await adminClient.from('google_calendar_sync_logs').insert({
        organization_id: organizationId,
        professional_id: apt.professional_id,
        appointment_id: appointmentId,
        action: 'sync_appointment_event',
        status: 'error',
        error_message: msg,
        actor_user_id: caller.userId,
        actor_email: caller.email || null,
      });

      return jsonResponse({ success: false, error: msg }, 502);
    }
  }

  if (action === 'cancel_appointment_event') {
    const appointmentId = String(body.appointmentId || '').trim();
    if (!isUuid(appointmentId)) {
      return jsonResponse({ error: 'appointmentId inválido.' }, 400);
    }

    const { data: apt } = await adminClient
      .from('appointments')
      .select('id, branch_id, professional_id, google_calendar_id, google_event_id')
      .eq('id', appointmentId)
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (!apt) {
      return jsonResponse({ error: 'Agendamento não encontrado nesta organização.' }, 404);
    }

    const canAccessBranch = await callerCanAccessBranch(
      adminClient,
      caller,
      organizationId,
      apt.branch_id ? String(apt.branch_id) : null
    );
    if (!canAccessBranch) {
      return jsonResponse({ error: 'Sem permissão para cancelar agendamentos desta filial.' }, 403);
    }

    if (!apt.google_event_id || !apt.google_calendar_id) {
      return jsonResponse({ success: true, skipped: true });
    }

    const tok = await getValidOrgAccessToken(adminClient, organizationId, envCreds);
    if (!tok.ok || !tok.accessToken) {
      await adminClient
        .from('appointments')
        .update({
          google_sync_status: 'sync_failed',
          google_sync_error: tok.error || 'Falha ao remover evento do Google Agenda.',
        })
        .eq('id', appointmentId);
      return jsonResponse({ success: false, error: tok.error }, 502);
    }

    const delRes = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        String(apt.google_calendar_id)
      )}/events/${encodeURIComponent(String(apt.google_event_id))}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${tok.accessToken}` } }
    );

    if (!delRes.ok && delRes.status !== 404 && delRes.status !== 410) {
      const errText = await delRes.text();
      await adminClient
        .from('appointments')
        .update({ google_sync_status: 'sync_failed', google_sync_error: errText.slice(0, 300) })
        .eq('id', appointmentId);
      return jsonResponse({ success: false, error: errText }, 502);
    }

    await adminClient
      .from('appointments')
      .update({
        google_sync_status: 'cancelled_external',
        google_sync_error: null,
        google_synced_at: new Date().toISOString(),
      })
      .eq('id', appointmentId);

    await adminClient.from('google_calendar_sync_logs').insert({
      organization_id: organizationId,
      professional_id: apt.professional_id,
      appointment_id: appointmentId,
      action: 'cancel_appointment_event',
      status: 'success',
      details: { google_calendar_id: apt.google_calendar_id, google_event_id: apt.google_event_id },
      actor_user_id: caller.userId,
      actor_email: caller.email || null,
    });

    return jsonResponse({ success: true, googleSyncStatus: 'cancelled_external' });
  }

  return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
});
