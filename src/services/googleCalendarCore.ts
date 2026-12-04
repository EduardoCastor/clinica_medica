// Pure multi-tenant Google Calendar business logic, crypto helpers, naming rules,
// event sanitization, and availability consolidation.
// Uses standard Web APIs (TextEncoder, crypto.subtle, Intl.DateTimeFormat) so it runs
// cleanly in Node 20+, Vite/Browser, Vitest/node:test, and Deno Edge Functions.

export const NEWTON_MUREB_ADMIN_EMAIL = 'admin@drnewtonmureb.com.br';
export const PROTECTED_AGENDA_CLINICA_NAME = 'AGENDA CLÍNICA';
export const DEFAULT_CLINIC_TIMEZONE = 'America/Sao_Paulo';

export interface GoogleCalendarListEntry {
  id: string;
  summary: string;
  description?: string;
  timeZone?: string;
  primary?: boolean;
  accessRole?: string;
}

export interface GoogleBusyEventInput {
  id?: string;
  status?: string;
  transparency?: string;
  summary?: string;
  start?: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end?: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
}

export interface AvailabilityRuleInput {
  branchId?: string | null;
  professionalId: string;
  dayOfWeek: number;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  breakStartTime?: string | null;
  breakEndTime?: string | null;
  slotIntervalMinutes?: number;
  isActive: boolean;
}

export interface TimeBlockInput {
  branchId?: string | null;
  professionalId: string;
  startTime: string; // ISO
  endTime: string; // ISO
  isActive?: boolean;
}

export interface ExistingAppointmentIntervalInput {
  id?: string;
  branchId?: string;
  professionalId: string;
  startTime: string; // ISO
  endTime: string; // ISO
  status: string;
}

export interface ConsolidatedSlot {
  inicio: string;
  fim: string;
  hora: string;
  horaFim: string;
}

export interface ConsolidatedAvailabilityResult {
  dateYmd: string;
  timeZone: string;
  slots: ConsolidatedSlot[];
  blockedReason?: string;
  conflictsEvaluated: {
    dbAppointmentsCount: number;
    dbBlocksCount: number;
    googleEventsCount: number;
  };
}

export interface EncryptedPayload {
  ciphertextBase64: string;
  ivBase64: string;
  keyVersion: number;
}

export interface GoogleOAuthStatePayload {
  organizationId: string;
  userId: string;
  expectedEmail?: string;
  returnOrigin?: string;
  nonce: string;
  iat: number;
  exp: number;
}

export interface GoogleAppointmentEventSource {
  appointmentId: string;
  patientName: string;
  serviceName?: string;
  professionalName?: string;
  branchName?: string;
  branchAddress?: string;
  appointmentType?: 'presencial' | 'telemedicina';
  startTime: string;
  endTime: string;
  timeZone?: string;
  patientPhone?: string;
}

export function normalizeTextForMatch(value: string | null | undefined): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function isProtectedAgendaClinicaName(summary: string | null | undefined): boolean {
  const norm = normalizeTextForMatch(summary);
  return norm === 'AGENDA CLINICA';
}

export function isProtectedNewtonMurebProfessional(params: {
  professionalName?: string | null;
  centralGoogleEmail?: string | null;
  existingCalendarName?: string | null;
  isProtectedMapping?: boolean;
}): boolean {
  if (params.isProtectedMapping) return true;
  if (isProtectedAgendaClinicaName(params.existingCalendarName)) return true;
  const email = String(params.centralGoogleEmail || '').trim().toLowerCase();
  const profNorm = normalizeTextForMatch(params.professionalName);
  if (email === NEWTON_MUREB_ADMIN_EMAIL && profNorm.includes('NEWTON MUREB')) {
    return true;
  }
  return false;
}

export function buildProfessionalCalendarName(
  fullName: string,
  options?: {
    centralGoogleEmail?: string | null;
    existingCalendarName?: string | null;
    isProtectedMapping?: boolean;
  }
): string {
  if (
    isProtectedNewtonMurebProfessional({
      professionalName: fullName,
      centralGoogleEmail: options?.centralGoogleEmail,
      existingCalendarName: options?.existingCalendarName,
      isProtectedMapping: options?.isProtectedMapping,
    })
  ) {
    return options?.existingCalendarName?.trim() || PROTECTED_AGENDA_CLINICA_NAME;
  }
  const cleanName = String(fullName || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return `AGENDA - ${cleanName || 'PROFISSIONAL'}`;
}

export function resolveExistingCalendarMatch(
  calendars: GoogleCalendarListEntry[],
  params: {
    professionalFullName: string;
    savedCalendarId?: string | null;
    savedCalendarName?: string | null;
    centralGoogleEmail?: string | null;
    isProtectedMapping?: boolean;
  }
): GoogleCalendarListEntry | null {
  if (!Array.isArray(calendars) || calendars.length === 0) return null;

  if (params.savedCalendarId) {
    const byId = calendars.find((c) => c.id === params.savedCalendarId);
    if (byId) return byId;
  }

  const protectedNewton = isProtectedNewtonMurebProfessional({
    professionalName: params.professionalFullName,
    centralGoogleEmail: params.centralGoogleEmail,
    existingCalendarName: params.savedCalendarName,
    isProtectedMapping: params.isProtectedMapping,
  });

  if (protectedNewton) {
    const agendaClinicaMatch = calendars.find((c) => isProtectedAgendaClinicaName(c.summary));
    if (agendaClinicaMatch) return agendaClinicaMatch;
  }

  const expectedSummaryNorm = normalizeTextForMatch(
    buildProfessionalCalendarName(params.professionalFullName, params)
  );
  const exactByExpected = calendars.find(
    (c) => normalizeTextForMatch(c.summary) === expectedSummaryNorm
  );
  if (exactByExpected) return exactByExpected;

  if (params.savedCalendarName) {
    const savedNorm = normalizeTextForMatch(params.savedCalendarName);
    const bySavedName = calendars.find((c) => normalizeTextForMatch(c.summary) === savedNorm);
    if (bySavedName) return bySavedName;
  }

  return null;
}

export function maskCalendarIdForDisplay(calendarId?: string | null): string {
  const raw = String(calendarId || '').trim();
  if (!raw) return '—';
  if (raw.includes('@')) {
    const [local, domain] = raw.split('@');
    if (local.length <= 6) return `${local.slice(0, 2)}***@${domain}`;
    return `${local.slice(0, 4)}***${local.slice(-2)}@${domain}`;
  }
  if (raw.length <= 10) return `${raw.slice(0, 3)}***`;
  return `${raw.slice(0, 6)}...${raw.slice(-4)}`;
}

export function buildGoogleCalendarEventPayload(source: GoogleAppointmentEventSource): {
  summary: string;
  description: string;
  location?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  extendedProperties: {
    private: Record<string, string>;
  };
} {
  const timeZone = source.timeZone || DEFAULT_CLINIC_TIMEZONE;
  const cleanPatient = String(source.patientName || 'Paciente').replace(/\s+/g, ' ').trim();
  const cleanService = String(source.serviceName || 'Consulta Médica').trim();
  const cleanProf = String(source.professionalName || 'Profissional').trim();
  const modalityLabel = source.appointmentType === 'telemedicina' ? 'Telemedicina' : 'Presencial';

  // Privacy-safe description: NEVER include CPF, RG, clinical history, CID, or internal diagnosis.
  const lines = [
    `Atendimento agendado via NexClin`,
    `Procedimento: ${cleanService}`,
    `Profissional: ${cleanProf}`,
    `Modalidade: ${modalityLabel}`,
  ];
  if (source.branchName) {
    lines.push(`Unidade: ${source.branchName}`);
  }
  if (source.patientPhone) {
    lines.push(`Contato: ${source.patientPhone}`);
  }

  const location =
    source.appointmentType === 'telemedicina'
      ? 'Atendimento Online (Telemedicina)'
      : source.branchAddress || source.branchName || undefined;

  return {
    summary: `Atendimento - ${cleanPatient}`,
    description: lines.join('\n'),
    ...(location ? { location } : {}),
    start: {
      dateTime: source.startTime,
      timeZone,
    },
    end: {
      dateTime: source.endTime,
      timeZone,
    },
    extendedProperties: {
      private: {
        nexclin_appointment_id: source.appointmentId,
      },
    },
  };
}

function getDatePartsInTimeZone(
  epochMs: number,
  timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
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
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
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

export function getTimeZoneOffsetMinutes(epochMs: number, timeZone: string): number {
  const parts = getDatePartsInTimeZone(epochMs, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  return Math.round((asUtc - epochMs) / 60000);
}

export function zonedDateTimeToUtcMs(
  dateYmd: string,
  timeHm: string,
  timeZone = DEFAULT_CLINIC_TIMEZONE
): number {
  const [y, m, d] = dateYmd.split('-').map(Number);
  const [hh, mm] = timeHm.split(':').map(Number);
  const wallUtc = Date.UTC(y || 1970, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  const offsetMin = getTimeZoneOffsetMinutes(wallUtc, timeZone);
  let utcMs = wallUtc - offsetMin * 60000;
  // Re-evaluate offset once around DST transitions
  const adjustedOffsetMin = getTimeZoneOffsetMinutes(utcMs, timeZone);
  if (adjustedOffsetMin !== offsetMin) {
    utcMs = wallUtc - adjustedOffsetMin * 60000;
  }
  return utcMs;
}

export function formatIsoWithTimeZoneOffset(
  dateYmd: string,
  timeHm: string,
  timeZone = DEFAULT_CLINIC_TIMEZONE
): string {
  const utcMs = zonedDateTimeToUtcMs(dateYmd, timeHm, timeZone);
  const offsetMin = getTimeZoneOffsetMinutes(utcMs, timeZone);
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const offH = String(Math.floor(absMin / 60)).padStart(2, '0');
  const offM = String(absMin % 60).padStart(2, '0');
  const [hh, mm] = timeHm.split(':');
  return `${dateYmd}T${String(hh || '00').padStart(2, '0')}:${String(mm || '00').padStart(2, '0')}:00${sign}${offH}:${offM}`;
}

export function getDayOfWeekFromYmd(dateYmd: string): number {
  const [y, m, d] = dateYmd.split('-').map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1, 12, 0, 0)).getUTCDay();
}

function hmToMinutes(hm: string): number {
  const [hh, mm] = hm.split(':').map(Number);
  return (hh || 0) * 60 + (mm || 0);
}

function minutesToHm(totalMinutes: number): string {
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function parseGoogleEventIntervalMs(
  event: GoogleBusyEventInput,
  timeZone = DEFAULT_CLINIC_TIMEZONE
): { startMs: number; endMs: number } | null {
  if (!event || event.status === 'cancelled' || event.transparency === 'transparent') {
    return null;
  }
  const startDt = event.start?.dateTime;
  const endDt = event.end?.dateTime;
  if (startDt && endDt) {
    const startMs = Date.parse(startDt);
    const endMs = Date.parse(endDt);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      return { startMs, endMs };
    }
  }
  const startDate = event.start?.date;
  const endDate = event.end?.date;
  if (startDate && endDate) {
    const startMs = zonedDateTimeToUtcMs(startDate, '00:00', timeZone);
    const endMs = zonedDateTimeToUtcMs(endDate, '00:00', timeZone);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      return { startMs, endMs };
    }
  }
  return null;
}

export function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function computeMultiTenantAvailableSlots(params: {
  dateYmd: string;
  branchId?: string | null;
  professionalId: string;
  durationMinutes: number;
  timeZone?: string;
  availabilityRules: AvailabilityRuleInput[];
  timeBlocks: TimeBlockInput[];
  appointments: ExistingAppointmentIntervalInput[];
  googleEvents: GoogleBusyEventInput[];
  excludeAppointmentId?: string;
  nowMs?: number;
  minLeadMinutes?: number;
}): ConsolidatedAvailabilityResult {
  const timeZone = params.timeZone || DEFAULT_CLINIC_TIMEZONE;
  const durationMinutes = Math.max(5, Number(params.durationMinutes) || 30);
  const dow = getDayOfWeekFromYmd(params.dateYmd);
  const nowMs = params.nowMs ?? Date.now();
  const minLeadMs = Math.max(0, params.minLeadMinutes ?? 0) * 60000;

  const activeRules = (params.availabilityRules || []).filter(
    (r) =>
      r.isActive !== false &&
      r.professionalId === params.professionalId &&
      r.dayOfWeek === dow &&
      (!r.branchId || !params.branchId || r.branchId === params.branchId)
  );

  // If the professional has configured rules in general across any day, enforce exact rule match for this day.
  const anyRuleForProf = (params.availabilityRules || []).some(
    (r) => r.isActive !== false && r.professionalId === params.professionalId
  );

  const effectiveRules: AvailabilityRuleInput[] =
    activeRules.length > 0
      ? activeRules
      : anyRuleForProf
        ? []
        : dow === 0
          ? []
          : [
              {
                branchId: params.branchId || null,
                professionalId: params.professionalId,
                dayOfWeek: dow,
                startTime: '08:00',
                endTime: dow === 6 ? '12:00' : '18:00',
                breakStartTime: dow === 6 ? null : '12:00',
                breakEndTime: dow === 6 ? null : '13:00',
                slotIntervalMinutes: Math.min(durationMinutes, 30),
                isActive: true,
              },
            ];

  if (effectiveRules.length === 0) {
    return {
      dateYmd: params.dateYmd,
      timeZone,
      slots: [],
      blockedReason: 'Profissional sem expediente configurado para esta data.',
      conflictsEvaluated: {
        dbAppointmentsCount: 0,
        dbBlocksCount: 0,
        googleEventsCount: 0,
      },
    };
  }

  // Collect all busy intervals (in UTC ms)
  const busyIntervals: Array<{ startMs: number; endMs: number }> = [];

  const relevantBlocks = (params.timeBlocks || []).filter(
    (b) =>
      b.isActive !== false &&
      b.professionalId === params.professionalId &&
      (!b.branchId || !params.branchId || b.branchId === params.branchId)
  );
  for (const b of relevantBlocks) {
    const startMs = Date.parse(b.startTime);
    const endMs = Date.parse(b.endTime);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      busyIntervals.push({ startMs, endMs });
    }
  }

  // Multi-branch conflict safety: check ALL non-cancelled appointments for this professional across ALL branches
  const relevantAppointments = (params.appointments || []).filter(
    (a) =>
      a.professionalId === params.professionalId &&
      a.status !== 'cancelled' &&
      (!params.excludeAppointmentId || a.id !== params.excludeAppointmentId)
  );
  for (const apt of relevantAppointments) {
    const startMs = Date.parse(apt.startTime);
    const endMs = Date.parse(apt.endTime);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      busyIntervals.push({ startMs, endMs });
    }
  }

  let googleEventsCount = 0;
  for (const ge of params.googleEvents || []) {
    const parsed = parseGoogleEventIntervalMs(ge, timeZone);
    if (parsed) {
      busyIntervals.push(parsed);
      googleEventsCount += 1;
    }
  }

  const slotsMap = new Map<string, ConsolidatedSlot>();

  for (const rule of effectiveRules) {
    const ruleStartMin = hmToMinutes(rule.startTime);
    const ruleEndMin = hmToMinutes(rule.endTime);
    const stepMin = Math.max(5, Number(rule.slotIntervalMinutes) || durationMinutes);
    const breakStartMin = rule.breakStartTime ? hmToMinutes(rule.breakStartTime) : null;
    const breakEndMin = rule.breakEndTime ? hmToMinutes(rule.breakEndTime) : null;

    for (let m = ruleStartMin; m + durationMinutes <= ruleEndMin; m += stepMin) {
      const slotEndMin = m + durationMinutes;
      if (
        breakStartMin !== null &&
        breakEndMin !== null &&
        breakEndMin > breakStartMin &&
        intervalsOverlap(m, slotEndMin, breakStartMin, breakEndMin)
      ) {
        continue;
      }

      const hora = minutesToHm(m);
      const horaFim = minutesToHm(slotEndMin);
      const slotStartMs = zonedDateTimeToUtcMs(params.dateYmd, hora, timeZone);
      const slotEndMs = slotStartMs + durationMinutes * 60000;

      if (slotStartMs < nowMs + minLeadMs) {
        continue;
      }

      const hasConflict = busyIntervals.some((busy) =>
        intervalsOverlap(slotStartMs, slotEndMs, busy.startMs, busy.endMs)
      );
      if (hasConflict) {
        continue;
      }

      if (!slotsMap.has(hora)) {
        slotsMap.set(hora, {
          inicio: formatIsoWithTimeZoneOffset(params.dateYmd, hora, timeZone),
          fim: formatIsoWithTimeZoneOffset(params.dateYmd, horaFim, timeZone),
          hora,
          horaFim,
        });
      }
    }
  }

  const slots = Array.from(slotsMap.values()).sort((a, b) => a.hora.localeCompare(b.hora));

  return {
    dateYmd: params.dateYmd,
    timeZone,
    slots,
    ...(slots.length === 0 ? { blockedReason: 'Nenhum horário disponível nesta data.' } : {}),
    conflictsEvaluated: {
      dbAppointmentsCount: relevantAppointments.length,
      dbBlocksCount: relevantBlocks.length,
      googleEventsCount,
    },
  };
}

// =============================================================================
// CRYPTOGRAPHY HELPERS (AES-256-GCM + HMAC-SHA256)
// =============================================================================

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return base64ToBytes(`${normalized}${pad}`);
}

async function deriveAes256Key(masterSecret: string): Promise<CryptoKey> {
  const raw = new TextEncoder().encode(masterSecret.trim());
  const digest = await crypto.subtle.digest('SHA-256', raw);
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSecretAesGcm(
  plaintext: string,
  masterSecret: string,
  keyVersion = 1
): Promise<EncryptedPayload> {
  if (!masterSecret || masterSecret.trim().length < 16) {
    throw new Error('GOOGLE_TOKENS_ENCRYPTION_KEY ausente ou muito curta (mínimo 16 caracteres).');
  }
  const key = await deriveAes256Key(masterSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
    ivBase64: bytesToBase64(iv),
    keyVersion,
  };
}

export async function decryptSecretAesGcm(
  ciphertextBase64: string,
  ivBase64: string,
  masterSecret: string
): Promise<string> {
  if (!masterSecret || masterSecret.trim().length < 16) {
    throw new Error('GOOGLE_TOKENS_ENCRYPTION_KEY ausente ou muito curta.');
  }
  const key = await deriveAes256Key(masterSecret);
  const ivBytes = base64ToBytes(ivBase64);
  const cipherBytes = base64ToBytes(ciphertextBase64);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(ivBytes) },
    key,
    new Uint8Array(cipherBytes)
  );
  return new TextDecoder().decode(plainBuffer);
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signOAuthState(
  payload: GoogleOAuthStatePayload,
  hmacSecret: string
): Promise<string> {
  if (!hmacSecret || hmacSecret.trim().length < 16) {
    throw new Error('Segredo de assinatura OAuth ausente ou muito curto.');
  }
  const bodyB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await importHmacKey(hmacSecret);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(bodyB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuffer));
  return `${bodyB64}.${sigB64}`;
}

export async function verifyOAuthState(
  token: string,
  hmacSecret: string,
  nowMs = Date.now()
): Promise<{ valid: boolean; payload?: GoogleOAuthStatePayload; error?: string }> {
  try {
    if (!token || !token.includes('.')) {
      return { valid: false, error: 'Parâmetro state OAuth malformado.' };
    }
    const [bodyB64, sigB64] = token.split('.');
    if (!bodyB64 || !sigB64) {
      return { valid: false, error: 'Parâmetro state OAuth incompleto.' };
    }

    const key = await importHmacKey(hmacSecret);
    const expectedSigBuffer = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(bodyB64)
    );
    const expectedSigB64 = bytesToBase64Url(new Uint8Array(expectedSigBuffer));
    if (!timingSafeEqualStrings(sigB64, expectedSigB64)) {
      return { valid: false, error: 'Assinatura HMAC do state OAuth inválida.' };
    }

    const payloadJson = new TextDecoder().decode(base64UrlToBytes(bodyB64));
    const parsed = JSON.parse(payloadJson) as GoogleOAuthStatePayload;
    if (!parsed.organizationId || !parsed.userId || !parsed.nonce) {
      return { valid: false, error: 'Dados obrigatórios ausentes no state OAuth.' };
    }
    if (typeof parsed.exp !== 'number' || nowMs > parsed.exp) {
      return { valid: false, error: 'Sessão OAuth expirada. Inicie a conexão novamente.' };
    }

    return { valid: true, payload: parsed };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Falha ao validar state OAuth.',
    };
  }
}
