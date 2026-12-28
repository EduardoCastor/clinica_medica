import { AppEnvironmentMode } from '../types';

export const NEXCLIN_CANONICAL_SITE_URL = 'https://www.nexclin.com.br/';

function isNexclinInstitutionalUrl(rawUrl: string): boolean {
  const cleaned = (rawUrl || '').trim();
  if (!cleaned) return false;
  try {
    const host = new URL(cleaned).hostname.toLowerCase();
    return host === 'nexclin.com.br' || host === 'www.nexclin.com.br';
  } catch {
    return /^https?:\/\/(www\.)?nexclin\.com\.br(\/|$)/i.test(cleaned);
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

/**
 * Synchronizes document head SEO tags for NexClin platform contexts only.
 * Leaves CLINIC_WEBSITE, CLINIC_BOOKING and SITE_UNAVAILABLE untouched so
 * ClinicWebsitePreview and UnknownClinicDomainPage remain authoritative.
 */
export function syncNexClinHeadSeo(mode: AppEnvironmentMode, doc?: Document): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc || !targetDoc.head) return;

  if (mode === 'SAAS_LANDING') {
    const canonicals = Array.from(
      targetDoc.querySelectorAll('link[rel="canonical"]')
    ) as HTMLLinkElement[];
    const primaryCanonical = canonicals[0] ?? targetDoc.createElement('link');
    if (canonicals.length === 0) {
      primaryCanonical.rel = 'canonical';
      targetDoc.head.appendChild(primaryCanonical);
    }
    primaryCanonical.href = NEXCLIN_CANONICAL_SITE_URL;
    for (let i = 1; i < canonicals.length; i++) {
      canonicals[i].remove();
    }

    upsertSingleMeta(targetDoc, 'property', 'og:url', NEXCLIN_CANONICAL_SITE_URL);
    upsertSingleMeta(targetDoc, 'name', 'robots', 'index, follow');
    return;
  }

  if (mode === 'CLINIC_APP' || mode === 'SAAS_ADMIN') {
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
