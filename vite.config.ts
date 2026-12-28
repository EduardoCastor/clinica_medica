import fs from 'fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

const INSTITUTIONAL_CANONICAL_URL = 'https://www.nexclin.com.br/';
const SEO_SLOT_MARKER = '<!-- NEXCLIN_SEO_SLOT -->';
const INSTITUTIONAL_SEO_TAGS = [
  `<link rel="canonical" href="${INSTITUTIONAL_CANONICAL_URL}" />`,
  `<meta property="og:url" content="${INSTITUTIONAL_CANONICAL_URL}" />`,
  '<meta name="robots" content="index, follow" />',
].join('\n    ');

/**
 * Splits dist/index.html on Vercel builds into:
 * - dist/site.html: institutional homepage HTML for www.nexclin.com.br/ with static canonical, og:url and index/follow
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

      const siteHtml = hasSlot
        ? baseHtml.replace(SEO_SLOT_MARKER, INSTITUTIONAL_SEO_TAGS)
        : baseHtml.replace('</head>', `    ${INSTITUTIONAL_SEO_TAGS}\n  </head>`);

      const appHtml = baseHtml
        .replace(new RegExp(`\\s*${SEO_SLOT_MARKER}\\s*`, 'g'), '\n    ')
        .replace(/\n\s*\n(\s*<meta property="og:site_name")/, '\n$1');

      fs.writeFileSync(path.join(distDir, 'site.html'), siteHtml, 'utf8');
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
