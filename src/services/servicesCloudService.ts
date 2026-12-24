import {
  Appointment,
  Professional,
  ProfessionalAvailabilityRule,
  ProfessionalTimeBlock,
  Service,
} from '../types';
import { getSupabase } from './supabaseClient';
import { StorageService } from './storage';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isServiceUuid = (val?: string | null): val is string =>
  Boolean(val && UUID_REGEX.test(val.trim()));

export const DURATION_PRESETS_MINUTES = [15, 30, 45, 60, 90] as const;

export const BLOCK_TYPE_LABELS: Record<ProfessionalTimeBlock['blockType'], string> = {
  block: 'Bloqueio pontual',
  absence: 'Ausência / Congresso',
  vacation: 'Férias / Recesso',
  maintenance: 'Manutenção / Reunião',
};

export const WEEKDAY_LABELS: Record<number, string> = {
  0: 'Domingo',
  1: 'Segunda-feira',
  2: 'Terça-feira',
  3: 'Quarta-feira',
  4: 'Quinta-feira',
  5: 'Sexta-feira',
  6: 'Sábado',
};

export function translateSchedulingErrorMessage(rawMessage?: string, code?: string): string {
  const msg = rawMessage || '';
  if (msg.includes('PROCEDURE_IN_USE:')) {
    return msg.replace(/^.*PROCEDURE_IN_USE:\s*/i, '');
  }
  if (msg.includes('APPOINTMENT_CONFLICT:')) {
    return msg.replace(/^.*APPOINTMENT_CONFLICT:\s*/i, '');
  }
  if (msg.includes('PROFESSIONAL_BLOCKED:')) {
    return msg.replace(/^.*PROFESSIONAL_BLOCKED:\s*/i, '');
  }
  if (msg.includes('OUTSIDE_WORKING_HOURS:')) {
    return msg.replace(/^.*OUTSIDE_WORKING_HOURS:\s*/i, '');
  }
  if (msg.includes('INCOMPATIBLE_PROFESSIONAL:')) {
    return msg.replace(/^.*INCOMPATIBLE_PROFESSIONAL:\s*/i, '');
  }
  if (msg.includes('INACTIVE_PROCEDURE:')) {
    return msg.replace(/^.*INACTIVE_PROCEDURE:\s*/i, '');
  }
  if (msg.includes('INVALID_INTERVAL:')) {
    return msg.replace(/^.*INVALID_INTERVAL:\s*/i, '');
  }
  if (msg.includes('PATIENT_INACTIVE:')) {
    return msg.replace(/^.*PATIENT_INACTIVE:\s*/i, '');
  }
  if (code === '23505') {
    return 'Já existe um registro com estes mesmos dados nesta organização.';
  }
  if (code === '42501') {
    return 'Permissão negada para realizar esta operação nesta clínica (RLS).';
  }
  return msg || 'Erro inesperado ao processar operação.';
}

export function parseBrlPriceInput(raw: string | number): { value: number; error?: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      return { value: 0, error: 'Informe um valor válido maior ou igual a R$ 0,00.' };
    }
    return { value: Math.round(raw * 100) / 100 };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: 0, error: 'Informe o valor do procedimento (ex.: 350,00).' };
  }
  // Suporta "1.250,50", "350,00", "350.00"
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '')
    : trimmed.replace(/[^\d.-]/g, '');
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) {
    return { value: 0, error: 'Valor inválido. Use apenas números maiores ou iguais a zero.' };
  }
  return { value: Math.round(num * 100) / 100 };
}

export function formatBrlCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDurationLabel(minutes?: number | null): string {
  const mins = Math.max(1, Math.round(Number(minutes || 0)));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${h}h (${mins} min)` : `${h}h${String(rem).padStart(2, '0')} (${mins} min)`;
}

/**
 * Calcula início, término e hora formatada (HH:mm) deterministicamente a partir da data, hora inicial e duração.
 */
export function calculateEndTimeFromStart(
  dateYmd: string,
  startTimeHm: string,
  durationMinutes: number
): { startIso: string; endIso: string; endHm: string; valid: boolean } {
  const safeDuration = Math.max(1, Math.min(720, Math.round(Number(durationMinutes) || 0)));
  const [yStr, mStr, dStr] = (dateYmd || '').split('-');
  const [hhStr, mmStr] = (startTimeHm || '').split(':');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const hh = Number(hhStr);
  const mm = Number(mmStr);

  if (
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(d) ||
    !Number.isFinite(hh) ||
    !Number.isFinite(mm)
  ) {
    const now = new Date();
    const fallbackEnd = new Date(now.getTime() + safeDuration * 60000);
    return {
      startIso: now.toISOString(),
      endIso: fallbackEnd.toISOString(),
      endHm: `${String(fallbackEnd.getHours()).padStart(2, '0')}:${String(fallbackEnd.getMinutes()).padStart(2, '0')}`,
      valid: false,
    };
  }

  const startDt = new Date(y, m - 1, d, hh, mm, 0, 0);
  const endDt = new Date(startDt.getTime() + safeDuration * 60000);
  const endHm = `${String(endDt.getHours()).padStart(2, '0')}:${String(endDt.getMinutes()).padStart(2, '0')}`;

  return {
    startIso: startDt.toISOString(),
    endIso: endDt.toISOString(),
    endHm,
    valid: true,
  };
}

/**
 * Retorna os profissionais habilitados para executar o procedimento selecionado.
 * Caso o procedimento possua vínculos específicos em service_professionals (`professionalIds`),
 * filtra estritamente para eles; caso contrário, retorna todos os profissionais ativos da filial/organização.
 */
export function getCompatibleProfessionalsForService(
  service: Service | undefined | null,
  professionals: Professional[],
  branchId?: string
): Professional[] {
  const hasExplicitBranch = Boolean(branchId && branchId !== 'all');
  const activeProfs = professionals.filter((p) => {
    if (p.isActive === false) return false;
    if (hasExplicitBranch && Array.isArray(p.branchIds) && p.branchIds.length > 0) {
      return p.branchIds.includes(branchId!);
    }
    return true;
  });

  const linkedIds = Array.isArray(service?.professionalIds)
    ? service!.professionalIds.filter(Boolean)
    : [];

  if (linkedIds.length > 0) {
    return activeProfs.filter((p) => linkedIds.includes(p.id));
  }

  if (service?.defaultProfessionalId) {
    const single = activeProfs.filter((p) => p.id === service.defaultProfessionalId);
    if (single.length > 0) return single;
  }

  return activeProfs;
}

/**
 * Regra determinística de seleção automática do profissional ao trocar de procedimento:
 * - Se exatamente 1 profissional habilitado -> seleciona automaticamente;
 * - Se múltiplos habilitados -> mantém o atual caso ainda seja compatível; caso contrário,
 *   quando `options.requireExplicitSelection` for true retorna '' para obrigar escolha explícita,
 *   senão mantém o comportamento legado (defaultProfessionalId ou primeiro compatível).
 */
export function resolveProfessionalSelectionOnServiceChange(
  service: Service | undefined | null,
  professionals: Professional[],
  currentProfessionalId: string,
  branchId?: string,
  options?: { requireExplicitSelection?: boolean; autoSelectEnabled?: boolean }
): {
  compatibleProfessionals: Professional[];
  selectedProfessionalId: string;
  isAutoSelectedSingle: boolean;
} {
  const compatible = getCompatibleProfessionalsForService(service, professionals, branchId);
  const autoSelectEnabled =
    options?.autoSelectEnabled === true
      ? true
      : options?.autoSelectEnabled === false
        ? false
        : !options?.requireExplicitSelection;

  const keepCurrent = Boolean(
    currentProfessionalId && compatible.some((p) => p.id === currentProfessionalId)
  );
  if (keepCurrent) {
    return {
      compatibleProfessionals: compatible,
      selectedProfessionalId: currentProfessionalId,
      isAutoSelectedSingle: false,
    };
  }

  // Quando a seleção automática está desabilitada (padrão), NUNCA seleciona automaticamente
  // — nem mesmo o primeiro, o default ou quando há apenas 1 profissional compatível.
  if (!autoSelectEnabled) {
    return {
      compatibleProfessionals: compatible,
      selectedProfessionalId: '',
      isAutoSelectedSingle: false,
    };
  }

  if (compatible.length === 1) {
    return {
      compatibleProfessionals: compatible,
      selectedProfessionalId: compatible[0].id,
      isAutoSelectedSingle: true,
    };
  }

  if (options?.requireExplicitSelection) {
    return {
      compatibleProfessionals: compatible,
      selectedProfessionalId: '',
      isAutoSelectedSingle: false,
    };
  }

  const preferredDefault =
    service?.defaultProfessionalId && compatible.some((p) => p.id === service.defaultProfessionalId)
      ? service.defaultProfessionalId
      : compatible[0]?.id || '';

  return {
    compatibleProfessionals: compatible,
    selectedProfessionalId: preferredDefault,
    isAutoSelectedSingle: false,
  };
}

export interface SlotEvaluationResult {
  available: boolean;
  code?:
    | 'INVALID_INTERVAL'
    | 'INCOMPATIBLE_PROFESSIONAL'
    | 'INACTIVE_PROCEDURE'
    | 'PROFESSIONAL_BLOCKED'
    | 'NO_SCHEDULE_CONFIGURED'
    | 'OUTSIDE_WORKING_HOURS'
    | 'APPOINTMENT_CONFLICT';
  reason?: string;
}

function hmToMinutes(hm: string): number {
  const [h, m] = (hm || '00:00').slice(0, 5).split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function dateToLocalYmdAndMinutes(
  dt: Date,
  timeZone?: string
): { ymd: string; dow: number; minutes: number } {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(dt);
      const map: Record<string, string> = {};
      for (const p of parts) map[p.type] = p.value;
      const dowMap: Record<string, number> = {
        Sun: 0,
        Mon: 1,
        Tue: 2,
        Wed: 3,
        Thu: 4,
        Fri: 5,
        Sat: 6,
      };
      const hour = Number(map.hour) === 24 ? 0 : Number(map.hour || 0);
      const minute = Number(map.minute || 0);
      return {
        ymd: `${map.year}-${map.month}-${map.day}`,
        dow: dowMap[map.weekday || ''] ?? dt.getDay(),
        minutes: hour * 60 + minute,
      };
    } catch {
      // fallback seguro para horário local do ambiente se timeZone for inválido
    }
  }
  const ymd = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return {
    ymd,
    dow: dt.getDay(),
    minutes: dt.getHours() * 60 + dt.getMinutes(),
  };
}

/**
 * Avaliação determinística local de disponibilidade de agenda:
 * - Procedimento ativo (para novos agendamentos) e profissional compatível
 * - Bloqueios / ausências / férias ativos do profissional
 * - Regras de expediente + intervalos configurados (se houver regras cadastradas para o profissional)
 * - Conflito de sobreposição com agendamentos não-cancelados (cancelados e reservas expiradas NUNCA bloqueiam)
 */
export function evaluateLocalSlotAvailability(params: {
  branchId?: string;
  professionalId: string;
  service?: Service | null;
  startIso: string;
  endIso: string;
  excludeAppointmentId?: string;
  isOverbook?: boolean;
  isNewAppointment?: boolean;
  timeZone?: string;
  nowMs?: number;
  appointments: Appointment[];
  availabilityRules: ProfessionalAvailabilityRule[];
  timeBlocks: ProfessionalTimeBlock[];
}): SlotEvaluationResult {
  const startMs = new Date(params.startIso).getTime();
  const endMs = new Date(params.endIso).getTime();
  const nowMs = Number.isFinite(params.nowMs) ? params.nowMs! : Date.now();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return {
      available: false,
      code: 'INVALID_INTERVAL',
      reason: 'O horário de término deve ser posterior ao horário de início.',
    };
  }

  if (params.isNewAppointment && params.service && params.service.isActive === false) {
    return {
      available: false,
      code: 'INACTIVE_PROCEDURE',
      reason: `O procedimento "${params.service.name}" está inativo e não pode ser utilizado em novos agendamentos.`,
    };
  }

  if (params.service && Array.isArray(params.service.professionalIds) && params.service.professionalIds.length > 0) {
    if (!params.service.professionalIds.includes(params.professionalId)) {
      return {
        available: false,
        code: 'INCOMPATIBLE_PROFESSIONAL',
        reason: 'O profissional selecionado não está habilitado para este procedimento.',
      };
    }
  }

  // Bloqueios, ausências e férias
  for (const blk of params.timeBlocks) {
    if (blk.isActive === false) continue;
    if (blk.professionalId !== params.professionalId) continue;
    if (blk.branchId && params.branchId && params.branchId !== 'all' && blk.branchId !== params.branchId) {
      continue;
    }
    const blkStart = new Date(blk.startTime).getTime();
    const blkEnd = new Date(blk.endTime).getTime();
    if (Number.isFinite(blkStart) && Number.isFinite(blkEnd) && blkStart < endMs && blkEnd > startMs) {
      return {
        available: false,
        code: 'PROFESSIONAL_BLOCKED',
        reason: `Horário bloqueado para este profissional (${blk.title || BLOCK_TYPE_LABELS[blk.blockType] || 'Indisponível'}).`,
      };
    }
  }

  // Regras de expediente obrigatórias (sem fallback implícito)
  const profRules = params.availabilityRules.filter(
    (r) =>
      r.isActive !== false &&
      r.professionalId === params.professionalId &&
      (!r.branchId || !params.branchId || params.branchId === 'all' || r.branchId === params.branchId)
  );

  if (profRules.length === 0) {
    return {
      available: false,
      code: 'NO_SCHEDULE_CONFIGURED',
      reason: 'Profissional sem agenda aberta para o período desejado.',
    };
  }

  const startLocal = dateToLocalYmdAndMinutes(new Date(startMs), params.timeZone);
  const endLocal = dateToLocalYmdAndMinutes(new Date(endMs), params.timeZone);
  if (startLocal.ymd !== endLocal.ymd && endLocal.minutes > 0) {
    return {
      available: false,
      code: 'OUTSIDE_WORKING_HOURS',
      reason: 'O procedimento ultrapassa o limite do expediente no dia selecionado.',
    };
  }
  const endMins = endLocal.ymd !== startLocal.ymd ? 24 * 60 : endLocal.minutes;
  const matchesRule = profRules.some((rule) => {
    if (rule.dayOfWeek !== startLocal.dow) return false;
    const wStart = hmToMinutes(rule.startTime);
    const wEnd = hmToMinutes(rule.endTime);
    if (startLocal.minutes < wStart || endMins > wEnd) return false;
    if (rule.breakStartTime && rule.breakEndTime) {
      const bStart = hmToMinutes(rule.breakStartTime);
      const bEnd = hmToMinutes(rule.breakEndTime);
      if (startLocal.minutes < bEnd && endMins > bStart) return false;
    }
    return true;
  });

  if (!matchesRule) {
    return {
      available: false,
      code: 'OUTSIDE_WORKING_HOURS',
      reason: 'Profissional sem agenda aberta para o período desejado.',
    };
  }

  // Conflito de agendamentos ativos (cancelados e reservas expiradas não bloqueiam)
  if (!params.isOverbook) {
    const conflict = params.appointments.find((apt) => {
      if (apt.status === 'cancelled') return false;
      if (apt.googleSyncStatus === 'pending_reservation' && apt.reservationExpiresAt) {
        const expMs = new Date(apt.reservationExpiresAt).getTime();
        if (Number.isFinite(expMs) && expMs < nowMs) return false;
      }
      if (params.excludeAppointmentId && apt.id === params.excludeAppointmentId) return false;
      if (apt.professionalId !== params.professionalId) return false;
      const aptStart = new Date(apt.startTime).getTime();
      const aptEnd = new Date(apt.endTime).getTime();
      return Number.isFinite(aptStart) && Number.isFinite(aptEnd) && aptStart < endMs && aptEnd > startMs;
    });

    if (conflict) {
      const timeFmtOpts: Intl.DateTimeFormatOptions = {
        hour: '2-digit',
        minute: '2-digit',
        ...(params.timeZone ? { timeZone: params.timeZone } : {}),
      };
      const startStr = new Date(conflict.startTime).toLocaleTimeString('pt-BR', timeFmtOpts);
      const endStr = new Date(conflict.endTime).toLocaleTimeString('pt-BR', timeFmtOpts);
      return {
        available: false,
        code: 'APPOINTMENT_CONFLICT',
        reason: `Conflito de horário com consulta existente (${startStr} – ${endStr}).`,
      };
    }
  }

  return { available: true };
}

/**
 * Gera sugestões de horários disponíveis na agenda local para a data, profissional e duração do procedimento.
 */
export function getWeekdayForDateYmd(dateYmd: string): number {
  const [y, m, d] = (dateYmd || '').split('-').map(Number);
  if (!y || !m || !d) return -1;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

export function hasOverlappingAvailabilityRule(
  candidate: {
    id?: string;
    dayOfWeek: number;
    branchId?: string | null;
    startTime: string;
    endTime: string;
    isActive?: boolean;
  },
  existingRules: Array<{
    id?: string;
    dayOfWeek: number;
    branchId?: string | null;
    startTime: string;
    endTime: string;
    isActive?: boolean;
  }>
): boolean {
  if (candidate.isActive === false) return false;
  const cStart = hmToMinutes(candidate.startTime);
  const cEnd = hmToMinutes(candidate.endTime);
  if (cEnd <= cStart) return false;
  return existingRules.some((rule) => {
    if (rule.isActive === false) return false;
    if (candidate.id && rule.id && candidate.id === rule.id) return false;
    if (Number(rule.dayOfWeek) !== Number(candidate.dayOfWeek)) return false;
    const branchApplies =
      !rule.branchId || !candidate.branchId || rule.branchId === candidate.branchId;
    if (!branchApplies) return false;
    const rStart = hmToMinutes(rule.startTime);
    const rEnd = hmToMinutes(rule.endTime);
    return cStart < rEnd && cEnd > rStart;
  });
}

export function buildAvailableSlotSuggestions(params: {
  dateYmd: string;
  branchId?: string;
  professionalId: string;
  service?: Service | null;
  durationMinutes: number;
  excludeAppointmentId?: string;
  timeZone?: string;
  nowMs?: number;
  appointments: Appointment[];
  availabilityRules: ProfessionalAvailabilityRule[];
  timeBlocks: ProfessionalTimeBlock[];
  stepMinutes?: number;
}): Array<{ hora: string; endHm: string; startIso: string; endIso: string }> {
  if (!params.dateYmd || !params.professionalId) return [];
  const duration = Math.max(1, Math.min(720, Math.round(params.durationMinutes || 30)));

  const dow = getWeekdayForDateYmd(params.dateYmd);
  if (dow < 0) return [];

  const profRules = params.availabilityRules.filter(
    (r) =>
      r.isActive !== false &&
      r.professionalId === params.professionalId &&
      r.dayOfWeek === dow &&
      (!r.branchId || !params.branchId || params.branchId === 'all' || r.branchId === params.branchId)
  );

  // Sem fallback implícito (08:00-18:00): exige agenda aberta configurada para o profissional/dia
  if (profRules.length === 0) {
    return [];
  }

  const ruleIntervals = profRules
    .map((r) => Number(r.slotIntervalMinutes))
    .filter((v) => Number.isFinite(v) && v >= 5 && v <= 120);
  const derivedRuleStep = ruleIntervals.length > 0 ? Math.min(...ruleIntervals) : undefined;
  const step = Math.max(5, Math.min(120, params.stepMinutes || derivedRuleStep || 15));

  const windows: Array<{ startMin: number; endMin: number }> = profRules.map((r) => ({
    startMin: hmToMinutes(r.startTime),
    endMin: hmToMinutes(r.endTime),
  }));

  const suggestions: Array<{ hora: string; endHm: string; startIso: string; endIso: string }> = [];
  const seenHm = new Set<string>();

  for (const w of windows) {
    for (let cursor = w.startMin; cursor + duration <= w.endMin; cursor += step) {
      const hh = String(Math.floor(cursor / 60)).padStart(2, '0');
      const mm = String(cursor % 60).padStart(2, '0');
      const hora = `${hh}:${mm}`;
      if (seenHm.has(hora)) continue;
      seenHm.add(hora);

      const calc = calculateEndTimeFromStart(params.dateYmd, hora, duration);
      if (!calc.valid) continue;

      const check = evaluateLocalSlotAvailability({
        branchId: params.branchId,
        professionalId: params.professionalId,
        service: params.service,
        startIso: calc.startIso,
        endIso: calc.endIso,
        excludeAppointmentId: params.excludeAppointmentId,
        isOverbook: false,
        isNewAppointment: true,
        timeZone: params.timeZone,
        nowMs: params.nowMs,
        appointments: params.appointments,
        availabilityRules: params.availabilityRules,
        timeBlocks: params.timeBlocks,
      });

      if (check.available) {
        suggestions.push({
          hora,
          endHm: calc.endHm,
          startIso: calc.startIso,
          endIso: calc.endIso,
        });
      }
    }
  }

  return suggestions;
}

async function resolveOrgUuid(organizationId?: string): Promise<string | null> {
  if (isServiceUuid(organizationId)) return organizationId.trim();
  const localOrg = StorageService.getOrganization();
  if (isServiceUuid(localOrg.id)) return localOrg.id.trim();
  const slug = (localOrg.slug || '').trim().toLowerCase();
  if (!slug) return null;
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data } = await supabase
    .from('organizations')
    .select('id')
    .eq('slug', slug)
    .limit(1)
    .maybeSingle();
  return data?.id ? String(data.id) : null;
}

export const ServicesCloudService = {
  fetchServicesWithProfessionalsFromCloud: async (params?: {
    organizationId?: string;
    includeInactive?: boolean;
  }): Promise<{ services: Service[]; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      const local = StorageService.getServices(params?.organizationId);
      return {
        services: params?.includeInactive ? local : local.filter((s) => s.isActive !== false),
      };
    }

    try {
      const orgId = await resolveOrgUuid(params?.organizationId);
      if (!orgId) {
        return { services: [], error: 'Organização ativa não identificada.' };
      }
      let query = supabase
        .from('services')
        .select('*, service_professionals (professional_id), service_specialties (specialty_id)')
        .eq('organization_id', orgId)
        .order('name', { ascending: true });

      if (!params?.includeInactive) query = query.eq('is_active', true);

      let { data, error } = await query;

      if (error) {
        // Fallback caso service_specialties ainda não exista no ambiente
        let fallbackQuery = supabase
          .from('services')
          .select('*, service_professionals (professional_id)')
          .eq('organization_id', orgId)
          .order('name', { ascending: true });
        if (!params?.includeInactive) fallbackQuery = fallbackQuery.eq('is_active', true);
        const fallbackRes = await fallbackQuery;
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

      if (error) {
        // Fallback caso a tabela relacional service_professionals ainda não exista no ambiente
        let flatQuery = supabase
          .from('services')
          .select('*')
          .order('name', { ascending: true });
        if (orgId) flatQuery = flatQuery.eq('organization_id', orgId);
        if (!params?.includeInactive) flatQuery = flatQuery.eq('is_active', true);
        const flatRes = await flatQuery;
        data = flatRes.data;
        error = flatRes.error;
      }

      if (error) {
        return {
          services: [],
          error: translateSchedulingErrorMessage(error.message, error.code),
        };
      }

      const cachedSpecMap = new Map(
        StorageService.getSpecialties(orgId).map((sp) => [sp.id, sp.name])
      );

      const mapped: Service[] = ((data || []) as Array<Record<string, unknown>>).map((row) => {
        const rawLinks = Array.isArray(row.service_professionals)
          ? (row.service_professionals as Array<Record<string, unknown>>)
          : [];
        const linkedIds = Array.from(
          new Set(
            rawLinks
              .map((l) => (l.professional_id ? String(l.professional_id) : ''))
              .filter(Boolean)
          )
        );
        const defaultProfId = row.default_professional_id
          ? String(row.default_professional_id)
          : undefined;
        if (defaultProfId && !linkedIds.includes(defaultProfId) && linkedIds.length === 0) {
          linkedIds.push(defaultProfId);
        }

        const rawSpecLinks = Array.isArray(row.service_specialties)
          ? (row.service_specialties as Array<Record<string, unknown>>)
          : [];
        const linkedSpecIds = Array.from(
          new Set(
            rawSpecLinks
              .map((l) => (l.specialty_id ? String(l.specialty_id) : ''))
              .filter(Boolean)
          )
        );
        const legacySpecId = row.specialty_id ? String(row.specialty_id) : undefined;
        if (legacySpecId && linkedSpecIds.length === 0) {
          linkedSpecIds.push(legacySpecId);
        }

        return {
          id: String(row.id),
          organizationId: String(row.organization_id || orgId || ''),
          name: String(row.name || ''),
          durationMinutes: Number(row.duration_minutes || 30),
          price: Number(row.price || 0),
          description: row.description ? String(row.description) : undefined,
          specialtyId: linkedSpecIds[0] || legacySpecId,
          specialtyIds: linkedSpecIds,
          specialtyNames: linkedSpecIds.map((id) => cachedSpecMap.get(id) || '').filter(Boolean),
          defaultProfessionalId: defaultProfId,
          professionalIds: linkedIds,
          isActive: row.is_active !== false,
          createdAt: row.created_at ? String(row.created_at) : undefined,
          updatedAt: row.updated_at ? String(row.updated_at) : undefined,
        };
      });

      StorageService.replaceServicesCache(mapped);
      return { services: mapped };
    } catch (err) {
      return {
        services: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  saveServiceToCloud: async (input: {
    id?: string;
    organizationId?: string;
    name: string;
    description?: string;
    durationMinutes: number;
    price: number;
    professionalIds: string[];
    specialtyIds?: string[];
    isActive: boolean;
  }): Promise<{ success: boolean; service?: Service; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        success: false,
        error: 'Conexão com o Supabase não configurada. Não é possível salvar procedimentos fora do banco.',
      };
    }

    const trimmedName = input.name.trim();
    if (trimmedName.length < 2) {
      return { success: false, error: 'Informe o nome do procedimento (mínimo 2 caracteres).' };
    }
    const safeDuration = Math.round(Number(input.durationMinutes));
    if (!Number.isFinite(safeDuration) || safeDuration < 1 || safeDuration > 720) {
      return {
        success: false,
        error: 'A duração deve estar entre 1 e 720 minutos.',
      };
    }
    const safePrice = Math.round(Number(input.price) * 100) / 100;
    if (!Number.isFinite(safePrice) || safePrice < 0) {
      return { success: false, error: 'O valor do procedimento deve ser maior ou igual a R$ 0,00.' };
    }

    const validProfIds = Array.from(new Set((input.professionalIds || []).filter(isServiceUuid)));
    const hasExplicitSpecialties = Array.isArray(input.specialtyIds);
    const validSpecIds = hasExplicitSpecialties
      ? Array.from(new Set((input.specialtyIds || []).filter(isServiceUuid)))
      : [];

    try {
      const orgId = await resolveOrgUuid(input.organizationId);
      if (!orgId) {
        return { success: false, error: 'Organização não encontrada no Supabase.' };
      }

      const payload: Record<string, unknown> = {
        organization_id: orgId,
        name: trimmedName,
        description: input.description?.trim() || null,
        duration_minutes: safeDuration,
        price: safePrice,
        default_professional_id: validProfIds[0] || null,
        is_active: Boolean(input.isActive),
        updated_at: new Date().toISOString(),
      };
      if (hasExplicitSpecialties) {
        payload.specialty_id = validSpecIds[0] || null;
      }

      const isUpdate = isServiceUuid(input.id);
      let savedRow: Record<string, unknown> | null = null;

      if (isUpdate) {
        const { data, error } = await supabase
          .from('services')
          .update(payload)
          .eq('id', input.id!)
          .eq('organization_id', orgId)
          .select('*')
          .single();

        if (error || !data) {
          return {
            success: false,
            error: translateSchedulingErrorMessage(error?.message, error?.code),
          };
        }
        savedRow = data as Record<string, unknown>;
      } else {
        const { data, error } = await supabase
          .from('services')
          .insert(payload)
          .select('*')
          .single();

        if (error || !data) {
          return {
            success: false,
            error: translateSchedulingErrorMessage(error?.message, error?.code),
          };
        }
        savedRow = data as Record<string, unknown>;
      }

      const serviceId = String(savedRow.id);

      // Sincroniza profissionais habilitados em public.service_professionals
      const { error: delLinksErr } = await supabase
        .from('service_professionals')
        .delete()
        .eq('service_id', serviceId)
        .eq('organization_id', orgId);

      if (delLinksErr && !delLinksErr.message?.includes('does not exist')) {
        return {
          success: false,
          error: translateSchedulingErrorMessage(delLinksErr.message, delLinksErr.code),
        };
      }

      if (validProfIds.length > 0) {
        const linkInserts = validProfIds.map((pId) => ({
          organization_id: orgId,
          service_id: serviceId,
          professional_id: pId,
        }));
        const { error: insLinksErr } = await supabase
          .from('service_professionals')
          .insert(linkInserts);
        if (insLinksErr && !insLinksErr.message?.includes('does not exist')) {
          return {
            success: false,
            error: translateSchedulingErrorMessage(insLinksErr.message, insLinksErr.code),
          };
        }
      }

      // Sincroniza especialidades opcionais relacionadas ao procedimento (service_specialties)
      if (hasExplicitSpecialties) {
        const { error: delSpecErr } = await supabase
          .from('service_specialties')
          .delete()
          .eq('service_id', serviceId)
          .eq('organization_id', orgId);

        if (delSpecErr && !delSpecErr.message?.includes('does not exist')) {
          return {
            success: false,
            error: translateSchedulingErrorMessage(delSpecErr.message, delSpecErr.code),
          };
        }

        if (validSpecIds.length > 0 && !delSpecErr?.message?.includes('does not exist')) {
          const { error: insSpecErr } = await supabase.from('service_specialties').insert(
            validSpecIds.map((spId) => ({
              organization_id: orgId,
              service_id: serviceId,
              specialty_id: spId,
            }))
          );
          if (insSpecErr && !insSpecErr.message?.includes('does not exist')) {
            return {
              success: false,
              error: translateSchedulingErrorMessage(insSpecErr.message, insSpecErr.code),
            };
          }
        }
      }

      const cachedSpecMap = new Map(
        StorageService.getSpecialties(orgId).map((sp) => [sp.id, sp.name])
      );
      const finalSpecIds = hasExplicitSpecialties
        ? validSpecIds
        : savedRow.specialty_id
        ? [String(savedRow.specialty_id)]
        : [];

      const mapped: Service = {
        id: serviceId,
        organizationId: orgId,
        name: String(savedRow.name || trimmedName),
        description: savedRow.description ? String(savedRow.description) : undefined,
        durationMinutes: Number(savedRow.duration_minutes || safeDuration),
        price: Number(savedRow.price ?? safePrice),
        specialtyId: finalSpecIds[0] || undefined,
        specialtyIds: finalSpecIds,
        specialtyNames: finalSpecIds.map((id) => cachedSpecMap.get(id) || '').filter(Boolean),
        defaultProfessionalId: validProfIds[0] || undefined,
        professionalIds: validProfIds,
        isActive: savedRow.is_active !== false,
        createdAt: savedRow.created_at ? String(savedRow.created_at) : undefined,
        updatedAt: savedRow.updated_at ? String(savedRow.updated_at) : undefined,
      };

      StorageService.saveService(mapped);
      void StorageService.addAuditLogToCloud({
        organizationId: orgId,
        action: isUpdate ? 'update_service' : 'create_service',
        entity: 'Procedimentos e Serviços',
        entityId: serviceId,
        details: `${mapped.name} (${mapped.durationMinutes} min · ${formatBrlCurrency(mapped.price)})`,
      });

      return { success: true, service: mapped };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  toggleServiceStatusInCloud: async (
    service: Service,
    nextActive: boolean
  ): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }
    if (!isServiceUuid(service.id)) {
      return { success: false, error: 'ID de procedimento inválido.' };
    }

    try {
      const { error } = await supabase
        .from('services')
        .update({ is_active: nextActive, updated_at: new Date().toISOString() })
        .eq('id', service.id);

      if (error) {
        return { success: false, error: translateSchedulingErrorMessage(error.message, error.code) };
      }

      StorageService.saveService({ ...service, isActive: nextActive });
      void StorageService.addAuditLogToCloud({
        organizationId: service.organizationId,
        action: nextActive ? 'activate_service' : 'inactivate_service',
        entity: 'Procedimentos e Serviços',
        entityId: service.id,
        details: `${service.name} -> ${nextActive ? 'Ativo' : 'Inativo'}`,
      });

      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  checkServiceUsageInCloud: async (
    serviceId: string
  ): Promise<{ used: boolean; appointmentCount: number; attendanceCount: number; financialCount: number }> => {
    const supabase = getSupabase();
    if (!supabase || !isServiceUuid(serviceId)) {
      return { used: false, appointmentCount: 0, attendanceCount: 0, financialCount: 0 };
    }

    const [aptRes, attRes, finRes] = await Promise.all([
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('service_id', serviceId),
      supabase.from('attendance_calls').select('id', { count: 'exact', head: true }).eq('service_id', serviceId),
      supabase.from('financial_transactions').select('id', { count: 'exact', head: true }).eq('service_id', serviceId),
    ]);

    const appointmentCount = aptRes.count || 0;
    const attendanceCount = attRes.count || 0;
    const financialCount = finRes.count || 0;

    return {
      used: appointmentCount > 0 || attendanceCount > 0 || financialCount > 0,
      appointmentCount,
      attendanceCount,
      financialCount,
    };
  },

  deleteServiceInCloud: async (
    service: Service
  ): Promise<{ success: boolean; blockedByUsage?: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }
    if (!isServiceUuid(service.id)) {
      return { success: false, error: 'ID de procedimento inválido.' };
    }

    try {
      const usage = await ServicesCloudService.checkServiceUsageInCloud(service.id);
      if (usage.used) {
        return {
          success: false,
          blockedByUsage: true,
          error:
            'Este procedimento já possui histórico em agendamentos, atendimentos ou lançamentos financeiros e não pode ser excluído fisicamente. Utilize a opção Inativar.',
        };
      }

      const { error } = await supabase.from('services').delete().eq('id', service.id);
      if (error) {
        return {
          success: false,
          blockedByUsage: error.message?.includes('PROCEDURE_IN_USE:') || error.code === '23503',
          error: translateSchedulingErrorMessage(error.message, error.code),
        };
      }

      StorageService.removeServiceFromCache(service.id);
      void StorageService.addAuditLogToCloud({
        organizationId: service.organizationId,
        action: 'delete_service',
        entity: 'Procedimentos e Serviços',
        entityId: service.id,
        details: `Exclusão física de procedimento sem histórico: ${service.name}`,
      });

      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  fetchAvailabilityAndBlocksFromCloud: async (params?: {
    organizationId?: string;
    professionalId?: string;
  }): Promise<{
    rules: ProfessionalAvailabilityRule[];
    blocks: ProfessionalTimeBlock[];
    error?: string;
  }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { rules: [], blocks: [] };
    }

    try {
      const orgId = await resolveOrgUuid(params?.organizationId);
      let rulesQuery = supabase
        .from('professional_availability_rules')
        .select('*')
        .order('day_of_week', { ascending: true })
        .order('start_time', { ascending: true });
      let blocksQuery = supabase
        .from('professional_time_blocks')
        .select('*')
        .order('start_time', { ascending: false });

      if (orgId) {
        rulesQuery = rulesQuery.eq('organization_id', orgId);
        blocksQuery = blocksQuery.eq('organization_id', orgId);
      }
      if (isServiceUuid(params?.professionalId)) {
        rulesQuery = rulesQuery.eq('professional_id', params!.professionalId!);
        blocksQuery = blocksQuery.eq('professional_id', params!.professionalId!);
      }

      const [rulesRes, blocksRes] = await Promise.all([rulesQuery, blocksQuery]);

      const rules: ProfessionalAvailabilityRule[] = ((rulesRes.data || []) as Array<Record<string, unknown>>).map(
        (r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id || orgId || ''),
          branchId: r.branch_id ? String(r.branch_id) : null,
          professionalId: String(r.professional_id),
          dayOfWeek: Number(r.day_of_week ?? 1),
          startTime: String(r.start_time || '08:00').slice(0, 5),
          endTime: String(r.end_time || '18:00').slice(0, 5),
          breakStartTime: r.break_start_time ? String(r.break_start_time).slice(0, 5) : null,
          breakEndTime: r.break_end_time ? String(r.break_end_time).slice(0, 5) : null,
          slotIntervalMinutes:
            r.slot_interval_minutes != null && Number.isFinite(Number(r.slot_interval_minutes))
              ? Number(r.slot_interval_minutes)
              : undefined,
          isActive: r.is_active !== false,
          createdAt: r.created_at ? String(r.created_at) : undefined,
          updatedAt: r.updated_at ? String(r.updated_at) : undefined,
        })
      );

      const blocks: ProfessionalTimeBlock[] = ((blocksRes.data || []) as Array<Record<string, unknown>>).map(
        (b) => ({
          id: String(b.id),
          organizationId: String(b.organization_id || orgId || ''),
          branchId: b.branch_id ? String(b.branch_id) : null,
          professionalId: String(b.professional_id),
          blockType: (b.block_type as ProfessionalTimeBlock['blockType']) || 'block',
          title: String(b.title || 'Bloqueio de Agenda'),
          startTime: String(b.start_time),
          endTime: String(b.end_time),
          notes: b.notes ? String(b.notes) : undefined,
          isActive: b.is_active !== false,
          createdAt: b.created_at ? String(b.created_at) : undefined,
          updatedAt: b.updated_at ? String(b.updated_at) : undefined,
        })
      );

      const err = rulesRes.error || blocksRes.error;
      return {
        rules,
        blocks,
        error: err ? translateSchedulingErrorMessage(err.message, err.code) : undefined,
      };
    } catch (err) {
      return {
        rules: [],
        blocks: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  saveAvailabilityRuleToCloud: async (input: {
    id?: string;
    organizationId?: string;
    branchId?: string | null;
    professionalId: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    breakStartTime?: string | null;
    breakEndTime?: string | null;
    slotIntervalMinutes?: number | null;
    isActive?: boolean;
  }): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) return { success: false, error: 'Conexão com o Supabase não configurada.' };
    if (!isServiceUuid(input.professionalId)) {
      return { success: false, error: 'Selecione um profissional válido.' };
    }
    if (hmToMinutes(input.endTime) <= hmToMinutes(input.startTime)) {
      return { success: false, error: 'O horário de encerramento deve ser posterior ao início.' };
    }
    if (
      (input.breakStartTime && !input.breakEndTime) ||
      (!input.breakStartTime && input.breakEndTime)
    ) {
      return { success: false, error: 'Informe início e término do intervalo ou deixe ambos em branco.' };
    }
    if (input.breakStartTime && input.breakEndTime) {
      const bs = hmToMinutes(input.breakStartTime);
      const be = hmToMinutes(input.breakEndTime);
      const s = hmToMinutes(input.startTime);
      const e = hmToMinutes(input.endTime);
      if (be <= bs || bs < s || be > e) {
        return { success: false, error: 'O intervalo deve estar inteiramente dentro do expediente.' };
      }
    }

    try {
      const orgId = await resolveOrgUuid(input.organizationId);
      if (!orgId) return { success: false, error: 'Organização não encontrada.' };

      const normalizedBranchId = isServiceUuid(input.branchId) ? input.branchId : null;
      if (input.isActive !== false) {
        const { data: sameDayRows } = await supabase
          .from('professional_availability_rules')
          .select('id, day_of_week, branch_id, start_time, end_time, is_active')
          .eq('organization_id', orgId)
          .eq('professional_id', input.professionalId)
          .eq('day_of_week', input.dayOfWeek)
          .eq('is_active', true);

        const existingSameDay = ((sameDayRows || []) as Array<Record<string, unknown>>).map(
          (r) => ({
            id: String(r.id),
            dayOfWeek: Number(r.day_of_week),
            branchId: r.branch_id ? String(r.branch_id) : null,
            startTime: String(r.start_time || '').slice(0, 5),
            endTime: String(r.end_time || '').slice(0, 5),
            isActive: r.is_active !== false,
          })
        );

        if (
          hasOverlappingAvailabilityRule(
            {
              id: input.id,
              dayOfWeek: input.dayOfWeek,
              branchId: normalizedBranchId,
              startTime: input.startTime,
              endTime: input.endTime,
              isActive: true,
            },
            existingSameDay
          )
        ) {
          return {
            success: false,
            error: `Já existe um período de atendimento sobreposto em ${WEEKDAY_LABELS[input.dayOfWeek] || 'neste dia'} (${input.startTime} – ${input.endTime}).`,
          };
        }
      }

      const payload: Record<string, unknown> = {
        organization_id: orgId,
        branch_id: normalizedBranchId,
        professional_id: input.professionalId,
        day_of_week: input.dayOfWeek,
        start_time: input.startTime,
        end_time: input.endTime,
        break_start_time: input.breakStartTime || null,
        break_end_time: input.breakEndTime || null,
        is_active: input.isActive !== false,
      };
      if (
        input.slotIntervalMinutes != null &&
        Number.isFinite(Number(input.slotIntervalMinutes)) &&
        Number(input.slotIntervalMinutes) >= 5 &&
        Number(input.slotIntervalMinutes) <= 120
      ) {
        payload.slot_interval_minutes = Math.round(Number(input.slotIntervalMinutes));
      }

      const { error } = isServiceUuid(input.id)
        ? await supabase
            .from('professional_availability_rules')
            .update(payload)
            .eq('id', input.id!)
        : await supabase.from('professional_availability_rules').insert(payload);

      if (error) {
        return { success: false, error: translateSchedulingErrorMessage(error.message, error.code) };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  deleteAvailabilityRuleInCloud: async (id: string): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) return { success: false, error: 'Conexão com o Supabase não configurada.' };
    const { error } = await supabase.from('professional_availability_rules').delete().eq('id', id);
    if (error) {
      return { success: false, error: translateSchedulingErrorMessage(error.message, error.code) };
    }
    return { success: true };
  },

  saveTimeBlockToCloud: async (input: {
    id?: string;
    organizationId?: string;
    branchId?: string | null;
    professionalId: string;
    blockType: ProfessionalTimeBlock['blockType'];
    title: string;
    startTime: string;
    endTime: string;
    notes?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) return { success: false, error: 'Conexão com o Supabase não configurada.' };
    if (!isServiceUuid(input.professionalId)) {
      return { success: false, error: 'Selecione um profissional válido.' };
    }
    if (!input.title.trim()) {
      return { success: false, error: 'Informe um título/motivo para o bloqueio.' };
    }
    if (new Date(input.endTime).getTime() <= new Date(input.startTime).getTime()) {
      return { success: false, error: 'O término do bloqueio deve ser posterior ao início.' };
    }

    try {
      const orgId = await resolveOrgUuid(input.organizationId);
      if (!orgId) return { success: false, error: 'Organização não encontrada.' };

      const payload = {
        organization_id: orgId,
        branch_id: isServiceUuid(input.branchId) ? input.branchId : null,
        professional_id: input.professionalId,
        block_type: input.blockType,
        title: input.title.trim(),
        start_time: input.startTime,
        end_time: input.endTime,
        notes: input.notes?.trim() || null,
        is_active: true,
      };

      const { error } = isServiceUuid(input.id)
        ? await supabase.from('professional_time_blocks').update(payload).eq('id', input.id!)
        : await supabase.from('professional_time_blocks').insert(payload);

      if (error) {
        return { success: false, error: translateSchedulingErrorMessage(error.message, error.code) };
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  deleteTimeBlockInCloud: async (id: string): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) return { success: false, error: 'Conexão com o Supabase não configurada.' };
    const { error } = await supabase.from('professional_time_blocks').delete().eq('id', id);
    if (error) {
      return { success: false, error: translateSchedulingErrorMessage(error.message, error.code) };
    }
    return { success: true };
  },

  fetchActiveProfessionalsFromCloud: async (params?: {
    organizationId?: string;
  }): Promise<{ professionals: Professional[]; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        professionals: StorageService.getProfessionals(params?.organizationId).filter(
          (p) => p.isActive !== false
        ),
      };
    }

    try {
      const orgId = await resolveOrgUuid(params?.organizationId);
      if (!orgId) {
        return { professionals: [], error: 'Organização ativa não identificada.' };
      }

      const [profsRes, profBranchesRes, profSpecsRes] = await Promise.all([
        supabase
          .from('professionals')
          .select('*')
          .eq('organization_id', orgId)
          .eq('is_active', true)
          .order('full_name', { ascending: true }),
        supabase
          .from('professional_branches')
          .select('professional_id, branch_id')
          .eq('organization_id', orgId),
        supabase
          .from('professional_specialties')
          .select('professional_id, specialty_id')
          .eq('organization_id', orgId),
      ]);

      if (profsRes.error) {
        return {
          professionals: [],
          error: translateSchedulingErrorMessage(profsRes.error.message, profsRes.error.code),
        };
      }

      const branchesByProf = new Map<string, string[]>();
      for (const row of (profBranchesRes.data || []) as Array<Record<string, unknown>>) {
        const pId = String(row.professional_id || '');
        const bId = String(row.branch_id || '');
        if (!pId || !bId) continue;
        const list = branchesByProf.get(pId) || [];
        if (!list.includes(bId)) list.push(bId);
        branchesByProf.set(pId, list);
      }

      const specsByProf = new Map<string, string[]>();
      for (const row of (profSpecsRes.data || []) as Array<Record<string, unknown>>) {
        const pId = String(row.professional_id || '');
        const sId = String(row.specialty_id || '');
        if (!pId || !sId) continue;
        const list = specsByProf.get(pId) || [];
        if (!list.includes(sId)) list.push(sId);
        specsByProf.set(pId, list);
      }

      const cachedSpecMap = new Map(
        StorageService.getSpecialties(orgId).map((sp) => [sp.id, sp.name])
      );

      const mapped: Professional[] = ((profsRes.data || []) as Array<Record<string, unknown>>).map(
        (p) => {
          const pId = String(p.id);
          const legacySpecId = p.specialty_id ? String(p.specialty_id) : '';
          const linkedSpecs = specsByProf.get(pId) || [];
          const specialtyIds =
            linkedSpecs.length > 0 ? linkedSpecs : legacySpecId ? [legacySpecId] : [];
          return {
            id: pId,
            organizationId: String(p.organization_id || orgId),
            userProfileId: p.user_profile_id ? String(p.user_profile_id) : undefined,
            fullName: String(p.full_name || ''),
            councilNumber: String(p.council_number || ''),
            specialtyId: specialtyIds[0] || legacySpecId,
            specialtyIds,
            specialtyNames: specialtyIds.map((id) => cachedSpecMap.get(id) || '').filter(Boolean),
            branchIds: branchesByProf.get(pId) || [],
            phone: String(p.phone || ''),
            email: String(p.email || ''),
            bio: String(p.bio || ''),
            color: String(p.color || '#0284c7'),
            isActive: p.is_active !== false,
            createdAt: p.created_at ? String(p.created_at) : undefined,
            updatedAt: p.updated_at ? String(p.updated_at) : undefined,
          };
        }
      );

      return { professionals: mapped };
    } catch (err) {
      return {
        professionals: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  checkAvailabilityViaRpc: async (params: {
    organizationId: string;
    branchId: string;
    professionalId: string;
    serviceId?: string;
    startTime: string;
    endTime: string;
    excludeAppointmentId?: string;
    isOverbook?: boolean;
  }): Promise<SlotEvaluationResult> => {
    const supabase = getSupabase();
    if (!supabase) return { available: true };
    if (
      !isServiceUuid(params.organizationId) ||
      !isServiceUuid(params.branchId) ||
      !isServiceUuid(params.professionalId)
    ) {
      return { available: true };
    }

    const { data, error } = await supabase.rpc('medsync_check_professional_availability', {
      p_organization_id: params.organizationId,
      p_branch_id: params.branchId,
      p_professional_id: params.professionalId,
      p_service_id: isServiceUuid(params.serviceId) ? params.serviceId : null,
      p_start_time: params.startTime,
      p_end_time: params.endTime,
      p_exclude_appointment_id: isServiceUuid(params.excludeAppointmentId)
        ? params.excludeAppointmentId
        : null,
      p_is_overbook: Boolean(params.isOverbook),
    });

    if (error || !data || typeof data !== 'object') {
      return { available: true };
    }
    const res = data as { available?: boolean; code?: SlotEvaluationResult['code']; reason?: string };
    return {
      available: res.available !== false,
      code: res.code,
      reason: res.reason,
    };
  },
};
