import { HelpArticle, HelpCategory, HelpSearchResult, HelpSubcategory } from './types';

export function normalizeSearchText(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Mapa de sinônimos práticos da rotina de clínicas médicas para melhorar
 * a descoberta mesmo quando o usuário não conhece o termo exato da interface.
 */
const SYNONYM_GROUPS: string[][] = [
  ['marcar consulta', 'agendar', 'agendamento', 'novo agendamento', 'consulta', 'encaixe', 'horario'],
  ['desmarcar', 'cancelar', 'remarcar', 'reagendar', 'falta', 'cancelamento'],
  ['esqueci minha senha', 'esqueci a senha', 'recuperar senha', 'redefinir senha', 'resetar senha', 'nao consigo entrar', 'login', 'acesso'],
  ['horario do medico', 'expediente', 'agenda aberta', 'disponibilidade', 'grade de horario', 'dias de atendimento', 'sem horarios'],
  ['medico', 'profissional', 'doutor', 'profissional de saude', 'corpo clinico', 'especialista'],
  ['paciente', 'ficha do paciente', 'cadastro de paciente', 'cliente', 'prontuario'],
  ['prontuario', 'pep', 'evolucao', 'soap', 'atendimento clinico', 'anamnese', 'receita', 'prescricao', 'atestado', 'exame'],
  ['receita', 'prescricao', 'receituario', 'medicamento'],
  ['bioimpedancia', 'antropometria', 'peso', 'imc', 'medidas'],
  ['painel tv', 'painel de chamada', 'fila', 'chamar paciente', 'recepcao', 'senhas'],
  ['whatsapp', 'megaapi', 'lembrete', 'confirmacao automatica', 'mensagem', 'comunicacao'],
  ['financeiro', 'caixa', 'pagamento', 'recibo', 'receita financeira', 'despesa', 'faturamento', 'baixa'],
  ['dominio', 'site', 'website', 'subdominio', 'dns', 'cname', 'site da clinica', 'endereco web'],
  ['permissao', 'acesso negado', 'papel', 'funcao', 'administrador', 'acumulo de funcoes', 'multiplos papeis', 'equipe', 'usuario'],
  ['google calendar', 'google agenda', 'sincronizar agenda', 'oauth', 'subagenda'],
  ['filial', 'unidade', 'matriz', 'modelo a', 'modelo b', 'compartilhamento', 'sala', 'consultorio'],
  ['procedimento', 'servico', 'especialidade', 'duracao', 'valor consulta'],
  ['lista de espera', 'fila de espera', 'desistencia', 'encaixe'],
  ['teste gratis', 'trial', 'assinatura', 'plano', 'licenca'],
];

export const RECOMMENDED_SEARCH_TERMS = [
  'marcar consulta',
  'esqueci minha senha',
  'horário do médico',
  'Google Calendar',
  'permissões e funções',
  'domínio próprio',
  'prontuário eletrônico',
  'lista de espera',
];

function expandQueryTerms(rawQuery: string): {
  normalizedQuery: string;
  baseTokens: string[];
  expandedTokens: string[];
  matchedPhrases: string[];
} {
  const normalizedQuery = normalizeSearchText(rawQuery);
  const baseTokens = normalizedQuery
    .split(' ')
    .filter((t) => t.length >= 2);

  const expandedSet = new Set<string>(baseTokens);
  const matchedPhrases = new Set<string>();

  for (const group of SYNONYM_GROUPS) {
    const normalizedGroup = group.map(normalizeSearchText);
    const hitsGroup = normalizedGroup.some(
      (phrase) =>
        normalizedQuery.includes(phrase) ||
        (phrase.length >= 4 && baseTokens.some((token) => phrase === token || token.startsWith(phrase)))
    );
    if (hitsGroup) {
      for (const phrase of normalizedGroup) {
        matchedPhrases.add(phrase);
        for (const token of phrase.split(' ')) {
          if (token.length >= 2) expandedSet.add(token);
        }
      }
    }
  }

  return {
    normalizedQuery,
    baseTokens,
    expandedTokens: Array.from(expandedSet),
    matchedPhrases: Array.from(matchedPhrases),
  };
}

function getArticleFullBodyText(article: HelpArticle): string {
  const parts: string[] = [
    article.objective,
    ...(article.prerequisites || []),
    ...article.steps.flatMap((s) => [s.title, s.description, ...(s.details || [])]),
    ...(article.sections || []).flatMap((sec) => [
      sec.heading,
      ...(sec.paragraphs || []),
      ...(sec.bullets || []),
      sec.callout?.title || '',
      sec.callout?.body || '',
    ]),
    article.practicalExample?.title || '',
    article.practicalExample?.scenario || '',
    article.practicalExample?.outcome || '',
    article.expectedResult,
    ...(article.callouts || []).flatMap((c) => [c.title, c.body]),
    ...(article.troubleshooting || []).flatMap((t) => [t.problem, t.cause, t.solution]),
  ];
  return parts.filter(Boolean).join(' ');
}

function buildExcerpt(article: HelpArticle, rawQuery: string): string {
  const normalizedTokens = normalizeSearchText(rawQuery)
    .split(' ')
    .filter((t) => t.length >= 2);

  const candidates = [
    article.summary,
    article.objective,
    ...article.steps.map((s) => `${s.title}: ${s.description}`),
    ...(article.sections || []).flatMap((s) => s.paragraphs || []),
    ...(article.troubleshooting || []).map((t) => `${t.problem} — ${t.solution}`),
  ];

  for (const candidate of candidates) {
    const norm = normalizeSearchText(candidate);
    if (normalizedTokens.some((tok) => norm.includes(tok))) {
      return candidate.length > 180 ? `${candidate.slice(0, 177).trim()}...` : candidate;
    }
  }
  return article.summary;
}

export function searchHelpArticles(
  query: string,
  articles: HelpArticle[],
  categories: HelpCategory[],
  options?: { categorySlug?: string; limit?: number }
): HelpSearchResult[] {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const categoryMap = new Map<string, HelpCategory>();
  const subMap = new Map<string, HelpSubcategory>();
  for (const cat of categories) {
    categoryMap.set(cat.slug, cat);
    for (const sub of cat.subcategories) {
      subMap.set(`${cat.slug}:${sub.slug}`, sub);
    }
  }

  const { normalizedQuery, baseTokens, expandedTokens, matchedPhrases } = expandQueryTerms(trimmed);
  if (!normalizedQuery) return [];

  const results: HelpSearchResult[] = [];

  for (const article of articles) {
    if (options?.categorySlug && article.categorySlug !== options.categorySlug) continue;
    const category = categoryMap.get(article.categorySlug);
    if (!category) continue;
    const subcategory = subMap.get(`${article.categorySlug}:${article.subcategorySlug}`);

    const normTitle = normalizeSearchText(article.title);
    const normSummary = normalizeSearchText(article.summary);
    const normModule = normalizeSearchText(`${article.moduleName} ${category.title} ${subcategory?.title || ''}`);
    const normKeywords = normalizeSearchText(article.keywords.join(' '));
    const normSynonyms = normalizeSearchText(article.synonyms.join(' '));
    const normBody = normalizeSearchText(getArticleFullBodyText(article));

    let score = 0;
    const matchedIn = new Set<'title' | 'summary' | 'keywords' | 'synonyms' | 'module' | 'content'>();

    // Frase exata
    if (normTitle.includes(normalizedQuery)) {
      score += 45;
      matchedIn.add('title');
    }
    if (normSynonyms.includes(normalizedQuery)) {
      score += 36;
      matchedIn.add('synonyms');
    }
    if (normKeywords.includes(normalizedQuery)) {
      score += 30;
      matchedIn.add('keywords');
    }
    if (normSummary.includes(normalizedQuery)) {
      score += 22;
      matchedIn.add('summary');
    }
    if (normModule.includes(normalizedQuery)) {
      score += 18;
      matchedIn.add('module');
    }
    if (normBody.includes(normalizedQuery)) {
      score += 14;
      matchedIn.add('content');
    }

    // Tokens diretos
    for (const token of baseTokens) {
      if (normTitle.includes(token)) {
        score += 12;
        matchedIn.add('title');
      }
      if (normKeywords.includes(token)) {
        score += 9;
        matchedIn.add('keywords');
      }
      if (normSynonyms.includes(token)) {
        score += 9;
        matchedIn.add('synonyms');
      }
      if (normSummary.includes(token)) {
        score += 6;
        matchedIn.add('summary');
      }
      if (normModule.includes(token)) {
        score += 5;
        matchedIn.add('module');
      }
      if (normBody.includes(token)) {
        score += 3;
        matchedIn.add('content');
      }
    }

    // Expansão por sinônimos
    if (matchedIn.size === 0 || score < 25) {
      for (const phrase of matchedPhrases) {
        if (phrase.length < 4) continue;
        if (normTitle.includes(phrase) || normSynonyms.includes(phrase)) {
          score += 14;
          matchedIn.add('synonyms');
        } else if (normKeywords.includes(phrase) || normSummary.includes(phrase)) {
          score += 8;
          matchedIn.add('keywords');
        } else if (normBody.includes(phrase)) {
          score += 5;
          matchedIn.add('content');
        }
      }
      for (const token of expandedTokens) {
        if (baseTokens.includes(token)) continue;
        if (normTitle.includes(token)) {
          score += 4;
          matchedIn.add('synonyms');
        } else if (normKeywords.includes(token) || normSynonyms.includes(token)) {
          score += 3;
          matchedIn.add('synonyms');
        }
      }
    }

    if (score > 0 && matchedIn.size > 0) {
      if (article.featured) score += 2;
      results.push({
        article,
        category,
        subcategory,
        score,
        excerpt: buildExcerpt(article, trimmed),
        matchedIn: Array.from(matchedIn),
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title, 'pt-BR'));
  return options?.limit ? results.slice(0, options.limit) : results;
}

/**
 * Divide um texto em trechos destacando correspondências sem usar HTML bruto/dangerouslySetInnerHTML.
 */
export function splitHighlightSegments(
  text: string,
  query: string
): Array<{ text: string; highlighted: boolean }> {
  const cleanQuery = (query || '').trim();
  if (!cleanQuery || !text) return [{ text, highlighted: false }];

  const queryTokens = Array.from(
    new Set(
      normalizeSearchText(cleanQuery)
        .split(' ')
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (queryTokens.length === 0) return [{ text, highlighted: false }];

  // Constrói mapeamento de índice do texto normalizado (preservando comprimento 1:1 para acentos NFD comuns)
  const chars = Array.from(text);
  const normChars = chars.map((ch) =>
    ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  );
  const normText = normChars.join('');

  const mask = new Array<boolean>(chars.length).fill(false);
  for (const token of queryTokens) {
    let startIndex = 0;
    while (startIndex < normText.length) {
      const found = normText.indexOf(token, startIndex);
      if (found === -1) break;
      for (let i = found; i < found + token.length && i < mask.length; i++) {
        mask[i] = true;
      }
      startIndex = found + token.length;
    }
  }

  const segments: Array<{ text: string; highlighted: boolean }> = [];
  let currentText = '';
  let currentFlag = mask[0] ?? false;

  for (let i = 0; i < chars.length; i++) {
    if (mask[i] !== currentFlag) {
      if (currentText) segments.push({ text: currentText, highlighted: currentFlag });
      currentText = chars[i];
      currentFlag = mask[i];
    } else {
      currentText += chars[i];
    }
  }
  if (currentText) segments.push({ text: currentText, highlighted: currentFlag });
  return segments;
}

export function getSuggestedQueries(query: string): string[] {
  const norm = normalizeSearchText(query);
  if (!norm) return RECOMMENDED_SEARCH_TERMS.slice(0, 5);
  const related = RECOMMENDED_SEARCH_TERMS.filter(
    (term) => normalizeSearchText(term) !== norm
  );
  return related.slice(0, 5);
}
