import fs from 'fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {getHelpCenterSitemapEntries} from './src/modules/help-center/content/index';
import {
  NEXCLIN_CANONICAL_SITE_URL,
  NEXCLIN_INSTITUTIONAL_DESCRIPTION,
  NEXCLIN_INSTITUTIONAL_JSON_LD_ID,
  NEXCLIN_INSTITUTIONAL_TITLE,
  serializeInstitutionalJsonLd,
} from './src/services/institutionalIdentity';

const INSTITUTIONAL_CANONICAL_URL = NEXCLIN_CANONICAL_SITE_URL;
const HELP_CENTER_CANONICAL_URL = 'https://ajuda.nexclin.com.br/';
const HELP_CENTER_TITLE = 'Central de Ajuda NexClin — Tutoriais, Guias e Documentação';
const HELP_CENTER_DESCRIPTION =
  'Aprenda a configurar sua clínica, agenda, prontuário eletrônico, financeiro, equipe, permissões e site institucional no NexClin.';
const SEO_SLOT_MARKER = '<!-- NEXCLIN_SEO_SLOT -->';
const INSTITUTIONAL_SEO_TAGS = [
  `<link rel="canonical" href="${INSTITUTIONAL_CANONICAL_URL}" />`,
  `<meta property="og:url" content="${INSTITUTIONAL_CANONICAL_URL}" />`,
  '<meta property="og:site_name" content="NexClin" />',
  `<meta property="og:title" content="${NEXCLIN_INSTITUTIONAL_TITLE}" />`,
  `<meta property="og:description" content="${NEXCLIN_INSTITUTIONAL_DESCRIPTION}" />`,
  `<meta name="twitter:title" content="${NEXCLIN_INSTITUTIONAL_TITLE}" />`,
  `<meta name="twitter:description" content="${NEXCLIN_INSTITUTIONAL_DESCRIPTION}" />`,
  '<meta name="robots" content="index, follow" />',
  `<script id="${NEXCLIN_INSTITUTIONAL_JSON_LD_ID}" type="application/ld+json">${serializeInstitutionalJsonLd()}</script>`,
].join('\n    ');

const HELP_CENTER_JSON_LD = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Central de Ajuda NexClin',
  url: HELP_CENTER_CANONICAL_URL,
  inLanguage: 'pt-BR',
  potentialAction: {
    '@type': 'SearchAction',
    target: `${HELP_CENTER_CANONICAL_URL}busca?q={search_term_string}`,
    'query-input': 'required name=search_term_string',
  },
});

const HELP_CENTER_SEO_TAGS = [
  `<link rel="canonical" href="${HELP_CENTER_CANONICAL_URL}" />`,
  `<meta property="og:url" content="${HELP_CENTER_CANONICAL_URL}" />`,
  '<meta property="og:site_name" content="Central de Ajuda NexClin" />',
  `<meta property="og:title" content="${HELP_CENTER_TITLE}" />`,
  `<meta property="og:description" content="${HELP_CENTER_DESCRIPTION}" />`,
  '<meta name="robots" content="index, follow" />',
  `<script id="nexclin-help-center-jsonld" type="application/ld+json">${HELP_CENTER_JSON_LD}</script>`,
].join('\n    ');

function buildHelpCenterRobotsTxt(): string {
  return [
    'User-agent: *',
    'Allow: /',
    '',
    `Sitemap: ${HELP_CENTER_CANONICAL_URL}sitemap.xml`,
    '',
  ].join('\n');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildHelpCenterSitemapXml(): string {
  const baseOrigin = HELP_CENTER_CANONICAL_URL.replace(/\/+$/, '');
  const entries = getHelpCenterSitemapEntries();
  const urls = entries
    .map((entry) => {
      const loc = entry.path === '/' ? HELP_CENTER_CANONICAL_URL : `${baseOrigin}${entry.path}`;
      const lastmodTag = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
      return `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmodTag}\n    <changefreq>${escapeXml(entry.changefreq)}</changefreq>\n    <priority>${escapeXml(entry.priority)}</priority>\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/**
 * Splits dist/index.html on Vercel builds into:
 * - dist/site.html: institutional homepage HTML for www.nexclin.com.br/ with static canonical, og:url and index/follow
 * - dist/help.html: dedicated Help Center HTML for ajuda.nexclin.com.br with own canonical, metadata, JSON-LD and index/follow
 * - dist/help-robots.txt & dist/help-sitemap.xml: host-scoped SEO discovery files for ajuda.nexclin.com.br
 * - dist/app.html: neutral multi-tenant SPA shell for app.nexclin.com.br, admin.nexclin.com.br, private routes and clinic sites
 * Removing dist/index.html on Vercel prevents filesystem precedence from bypassing the host-scoped rewrite for "/".
 * GitHub Pages and local/dev builds preserve dist/index.html untouched.
 */
function nexclinVercelSeoSplitPlugin(enabled: boolean): Plugin {
  return {
    name: 'nexclin-vercel-seo-split',
    apply: 'build',
    closeBundle() {
      if (!enabled) return;
      const distDir = path.resolve(import.meta.dirname || process.cwd(), 'dist');
      const indexHtmlPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexHtmlPath)) return;

      const baseHtml = fs.readFileSync(indexHtmlPath, 'utf8');
      const hasSlot = baseHtml.includes(SEO_SLOT_MARKER);

      let siteHtml = baseHtml
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${NEXCLIN_INSTITUTIONAL_TITLE}</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="description" content="${NEXCLIN_INSTITUTIONAL_DESCRIPTION}" />`
        )
        .replace(/<meta\s+property="og:site_name"\s+content="[^"]*"\s*\/?>/i, '')
        .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, '')
        .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, '');
      siteHtml = hasSlot
        ? siteHtml.replace(SEO_SLOT_MARKER, INSTITUTIONAL_SEO_TAGS)
        : siteHtml.replace('</head>', `    ${INSTITUTIONAL_SEO_TAGS}\n  </head>`);

      let helpHtml = baseHtml
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${HELP_CENTER_TITLE}</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="description" content="${HELP_CENTER_DESCRIPTION}" />`
        )
        .replace(/<meta\s+property="og:site_name"\s+content="[^"]*"\s*\/?>/i, '')
        .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, '')
        .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, '');
      helpHtml = hasSlot
        ? helpHtml.replace(SEO_SLOT_MARKER, HELP_CENTER_SEO_TAGS)
        : helpHtml.replace('</head>', `    ${HELP_CENTER_SEO_TAGS}\n  </head>`);

      const appHtml = baseHtml
        .replace(new RegExp(`\\s*${SEO_SLOT_MARKER}\\s*`, 'g'), '\n    ')
        .replace(/\n\s*\n(\s*<meta property="og:site_name")/, '\n$1');

      fs.writeFileSync(path.join(distDir, 'site.html'), siteHtml, 'utf8');
      fs.writeFileSync(path.join(distDir, 'help.html'), helpHtml, 'utf8');
      fs.writeFileSync(path.join(distDir, 'help-robots.txt'), buildHelpCenterRobotsTxt(), 'utf8');
      fs.writeFileSync(path.join(distDir, 'help-sitemap.xml'), buildHelpCenterSitemapXml(), 'utf8');
      fs.writeFileSync(path.join(distDir, 'app.html'), appHtml, 'utf8');
      fs.unlinkSync(indexHtmlPath);
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // Configuração condicional segura para dupla hospedagem (GitHub Pages e Vercel):
  // 1. Variável explícita BUILD_TARGET:
  //    - BUILD_TARGET=vercel -> base = '/'
  //    - BUILD_TARGET=github -> base = '/clinica_medica/'
  // 2. Variável explícita VITE_BASE_PATH:
  //    - ex: VITE_BASE_PATH=/ ou VITE_BASE_PATH=/clinica_medica/
  // 3. Vercel: a plataforma Vercel injeta VERCEL=1 automaticamente -> base = '/'
  // 4. Servidor de desenvolvimento local (vite dev): sempre serve a partir da raiz -> base = '/'
  // 5. GitHub Actions ou Build padrão de produção: base = '/clinica_medica/' (nome real do repositório em minúsculas)
  // Default to '/' for AI Studio and standard hosting, unless GitHub Actions or explicit BUILD_TARGET=github is specified
  let basePath = '/';
  const isVercelBuild =
    command === 'build' &&
    (process.env.BUILD_TARGET === 'vercel' || process.env.VERCEL === '1');

  if (process.env.BUILD_TARGET === 'github' || process.env.GITHUB_ACTIONS === 'true') {
    basePath = '/clinica_medica/';
  } else if (process.env.BUILD_TARGET === 'vercel') {
    basePath = '/';
  } else if (process.env.VITE_BASE_PATH) {
    basePath = process.env.VITE_BASE_PATH;
  }

  // Assegurar formato canônico com barras inicial e final
  if (!basePath.startsWith('/')) {
    basePath = '/' + basePath;
  }
  if (!basePath.endsWith('/')) {
    basePath = basePath + '/';
  }

  return {
    base: basePath,
    plugins: [react(), tailwindcss(), nexclinVercelSeoSplitPlugin(isVercelBuild)],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname || process.cwd(), '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
