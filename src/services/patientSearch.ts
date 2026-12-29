import { comparePatientNamesPtBr, formatPatientNameUppercase } from './patientFormatting.ts';

export interface PatientSearchOption {
  id: string;
  fullName: string;
  socialName?: string | null;
  documentCpf?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  isActive?: boolean;
  organizationId?: string;
  /** Sobrescreve o texto principal exibido (ex.: preservando sufixo "(Inativo)" em filtros históricos). */
  displayLabel?: string;
  /** Linha complementar opcional abaixo do nome. */
  subtitle?: string;
  disabled?: boolean;
}

export interface FilterPatientOptionsConfig {
  /** Guarda defensiva extra contra mistura de clínicas (além do RLS no Supabase). */
  organizationId?: string;
  /** Quantidade máxima de resultados retornados. */
  limit?: number;
  /** Quantidade mínima de dígitos para disparar busca por CPF/telefone (evita falsos positivos). */
  minDigitsForContactMatch?: number;
}

export interface FilterPatientOptionsResult<T extends PatientSearchOption> {
  items: T[];
  totalMatches: number;
  truncated: boolean;
}

/**
 * Normaliza texto para pesquisa incremental:
 * - minúsculas (pt-BR)
 * - remove acentos e diacríticos (NFD)
 * - colapsa espaços repetidos
 */
export function normalizePatientSearchText(value?: string | null): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extrai apenas dígitos para comparação segura de CPF, telefone e WhatsApp.
 */
export function normalizeSearchDigits(value?: string | null): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\D/g, '');
}

/**
 * Remove caracteres especiais de padrões PostgREST `.or()`/`.ilike()` para evitar
 * quebra de sintaxe ou injeção de operadores em consultas no servidor.
 */
export function sanitizePostgrestSearchTerm(rawQuery?: string | null): string {
  if (typeof rawQuery !== 'string') return '';
  return rawQuery
    .replace(/[,()%*_\\"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/**
 * Formata o rótulo principal exibido no campo e na lista de resultados,
 * sem alterar o valor armazenado no banco de dados.
 */
export function formatPatientOptionPrimaryLabel(option: PatientSearchOption): string {
  if (option.displayLabel && option.displayLabel.trim()) {
    return option.displayLabel.trim();
  }
  const base = formatPatientNameUppercase(option.fullName);
  const social = formatPatientNameUppercase(option.socialName);
  const inactivePrefix = option.isActive === false ? '[INATIVO] ' : '';
  if (social && social !== base) {
    return `${inactivePrefix}${base} (${social})`;
  }
  return `${inactivePrefix}${base}`;
}

/**
 * Deduplica opções estritamente pelo identificador único (`id`).
 * Nunca remove homônimos com IDs diferentes para não confundir pacientes distintos.
 */
export function dedupePatientOptions<T extends PatientSearchOption>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/**
 * Calcula prioridade de correspondência para ranquear os resultados mais relevantes primeiro:
 * 0 = nome exato
 * 1 = começa com o termo pesquisado
 * 2 = alguma palavra do nome/nome social começa com o termo
 * 3 = contém o trecho ou todos os tokens no nome/nome social/rótulo
 * 4 = corresponde por CPF/telefone/WhatsApp (quando query possui dígitos suficientes)
 * -1 = não corresponde
 */
function computeMatchRank(
  option: PatientSearchOption,
  normalizedQuery: string,
  queryTokens: string[],
  queryDigits: string,
  minDigitsForContactMatch: number
): number {
  const normFull = normalizePatientSearchText(option.fullName);
  const normSocial = normalizePatientSearchText(option.socialName);
  const normDisplay = normalizePatientSearchText(option.displayLabel);
  const combinedText = [normFull, normSocial, normDisplay].filter(Boolean).join(' ');

  if (normFull === normalizedQuery || normSocial === normalizedQuery) {
    return 0;
  }
  if (normFull.startsWith(normalizedQuery) || normSocial.startsWith(normalizedQuery)) {
    return 1;
  }

  const words = combinedText.split(' ').filter(Boolean);
  if (words.some((w) => w.startsWith(normalizedQuery))) {
    return 2;
  }

  // Substring direta ou correspondência por múltiplos tokens (ex.: "ana costa" encontra "Ana Maria Costa")
  if (
    combinedText.includes(normalizedQuery) ||
    (queryTokens.length > 1 && queryTokens.every((token) => combinedText.includes(token)))
  ) {
    return 3;
  }

  // Correspondência por CPF / telefone / WhatsApp apenas quando houver dígitos suficientes
  // (e somente se não for uma busca mista de nome com um único dígito acidental).
  const hasLetters = /[a-z]/.test(normalizedQuery);
  if (!hasLetters && queryDigits.length >= minDigitsForContactMatch) {
    const cpfDigits = normalizeSearchDigits(option.documentCpf);
    const phoneDigits = normalizeSearchDigits(option.phone);
    const waDigits = normalizeSearchDigits(option.whatsapp);
    if (
      (cpfDigits && cpfDigits.includes(queryDigits)) ||
      (phoneDigits && phoneDigits.includes(queryDigits)) ||
      (waDigits && waDigits.includes(queryDigits))
    ) {
      return 4;
    }
  }

  return -1;
}

/**
 * Filtra, deduplica, ordena e limita opções de pacientes com isolamento opcional por organização.
 * Pesquisa insensível a maiúsculas/minúsculas e acentuação.
 */
export function filterPatientSearchOptions<T extends PatientSearchOption>(
  options: readonly T[],
  rawQuery: string,
  config: FilterPatientOptionsConfig = {}
): FilterPatientOptionsResult<T> {
  const { organizationId, limit = 60, minDigitsForContactMatch = 3 } = config;

  // Isolamento defensivo por clínica: rejeita explicitamente qualquer registro com organizationId divergente
  const tenantScoped = organizationId
    ? options.filter((opt) => !opt.organizationId || opt.organizationId === organizationId)
    : options;

  const unique = dedupePatientOptions(tenantScoped);
  const normalizedQuery = normalizePatientSearchText(rawQuery);

  let matched: T[];
  if (!normalizedQuery) {
    matched = [...unique].sort((a, b) =>
      comparePatientNamesPtBr(
        a.displayLabel || a.fullName,
        b.displayLabel || b.fullName
      )
    );
  } else {
    const queryTokens = normalizedQuery.split(' ').filter(Boolean);
    const queryDigits = normalizeSearchDigits(rawQuery);

    const scored: Array<{ item: T; rank: number }> = [];
    for (const item of unique) {
      const rank = computeMatchRank(
        item,
        normalizedQuery,
        queryTokens,
        queryDigits,
        minDigitsForContactMatch
      );
      if (rank >= 0) {
        scored.push({ item, rank });
      }
    }

    scored.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return comparePatientNamesPtBr(
        a.item.displayLabel || a.item.fullName,
        b.item.displayLabel || b.item.fullName
      );
    });
    matched = scored.map((entry) => entry.item);
  }

  const totalMatches = matched.length;
  const effectiveLimit = limit > 0 ? limit : totalMatches;
  const items = matched.slice(0, effectiveLimit);
  return {
    items,
    totalMatches,
    truncated: totalMatches > items.length,
  };
}

/**
 * Converte um registro de Patient (ou similar) em PatientSearchOption preservando
 * identificação e metadados de clínica.
 */
export function buildPatientSubtitle(
  option: Pick<PatientSearchOption, 'documentCpf' | 'phone' | 'whatsapp' | 'subtitle'>,
  mode: 'full' | 'phone' | 'cpf' | 'none' = 'full'
): string {
  if (option.subtitle !== undefined) return option.subtitle;
  if (mode === 'none') return '';

  const parts: string[] = [];
  const cpf = option.documentCpf?.trim();
  const phone = option.whatsapp?.trim() || option.phone?.trim();

  if ((mode === 'full' || mode === 'cpf') && cpf) {
    parts.push(`CPF: ${cpf}`);
  }
  if ((mode === 'full' || mode === 'phone') && phone) {
    parts.push(phone);
  }
  return parts.join(' · ');
}
