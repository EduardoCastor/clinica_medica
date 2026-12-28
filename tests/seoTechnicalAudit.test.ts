import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  NEXCLIN_CANONICAL_SITE_URL,
  syncNexClinHeadSeo,
} from '../src/services/seoHead.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

type VercelConfig = {
  redirects?: Array<{
    source: string;
    has?: Array<{ type: string; value: string }>;
    destination: string;
    statusCode?: number;
    permanent?: boolean;
  }>;
  rewrites?: Array<{
    source: string;
    has?: Array<{ type: string; value: string }>;
    destination: string;
  }>;
  headers?: Array<{
    source: string;
    has?: Array<{ type: string; value: string }>;
    headers: Array<{ key: string; value: string }>;
  }>;
};

/**
 * Matches Vercel path-to-regexp patterns used in our vercel.json (exact paths, /:path* wildcards,
 * and negative-lookahead catch-alls).
 */
function matchVercelSource(source: string, pathname: string): boolean {
  if (source.endsWith('/:path*')) {
    const prefix = source.slice(0, -'/:path*'.length);
    if (!prefix) return pathname.startsWith('/');
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  }
  return new RegExp(`^${source}$`).test(pathname);
}

function matchHost(
  has: Array<{ type: string; value: string }> | undefined,
  host: string
): boolean {
  if (!has || has.length === 0) return true;
  return has.every((cond) => cond.type !== 'host' || cond.value === host);
}

function simulateVercelRequest(config: VercelConfig, host: string, rawPathAndQuery: string) {
  const [pathname, query = ''] = rawPathAndQuery.split('?');
  const qs = query ? `?${query}` : '';

  for (const rule of config.redirects || []) {
    if (matchHost(rule.has, host) && matchVercelSource(rule.source, pathname)) {
      const dest = rule.destination.replace('/:path*', pathname);
      return {
        redirect: { statusCode: rule.statusCode, location: `${dest}${qs}` },
        rewrite: null,
        headers: {} as Record<string, string>,
      };
    }
  }

  const responseHeaders: Record<string, string> = {};
  for (const rule of config.headers || []) {
    if (matchHost(rule.has, host) && matchVercelSource(rule.source, pathname)) {
      for (const h of rule.headers) {
        responseHeaders[h.key] = h.value;
      }
    }
  }

  let rewrite: string | null = null;
  for (const rule of config.rewrites || []) {
    if (matchHost(rule.has, host) && matchVercelSource(rule.source, pathname)) {
      rewrite = rule.destination;
      break;
    }
  }

  return { redirect: null, rewrite, headers: responseHeaders };
}

test('public/robots.txt permite rastreamento público e aponta para sitemap.xml canônico com www', () => {
  const robots = read('public/robots.txt');
  assert.match(robots, /^User-agent:\s*\*\s*$/m);
  assert.match(robots, /^Allow:\s*\/\s*$/m);
  assert.doesNotMatch(robots, /^Disallow:\s*\/(\s|$)/m);
  assert.doesNotMatch(robots, /^Disallow:\s*\/assets/m);
  assert.doesNotMatch(robots, /^Disallow:\s*.*\.(js|css|png|jpg|svg)/im);
  assert.match(robots, /^Sitemap:\s*https:\/\/www\.nexclin\.com\.br\/sitemap\.xml\s*$/m);
  assert.doesNotMatch(robots, /https?:\/\/nexclin\.com\.br/);
});

test('public/sitemap.xml é válido e lista apenas a URL pública canônica do site institucional', () => {
  const sitemap = read('public/sitemap.xml').trim();
  assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, /<\/urlset>$/);

  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  assert.deepEqual(locs, ['https://www.nexclin.com.br/']);
  assert.doesNotMatch(sitemap, /https?:\/\/nexclin\.com\.br/);
  assert.doesNotMatch(sitemap, /app\.nexclin\.com\.br|admin\.nexclin\.com\.br/);
  assert.doesNotMatch(
    sitemap,
    /\/(login|acesso|app|clinica|reset-password|redefinir-senha|painel-atendimento)/
  );
});

test('vercel.json configura redirect 301 exclusivo do apex, preserva path/query e evita loops ou vazamento em outros domínios', () => {
  const vercel = JSON.parse(read('vercel.json')) as VercelConfig;

  // Redirect 301 estrito apenas para apex nexclin.com.br
  assert.ok(Array.isArray(vercel.redirects) && vercel.redirects.length === 1);
  const apexRedirect = vercel.redirects[0];
  assert.equal(apexRedirect.statusCode, 301);
  assert.equal(apexRedirect.permanent, undefined);
  assert.equal(apexRedirect.destination, 'https://www.nexclin.com.br/:path*');
  assert.deepEqual(apexRedirect.has, [{ type: 'host', value: 'nexclin.com.br' }]);

  // Apex preserva path e query string
  const apexRoot = simulateVercelRequest(vercel, 'nexclin.com.br', '/');
  assert.deepEqual(apexRoot.redirect, { statusCode: 301, location: 'https://www.nexclin.com.br/' });

  const apexDeep = simulateVercelRequest(vercel, 'nexclin.com.br', '/planos?utm_source=google&ref=1');
  assert.deepEqual(apexDeep.redirect, {
    statusCode: 301,
    location: 'https://www.nexclin.com.br/planos?utm_source=google&ref=1',
  });

  // Nenhum loop em www.nexclin.com.br
  const wwwRoot = simulateVercelRequest(vercel, 'www.nexclin.com.br', '/');
  assert.equal(wwwRoot.redirect, null);
  assert.equal(wwwRoot.rewrite, '/site.html');
  assert.equal(wwwRoot.headers.Link, '<https://www.nexclin.com.br/>; rel="canonical"');
  assert.equal(wwwRoot.headers['X-Robots-Tag'], undefined);

  // /app-info NÃO deve ser confundido com /app
  const wwwAppInfo = simulateVercelRequest(vercel, 'www.nexclin.com.br', '/app-info');
  assert.equal(wwwAppInfo.headers['X-Robots-Tag'], undefined);

  // Rotas privadas em www.nexclin.com.br usam path-to-regexp explícito (sem alternação frágil)
  for (const privPath of [
    '/login',
    '/login/',
    '/login/callback',
    '/acesso',
    '/app',
    '/clinica',
    '/reset-password',
    '/redefinir-senha',
    '/painel-atendimento',
    '/app.html',
  ]) {
    const res = simulateVercelRequest(vercel, 'www.nexclin.com.br', privPath);
    assert.equal(res.redirect, null);
    assert.equal(res.headers['X-Robots-Tag'], 'noindex, nofollow', `${privPath} deve ter noindex`);
  }

  // Nenhuma regra de header deve conter alternação sem nome /(a|b)
  for (const rule of vercel.headers || []) {
    assert.doesNotMatch(
      rule.source,
      /\([a-z0-9-]+\|[a-z0-9-]+\)/i,
      `Header source "${rule.source}" não deve usar alternação PCRE sem nome (path-to-regexp v6)`
    );
  }

  // app.nexclin.com.br e admin.nexclin.com.br: sem redirect, recebem /app.html e noindex sem bloquear assets
  for (const saasHost of ['app.nexclin.com.br', 'admin.nexclin.com.br']) {
    const resRoot = simulateVercelRequest(vercel, saasHost, '/');
    assert.equal(resRoot.redirect, null);
    assert.equal(resRoot.rewrite, '/app.html');
    assert.equal(resRoot.headers['X-Robots-Tag'], 'noindex, nofollow');
    assert.equal(resRoot.headers.Link, undefined);

    const resAsset = simulateVercelRequest(vercel, saasHost, '/assets/index-abc.js');
    assert.equal(resAsset.rewrite, null, 'assets não podem cair no fallback SPA');
    assert.equal(resAsset.headers['X-Robots-Tag'], undefined, 'assets não devem receber X-Robots-Tag');
  }

  // Subdomínios de clínicas e domínios próprios: sem redirect, sem noindex, sem Link canonical NexClin
  for (const clinicHost of ['dr-newton-mureb.nexclin.com.br', 'www.drnewtonmureb.com.br']) {
    const res = simulateVercelRequest(vercel, clinicHost, '/');
    assert.equal(res.redirect, null);
    assert.equal(res.rewrite, '/app.html');
    assert.equal(res.headers['X-Robots-Tag'], undefined);
    assert.equal(res.headers.Link, undefined);

    // Mesmo acessando /site.html diretamente em outro host, não emite Link canonical NexClin
    const resSiteHtml = simulateVercelRequest(vercel, clinicHost, '/site.html');
    assert.equal(resSiteHtml.headers.Link, undefined);
  }

  // /site.html em www.nexclin.com.br consolida canonical para /
  const wwwSiteHtml = simulateVercelRequest(vercel, 'www.nexclin.com.br', '/site.html');
  assert.equal(wwwSiteHtml.headers.Link, '<https://www.nexclin.com.br/>; rel="canonical"');

  // Arquivos estáticos SEO nunca caem no fallback SPA e têm MIME correto
  const robotsRes = simulateVercelRequest(vercel, 'www.nexclin.com.br', '/robots.txt');
  assert.equal(robotsRes.rewrite, null);
  assert.equal(robotsRes.headers['Content-Type'], 'text/plain; charset=utf-8');

  const sitemapRes = simulateVercelRequest(vercel, 'www.nexclin.com.br', '/sitemap.xml');
  assert.equal(sitemapRes.rewrite, null);
  assert.equal(sitemapRes.headers['Content-Type'], 'application/xml; charset=utf-8');
});

test('index.html base é neutro (sem canonical nem og:url apex vazando para o SaaS ou clínicas)', () => {
  const indexHtml = read('index.html');
  assert.doesNotMatch(indexHtml, /<link[^>]+rel=["']canonical["']/i);
  assert.doesNotMatch(indexHtml, /<meta[^>]+property=["']og:url["']/i);
  assert.match(indexHtml, /<!-- NEXCLIN_SEO_SLOT -->/);

  const viteConfig = read('vite.config.ts');
  assert.match(viteConfig, /nexclinVercelSeoSplitPlugin/);
  assert.match(viteConfig, /https:\/\/www\.nexclin\.com\.br\//);
  assert.match(viteConfig, /site\.html/);
  assert.match(viteConfig, /app\.html/);
});

test('syncNexClinHeadSeo é idempotente, remove metatags institucionais em contextos privados e preserva SEO de clínicas', () => {
  type FakeEl = {
    tagName: string;
    rel?: string;
    href?: string;
    content?: string;
    attrs: Record<string, string>;
    setAttribute: (k: string, v: string) => void;
    remove: () => void;
  };

  const elements: FakeEl[] = [];
  const makeEl = (tagName: string): FakeEl => {
    const el: FakeEl = {
      tagName: tagName.toUpperCase(),
      attrs: {},
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      remove() {
        const idx = elements.indexOf(el);
        if (idx >= 0) elements.splice(idx, 1);
      },
    };
    return el;
  };

  const fakeDoc = {
    head: {
      appendChild(el: FakeEl) {
        elements.push(el);
        return el;
      },
    },
    createElement: makeEl,
    querySelectorAll(selector: string) {
      if (selector === 'link[rel="canonical"]') {
        return elements.filter((e) => e.tagName === 'LINK' && e.rel === 'canonical');
      }
      const metaMatch = selector.match(/^meta\[(name|property)="([^"]+)"\]$/);
      if (metaMatch) {
        const [, attr, key] = metaMatch;
        return elements.filter((e) => e.tagName === 'META' && e.attrs[attr] === key);
      }
      return [];
    },
  } as unknown as Document;

  // Simula duas tags canonical duplicadas e chamadas repetidas em SAAS_LANDING
  const dup1 = makeEl('link');
  dup1.rel = 'canonical';
  dup1.href = 'https://nexclin.com.br/';
  const dup2 = makeEl('link');
  dup2.rel = 'canonical';
  dup2.href = 'https://www.nexclin.com.br/';
  elements.push(dup1, dup2);

  syncNexClinHeadSeo('SAAS_LANDING', fakeDoc);
  syncNexClinHeadSeo('SAAS_LANDING', fakeDoc);
  syncNexClinHeadSeo('SAAS_LANDING', fakeDoc);
  const landingCanonicals = elements.filter((e) => e.tagName === 'LINK' && e.rel === 'canonical');
  assert.equal(landingCanonicals.length, 1);
  assert.equal(landingCanonicals[0].href, NEXCLIN_CANONICAL_SITE_URL);
  assert.equal(elements.filter((e) => e.attrs.property === 'og:url').length, 1);
  assert.equal(elements.find((e) => e.attrs.property === 'og:url')?.content, NEXCLIN_CANONICAL_SITE_URL);
  assert.equal(elements.filter((e) => e.attrs.name === 'robots').length, 1);
  assert.equal(elements.find((e) => e.attrs.name === 'robots')?.content, 'index, follow');

  // Ao navegar para CLINIC_APP e SAAS_ADMIN, remove canonical/og:url institucional e aplica noindex
  syncNexClinHeadSeo('CLINIC_APP', fakeDoc);
  assert.equal(elements.filter((e) => e.tagName === 'LINK' && e.rel === 'canonical').length, 0);
  assert.equal(elements.find((e) => e.attrs.property === 'og:url'), undefined);
  assert.equal(elements.find((e) => e.attrs.name === 'robots')?.content, 'noindex, nofollow');

  // Canonical de subdomínio de clínica (*.nexclin.com.br) nunca é removido nem em CLINIC_APP
  const subClinicCanon = makeEl('link');
  subClinicCanon.rel = 'canonical';
  subClinicCanon.href = 'https://dr-newton-mureb.nexclin.com.br/';
  elements.push(subClinicCanon);
  syncNexClinHeadSeo('SAAS_ADMIN', fakeDoc);
  assert.equal(
    elements.find((e) => e.tagName === 'LINK' && e.rel === 'canonical')?.href,
    'https://dr-newton-mureb.nexclin.com.br/'
  );

  // CLINIC_WEBSITE, CLINIC_BOOKING e SITE_UNAVAILABLE não são sobrescritos
  const customCanon = makeEl('link');
  customCanon.rel = 'canonical';
  customCanon.href = 'https://www.drnewtonmureb.com.br/';
  elements.splice(0, elements.length, customCanon);
  syncNexClinHeadSeo('CLINIC_WEBSITE', fakeDoc);
  syncNexClinHeadSeo('CLINIC_BOOKING', fakeDoc);
  syncNexClinHeadSeo('SITE_UNAVAILABLE', fakeDoc);
  assert.equal(elements.length, 1);
  assert.equal(elements[0].href, 'https://www.drnewtonmureb.com.br/');
});
