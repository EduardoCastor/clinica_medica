const DEFAULT_SITE_URL = 'https://nexclin.com.br';
const DEFAULT_APP_URL = 'https://app.nexclin.com.br';
const DEFAULT_ADMIN_DOMAIN = 'admin.nexclin.com.br';
const DEFAULT_HELP_URL = 'https://ajuda.nexclin.com.br';

function normalizeOrigin(raw: string | undefined, fallback: string): string {
  const cleaned = (raw || '').trim().replace(/^['"]+|['"]+$/g, '').replace(/\/+$/, '');
  if (!cleaned) return fallback;
  try {
    const parsed = new URL(cleaned.startsWith('http') ? cleaned : `https://${cleaned}`);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return fallback;
    }
    return parsed.origin;
  } catch {
    return fallback;
  }
}

function normalizeHost(raw: string | undefined, fallback: string): string {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .split(':')[0];
  return cleaned || fallback;
}

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;

export const APP_BRAND = {
  name: (metaEnv?.VITE_APP_NAME || '').trim() || 'NexClin',
  adminName: 'NexClin Administração',
  slogan: 'A nova maneira de fazer gestão de Clínicas Médicas.',
  description:
    'NexClin — A nova maneira de fazer gestão de Clínicas Médicas. Plataforma SaaS multi-tenant e multiunidade para agenda, prontuário eletrônico CFM, WhatsApp, financeiro e site white-label.',
  noReplyEmail: 'nao-responda@nexclin.com.br',
  supportEmail: 'suporte@nexclin.com.br',
  contactEmail: 'contato@nexclin.com.br',
} as const;

const siteUrl = normalizeOrigin(metaEnv?.VITE_SITE_URL, DEFAULT_SITE_URL);
const appUrl = normalizeOrigin(metaEnv?.VITE_APP_URL, DEFAULT_APP_URL);
const helpUrl = normalizeOrigin(metaEnv?.VITE_HELP_URL, DEFAULT_HELP_URL);
const siteHost = normalizeHost(siteUrl, 'nexclin.com.br');
const appHost = normalizeHost(appUrl, 'app.nexclin.com.br');
const adminHost = normalizeHost(metaEnv?.VITE_ADMIN_DOMAIN, DEFAULT_ADMIN_DOMAIN);
const helpHost = normalizeHost(helpUrl, 'ajuda.nexclin.com.br');

export const APP_DOMAINS = {
  siteUrl,
  appUrl,
  helpUrl,
  adminUrl: `https://${adminHost}`,
  siteHost,
  siteWwwHost: siteHost.startsWith('www.') ? siteHost : `www.${siteHost}`,
  appHost,
  adminHost,
  helpHost,
  loginPath: '/login',
  resetPasswordPath: '/reset-password',
} as const;

export function isLocalDevHostname(hostname?: string): boolean {
  const host = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
}

export function getAppAuthOrigin(): string {
  if (typeof window !== 'undefined' && import.meta.env.DEV && isLocalDevHostname()) {
    return window.location.origin;
  }
  return APP_DOMAINS.appUrl;
}

export function getEmailConfirmRedirectUrl(): string {
  return `${getAppAuthOrigin()}${APP_DOMAINS.loginPath}`;
}

export function getPasswordResetRedirectUrl(): string {
  return `${getAppAuthOrigin()}${APP_DOMAINS.resetPasswordPath}`;
}

export function getSaasAdminRedirectUrl(): string {
  if (typeof window !== 'undefined' && import.meta.env.DEV && isLocalDevHostname()) {
    return window.location.origin;
  }
  return APP_DOMAINS.adminUrl;
}
