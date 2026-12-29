import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  isCoreNexclinHost,
  resolveTenantFromInputs,
  shouldResolvePublicHostnameFromCloud,
} from '../src/services/domainResolver.ts';
import { isReservedNexclinSubdomain } from '../src/services/websiteTemplateService.ts';
import {
  NEXCLIN_HELP_CENTER_URL,
  buildHelpCenterCanonicalUrl,
  syncHelpCenterHeadSeo,
  syncNexClinHeadSeo,
} from '../src/services/seoHead.ts';
import {
  HELP_CATEGORIES,
  PUBLISHED_HELP_ARTICLES,
  getArticleBySlug,
  getArticlesByCategory,
  getCategoryBySlug,
  getHelpCenterSitemapEntries,
  getPrevNextArticles,
} from '../src/modules/help-center/content/index.ts';
import {
  getSuggestedQueries,
  searchHelpArticles,
  splitHighlightSegments,
} from '../src/modules/help-center/searchIndex.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

type VercelConfig = {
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

function simulateVercel(config: VercelConfig, host: string, pathname: string) {
  const headers: Record<string, string> = {};
  for (const rule of config.headers || []) {
    if (matchHost(rule.has, host) && matchVercelSource(rule.source, pathname)) {
      for (const h of rule.headers) headers[h.key] = h.value;
    }
  }
  let rewrite: string | null = null;
  for (const rule of config.rewrites || []) {
    if (matchHost(rule.has, host) && matchVercelSource(rule.source, pathname)) {
      rewrite = rule.destination;
      break;
    }
  }
  return { rewrite, headers };
}

test('ajuda.nexclin.com.br é resolvido como CENTRAL_DE_AJUDA antes de fallback cloud ou subdomínio de clínica', () => {
  assert.equal(isReservedNexclinSubdomain('ajuda'), true);
  assert.equal(isCoreNexclinHost('ajuda.nexclin.com.br'), true);
  assert.equal(
    shouldResolvePublicHostnameFromCloud('ajuda.nexclin.com.br', false, false),
    false
  );

  // Produção (simulationAllowed: false)
  const prod = resolveTenantFromInputs({
    realHostname: 'ajuda.nexclin.com.br',
    pathname: '/artigo/como-agendar-consulta',
    simulationAllowed: false,
    simulatedDomain: null,
  });
  assert.equal(prod.resolved, true);
  assert.equal(prod.mode, 'CENTRAL_DE_AJUDA');
  assert.equal(prod.environment, 'help_center');
  assert.equal(prod.hostname, 'ajuda.nexclin.com.br');

  // Mesmo se houvesse um cloudHostResolution mockado indevidamente, o domínio reservado prevalece
  const forcedProd = resolveTenantFromInputs({
    realHostname: 'ajuda.nexclin.com.br',
    pathname: '/',
    simulationAllowed: false,
    simulatedDomain: null,
    cloudHostResolution: {
      found: false,
      hostname: 'ajuda.nexclin.com.br',
      reason: 'DOMAIN_NOT_FOUND',
    },
  });
  assert.equal(forcedProd.mode, 'CENTRAL_DE_AJUDA');

  // Domínios existentes preservados
  const landing = resolveTenantFromInputs({
    realHostname: 'www.nexclin.com.br',
    pathname: '/',
    simulationAllowed: false,
    simulatedDomain: null,
  });
  assert.equal(landing.mode, 'SAAS_LANDING');

  const app = resolveTenantFromInputs({
    realHostname: 'app.nexclin.com.br',
    pathname: '/',
    simulationAllowed: false,
    simulatedDomain: null,
  });
  assert.equal(app.mode, 'CLINIC_APP');

  const admin = resolveTenantFromInputs({
    realHostname: 'admin.nexclin.com.br',
    pathname: '/',
    simulationAllowed: false,
    simulatedDomain: null,
  });
  assert.equal(admin.mode, 'SAAS_ADMIN');

  // Simulador em desenvolvimento
  const devSim = resolveTenantFromInputs({
    realHostname: 'localhost',
    pathname: '/',
    simulationAllowed: true,
    simulatedDomain: 'ajuda.nexclin.com.br',
  });
  assert.equal(devSim.mode, 'CENTRAL_DE_AJUDA');
  assert.equal(devSim.isSimulation, true);
});

test('vercel.json isola ajuda.nexclin.com.br com help.html, help-robots.txt e help-sitemap.xml sem afetar outros domínios', () => {
  const vercel = JSON.parse(read('vercel.json')) as VercelConfig;

  const helpRoot = simulateVercel(vercel, 'ajuda.nexclin.com.br', '/');
  assert.equal(helpRoot.rewrite, '/help.html');
  assert.equal(helpRoot.headers['X-Robots-Tag'], undefined);
  assert.equal(helpRoot.headers.Link, '<https://ajuda.nexclin.com.br/>; rel="canonical"');

  const helpDeep = simulateVercel(vercel, 'ajuda.nexclin.com.br', '/artigo/como-agendar-consulta');
  assert.equal(helpDeep.rewrite, '/help.html');
  assert.equal(helpDeep.headers['X-Robots-Tag'], undefined);

  const helpRobots = simulateVercel(vercel, 'ajuda.nexclin.com.br', '/robots.txt');
  assert.equal(helpRobots.rewrite, '/help-robots.txt');

  const helpSitemap = simulateVercel(vercel, 'ajuda.nexclin.com.br', '/sitemap.xml');
  assert.equal(helpSitemap.rewrite, '/help-sitemap.xml');

  const helpAsset = simulateVercel(vercel, 'ajuda.nexclin.com.br', '/assets/index-123.js');
  assert.equal(helpAsset.rewrite, null);

  const helpRobotsDirect = simulateVercel(vercel, 'ajuda.nexclin.com.br', '/help-robots.txt');
  assert.equal(helpRobotsDirect.rewrite, null);
  assert.equal(helpRobotsDirect.headers['Content-Type'], 'text/plain; charset=utf-8');

  const helpSitemapDirect = simulateVercel(vercel, 'ajuda.nexclin.com.br', '/help-sitemap.xml');
  assert.equal(helpSitemapDirect.rewrite, null);
  assert.equal(helpSitemapDirect.headers['Content-Type'], 'application/xml; charset=utf-8');

  // Garantir que www/app/admin/clínicas não receberam rewrites da Central de Ajuda
  assert.equal(simulateVercel(vercel, 'www.nexclin.com.br', '/').rewrite, '/site.html');
  assert.equal(simulateVercel(vercel, 'www.nexclin.com.br', '/robots.txt').rewrite, null);
  assert.equal(simulateVercel(vercel, 'www.nexclin.com.br', '/sitemap.xml').rewrite, null);
  assert.equal(simulateVercel(vercel, 'app.nexclin.com.br', '/').rewrite, '/app.html');
  assert.equal(
    simulateVercel(vercel, 'clinica-teste.nexclin.com.br', '/').rewrite,
    '/app.html'
  );
  assert.equal(
    simulateVercel(vercel, 'clinica-teste.nexclin.com.br', '/').headers['X-Robots-Tag'],
    undefined
  );
});

test('Documentação cobre as 11 categorias reais com estrutura editorial completa e sem vídeos fictícios', () => {
  assert.equal(HELP_CATEGORIES.length, 11);
  const slugsSeen = new Set<string>();

  for (const cat of HELP_CATEGORIES) {
    const articles = getArticlesByCategory(cat.slug);
    assert.ok(articles.length >= 1, `Categoria "${cat.slug}" deve ter ao menos 1 artigo publicado`);
  }

  for (const art of PUBLISHED_HELP_ARTICLES) {
    assert.equal(slugsSeen.has(art.slug), false, `Slug duplicado: ${art.slug}`);
    slugsSeen.add(art.slug);

    assert.ok(getCategoryBySlug(art.categorySlug), `Categoria inválida em ${art.slug}`);
    assert.ok(art.title.length >= 10);
    assert.ok(art.summary.length >= 20);
    assert.ok(art.objective.length >= 20);
    assert.ok(art.steps.length >= 2, `Artigo ${art.slug} deve ter ao menos 2 passos`);
    assert.ok(art.expectedResult.length >= 15);
    assert.match(art.lastUpdated, /^\d{4}-\d{2}-\d{2}$/);

    // Sem URLs fictícias de vídeo
    if (art.video) {
      assert.doesNotMatch(art.video.videoId, /example|fake|placeholder|http/i);
    }

    // Todos os relatedSlugs devem apontar para artigos reais
    for (const rel of art.relatedSlugs) {
      assert.ok(
        getArticleBySlug(rel),
        `relatedSlug "${rel}" inexistente no artigo "${art.slug}"`
      );
    }

    // Navegação anterior/próximo válida
    const nav = getPrevNextArticles(art.slug);
    assert.ok(nav.prev !== null || nav.next !== null);
  }

  const sitemapEntries = getHelpCenterSitemapEntries();
  assert.ok(sitemapEntries.length >= 1 + HELP_CATEGORIES.length + PUBLISHED_HELP_ARTICLES.length);
  assert.ok(sitemapEntries.some((e) => e.path === '/'));
  assert.ok(sitemapEntries.some((e) => e.path === '/artigo/como-agendar-consulta'));
});

test('Busca local encontra artigos por título, conteúdo, acentos e sinônimos práticos', () => {
  const r1 = searchHelpArticles('marcar consulta', PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES);
  assert.ok(r1.length > 0);
  assert.equal(r1[0].article.slug, 'como-agendar-consulta');

  const r2 = searchHelpArticles('esqueci minha senha', PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES);
  assert.ok(r2.length > 0);
  assert.equal(r2[0].article.slug, 'recuperar-e-redefinir-senha');

  const r3 = searchHelpArticles('horario do medico', PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES);
  assert.ok(r3.length > 0);
  assert.ok(
    r3.slice(0, 3).some((r) => r.article.slug === 'configurar-expediente-e-agenda-do-profissional')
  );

  const r4 = searchHelpArticles('acumulo de funcoes', PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES);
  assert.ok(r4.some((r) => r.article.slug === 'acumulo-de-funcoes-e-autogestao-admin'));

  const r5 = searchHelpArticles('dominio proprio', PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES);
  assert.ok(r5.some((r) => r.article.slug === 'configurar-subdominio-e-dominio-proprio'));

  const empty = searchHelpArticles('xyzzyqwertyinexistente', PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES);
  assert.equal(empty.length, 0);
  assert.ok(getSuggestedQueries('xyzzyqwertyinexistente').length >= 3);

  // Destaque seguro de correspondências
  const segments = splitHighlightSegments('Como configurar horário do médico', 'horario');
  assert.ok(segments.some((s) => s.highlighted && s.text.toLowerCase().includes('hor')));
});

test('SEO dinâmico da Central de Ajuda usa canonical própria e index, follow (nunca noindex nem www)', () => {
  assert.equal(buildHelpCenterCanonicalUrl('/'), NEXCLIN_HELP_CENTER_URL);
  assert.equal(
    buildHelpCenterCanonicalUrl('/artigo/como-agendar-consulta/'),
    'https://ajuda.nexclin.com.br/artigo/como-agendar-consulta'
  );

  type FakeEl = {
    tagName: string;
    id?: string;
    type?: string;
    rel?: string;
    href?: string;
    content?: string;
    textContent?: string;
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
    title: '',
    head: {
      appendChild(el: FakeEl) {
        elements.push(el);
        return el;
      },
    },
    createElement: makeEl,
    getElementById(id: string) {
      return elements.find((e) => e.id === id) || null;
    },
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

  syncNexClinHeadSeo('CENTRAL_DE_AJUDA', fakeDoc);
  assert.equal(
    elements.find((e) => e.tagName === 'LINK' && e.rel === 'canonical')?.href,
    'https://ajuda.nexclin.com.br/'
  );
  assert.equal(elements.find((e) => e.attrs.name === 'robots')?.content, 'index, follow');

  syncHelpCenterHeadSeo(
    {
      title: 'Como agendar | Central de Ajuda NexClin',
      description: 'Guia passo a passo de agendamento.',
      canonicalPath: '/artigo/como-agendar-consulta',
      ogType: 'article',
      jsonLd: { '@context': 'https://schema.org', '@type': 'TechArticle' },
    },
    fakeDoc
  );
  assert.equal(fakeDoc.title, 'Como agendar | Central de Ajuda NexClin');
  assert.equal(
    elements.find((e) => e.tagName === 'LINK' && e.rel === 'canonical')?.href,
    'https://ajuda.nexclin.com.br/artigo/como-agendar-consulta'
  );
  assert.equal(elements.find((e) => e.attrs.property === 'og:type')?.content, 'article');
  assert.ok(elements.find((e) => e.id === 'nexclin-help-center-jsonld'));

  // Ao alternar para CLINIC_APP, remove JSON-LD e canonical da Central de Ajuda
  syncNexClinHeadSeo('CLINIC_APP', fakeDoc);
  assert.equal(elements.find((e) => e.id === 'nexclin-help-center-jsonld'), undefined);
  assert.equal(elements.filter((e) => e.tagName === 'LINK' && e.rel === 'canonical').length, 0);
  assert.equal(elements.find((e) => e.attrs.name === 'robots')?.content, 'noindex, nofollow');
});

test('Site comercial divulga treinamento presencial sob consulta e Central de Ajuda sem alterar sites de clínicas', () => {
  const landing = read('src/modules/landing/LandingPage.tsx');
  assert.match(landing, /Implantação assistida e treinamento presencial/);
  assert.match(
    landing,
    /Atendimento presencial mediante consulta de disponibilidade e orçamento\./
  );
  assert.match(landing, /Consultar treinamento presencial/);
  assert.match(landing, /openContactModal\('training'\)/);
  assert.match(landing, /Aprenda a utilizar o NexClin no seu ritmo\./);
  assert.match(landing, /Acessar Central de Ajuda/);
  assert.match(landing, /ajuda\.nexclin\.com\.br/);

  const contactService = read('src/services/contactEmailService.ts');
  assert.match(contactService, /'training'/);
  assert.match(contactService, /\[Interesse: Treinamento presencial e implantação\]/);

  const contactForm = read('src/components/InstitutionalContactForm.tsx');
  assert.match(contactForm, /Treinamento presencial/);

  // Garantir que sites de clínicas não exibem seção comercial de treinamento NexClin
  const clinicPreview = read('src/modules/website-builder/ClinicWebsitePreview.tsx');
  assert.doesNotMatch(clinicPreview, /Implantação assistida e treinamento presencial/);
  assert.doesNotMatch(clinicPreview, /Consultar treinamento presencial/);
});

test('Todas as ilustrações da Central de Ajuda existem, são 1280x720, sem placeholders e com legendas compatíveis', () => {
  const expectedFolders = [
    'primeiros-passos',
    'configuracao-clinica',
    'profissionais',
    'pacientes',
    'agendamentos',
    'atendimento-clinico',
    'servicos',
    'gestao',
    'site-clinica',
    'administracao',
    'solucoes-problemas',
  ];

  const publicHelpDir = path.join(ROOT, 'public', 'images', 'help');
  assert.equal(fs.existsSync(publicHelpDir), true, 'Diretório public/images/help deve existir');

  const referencedPaths = new Set<string>();
  let articlesWithMedia = 0;

  for (const article of PUBLISHED_HELP_ARTICLES) {
    const allMedia = [
      ...(article.media || []),
      ...article.steps.flatMap((step) => (step.media ? [step.media] : [])),
      ...(article.sections || []).flatMap((sec) => (sec.media ? [sec.media] : [])),
    ];

    if (allMedia.some((m) => m.type === 'image')) {
      articlesWithMedia += 1;
    }

    for (const item of allMedia) {
      if (item.type !== 'image') continue;
      assert.ok(item.src && item.src.startsWith('/images/help/'), `Imagem sem src válido em ${article.slug}`);
      assert.equal(item.captureGuide, undefined, `Placeholder residual encontrado em ${article.slug}/${item.id}`);
      assert.equal(item.width, 1280, `width inválido em ${article.slug}/${item.id}`);
      assert.equal(item.height, 720, `height inválido em ${article.slug}/${item.id}`);
      assert.equal(item.isIllustrative, true, `Falta flag isIllustrative em ${article.slug}/${item.id}`);
      assert.ok(item.alt.length >= 20, `alt muito curto em ${article.slug}/${item.id}`);
      assert.ok(item.caption.length >= 15, `caption muito curta em ${article.slug}/${item.id}`);

      const relFromPublic = item.src.replace(/^\/+/, '');
      const absPath = path.join(ROOT, 'public', relFromPublic);
      assert.equal(fs.existsSync(absPath), true, `Arquivo não encontrado: ${absPath}`);
      referencedPaths.add(relFromPublic);

      const svg = fs.readFileSync(absPath, 'utf8');
      assert.match(svg, /^(?:<\?xml[^>]*\?>\s*)?<svg\b[^>]*width="1280"[^>]*height="720"/);
      assert.match(svg, /<\/svg>\s*$/);
      assert.match(svg, /fictíci/i, `SVG deve informar uso de dados fictícios: ${relFromPublic}`);
      const svgWithoutComments = svg.replace(/<!--[\s\S]*?-->/g, '');
      assert.doesNotMatch(
        svgWithoutComments,
        /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/,
        `Entidade XML & não escapada em ${relFromPublic}`
      );

      // Conferir paridade entre legendas e marcadores numerados embutidos no SVG
      const bakedPinMatches = [...svg.matchAll(/filter="url\(#pinShadow\)"/g)];
      if (item.pinsBakedIn) {
        assert.equal(
          item.annotations?.length || 0,
          bakedPinMatches.length,
          `Quantidade de annotations diverge dos pinos em ${relFromPublic}`
        );
      } else {
        assert.equal(
          bakedPinMatches.length,
          0,
          `SVG com pinos embutidos deve marcar pinsBakedIn: true em ${article.slug}/${item.id}`
        );
      }
    }
  }

  assert.equal(articlesWithMedia, 21);
  assert.equal(referencedPaths.size, 21);

  for (const folder of expectedFolders) {
    const folderPath = path.join(publicHelpDir, folder);
    assert.equal(fs.existsSync(folderPath), true, `Pasta ausente: public/images/help/${folder}`);
    const svgs = fs.readdirSync(folderPath).filter((f) => f.endsWith('.svg'));
    assert.ok(svgs.length >= 1, `Pasta vazia: public/images/help/${folder}`);
    for (const file of svgs) {
      const rel = path.posix.join('images', 'help', folder, file);
      assert.equal(referencedPaths.has(rel), true, `Arquivo SVG não referenciado em artigo: ${rel}`);
    }
  }
});

test('vercel.json serve /images/help/*.svg diretamente sem cair em fallback SPA', () => {
  const vercel = JSON.parse(read('vercel.json')) as VercelConfig;
  const sampleImg = '/images/help/agendamentos/agenda-e-novo-agendamento.svg';

  for (const host of [
    'ajuda.nexclin.com.br',
    'www.nexclin.com.br',
    'app.nexclin.com.br',
    'clinica-teste.nexclin.com.br',
  ]) {
    const res = simulateVercel(vercel, host, sampleImg);
    assert.equal(res.rewrite, null, `Host ${host} não deve reescrever ${sampleImg}`);
    assert.equal(res.headers['Cache-Control'], 'public, max-age=604800');
  }

  // Fallback SPA continua funcionando normalmente para rotas da Central de Ajuda e do app
  assert.equal(
    simulateVercel(vercel, 'ajuda.nexclin.com.br', '/categoria/agenda-e-agendamentos').rewrite,
    '/help.html'
  );
  assert.equal(simulateVercel(vercel, 'app.nexclin.com.br', '/agenda').rewrite, '/app.html');
});

