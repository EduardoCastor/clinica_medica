import { AppEnvironmentMode } from '../types';
import {
  NEXCLIN_CANONICAL_SITE_URL,
  NEXCLIN_INSTITUTIONAL_DESCRIPTION,
  NEXCLIN_INSTITUTIONAL_JSON_LD_ID,
  NEXCLIN_INSTITUTIONAL_TITLE,
  serializeInstitutionalJsonLd,
} from './institutionalIdentity';

export { NEXCLIN_CANONICAL_SITE_URL };
export const NEXCLIN_HELP_CENTER_URL = 'https://ajuda.nexclin.com.br/';

export interface HelpCenterSeoMeta {
  title: string;
  description: string;
  canonicalPath?: string;
  ogType?: 'website' | 'article';
  robots?: 'index, follow' | 'noindex, follow';
  jsonLd?: Record<string, unknown>;
}

const HELP_CENTER_JSON_LD_ID = 'nexclin-help-center-jsonld';

function isNexclinInstitutionalUrl(rawUrl: string): boolean {
  const cleaned = (rawUrl || '').trim();
  if (!cleaned) return false;
  try {
    const host = new URL(cleaned).hostname.toLowerCase();
    return (
      host === 'nexclin.com.br' ||
      host === 'www.nexclin.com.br' ||
      host === 'ajuda.nexclin.com.br'
    );
  } catch {
    return /^https?:\/\/(www\.|ajuda\.)?nexclin\.com\.br(\/|$)/i.test(cleaned);
  }
}

function upsertSingleMeta(
  doc: Document,
  attr: 'name' | 'property',
  key: string,
  content: string
): void {
  const matches = Array.from(
    doc.querySelectorAll(`meta[${attr}="${key}"]`)
  ) as HTMLMetaElement[];
  const target = matches[0] ?? doc.createElement('meta');
  if (matches.length === 0) {
    target.setAttribute(attr, key);
    doc.head.appendChild(target);
  }
  target.content = content;
  for (let i = 1; i < matches.length; i++) {
    matches[i].remove();
  }
}

function upsertCanonicalLink(doc: Document, href: string): void {
  const canonicals = Array.from(
    doc.querySelectorAll('link[rel="canonical"]')
  ) as HTMLLinkElement[];
  const primaryCanonical = canonicals[0] ?? doc.createElement('link');
  if (canonicals.length === 0) {
    primaryCanonical.rel = 'canonical';
    doc.head.appendChild(primaryCanonical);
  }
  primaryCanonical.href = href;
  for (let i = 1; i < canonicals.length; i++) {
    canonicals[i].remove();
  }
}

function removeInstitutionalMeta(doc: Document, attr: 'name' | 'property', key: string): void {
  const matches = Array.from(
    doc.querySelectorAll(`meta[${attr}="${key}"]`)
  ) as HTMLMetaElement[];
  for (const el of matches) {
    if (isNexclinInstitutionalUrl(el.content)) {
      el.remove();
    }
  }
}

function removeHelpCenterJsonLd(doc: Document): void {
  if (typeof doc.getElementById !== 'function') return;
  const existing = doc.getElementById(HELP_CENTER_JSON_LD_ID);
  if (existing) existing.remove();
}

function removeInstitutionalJsonLd(doc: Document): void {
  if (typeof doc.getElementById !== 'function') return;
  let existing = doc.getElementById(NEXCLIN_INSTITUTIONAL_JSON_LD_ID);
  while (existing) {
    existing.remove();
    existing = doc.getElementById(NEXCLIN_INSTITUTIONAL_JSON_LD_ID);
  }
}

function upsertInstitutionalJsonLd(doc: Document): void {
  if (typeof doc.getElementById !== 'function') return;
  removeInstitutionalJsonLd(doc);
  const script = doc.createElement('script');
  script.id = NEXCLIN_INSTITUTIONAL_JSON_LD_ID;
  script.type = 'application/ld+json';
  script.textContent = serializeInstitutionalJsonLd();
  doc.head.appendChild(script);
}

export function buildHelpCenterCanonicalUrl(canonicalPath = '/'): string {
  const cleanPath = (canonicalPath || '/').trim();
  if (!cleanPath || cleanPath === '/') return NEXCLIN_HELP_CENTER_URL;
  const withSlash = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  const withoutTrailing = withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
  return `${NEXCLIN_HELP_CENTER_URL.replace(/\/+$/, '')}${withoutTrailing}`;
}

export function syncHelpCenterHeadSeo(meta: HelpCenterSeoMeta, doc?: Document): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc || !targetDoc.head) return;

  const canonicalUrl = buildHelpCenterCanonicalUrl(meta.canonicalPath || '/');
  targetDoc.title = meta.title;

  upsertCanonicalLink(targetDoc, canonicalUrl);
  upsertSingleMeta(targetDoc, 'name', 'description', meta.description);
  upsertSingleMeta(targetDoc, 'name', 'robots', meta.robots || 'index, follow');
  upsertSingleMeta(targetDoc, 'property', 'og:site_name', 'Central de Ajuda NexClin');
  upsertSingleMeta(targetDoc, 'property', 'og:title', meta.title);
  upsertSingleMeta(targetDoc, 'property', 'og:description', meta.description);
  upsertSingleMeta(targetDoc, 'property', 'og:type', meta.ogType || 'website');
  upsertSingleMeta(targetDoc, 'property', 'og:url', canonicalUrl);
  upsertSingleMeta(targetDoc, 'name', 'twitter:card', 'summary_large_image');
  upsertSingleMeta(targetDoc, 'name', 'twitter:title', meta.title);
  upsertSingleMeta(targetDoc, 'name', 'twitter:description', meta.description);

  if (typeof targetDoc.getElementById === 'function' && meta.jsonLd) {
    removeHelpCenterJsonLd(targetDoc);
    const script = targetDoc.createElement('script');
    script.id = HELP_CENTER_JSON_LD_ID;
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(meta.jsonLd);
    targetDoc.head.appendChild(script);
  } else {
    removeHelpCenterJsonLd(targetDoc);
  }
}

/**
 * Synchronizes document head SEO tags for NexClin platform contexts only.
 * Leaves CLINIC_WEBSITE, CLINIC_BOOKING and SITE_UNAVAILABLE untouched so
 * ClinicWebsitePreview and UnknownClinicDomainPage remain authoritative.
 */
export function syncNexClinHeadSeo(mode: AppEnvironmentMode, doc?: Document): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc || !targetDoc.head) return;

  if (mode === 'CENTRAL_DE_AJUDA') {
    removeInstitutionalJsonLd(targetDoc);
    syncHelpCenterHeadSeo(
      {
        title: 'Central de Ajuda NexClin — Tutoriais, Guias e Documentação',
        description:
          'Aprenda a configurar sua clínica, agenda, prontuário eletrônico, financeiro, equipe, permissões e site institucional no NexClin.',
        canonicalPath: '/',
        ogType: 'website',
        robots: 'index, follow',
      },
      targetDoc
    );
    return;
  }

  if (mode === 'SAAS_LANDING') {
    removeHelpCenterJsonLd(targetDoc);
    targetDoc.title = NEXCLIN_INSTITUTIONAL_TITLE;
    upsertCanonicalLink(targetDoc, NEXCLIN_CANONICAL_SITE_URL);
    upsertSingleMeta(targetDoc, 'name', 'description', NEXCLIN_INSTITUTIONAL_DESCRIPTION);
    upsertSingleMeta(targetDoc, 'name', 'robots', 'index, follow');
    upsertSingleMeta(targetDoc, 'property', 'og:site_name', 'NexClin');
    upsertSingleMeta(targetDoc, 'property', 'og:title', NEXCLIN_INSTITUTIONAL_TITLE);
    upsertSingleMeta(targetDoc, 'property', 'og:description', NEXCLIN_INSTITUTIONAL_DESCRIPTION);
    upsertSingleMeta(targetDoc, 'property', 'og:type', 'website');
    upsertSingleMeta(targetDoc, 'property', 'og:url', NEXCLIN_CANONICAL_SITE_URL);
    upsertSingleMeta(targetDoc, 'name', 'twitter:card', 'summary_large_image');
    upsertSingleMeta(targetDoc, 'name', 'twitter:title', NEXCLIN_INSTITUTIONAL_TITLE);
    upsertSingleMeta(targetDoc, 'name', 'twitter:description', NEXCLIN_INSTITUTIONAL_DESCRIPTION);
    upsertInstitutionalJsonLd(targetDoc);
    return;
  }

  if (mode === 'CLINIC_APP' || mode === 'SAAS_ADMIN') {
    removeHelpCenterJsonLd(targetDoc);
    removeInstitutionalJsonLd(targetDoc);
    const canonicals = Array.from(
      targetDoc.querySelectorAll('link[rel="canonical"]')
    ) as HTMLLinkElement[];
    for (const el of canonicals) {
      if (isNexclinInstitutionalUrl(el.href)) {
        el.remove();
      }
    }
    removeInstitutionalMeta(targetDoc, 'property', 'og:url');
    upsertSingleMeta(targetDoc, 'name', 'robots', 'noindex, nofollow');
  }
}
