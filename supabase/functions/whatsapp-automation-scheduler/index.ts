// Supabase Edge Function: whatsapp-automation-scheduler
// Motor server-side multi-tenant para geração idempotente e processamento automático
// dos envios programados da Central de WhatsApp (48h, 24h, dia da consulta, 2h antes,
// pós-atendimento, acompanhamento periódico, aniversário e resgate de falta).
//
// Compatibilidade de deploy:
// - Autocontido (sem dependências relativas externas) para compatibilidade integral
//   com Supabase CLI, Dashboard e bundlers isolados. O bloco abaixo deve permanecer
//   idêntico a supabase/functions/_shared/whatsappAutomationCore.ts (verificado por teste).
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

// BEGIN SHARED CORE: supabase/functions/_shared/whatsappAutomationCore.ts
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
// END SHARED CORE: supabase/functions/_shared/whatsappAutomationCore.ts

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
    .eq('user_id', userData.user.id)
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

interface MegaApiConnectionCheck {
  connected: boolean;
  status: MegaApiConnectionState;
  httpStatus?: number;
  errorCode: string;
  message: string;
}

function connectionStateToErrorCode(state: MegaApiConnectionState): string {
  switch (state) {
    case 'connected':
      return '';
    case 'unconfigured':
      return 'WHATSAPP_NOT_CONFIGURED';
    case 'qrcode_required':
      return 'WHATSAPP_QRCODE_REQUIRED';
    case 'auth_failed':
      return 'WHATSAPP_AUTH_FAILED';
    case 'disconnected':
      return 'WHATSAPP_DISCONNECTED';
    default:
      return 'WHATSAPP_CONNECTION_ERROR';
  }
}

async function checkMegaApiConnectionServer(
  clinic: ClinicCreds,
  organizationId: string,
  connectionCache: Map<string, MegaApiConnectionCheck>
): Promise<MegaApiConnectionCheck> {
  const cached = connectionCache.get(organizationId);
  if (cached) return cached;

  if (!clinic.configured) {
    const res: MegaApiConnectionCheck = {
      connected: false,
      status: 'unconfigured',
      errorCode: 'WHATSAPP_NOT_CONFIGURED',
      message: 'Credenciais MegaAPI não configuradas para esta clínica.',
    };
    connectionCache.set(organizationId, res);
    return res;
  }

  const candidates = buildMegaApiStatusCandidatesServer(clinic.instanceUrl, clinic.instanceKey);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${clinic.token}`,
    instancekey: clinic.instanceKey,
    key: clinic.instanceKey,
  };

  let lastStatus: number | undefined;
  let fallback: MegaApiConnectionCheck | null = null;

  for (const endpoint of candidates) {
    try {
      const response = await fetch(endpoint, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(10000),
      });
      lastStatus = response.status;
      if (response.status === 404) {
        continue;
      }

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const evaluated = evaluateMegaApiConnectionPayload(response.status, data);
      const check: MegaApiConnectionCheck = {
        connected: evaluated.connected,
        status: evaluated.state,
        httpStatus: response.status,
        errorCode: connectionStateToErrorCode(evaluated.state),
        message: redactSensitiveText(evaluated.reason, [clinic.token, clinic.instanceKey]),
      };

      if (evaluated.tryNextCandidate) {
        fallback = check;
        continue;
      }

      connectionCache.set(organizationId, check);
      return check;
    } catch (err) {
      const safeErr = redactSensitiveText(
        err instanceof Error ? err.message : String(err),
        [clinic.token, clinic.instanceKey]
      );
      const check: MegaApiConnectionCheck = {
        connected: false,
        status: 'error',
        errorCode: 'WHATSAPP_CONNECTION_ERROR',
        message: `Falha ao validar conexão MegaAPI da clínica: ${safeErr}`,
      };
      connectionCache.set(organizationId, check);
      return check;
    }
  }

  const finalCheck: MegaApiConnectionCheck = fallback || {
    connected: false,
    status: 'error',
    httpStatus: lastStatus || 404,
    errorCode: 'WHATSAPP_CONNECTION_ERROR',
    message: 'Nenhum endpoint de status da MegaAPI respondeu para esta instância.',
  };
  connectionCache.set(organizationId, finalCheck);
  return finalCheck;
}

interface EnqueueSummary {
  organizationId: string;
  connectionStatus?: MegaApiConnectionState;
  connectionError?: string;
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
  connectionCache: Map<string, MegaApiConnectionCheck>;
  nowUtc: Date;
  dryRun: boolean;
  maxOverdueMinutes: number;
  maxEventAgeHours: number;
  upcomingHorizonHours: number;
}): Promise<EnqueueSummary> {
  const { admin, organizationId, orgTimezone, clinic, connectionCache, nowUtc, dryRun } = params;
  const summary: EnqueueSummary = {
    organizationId,
    enqueued: 0,
    duplicatesIgnored: 0,
    cancelledSuperseded: 0,
    plannedDryRun: 0,
    byEventType: {},
  };

  if (!clinic.configured) {
    summary.connectionStatus = 'unconfigured';
    summary.skippedReason = 'WHATSAPP_NOT_CONFIGURED';
    return summary;
  }

  const conn = await checkMegaApiConnectionServer(clinic, organizationId, connectionCache);
  summary.connectionStatus = conn.status;
  if (!conn.connected) {
    summary.connectionError = conn.message;
    summary.skippedReason = conn.errorCode;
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
  suspended: number;
  suspendedOrganizations: Array<{
    organizationId: string;
    status: MegaApiConnectionState;
    errorCode: string;
    error: string;
  }>;
  claimErrors: string[];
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
      const providerFlaggedError =
        data.error === true ||
        data.success === false ||
        String(data.status || '').trim().toLowerCase() === 'error';

      if (!response.ok || providerFlaggedError) {
        const providerMsg = String(
          data.message || data.error || data.reason || `HTTP ${response.status}`
        );
        return {
          ok: false,
          statusCode: response.status,
          errorCode:
            response.status === 401 || response.status === 403
              ? 'AUTH_FAILED'
              : providerFlaggedError && response.ok
                ? 'PROVIDER_REJECTED'
                : `HTTP_${response.status}`,
          error: redactSensitiveText(providerMsg, [clinic.token, clinic.instanceKey]),
        };
      }

      const messageDataObj = data.messageData as { key?: { id?: string } } | undefined;
      const responseObj = data.response as { key?: { id?: string } } | undefined;
      const extId =
        (data.id as string | undefined) ||
        (data.messageId as string | undefined) ||
        ((data.key as { id?: string } | undefined)?.id) ||
        messageDataObj?.key?.id ||
        responseObj?.key?.id ||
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

type SingleExecutionOutcome =
  | 'sent'
  | 'failed'
  | 'retried'
  | 'skipped'
  | 'cancelled'
  | 'deferred'
  | 'suspended';

interface SingleExecutionResult {
  outcome: SingleExecutionOutcome;
  statusCode?: number;
  errorCode?: string;
  errorMessage?: string;
  externalMessageId?: string;
}

async function processClaimedExecution(params: {
  admin: SupabaseClient;
  row: Record<string, unknown>;
  clinicCache: Map<string, ClinicCreds>;
  connectionCache: Map<string, MegaApiConnectionCheck>;
  nowUtc: Date;
}): Promise<SingleExecutionResult> {
  const { admin, row, clinicCache, connectionCache, nowUtc } = params;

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
    const errorMessage = 'Credenciais MegaAPI não configuradas para esta clínica.';
    await finalizeRow(execId, {
      status: 'skipped',
      provider_error_code: 'WHATSAPP_NOT_CONFIGURED',
      error_message: errorMessage,
    });
    return { outcome: 'skipped', errorCode: 'WHATSAPP_NOT_CONFIGURED', errorMessage };
  }

  // Verify REAL MegaAPI connection status for this organization (never assume connected from non-null fields)
  const conn = await checkMegaApiConnectionServer(clinic, orgId, connectionCache);
  if (!conn.connected) {
    const deferMins = conn.status === 'auth_failed' ? 60 : 15;
    const deferUntil = new Date(Date.now() + deferMins * 60 * 1000).toISOString();
    await finalizeRow(execId, {
      status: 'pending',
      attempt_count: Math.max(0, attemptCount - 1),
      next_attempt_at: deferUntil,
      provider_status_code: conn.httpStatus || null,
      provider_error_code: conn.errorCode,
      error_message: conn.message,
    });
    return {
      outcome: 'suspended',
      statusCode: conn.httpStatus,
      errorCode: conn.errorCode,
      errorMessage: conn.message,
    };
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
      const errorMessage = 'Paciente inativo ou removido antes do disparo.';
      await finalizeRow(execId, {
        status: 'cancelled',
        provider_error_code: 'PATIENT_INACTIVE_OR_MISSING',
        error_message: errorMessage,
      });
      return { outcome: 'cancelled', errorCode: 'PATIENT_INACTIVE_OR_MISSING', errorMessage };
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
      const errorMessage = 'Agendamento não encontrado antes do disparo.';
      await finalizeRow(execId, {
        status: 'cancelled',
        provider_error_code: 'APPOINTMENT_NOT_FOUND',
        error_message: errorMessage,
      });
      return { outcome: 'cancelled', errorCode: 'APPOINTMENT_NOT_FOUND', errorMessage };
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
      (eventType === 'appointment_soon' && !['scheduled', 'confirmed'].includes(aptStatus)) ||
      ((eventType === 'appointment_completed' || eventType === 'post_care') &&
        aptStatus !== 'completed') ||
      (eventType === 'appointment_no_show' && aptStatus !== 'no_show') ||
      (eventType === 'appointment_cancelled' && aptStatus !== 'cancelled')
    ) {
      const errorMessage = `Envio cancelado porque o status atual da consulta é "${aptStatus}".`;
      await finalizeRow(execId, {
        status: 'cancelled',
        provider_error_code: 'APPOINTMENT_STATUS_CHANGED',
        error_message: errorMessage,
      });
      return { outcome: 'cancelled', errorCode: 'APPOINTMENT_STATUS_CHANGED', errorMessage };
    }

    if (smartRules.stopOnAppointmentConfirm === true && aptStatus === 'confirmed') {
      const errorMessage = 'Consulta já confirmada pelo paciente.';
      await finalizeRow(execId, {
        status: 'skipped',
        provider_error_code: 'ALREADY_CONFIRMED',
        error_message: errorMessage,
      });
      return { outcome: 'skipped', errorCode: 'ALREADY_CONFIRMED', errorMessage };
    }

    // Skip reminders if appointment already started
    if (eventType === 'appointment_upcoming' || eventType === 'appointment_soon') {
      const startDt = new Date(String(appointmentData.start_time));
      if (!Number.isNaN(startDt.getTime()) && startDt.getTime() <= nowUtc.getTime()) {
        const errorMessage = 'Horário da consulta já passou.';
        await finalizeRow(execId, {
          status: 'skipped',
          provider_error_code: 'APPOINTMENT_ALREADY_STARTED',
          error_message: errorMessage,
        });
        return { outcome: 'skipped', errorCode: 'APPOINTMENT_ALREADY_STARTED', errorMessage };
      }
    }
  }

  // Per-patient anti-spam throttling (minimum interval & daily cap)
  const phoneCheck = normalizeBrazilianWhatsAppPhone(String(row.patient_phone || ''));
  if (!phoneCheck.valid) {
    const errorMessage = phoneCheck.reason || 'Número de WhatsApp inválido.';
    await finalizeRow(execId, {
      status: 'failed',
      provider_error_code: 'INVALID_PHONE',
      error_message: errorMessage,
    });
    return { outcome: 'failed', errorCode: 'INVALID_PHONE', errorMessage };
  }

  const dailyLimit = Number(smartRules.dailyLimitPerPatient ?? 0);
  const minIntervalMins = Number(smartRules.minIntervalMinutesPerPatient ?? 0);
  const execEventType = String(row.event_type || row.trigger_event_type || '');
  const isCriticalLifecycleEvent =
    execEventType === 'appointment_completed' ||
    execEventType === 'post_care' ||
    execEventType === 'appointment_cancelled';
  if (patientId && (dailyLimit > 0 || minIntervalMins > 0)) {
    const lookback24h = new Date(nowUtc.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentSent } = await admin
      .from('whatsapp_automation_executions')
      .select('appointment_id, executed_at')
      .eq('organization_id', orgId)
      .eq('patient_id', patientId)
      .neq('id', execId)
      .in('status', ['sent', 'delivered'])
      .gte('executed_at', lookback24h)
      .order('executed_at', { ascending: false })
      .limit(20);

    const sentList = (recentSent || []) as Array<{ appointment_id?: string | null; executed_at?: string }>;
    if (dailyLimit > 0 && sentList.length >= dailyLimit) {
      const hasOnlyOtherAppointments =
        Boolean(appointmentId) &&
        sentList.every((s) => !s.appointment_id || String(s.appointment_id) !== appointmentId);
      if (isCriticalLifecycleEvent && hasOnlyOtherAppointments) {
        const oldestMs = Date.parse(sentList[sentList.length - 1]?.executed_at || '');
        const deferUntil = new Date(
          (!Number.isNaN(oldestMs) ? oldestMs : nowUtc.getTime()) + 24 * 60 * 60 * 1000 + 60_000
        ).toISOString();
        const errorMessage =
          'Adiado por limite diário do paciente (outros atendimentos); será reavaliado sem descartar.';
        await finalizeRow(execId, {
          status: 'pending',
          attempt_count: Math.max(0, attemptCount - 1),
          next_attempt_at: deferUntil,
          provider_error_code: 'THROTTLED_DEFERRED',
          error_message: errorMessage,
        });
        return { outcome: 'deferred', errorCode: 'THROTTLED_DEFERRED', errorMessage };
      }
      const errorMessage = `Limite diário de ${dailyLimit} envio(s) automáticos atingido para este paciente.`;
      await finalizeRow(execId, {
        status: 'skipped',
        provider_error_code: 'DAILY_PATIENT_LIMIT',
        error_message: errorMessage,
      });
      return { outcome: 'skipped', errorCode: 'DAILY_PATIENT_LIMIT', errorMessage };
    }
    if (minIntervalMins > 0 && sentList[0]?.executed_at) {
      const lastMs = Date.parse(sentList[0].executed_at);
      const minWaitMs = minIntervalMins * 60 * 1000;
      if (!Number.isNaN(lastMs) && nowUtc.getTime() - lastMs < minWaitMs) {
        const deferUntil = new Date(lastMs + minWaitMs).toISOString();
        const errorMessage = 'Adiado para respeitar intervalo mínimo entre mensagens ao paciente.';
        await finalizeRow(execId, {
          status: 'pending',
          attempt_count: Math.max(0, attemptCount - 1),
          next_attempt_at: deferUntil,
          provider_error_code: 'THROTTLED_DEFERRED',
          error_message: errorMessage,
        });
        return { outcome: 'deferred', errorCode: 'THROTTLED_DEFERRED', errorMessage };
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
      const errorMessage = 'Modelo de mensagem inativo ou ausente para este gatilho.';
      await finalizeRow(execId, {
        status: 'skipped',
        provider_error_code: 'TEMPLATE_INACTIVE_OR_MISSING',
        error_message: errorMessage,
      });
      return { outcome: 'skipped', errorCode: 'TEMPLATE_INACTIVE_OR_MISSING', errorMessage };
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

    return {
      outcome: 'sent',
      statusCode: sendRes.statusCode || 200,
      externalMessageId: sendRes.externalMessageId,
    };
  }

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
    return {
      outcome: 'retried',
      statusCode: sendRes.statusCode,
      errorCode: sendRes.errorCode || 'PROVIDER_ERROR',
      errorMessage: sendRes.error || 'Falha temporária ao enviar mensagem.',
    };
  }

  await finalizeRow(execId, {
    status: 'failed',
    rendered_message: renderedMessage,
    next_attempt_at: null,
    provider_status_code: sendRes.statusCode || null,
    provider_error_code: sendRes.errorCode || 'PROVIDER_ERROR',
    error_message: sendRes.error || 'Falha definitiva ao enviar mensagem.',
  });
  return {
    outcome: 'failed',
    statusCode: sendRes.statusCode,
    errorCode: sendRes.errorCode || 'PROVIDER_ERROR',
    errorMessage: sendRes.error || 'Falha definitiva ao enviar mensagem.',
  };
}

async function dispatchClaimedQueue(params: {
  admin: SupabaseClient;
  workerId: string;
  batchLimit: number;
  organizationIds: string[];
  clinicCache: Map<string, ClinicCreds>;
  connectionCache: Map<string, MegaApiConnectionCheck>;
  nowUtc: Date;
}): Promise<DispatchSummary> {
  const { admin, workerId, batchLimit, organizationIds, clinicCache, connectionCache, nowUtc } =
    params;
  const summary: DispatchSummary = {
    claimed: 0,
    sent: 0,
    failed: 0,
    retried: 0,
    skipped: 0,
    cancelled: 0,
    deferred: 0,
    suspended: 0,
    suspendedOrganizations: [],
    claimErrors: [],
  };

  let remainingBudget = batchLimit;

  for (const orgId of organizationIds) {
    if (remainingBudget <= 0) break;
    const clinic = clinicCache.get(orgId);
    if (!clinic || !clinic.configured) {
      summary.suspendedOrganizations.push({
        organizationId: orgId,
        status: 'unconfigured',
        errorCode: 'WHATSAPP_NOT_CONFIGURED',
        error: 'Credenciais MegaAPI não configuradas para esta clínica.',
      });
      continue;
    }

    const conn = await checkMegaApiConnectionServer(clinic, orgId, connectionCache);
    if (!conn.connected) {
      summary.suspendedOrganizations.push({
        organizationId: orgId,
        status: conn.status,
        errorCode: conn.errorCode,
        error: conn.message,
      });
      continue;
    }

    try {
      const { data: claimedRows, error: claimErr } = await admin.rpc(
        'nexclin_claim_whatsapp_executions',
        {
          p_worker_id: workerId,
          p_limit: remainingBudget,
          p_organization_id: orgId,
          p_stale_lock_minutes: 10,
        }
      );

      if (claimErr) {
        summary.claimErrors.push(
          `${orgId}: ${redactSensitiveText(claimErr.message || 'Erro ao reivindicar fila.', [clinic.token, clinic.instanceKey])}`
        );
        continue;
      }
      if (!Array.isArray(claimedRows) || claimedRows.length === 0) {
        continue;
      }

      summary.claimed += claimedRows.length;
      remainingBudget = Math.max(0, remainingBudget - claimedRows.length);

      for (const row of claimedRows as Array<Record<string, unknown>>) {
        try {
          const res = await processClaimedExecution({
            admin,
            row,
            clinicCache,
            connectionCache,
            nowUtc,
          });
          summary[res.outcome] += 1;
        } catch (execErr) {
          summary.failed += 1;
          summary.claimErrors.push(
            `${orgId}: ${redactSensitiveText(execErr instanceof Error ? execErr.message : String(execErr), [clinic.token, clinic.instanceKey])}`
          );
        }
      }
    } catch (orgErr) {
      summary.claimErrors.push(
        `${orgId}: ${redactSensitiveText(orgErr instanceof Error ? orgErr.message : String(orgErr), [clinic.token, clinic.instanceKey])}`
      );
    }
  }

  return summary;
}

interface AppointmentEventTriggerResult {
  triggerId: string;
  triggerName: string;
  eventType: string;
  outcome: 'sent' | 'queued' | 'duplicate_ignored' | 'skipped' | 'retried' | 'failed';
  scheduledFor?: string;
  reason?: string;
  errorCode?: string;
  providerStatusCode?: number;
  attemptCount?: number;
}

async function enqueueAppointmentEvent(params: {
  admin: SupabaseClient;
  organizationId: string;
  appointmentId: string;
  eventType: 'appointment_completed' | 'appointment_cancelled' | 'appointment_no_show';
  workerId: string;
  nowUtc: Date;
}): Promise<{
  success: boolean;
  organizationId: string;
  appointmentId: string;
  eventType: string;
  whatsappConfigured: boolean;
  enqueued: number;
  sent: number;
  queued: number;
  duplicatesIgnored: number;
  failed: number;
  skipped: number;
  skippedReason?: string;
  triggerResults: AppointmentEventTriggerResult[];
}> {
  const { admin, organizationId, appointmentId, eventType, workerId, nowUtc } = params;

  const baseResult = {
    success: true,
    organizationId,
    appointmentId,
    eventType,
    whatsappConfigured: false,
    enqueued: 0,
    sent: 0,
    queued: 0,
    duplicatesIgnored: 0,
    failed: 0,
    skipped: 0,
    triggerResults: [] as AppointmentEventTriggerResult[],
  };

  // 1. Confirm clinic credentials strictly scoped to this organization
  const { data: clinicRow } = await admin
    .from('clinics')
    .select('id, trade_name, phone, whatsapp, megaapi_instance_url, megaapi_instance_key, megaapi_token')
    .eq('organization_id', organizationId)
    .limit(1)
    .maybeSingle();
  const clinic = parseClinicCreds((clinicRow as Record<string, unknown> | null) || null);
  if (!clinic) {
    return { ...baseResult, skippedReason: 'CLINIC_NOT_FOUND' };
  }
  baseResult.whatsappConfigured = clinic.configured;
  if (!clinic.configured) {
    return { ...baseResult, skippedReason: 'WHATSAPP_NOT_CONFIGURED' };
  }

  // 2. Re-read persisted appointment + patient strictly scoped to this organization
  const { data: aptRow, error: aptErr } = await admin
    .from('appointments')
    .select(
      'id, organization_id, branch_id, patient_id, start_time, end_time, status, updated_at, patients!inner(id, full_name, phone, whatsapp, is_active)'
    )
    .eq('id', appointmentId)
    .eq('organization_id', organizationId)
    .maybeSingle();

  if (aptErr || !aptRow) {
    return {
      ...baseResult,
      success: false,
      skippedReason: 'APPOINTMENT_NOT_FOUND',
    };
  }

  const expectedStatus =
    eventType === 'appointment_completed'
      ? 'completed'
      : eventType === 'appointment_cancelled'
        ? 'cancelled'
        : 'no_show';
  if (String(aptRow.status || '') !== expectedStatus) {
    return {
      ...baseResult,
      skippedReason: 'APPOINTMENT_STATUS_MISMATCH',
    };
  }

  const patient = aptRow.patients as Record<string, unknown> | null;
  if (!patient || patient.is_active === false) {
    return {
      ...baseResult,
      skippedReason: 'PATIENT_INACTIVE_OR_MISSING',
    };
  }

  const phoneCheck = normalizeBrazilianWhatsAppPhone(
    String(patient.whatsapp || patient.phone || '')
  );
  if (!phoneCheck.valid) {
    return {
      ...baseResult,
      skipped: 1,
      skippedReason: 'INVALID_PHONE',
      triggerResults: [
        {
          triggerId: '',
          triggerName: 'Validação de paciente',
          eventType,
          outcome: 'skipped',
          errorCode: 'INVALID_PHONE',
          reason: phoneCheck.reason || 'Paciente sem número de WhatsApp válido.',
        },
      ],
    };
  }

  const { data: orgRow } = await admin
    .from('organizations')
    .select('timezone')
    .eq('id', organizationId)
    .limit(1)
    .maybeSingle();
  const orgTimezone = resolveSafeTimezone(orgRow?.timezone ? String(orgRow.timezone) : 'America/Sao_Paulo');

  // 3. Load matching active triggers strictly for this organization
  const matchingEvents =
    eventType === 'appointment_completed'
      ? ['appointment_completed', 'post_care']
      : [eventType];

  const { data: triggerRows, error: trigErr } = await admin
    .from('whatsapp_automation_triggers')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('status', 'active')
    .in('event_type', matchingEvents);

  if (trigErr) {
    return { ...baseResult, success: false, skippedReason: 'TRIGGER_QUERY_ERROR' };
  }
  if (!triggerRows || triggerRows.length === 0) {
    return { ...baseResult, skippedReason: 'NO_ACTIVE_TRIGGERS' };
  }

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

  const clinicCache = new Map<string, ClinicCreds>([[organizationId, clinic]]);
  const connectionCache = new Map<string, MegaApiConnectionCheck>();
  const connCheck = await checkMegaApiConnectionServer(clinic, organizationId, connectionCache);

  for (const trigRow of triggerRows as Array<Record<string, unknown>>) {
    const trig = mapTriggerRow(trigRow);
    if (trig.branchId && String(aptRow.branch_id || '') !== trig.branchId) {
      baseResult.skipped += 1;
      baseResult.triggerResults.push({
        triggerId: trig.id,
        triggerName: trig.name,
        eventType: trig.eventType,
        outcome: 'skipped',
        errorCode: 'BRANCH_MISMATCH',
        reason: 'Gatilho restrito a outra filial.',
      });
      continue;
    }

    if (
      trig.eventType === 'appointment_cancelled' &&
      trig.smartRules.skipCancelledAppointments !== false
    ) {
      baseResult.skipped += 1;
      baseResult.triggerResults.push({
        triggerId: trig.id,
        triggerName: trig.name,
        eventType: trig.eventType,
        outcome: 'skipped',
        errorCode: 'SKIP_CANCELLED_RULE',
        reason: 'Regra configurada para ignorar consultas canceladas.',
      });
      continue;
    }

    if (!hasActiveTemplate(trig)) {
      baseResult.skipped += 1;
      baseResult.triggerResults.push({
        triggerId: trig.id,
        triggerName: trig.name,
        eventType: trig.eventType,
        outcome: 'skipped',
        errorCode: 'TEMPLATE_INACTIVE_OR_MISSING',
        reason: 'Modelo de mensagem inativo ou ausente para este gatilho.',
      });
      continue;
    }

    const planned = planAutomationSteps({
      trigger: trig,
      nowUtc,
      orgTimezone,
      appointmentEventUtc: nowUtc,
      maxOverdueMinutes: 360,
      maxEventAgeHours: 72,
    });

    if (planned.steps.length === 0) {
      baseResult.skipped += 1;
      baseResult.triggerResults.push({
        triggerId: trig.id,
        triggerName: trig.name,
        eventType: trig.eventType,
        outcome: 'skipped',
        errorCode: 'NO_ELIGIBLE_STEP',
        reason: planned.skippedReason || 'Nenhuma etapa elegível dentro da janela configurada.',
      });
      continue;
    }

    for (const step of planned.steps) {
      const idempotencyKey = buildExecutionIdempotencyKey({
        organizationId,
        triggerId: trig.id,
        appointmentId: String(aptRow.id),
        patientId: String(patient.id),
        patientPhone: phoneCheck.digits,
        stepNumber: step.stepNumber,
        sourceEventRef: step.sourceEventRef,
      });

      const insertPayload = {
        organization_id: organizationId,
        branch_id: aptRow.branch_id ? String(aptRow.branch_id) : null,
        trigger_id: trig.id,
        patient_id: String(patient.id),
        appointment_id: String(aptRow.id),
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
      };

      const { data: insertedRows, error: insertErr } = await admin
        .from('whatsapp_automation_executions')
        .upsert([insertPayload], { onConflict: 'idempotency_key', ignoreDuplicates: true })
        .select('id, status, scheduled_for, attempt_count, max_attempts');

      if (insertErr) {
        baseResult.failed += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'failed',
          errorCode: 'ENQUEUE_ERROR',
          reason: 'Falha ao gravar tarefa na fila de automações.',
        });
        continue;
      }

      const inserted = Array.isArray(insertedRows) ? insertedRows[0] : null;
      if (!inserted) {
        baseResult.duplicatesIgnored += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'duplicate_ignored',
          scheduledFor: step.scheduledFor.toISOString(),
          reason: 'Mensagem já registrada anteriormente para este atendimento (idempotência).',
        });
        continue;
      }

      baseResult.enqueued += 1;
      if (!connCheck.connected) {
        const deferMins = connCheck.status === 'auth_failed' ? 60 : 15;
        await admin
          .from('whatsapp_automation_executions')
          .update({
            next_attempt_at: new Date(Date.now() + deferMins * 60 * 1000).toISOString(),
            provider_status_code: connCheck.httpStatus || null,
            provider_error_code: connCheck.errorCode,
            error_message: connCheck.message,
            updated_at: new Date().toISOString(),
          })
          .eq('id', String(inserted.id))
          .eq('organization_id', organizationId);
        baseResult.queued += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'queued',
          scheduledFor: step.scheduledFor.toISOString(),
          errorCode: connCheck.errorCode,
          reason: connCheck.message,
        });
        continue;
      }

      const isDueNow = step.scheduledFor.getTime() <= nowUtc.getTime() + 60_000;
      if (!isDueNow) {
        baseResult.queued += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'queued',
          scheduledFor: step.scheduledFor.toISOString(),
          reason: 'Programada para o horário configurado no gatilho.',
        });
        continue;
      }

      // Atomically claim ONLY this newly created execution row (zero side effects on other rows)
      const { data: claimedRow } = await admin
        .from('whatsapp_automation_executions')
        .update({
          status: 'processing',
          locked_at: new Date().toISOString(),
          locked_by: workerId,
          last_attempt_at: new Date().toISOString(),
          attempt_count: Number(inserted.attempt_count || 0) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq('id', String(inserted.id))
        .eq('organization_id', organizationId)
        .eq('status', 'pending')
        .select('id, organization_id, branch_id, trigger_id, patient_id, appointment_id, patient_name, patient_phone, step_number, scheduled_for, attempt_count, max_attempts, idempotency_key, event_type, source_event_ref, rendered_message')
        .maybeSingle();

      if (!claimedRow) {
        baseResult.queued += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'queued',
          scheduledFor: step.scheduledFor.toISOString(),
          reason: 'Já reivindicada pelo processador em segundo plano.',
        });
        continue;
      }

      const sendOutcome = await processClaimedExecution({
        admin,
        row: {
          execution_id: claimedRow.id,
          organization_id: claimedRow.organization_id,
          branch_id: claimedRow.branch_id,
          trigger_id: claimedRow.trigger_id,
          patient_id: claimedRow.patient_id,
          appointment_id: claimedRow.appointment_id,
          patient_name: claimedRow.patient_name,
          patient_phone: claimedRow.patient_phone,
          step_number: claimedRow.step_number,
          scheduled_for: claimedRow.scheduled_for,
          attempt_count: claimedRow.attempt_count,
          max_attempts: claimedRow.max_attempts,
          idempotency_key: claimedRow.idempotency_key,
          event_type: claimedRow.event_type,
          source_event_ref: claimedRow.source_event_ref,
          rendered_message: claimedRow.rendered_message,
          trigger_timezone: trig.timezone,
          trigger_smart_rules: trig.smartRules,
          trigger_template_id: trig.templateId,
          trigger_template_category: trig.templateCategory,
          trigger_event_type: trig.eventType,
        },
        clinicCache,
        connectionCache,
        nowUtc,
      });

      if (sendOutcome.outcome === 'sent') {
        baseResult.sent += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'sent',
          scheduledFor: step.scheduledFor.toISOString(),
          providerStatusCode: sendOutcome.statusCode,
          attemptCount: Number(claimedRow.attempt_count || 1),
        });
      } else if (sendOutcome.outcome === 'retried' || sendOutcome.outcome === 'deferred') {
        baseResult.queued += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: sendOutcome.outcome === 'retried' ? 'retried' : 'queued',
          scheduledFor: step.scheduledFor.toISOString(),
          errorCode: sendOutcome.errorCode,
          providerStatusCode: sendOutcome.statusCode,
          reason: sendOutcome.errorMessage,
          attemptCount: Number(claimedRow.attempt_count || 1),
        });
      } else if (sendOutcome.outcome === 'failed') {
        baseResult.failed += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'failed',
          scheduledFor: step.scheduledFor.toISOString(),
          errorCode: sendOutcome.errorCode,
          providerStatusCode: sendOutcome.statusCode,
          reason: sendOutcome.errorMessage,
          attemptCount: Number(claimedRow.attempt_count || 1),
        });
      } else {
        baseResult.skipped += 1;
        baseResult.triggerResults.push({
          triggerId: trig.id,
          triggerName: trig.name,
          eventType: trig.eventType,
          outcome: 'skipped',
          scheduledFor: step.scheduledFor.toISOString(),
          errorCode: sendOutcome.errorCode,
          reason: sendOutcome.errorMessage,
          attemptCount: Number(claimedRow.attempt_count || 1),
        });
      }
    }
  }

  return baseResult;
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

  if (action === 'enqueue_appointment_event') {
    const orgId = isUuid(body.organizationId) ? body.organizationId.trim() : '';
    const aptId = isUuid(body.appointmentId) ? body.appointmentId.trim() : '';
    const rawEvent = String(body.eventType || '').trim();
    const validEvents = ['appointment_completed', 'appointment_cancelled', 'appointment_no_show'] as const;
    if (!orgId || !aptId || !validEvents.includes(rawEvent as (typeof validEvents)[number])) {
      return jsonResponse(
        {
          error:
            'organizationId, appointmentId válidos e eventType (appointment_completed|appointment_cancelled|appointment_no_show) são obrigatórios.',
        },
        400
      );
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

    const result = await enqueueAppointmentEvent({
      admin,
      organizationId: orgId,
      appointmentId: aptId,
      eventType: rawEvent as (typeof validEvents)[number],
      workerId: `evt-${crypto.randomUUID().slice(0, 8)}`,
      nowUtc: new Date(),
    });
    return jsonResponse(result, result.success ? 200 : 500);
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
  const connectionCache = new Map<string, MegaApiConnectionCheck>();
  const eligibleOrgIds: string[] = [];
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
        connectionStatus: 'unconfigured',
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
    eligibleOrgIds.push(orgId);
    const res = await enqueueForOrganization({
      admin,
      organizationId: orgId,
      orgTimezone: orgTz,
      clinic: parsedClinic,
      connectionCache,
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
        suspended: 0,
        suspendedOrganizations: [],
        claimErrors: [],
      }
    : await dispatchClaimedQueue({
        admin,
        workerId,
        batchLimit,
        organizationIds: eligibleOrgIds,
        clinicCache,
        connectionCache,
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
