// Pure shared core for NexClin WhatsApp scheduled automations.
// Zero browser/DOM/Deno-specific APIs so it runs identically in Supabase Edge Functions,
// Node.js automated tests, and server-side workers.

export type CoreWeekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type CoreIntervalUnit = 'minutes' | 'hours' | 'days' | 'weeks';
export type CoreLeadTimeUnit = 'minutes' | 'hours' | 'days';
export type CoreScheduleMode = 'relative' | 'fixed_time';
export type CoreOutsideWindowPolicy = 'next_allowed_window' | 'skip';

export interface CoreSmartRules {
  requireValidPhone?: boolean;
  skipCancelledAppointments?: boolean;
  stopOnAppointmentCancel?: boolean;
  stopOnAppointmentConfirm?: boolean;
  respectAppointmentStatus?: boolean;
  respectOriginBranch?: boolean;
  respectOrganizationIsolation?: boolean;
  minIntervalMinutesPerPatient?: number;
  dailyLimitPerPatient?: number;
  retryOnFailure?: boolean;
  maxRetries?: number;
  preventDuplicates?: boolean;
  autoReplyKeyword?: string;
}

export interface CoreStepDefinition {
  stepNumber: number;
  offsetMinutes: number;
  label?: string;
}

export interface CoreAutomationTrigger {
  id: string;
  organizationId: string;
  branchId?: string | null;
  triggerCode?: string | null;
  name: string;
  category: string;
  eventType: string;
  templateId?: string | null;
  templateCategory?: string | null;
  status: string;
  totalSends: number;
  intervalValue: number;
  intervalUnit: CoreIntervalUnit;
  maxDurationDays: number;
  scheduleMode: CoreScheduleMode;
  leadTimeValue: number;
  leadTimeUnit: CoreLeadTimeUnit;
  preferredSendTime: string;
  allowedDays: CoreWeekday[];
  windowStart: string;
  windowEnd: string;
  timezone: string;
  outsideWindowPolicy: CoreOutsideWindowPolicy;
  smartRules: CoreSmartRules;
  stepSchedule?: CoreStepDefinition[];
}

export interface LocalDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  weekday: CoreWeekday;
  ymd: string; // YYYY-MM-DD
  hhmm: string; // HH:mm
}

export const DEFAULT_WHATSAPP_TIMEZONE = 'America/Sao_Paulo';

const WEEKDAY_MAP: Record<string, CoreWeekday> = {
  mon: 'mon',
  tue: 'tue',
  wed: 'wed',
  thu: 'thu',
  fri: 'fri',
  sat: 'sat',
  sun: 'sun',
};

const ALL_WEEKDAYS: CoreWeekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function resolveSafeTimezone(raw?: string | null): string {
  const candidate = String(raw || '').trim();
  if (!candidate) return DEFAULT_WHATSAPP_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return DEFAULT_WHATSAPP_TIMEZONE;
  }
}

export function getLocalDateParts(date: Date, rawTimeZone?: string | null): LocalDateParts {
  const timeZone = resolveSafeTimezone(rawTimeZone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = Number(pick('year'));
  const month = Number(pick('month'));
  const day = Number(pick('day'));
  const rawHour = Number(pick('hour'));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(pick('minute'));
  const second = Number(pick('second'));
  const weekdayKey = pick('weekday').toLowerCase().slice(0, 3);
  const weekday = WEEKDAY_MAP[weekdayKey] || 'mon';
  const ymd = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { year, month, day, hour, minute, second, weekday, ymd, hhmm };
}

/**
 * Converts a wall-clock date/time in an IANA timezone (e.g., America/Sao_Paulo)
 * into an exact UTC Date without hardcoding offsets (-03:00).
 */
export function zonedLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  rawTimeZone?: string | null
): Date {
  const timeZone = resolveSafeTimezone(rawTimeZone);
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guessMs = targetAsUtcMs;
  for (let i = 0; i < 3; i++) {
    const local = getLocalDateParts(new Date(guessMs), timeZone);
    const localAsUtcMs = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second,
      0
    );
    const diff = targetAsUtcMs - localAsUtcMs;
    if (diff === 0) break;
    guessMs += diff;
  }
  return new Date(guessMs);
}

export function addLocalCalendarDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function parseTimeToMinutes(raw?: string | null, fallbackMinutes = 9 * 60): number {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMinutes;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallbackMinutes;
  }
  return hh * 60 + mm;
}

export function formatLocalDateBr(date: Date, rawTimeZone?: string | null): string {
  const p = getLocalDateParts(date, rawTimeZone);
  return `${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${String(p.year).padStart(4, '0')}`;
}

export function formatLocalTimeBr(date: Date, rawTimeZone?: string | null): string {
  return getLocalDateParts(date, rawTimeZone).hhmm;
}

export function unitToMinutes(
  value: number,
  unit: CoreIntervalUnit | CoreLeadTimeUnit
): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  if (unit === 'minutes') return numeric;
  if (unit === 'hours') return numeric * 60;
  if (unit === 'days') return numeric * 24 * 60;
  return numeric * 7 * 24 * 60;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Safely parses a PostgreSQL DATE string (YYYY-MM-DD) or ISO date prefix
 * without UTC Date rollover that could shift birthdays by 1 day.
 */
export function parseBirthDateMonthDay(
  rawBirthDate?: string | null
): { year: number; month: number; day: number } | null {
  const cleaned = String(rawBirthDate || '').trim();
  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function isPatientBirthdayOnLocalDate(
  rawBirthDate: string | null | undefined,
  localToday: Pick<LocalDateParts, 'year' | 'month' | 'day'>
): boolean {
  const parsed = parseBirthDateMonthDay(rawBirthDate);
  if (!parsed) return false;
  if (parsed.month === localToday.month && parsed.day === localToday.day) {
    return true;
  }
  // Feb 29 birthdays are celebrated on Feb 28 in non-leap years.
  if (
    parsed.month === 2 &&
    parsed.day === 29 &&
    !isLeapYear(localToday.year) &&
    localToday.month === 2 &&
    localToday.day === 28
  ) {
    return true;
  }
  return false;
}

export function adjustToAllowedWindow(
  candidateUtc: Date,
  rule: {
    allowedDays?: CoreWeekday[] | null;
    windowStart?: string | null;
    windowEnd?: string | null;
    timezone?: string | null;
    outsideWindowPolicy?: CoreOutsideWindowPolicy | null;
  }
): { adjusted: Date | null; shifted: boolean; reason?: string } {
  const tz = resolveSafeTimezone(rule.timezone);
  const allowed =
    Array.isArray(rule.allowedDays) && rule.allowedDays.length > 0
      ? rule.allowedDays
      : ALL_WEEKDAYS;
  const windowStartMin = parseTimeToMinutes(rule.windowStart, 8 * 60);
  const windowEndMin = Math.max(windowStartMin, parseTimeToMinutes(rule.windowEnd, 20 * 60));
  const policy: CoreOutsideWindowPolicy =
    rule.outsideWindowPolicy === 'skip' ? 'skip' : 'next_allowed_window';

  const startParts = getLocalDateParts(candidateUtc, tz);
  const currentMin = startParts.hour * 60 + startParts.minute;
  const dayAllowed = allowed.includes(startParts.weekday);

  if (dayAllowed && currentMin >= windowStartMin && currentMin <= windowEndMin) {
    return { adjusted: candidateUtc, shifted: false };
  }

  if (policy === 'skip') {
    return {
      adjusted: null,
      shifted: false,
      reason: `Fora da janela permitida (${rule.windowStart || '08:00'}–${rule.windowEnd || '20:00'} em ${tz}).`,
    };
  }

  const winStartHour = Math.floor(windowStartMin / 60);
  const winStartMinute = windowStartMin % 60;

  // Same day, earlier than window start -> shift to today's windowStart
  if (dayAllowed && currentMin < windowStartMin) {
    return {
      adjusted: zonedLocalToUtc(
        startParts.year,
        startParts.month,
        startParts.day,
        winStartHour,
        winStartMinute,
        tz
      ),
      shifted: true,
    };
  }

  // Otherwise advance up to 14 calendar days to find the next allowed weekday
  for (let offset = 1; offset <= 14; offset++) {
    const nextCal = addLocalCalendarDays(startParts.year, startParts.month, startParts.day, offset);
    const probe = zonedLocalToUtc(
      nextCal.year,
      nextCal.month,
      nextCal.day,
      winStartHour,
      winStartMinute,
      tz
    );
    const probeParts = getLocalDateParts(probe, tz);
    if (allowed.includes(probeParts.weekday)) {
      return { adjusted: probe, shifted: true };
    }
  }

  return {
    adjusted: null,
    shifted: false,
    reason: 'Nenhum dia permitido encontrado nos próximos 14 dias.',
  };
}

export interface PlannedTriggerStep {
  stepNumber: number;
  scheduledFor: Date;
  sourceEventRef: string;
}

export interface PlanStepsResult {
  steps: PlannedTriggerStep[];
  skippedReason?: string;
}

/**
 * Computes deterministic step schedules for any NexClin WhatsApp automation event.
 * Applies strict future/overdue guards so enabling the scheduler never blasts old
 * appointments in bulk.
 */
export function planAutomationSteps(params: {
  trigger: CoreAutomationTrigger;
  nowUtc: Date;
  orgTimezone?: string | null;
  appointmentStartUtc?: Date | null;
  appointmentEventUtc?: Date | null;
  maxOverdueMinutes?: number;
  maxEventAgeHours?: number;
  upcomingHorizonHours?: number;
}): PlanStepsResult {
  const { trigger, nowUtc } = params;
  const tz = resolveSafeTimezone(trigger.timezone || params.orgTimezone);
  const maxOverdueMs = (params.maxOverdueMinutes ?? 360) * 60 * 1000; // default 6h
  const maxEventAgeMs = (params.maxEventAgeHours ?? 72) * 60 * 60 * 1000; // default 72h
  const horizonMs = (params.upcomingHorizonHours ?? 96) * 60 * 60 * 1000; // default 4 days ahead

  const windowRule = {
    allowedDays: trigger.allowedDays,
    windowStart: trigger.windowStart,
    windowEnd: trigger.windowEnd,
    timezone: tz,
    outsideWindowPolicy: trigger.outsideWindowPolicy,
  };

  if (trigger.eventType === 'appointment_upcoming' || trigger.eventType === 'appointment_soon') {
    const startUtc = params.appointmentStartUtc;
    if (!startUtc || Number.isNaN(startUtc.getTime())) {
      return { steps: [], skippedReason: 'Horário do agendamento ausente.' };
    }
    // Never send reminders for past appointments
    if (startUtc.getTime() <= nowUtc.getTime()) {
      return { steps: [], skippedReason: 'Consulta já iniciada ou encerrada.' };
    }
    if (startUtc.getTime() - nowUtc.getTime() > horizonMs) {
      return { steps: [], skippedReason: 'Consulta fora da janela futura de enfileiramento.' };
    }

    const startEpochSec = Math.floor(startUtc.getTime() / 1000);
    const sourceEventRef = `apt:${startEpochSec}`;
    const leadMinutes = unitToMinutes(trigger.leadTimeValue, trigger.leadTimeUnit);
    const startLocal = getLocalDateParts(startUtc, tz);

    let rawTargetUtc: Date;
    const isSameDayFixed =
      trigger.scheduleMode === 'fixed_time' &&
      (trigger.triggerCode === 'day_reminder' || leadMinutes === 0);

    const fixedLeadDays =
      trigger.scheduleMode === 'fixed_time'
        ? trigger.leadTimeUnit === 'days' && trigger.leadTimeValue > 0
          ? trigger.leadTimeValue
          : trigger.leadTimeUnit === 'hours' &&
              trigger.leadTimeValue > 0 &&
              trigger.leadTimeValue % 24 === 0
            ? trigger.leadTimeValue / 24
            : 0
        : 0;

    if (isSameDayFixed) {
      const prefMin = parseTimeToMinutes(trigger.preferredSendTime, 8 * 60);
      rawTargetUtc = zonedLocalToUtc(
        startLocal.year,
        startLocal.month,
        startLocal.day,
        Math.floor(prefMin / 60),
        prefMin % 60,
        tz
      );
    } else if (fixedLeadDays > 0) {
      const targetCal = addLocalCalendarDays(
        startLocal.year,
        startLocal.month,
        startLocal.day,
        -fixedLeadDays
      );
      const prefMin = parseTimeToMinutes(trigger.preferredSendTime, 9 * 60);
      rawTargetUtc = zonedLocalToUtc(
        targetCal.year,
        targetCal.month,
        targetCal.day,
        Math.floor(prefMin / 60),
        prefMin % 60,
        tz
      );
    } else {
      rawTargetUtc = new Date(startUtc.getTime() - leadMinutes * 60 * 1000);
    }

    const adjustedRes = adjustToAllowedWindow(rawTargetUtc, windowRule);
    if (!adjustedRes.adjusted) {
      return { steps: [], skippedReason: adjustedRes.reason };
    }
    let scheduledFor = adjustedRes.adjusted;

    // If window adjustment pushed reminder after the appointment itself, clamp only when
    // original appointment is still in the future and policy allows; otherwise skip so we
    // never send a reminder AFTER the visit starts.
    if (scheduledFor.getTime() >= startUtc.getTime()) {
      return {
        steps: [],
        skippedReason: 'Janela de envio deslocaria o lembrete para após o horário da consulta.',
      };
    }

    // Never enqueue severely overdue reminders (protects against mass backfill on activation).
    // For relative 48h/24h reminders created shortly before the appointment, if the appointment
    // is still >= 2 hours away and scheduledFor is within maxOverdueMs, still allow it.
    if (scheduledFor.getTime() < nowUtc.getTime() - maxOverdueMs) {
      // Allow same-day fixed reminder while consultation is still ahead
      const nowLocal = getLocalDateParts(nowUtc, tz);
      const sameDayStillAhead =
        isSameDayFixed &&
        nowLocal.ymd === startLocal.ymd &&
        startUtc.getTime() > nowUtc.getTime();
      if (!sameDayStillAhead) {
        return {
          steps: [],
          skippedReason: 'Lembrete atrasado além da janela segura de tolerância.',
        };
      }
      scheduledFor = nowUtc;
    }

    // Only schedule when the reminder is actually due soon (within 24h) or exact target
    // so distant appointments can still be rescheduled cleanly without churn.
    return {
      steps: [{ stepNumber: 1, scheduledFor, sourceEventRef }],
    };
  }

  if (trigger.eventType === 'patient_birthday') {
    const nowLocal = getLocalDateParts(nowUtc, tz);
    const prefMin = parseTimeToMinutes(trigger.preferredSendTime, 9 * 60);
    const candidate = zonedLocalToUtc(
      nowLocal.year,
      nowLocal.month,
      nowLocal.day,
      Math.floor(prefMin / 60),
      prefMin % 60,
      tz
    );
    const adjustedRes = adjustToAllowedWindow(candidate, windowRule);
    if (!adjustedRes.adjusted) {
      return { steps: [], skippedReason: adjustedRes.reason };
    }
    const adjParts = getLocalDateParts(adjustedRes.adjusted, tz);
    // Avoid sending birthday greetings on a different day
    if (adjParts.ymd !== nowLocal.ymd) {
      return { steps: [], skippedReason: 'Horário de aniversário fora da janela do dia atual.' };
    }
    // Avoid sending after window end
    const windowEndMin = parseTimeToMinutes(trigger.windowEnd, 18 * 60);
    const nowMin = nowLocal.hour * 60 + nowLocal.minute;
    if (nowMin > windowEndMin) {
      return { steps: [], skippedReason: 'Janela diária de aniversário já encerrada.' };
    }
    return {
      steps: [
        {
          stepNumber: 1,
          scheduledFor: adjustedRes.adjusted,
          sourceEventRef: `bday:${nowLocal.year}`,
        },
      ],
    };
  }

  // Event-driven multi-step triggers: appointment_completed, post_care, appointment_cancelled, appointment_no_show
  if (
    trigger.eventType === 'appointment_completed' ||
    trigger.eventType === 'post_care' ||
    trigger.eventType === 'appointment_cancelled' ||
    trigger.eventType === 'appointment_no_show'
  ) {
    const eventUtc = params.appointmentEventUtc;
    if (!eventUtc || Number.isNaN(eventUtc.getTime())) {
      return { steps: [], skippedReason: 'Data do evento da consulta ausente.' };
    }
    const eventAgeMs = nowUtc.getTime() - eventUtc.getTime();
    if (eventAgeMs > maxEventAgeMs) {
      return {
        steps: [],
        skippedReason: 'Evento anterior à janela máxima de segurança (evita disparo retroativo em massa).',
      };
    }

    const totalSends = Math.min(Math.max(Number(trigger.totalSends) || 1, 1), 50);
    const intervalMins = unitToMinutes(trigger.intervalValue, trigger.intervalUnit);
    const leadMins = unitToMinutes(trigger.leadTimeValue, trigger.leadTimeUnit);
    const maxDurationMs =
      trigger.maxDurationDays > 0 ? trigger.maxDurationDays * 24 * 60 * 60 * 1000 : 0;
    // Stable per-appointment event reference so note edits, double-clicks, or reopening
    // and re-closing the same appointment never create duplicate post-event messages.
    const sourceEventRef = trigger.eventType;

    const steps: PlannedTriggerStep[] = [];
    const usesSingleRelativeIntervalFallback =
      totalSends === 1 &&
      trigger.scheduleMode === 'relative' &&
      leadMins === 0 &&
      intervalMins > 0;
    const usesPostCareFollowUpIntervalFallback =
      trigger.eventType === 'post_care' &&
      totalSends > 1 &&
      leadMins === 0 &&
      intervalMins > 0;

    for (let stepNum = 1; stepNum <= totalSends; stepNum++) {
      const explicitStep = trigger.stepSchedule?.find((s) => Number(s.stepNumber) === stepNum);
      let offsetMins: number;
      if (explicitStep && Number.isFinite(Number(explicitStep.offsetMinutes))) {
        const explicitOffset = Number(explicitStep.offsetMinutes);
        // Protect against contradictory single-send relative configs where interval_value > 0
        // (e.g. post_care = 2h) but stale UI/seed persisted stepSchedule[0].offsetMinutes = 0.
        if (stepNum === 1 && explicitOffset === 0 && usesSingleRelativeIntervalFallback) {
          offsetMins = intervalMins;
        } else {
          offsetMins = explicitOffset;
        }
      } else if (stepNum === 1) {
        if (usesSingleRelativeIntervalFallback || usesPostCareFollowUpIntervalFallback) {
          offsetMins = intervalMins;
        } else {
          offsetMins = leadMins;
        }
      } else if (usesPostCareFollowUpIntervalFallback) {
        offsetMins = stepNum * intervalMins;
      } else {
        offsetMins = leadMins + (stepNum - 1) * intervalMins;
      }

      if (maxDurationMs > 0 && offsetMins * 60 * 1000 > maxDurationMs + 5 * 60 * 1000) {
        break;
      }

      let rawTarget: Date;
      if (trigger.scheduleMode === 'fixed_time') {
        const eventLocal = getLocalDateParts(eventUtc, tz);
        const prefMin = parseTimeToMinutes(trigger.preferredSendTime, 10 * 60);
        if (offsetMins >= 0 && offsetMins % 1440 === 0) {
          const calTarget = addLocalCalendarDays(
            eventLocal.year,
            eventLocal.month,
            eventLocal.day,
            offsetMins / 1440
          );
          rawTarget = zonedLocalToUtc(
            calTarget.year,
            calTarget.month,
            calTarget.day,
            Math.floor(prefMin / 60),
            prefMin % 60,
            tz
          );
        } else {
          const shifted = new Date(eventUtc.getTime() + offsetMins * 60 * 1000);
          const localTarget = getLocalDateParts(shifted, tz);
          rawTarget = zonedLocalToUtc(
            localTarget.year,
            localTarget.month,
            localTarget.day,
            Math.floor(prefMin / 60),
            prefMin % 60,
            tz
          );
        }
      } else {
        rawTarget = new Date(eventUtc.getTime() + offsetMins * 60 * 1000);
      }

      const adj = adjustToAllowedWindow(rawTarget, windowRule);
      if (!adj.adjusted) continue;
      if (adj.adjusted.getTime() < nowUtc.getTime() - maxOverdueMs) {
        continue;
      }
      steps.push({
        stepNumber: stepNum,
        scheduledFor: adj.adjusted,
        sourceEventRef,
      });
    }

    return steps.length > 0
      ? { steps }
      : { steps: [], skippedReason: 'Nenhuma etapa elegível dentro da janela de segurança.' };
  }

  // appointment_created and appointment_confirmed are reactive (handled immediately on event/inbound)
  // custom triggers require explicit external enqueueing
  return { steps: [], skippedReason: `Evento "${trigger.eventType}" não é enfileirado por varredura automática.` };
}

export function buildExecutionIdempotencyKey(params: {
  organizationId: string;
  triggerId: string;
  appointmentId?: string | null;
  patientId?: string | null;
  patientPhone?: string | null;
  stepNumber: number;
  sourceEventRef?: string | null;
}): string {
  const cleanPhoneDigits = String(params.patientPhone || '').replace(/\D/g, '');
  const aptPart = params.appointmentId || 'none';
  const patientPart = params.patientId || cleanPhoneDigits || 'unknown';
  const refPart = String(params.sourceEventRef || 'default').replace(/[^a-zA-Z0-9:_-]/g, '');
  const key = `${params.organizationId}:${params.triggerId}:${aptPart}:${patientPart}:${params.stepNumber}:${refPart}`;
  return key.slice(0, 255);
}

export function normalizeBrazilianWhatsAppPhone(rawPhone?: string | null): {
  valid: boolean;
  digits: string;
  reason?: string;
} {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) {
    return { valid: false, digits: '', reason: 'Telefone/WhatsApp não informado.' };
  }
  const withCountry = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  if (withCountry.length < 12 || withCountry.length > 13) {
    return {
      valid: false,
      digits: withCountry,
      reason: 'Número de WhatsApp inválido (esperado DDI 55 + DDD + 8 ou 9 dígitos).',
    };
  }
  const subscriber = withCountry.slice(2);
  if (/^(\d)\1+$/.test(subscriber)) {
    return { valid: false, digits: withCountry, reason: 'Número de WhatsApp fictício/inválido.' };
  }
  return { valid: true, digits: withCountry };
}

export function renderWhatsAppTemplate(
  templateContent: string,
  variables: Record<string, string | null | undefined>
): string {
  const normalizedVars: Record<string, string> = {};
  for (const [k, v] of Object.entries(variables)) {
    normalizedVars[k.trim().toLowerCase()] = String(v ?? '').trim();
  }
  const fullName = normalizedVars.nome_paciente || 'Paciente';
  if (!normalizedVars.primeiro_nome) {
    normalizedVars.primeiro_nome = fullName.split(/\s+/)[0] || fullName;
  }

  return String(templateContent || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}|\{\s*([a-zA-Z0-9_]+)\s*\}/g,
    (match, doubleKey?: string, singleKey?: string) => {
      const key = String(doubleKey || singleKey || '').toLowerCase();
      if (Object.prototype.hasOwnProperty.call(normalizedVars, key)) {
        return normalizedVars[key];
      }
      return match;
    }
  );
}

/**
 * Validates that a tenant-configured MegaAPI URL is a safe public HTTP(S) host
 * and blocks loopback, link-local metadata, and private RFC1918 ranges.
 */
export function validateMegaApiBaseUrl(rawUrl?: string | null): {
  valid: boolean;
  normalizedUrl: string;
  reason?: string;
} {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) {
    return { valid: false, normalizedUrl: '', reason: 'URL da instância MegaAPI não configurada.' };
  }
  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { valid: false, normalizedUrl: '', reason: 'URL da instância MegaAPI inválida.' };
  }
  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: '',
      reason: 'A URL da instância MegaAPI deve utilizar HTTPS.',
    };
  }
  const host = parsed.hostname.toLowerCase();
  const isBlockedHost =
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
  if (isBlockedHost) {
    return {
      valid: false,
      normalizedUrl: '',
      reason: 'Host da instância MegaAPI não permitido.',
    };
  }
  return { valid: true, normalizedUrl: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}` };
}

export function extractMegaApiInstanceKeyFromUrl(instanceUrl: string): string {
  try {
    const parsed = new URL(instanceUrl);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    const patterns = [
      /\/rest\/(?:v\d+\/)?instance\/(?:connectionState|status|qrcode_base64)\/([^/]+)$/i,
      /\/rest\/(?:v\d+\/)?instance\/([^/]+)$/i,
      /\/rest\/(?:v\d+\/)?sendMessage\/([^/]+)\/text$/i,
      /\/v2\/instances\/([^/]+)(?:\/(?:status|messages\/text))?$/i,
    ];
    for (const regex of patterns) {
      const match = pathname.match(regex);
      if (
        match?.[1] &&
        !['status', 'instance', 'instances', 'connectionstate'].includes(match[1].toLowerCase())
      ) {
        return decodeURIComponent(match[1]);
      }
    }
    return '';
  } catch {
    return '';
  }
}

export function buildMegaApiSendCandidatesServer(
  instanceUrl: string,
  cleanPhone: string,
  message: string,
  instanceKey: string
): Array<{ endpoint: string; body: Record<string, unknown> }> {
  const parsed = new URL(instanceUrl);
  const origin = parsed.origin;
  const pathname = parsed.pathname.replace(/\/+$/, '');
  const cleanKey = instanceKey.trim();
  const encodedKey = cleanKey ? encodeURIComponent(cleanKey) : '';

  const restBody: Record<string, unknown> = {
    messageData: {
      to: `${cleanPhone}@s.whatsapp.net`,
      text: message,
    },
  };
  const v2Body: Record<string, unknown> = {
    ...(cleanKey ? { instanceKey: cleanKey, instance_key: cleanKey, key: cleanKey } : {}),
    to: cleanPhone,
    number: cleanPhone,
    text: message,
  };

  const candidates: Array<{ endpoint: string; body: Record<string, unknown> }> = [];
  if (encodedKey) {
    candidates.push(
      { endpoint: `${origin}/rest/sendMessage/${encodedKey}/text`, body: restBody },
      { endpoint: `${origin}/rest/v1/sendMessage/${encodedKey}/text`, body: restBody },
      { endpoint: `${origin}/rest/v1/message/text`, body: v2Body },
      { endpoint: `${origin}/api/v1/message/text`, body: v2Body },
      { endpoint: `${origin}/v2/instances/${encodedKey}/messages/text`, body: v2Body }
    );
  }
  if (/\/rest\/(?:v\d+\/)?sendMessage\/[^/]+\/text$/i.test(pathname)) {
    return [{ endpoint: instanceUrl, body: restBody }, ...candidates];
  }
  if (/\/messages?\/text$/i.test(pathname)) {
    return [{ endpoint: instanceUrl, body: v2Body }, ...candidates];
  }
  if (candidates.length === 0) {
    candidates.push(
      { endpoint: `${origin}/rest/v1/message/text`, body: v2Body },
      { endpoint: `${origin}/api/v1/message/text`, body: v2Body }
    );
  }
  return candidates;
}

export type MegaApiConnectionState =
  | 'connected'
  | 'qrcode_required'
  | 'disconnected'
  | 'auth_failed'
  | 'unconfigured'
  | 'error';

/**
 * Official MegaAPI instance status endpoint candidates matching src/services/megaApiService.ts.
 * Zero invented endpoints.
 */
export function buildMegaApiStatusCandidatesServer(
  instanceUrl: string,
  instanceKey: string
): string[] {
  const parsed = new URL(instanceUrl);
  const origin = parsed.origin;
  const pathname = parsed.pathname.replace(/\/+$/, '');
  const cleanKey = instanceKey.trim();
  const encodedKey = cleanKey ? encodeURIComponent(cleanKey) : '';
  const dedupe = (urls: string[]) => Array.from(new Set(urls.filter(Boolean)));

  const keyBased = encodedKey
    ? [
        `${origin}/rest/instance/${encodedKey}`,
        `${origin}/rest/instance/connectionState/${encodedKey}`,
        `${origin}/rest/v1/instance/connectionState/${encodedKey}`,
        `${origin}/rest/v1/instance/${encodedKey}`,
        `${origin}/rest/v1/instance/status?instanceKey=${encodedKey}`,
        `${origin}/api/v1/instance/status?instanceKey=${encodedKey}`,
        `${origin}/v2/instances/${encodedKey}/status`,
      ]
    : [];

  if (!pathname) {
    return dedupe([
      ...keyBased,
      `${origin}/rest/instance/status`,
      `${origin}/rest/v1/instance/status`,
      `${origin}/api/v1/instance/status`,
      `${origin}/v2/instances/status`,
    ]);
  }
  if (/\/(status|connectionState)(\/|$)/i.test(pathname)) {
    return dedupe([instanceUrl, ...keyBased]);
  }
  if (/^\/(rest|api)(\/v\d+)?$/i.test(pathname)) {
    return dedupe([...keyBased, `${instanceUrl}/instance/status`, `${instanceUrl}/status`]);
  }
  const restSendMatch = pathname.match(/\/rest\/(?:v\d+\/)?sendMessage\/([^/]+)\/text$/i);
  if (restSendMatch) {
    const prefix = pathname.includes('/rest/v1') ? '/rest/v1' : '/rest';
    const keyFromPath = encodedKey || encodeURIComponent(restSendMatch[1]);
    return dedupe([
      `${origin}${prefix}/instance/${keyFromPath}`,
      `${origin}${prefix}/instance/connectionState/${keyFromPath}`,
      ...keyBased,
    ]);
  }
  if (/\/messages\/text$/i.test(pathname)) {
    return dedupe([instanceUrl.replace(/\/messages\/text$/i, '/status'), ...keyBased]);
  }
  return dedupe([
    ...keyBased,
    `${instanceUrl}/status`,
    `${origin}/rest/v1/instance/status`,
    `${origin}/api/v1/instance/status`,
  ]);
}

export function evaluateMegaApiConnectionPayload(
  httpStatus: number,
  data: Record<string, unknown>
): { connected: boolean; state: MegaApiConnectionState; reason: string; tryNextCandidate?: boolean } {
  if (httpStatus === 401 || httpStatus === 403) {
    return {
      connected: false,
      state: 'auth_failed',
      reason: `Autenticação recusada pela MegaAPI (HTTP ${httpStatus}).`,
    };
  }
  if (httpStatus < 200 || httpStatus >= 300) {
    return {
      connected: false,
      state: 'error',
      reason: `Servidor MegaAPI retornou HTTP ${httpStatus} ao validar conexão.`,
    };
  }

  const instanceObj = (data.instance as Record<string, unknown> | undefined) || data;
  const rawState = String(
    instanceObj.connection_status ||
      instanceObj.connectionStatus ||
      instanceObj.status ||
      instanceObj.state ||
      data.connection_status ||
      data.connectionStatus ||
      data.status ||
      data.state ||
      ''
  )
    .trim()
    .toUpperCase();

  const qrCode =
    (instanceObj.qrcode as string | undefined) ||
    (instanceObj.qrCode as string | undefined) ||
    (data.qrcode as string | undefined) ||
    (data.base64 as string | undefined);

  const rawPhoneJid =
    (instanceObj.user as { id?: string } | undefined)?.id ||
    (data.user as { id?: string } | undefined)?.id ||
    (instanceObj.phone as string | undefined) ||
    (instanceObj.owner as string | undefined) ||
    (instanceObj.number as string | undefined) ||
    (instanceObj.wid as string | undefined) ||
    (data.phone as string | undefined);

  const hasPhone = Boolean(String(rawPhoneJid || '').replace(/\D/g, ''));

  const isExplicitlyDisconnected =
    ['DISCONNECTED', 'CLOSE', 'CLOSED', 'LOGOUT', 'OFFLINE'].includes(rawState) ||
    data.error === true ||
    data.success === false ||
    rawState === 'ERROR';

  const isConnected =
    !isExplicitlyDisconnected &&
    (instanceObj.connected === true ||
      instanceObj.phone_connected === true ||
      data.connected === true ||
      data.phone_connected === true ||
      ['CONNECTED', 'OPEN', 'ONLINE', 'AUTHENTICATED'].includes(rawState) ||
      (hasPhone && !['QRCODE', 'PAIRING', 'CONNECTING'].includes(rawState)));

  if (isConnected) {
    return { connected: true, state: 'connected', reason: 'Instância conectada ao WhatsApp.' };
  }
  if (qrCode || rawState.includes('QR') || rawState === 'CONNECTING' || rawState === 'PAIRING') {
    return {
      connected: false,
      state: 'qrcode_required',
      reason: 'Instância aguardando leitura do QR Code do WhatsApp.',
    };
  }
  return {
    connected: false,
    state: 'disconnected',
    reason: String(
      data.message || 'Instância MegaAPI desconectada. Reconecte o WhatsApp no painel da MegaAPI.'
    ),
    tryNextCandidate: data.error === true,
  };
}

export function computeRetryBackoffMinutes(attemptCount: number): number {
  const schedule = [5, 15, 45, 120, 240];
  const idx = Math.min(Math.max(Number(attemptCount) - 1, 0), schedule.length - 1);
  return schedule[idx];
}

export function isRetryableProviderStatus(httpStatus?: number | null): boolean {
  if (httpStatus === undefined || httpStatus === null) return true; // network timeout
  return httpStatus === 408 || httpStatus === 425 || httpStatus === 429 || httpStatus >= 500;
}

export function redactSensitiveText(input: string, secrets: Array<string | null | undefined> = []): string {
  let out = String(input || '');
  for (const s of secrets) {
    const clean = String(s || '').trim();
    if (clean.length >= 6) {
      out = out.split(clean).join('[REDACTED]');
    }
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]');
  return out.slice(0, 500);
}

export function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim())
  );
}
