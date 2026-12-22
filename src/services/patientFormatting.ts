export const BUSINESS_TIMEZONE = 'America/Sao_Paulo';

/**
 * Formata o nome do paciente exclusivamente para exibição visual em LETRAS MAIÚSCULAS,
 * respeitando acentuação e regras linguísticas do português brasileiro (pt-BR).
 * Nunca modifica o dado original armazenado no banco.
 */
export function formatPatientNameUppercase(name?: string | null): string {
  const raw = typeof name === 'string' ? name.trim() : '';
  if (!raw) return '';
  return raw.toLocaleUpperCase('pt-BR');
}

/**
 * Comparador alfabético compatível com o português brasileiro (A–Z),
 * considerando acentos, cedilha, sobrenomes e nomes compostos.
 */
export function comparePatientNamesPtBr(
  nameA?: string | null,
  nameB?: string | null
): number {
  const a = (nameA || '').trim();
  const b = (nameB || '').trim();
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, 'pt-BR', {
    sensitivity: 'base',
    numeric: true,
    ignorePunctuation: false,
  });
}

/**
 * Retorna uma nova lista de pacientes ordenada alfabeticamente (pt-BR),
 * sem mutar o array original.
 */
export function sortPatientsAlphabetically<T extends { fullName?: string | null }>(
  list: readonly T[],
  direction: 'asc' | 'desc' = 'asc'
): T[] {
  const factor = direction === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => comparePatientNamesPtBr(a?.fullName, b?.fullName) * factor);
}

/**
 * Retorna uma nova lista ordenada alfabeticamente pelo nome do paciente extraído via seletor,
 * sem mutar o array original.
 */
export function sortItemsByPatientName<T>(
  list: readonly T[],
  getName: (item: T) => string | null | undefined,
  direction: 'asc' | 'desc' = 'asc'
): T[] {
  const factor = direction === 'desc' ? -1 : 1;
  return [...list].sort(
    (a, b) => comparePatientNamesPtBr(getName(a), getName(b)) * factor
  );
}

/**
 * Converte uma data/instante (Date ou string ISO) para o formato YYYY-MM-DD
 * no fuso horário de negócio configurado (padrão: America/Sao_Paulo).
 */
export function getDateYmdInTimezone(
  input: Date | string,
  timeZone: string = BUSINESS_TIMEZONE
): string {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
  }
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) {
    return getTodayInBusinessTimezone(new Date(), timeZone);
  }
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
    return formatter.format(dt);
  } catch {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

/**
 * Retorna a data de hoje (YYYY-MM-DD) no fuso horário de negócio (America/Sao_Paulo).
 */
export function getTodayInBusinessTimezone(
  now: Date = new Date(),
  timeZone: string = BUSINESS_TIMEZONE
): string {
  return getDateYmdInTimezone(now, timeZone);
}
