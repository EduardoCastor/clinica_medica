import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ExternalLink, Search } from 'lucide-react';
import { APP_BRAND, APP_DOMAINS } from '../../config/appConfig';
import {
  NEXCLIN_HELP_CENTER_URL,
  buildHelpCenterCanonicalUrl,
  syncHelpCenterHeadSeo,
} from '../../services/seoHead';
import {
  HELP_CATEGORIES,
  PUBLISHED_HELP_ARTICLES,
  getArticleBySlug,
  getArticlesBySubcategory,
  getCategoryBySlug,
  getSubcategory,
} from './content';
import { searchHelpArticles } from './searchIndex';
import { HelpCenterHeader } from './components/HelpCenterHeader';
import { HelpCenterSidebar } from './components/HelpCenterSidebar';
import { HelpCenterHome } from './components/HelpCenterHome';
import { HelpCenterArticleView } from './components/HelpCenterArticleView';
import { HelpCenterSearchResults } from './components/HelpCenterSearchResults';
import { HelpCenterIcon } from './components/HelpCenterIcon';

type HelpRoute =
  | { view: 'home' }
  | { view: 'category'; slug: string }
  | { view: 'article'; slug: string }
  | { view: 'search'; query: string };

function parseHelpCenterRoute(pathname: string, search: string): HelpRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');

  if (cleanPath === '/busca' || cleanPath === '/search') {
    return { view: 'search', query: (params.get('q') || '').trim() };
  }

  const artMatch = cleanPath.match(/^\/artigo\/([a-z0-9-]+)$/i);
  if (artMatch && getArticleBySlug(artMatch[1].toLowerCase())) {
    return { view: 'article', slug: artMatch[1].toLowerCase() };
  }

  const catMatch = cleanPath.match(/^\/categoria\/([a-z0-9-]+)$/i);
  if (catMatch && getCategoryBySlug(catMatch[1].toLowerCase())) {
    return { view: 'category', slug: catMatch[1].toLowerCase() };
  }

  return { view: 'home' };
}

function buildRoutePath(route: HelpRoute): string {
  switch (route.view) {
    case 'category':
      return `/categoria/${route.slug}`;
    case 'article':
      return `/artigo/${route.slug}`;
    case 'search':
      return `/busca?q=${encodeURIComponent(route.query)}`;
    case 'home':
    default:
      return '/';
  }
}

export const HelpCenterApp: React.FC = () => {
  const [route, setRoute] = useState<HelpRoute>(() => {
    if (typeof window === 'undefined') return { view: 'home' };
    return parseHelpCenterRoute(window.location.pathname, window.location.search);
  });
  const [searchInput, setSearchInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const parsed = parseHelpCenterRoute(window.location.pathname, window.location.search);
    return parsed.view === 'search' ? parsed.query : '';
  });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('nexclin_help_sidebar_collapsed') === 'true';
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const navigate = (nextRoute: HelpRoute) => {
    setRoute(nextRoute);
    if (nextRoute.view === 'search') {
      setSearchInput(nextRoute.query);
    }
    if (typeof window !== 'undefined') {
      const targetPath = buildRoutePath(nextRoute);
      window.history.pushState({}, '', targetPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const parsed = parseHelpCenterRoute(window.location.pathname, window.location.search);
      setRoute(parsed);
      if (parsed.view === 'search') setSearchInput(parsed.query);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const quickResults = useMemo(
    () => searchHelpArticles(searchInput, PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES, { limit: 6 }),
    [searchInput]
  );

  const fullSearchResults = useMemo(() => {
    if (route.view !== 'search') return [];
    return searchHelpArticles(route.query, PUBLISHED_HELP_ARTICLES, HELP_CATEGORIES);
  }, [route]);

  const activeArticle = route.view === 'article' ? getArticleBySlug(route.slug) : undefined;
  const activeCategory =
    route.view === 'category'
      ? getCategoryBySlug(route.slug)
      : activeArticle
      ? getCategoryBySlug(activeArticle.categorySlug)
      : undefined;
  const activeSubcategory =
    activeArticle ? getSubcategory(activeArticle.categorySlug, activeArticle.subcategorySlug) : undefined;

  // SEO dinâmico por página da Central de Ajuda
  useEffect(() => {
    if (route.view === 'article' && activeArticle && activeCategory) {
      const canonicalUrl = buildHelpCenterCanonicalUrl(`/artigo/${activeArticle.slug}`);
      syncHelpCenterHeadSeo({
        title: `${activeArticle.title} | Central de Ajuda NexClin`,
        description: activeArticle.summary,
        canonicalPath: `/artigo/${activeArticle.slug}`,
        ogType: 'article',
        robots: 'index, follow',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: activeArticle.title,
          description: activeArticle.summary,
          dateModified: activeArticle.lastUpdated,
          url: canonicalUrl,
          inLanguage: 'pt-BR',
          isPartOf: {
            '@type': 'WebSite',
            name: 'Central de Ajuda NexClin',
            url: NEXCLIN_HELP_CENTER_URL,
          },
          publisher: {
            '@type': 'Organization',
            name: APP_BRAND.name,
            url: `https://${APP_DOMAINS.siteWwwHost}/`,
          },
        },
      });
      return;
    }

    if (route.view === 'category' && activeCategory) {
      const canonicalUrl = buildHelpCenterCanonicalUrl(`/categoria/${activeCategory.slug}`);
      syncHelpCenterHeadSeo({
        title: `${activeCategory.title} | Central de Ajuda NexClin`,
        description: activeCategory.description,
        canonicalPath: `/categoria/${activeCategory.slug}`,
        ogType: 'website',
        robots: 'index, follow',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `${activeCategory.title} — Central de Ajuda NexClin`,
          description: activeCategory.description,
          url: canonicalUrl,
          inLanguage: 'pt-BR',
        },
      });
      return;
    }

    if (route.view === 'search') {
      syncHelpCenterHeadSeo({
        title: `Busca: ${route.query || 'Tutoriais'} | Central de Ajuda NexClin`,
        description:
          'Pesquise guias e tutoriais práticos para configurar e operar sua clínica no NexClin.',
        canonicalPath: '/',
        ogType: 'website',
        robots: 'noindex, follow',
      });
      return;
    }

    syncHelpCenterHeadSeo({
      title: 'Central de Ajuda NexClin — Tutoriais, Guias e Documentação',
      description:
        'Aprenda a configurar sua clínica, agenda, prontuário eletrônico, financeiro, equipe, permissões e site institucional no NexClin.',
      canonicalPath: '/',
      ogType: 'website',
      robots: 'index, follow',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Central de Ajuda NexClin',
        url: NEXCLIN_HELP_CENTER_URL,
        inLanguage: 'pt-BR',
        potentialAction: {
          '@type': 'SearchAction',
          target: `${NEXCLIN_HELP_CENTER_URL}busca?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    });
  }, [route, activeArticle, activeCategory]);

  const handleToggleCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('nexclin_help_sidebar_collapsed', String(next));
      }
      return next;
    });
  };

  const handleSearchSubmit = (q: string) => {
    const clean = q.trim();
    if (!clean) {
      navigate({ view: 'home' });
      return;
    }
    navigate({ view: 'search', query: clean });
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col font-sans">
      <HelpCenterHeader
        searchQuery={searchInput}
        onSearchChange={setSearchInput}
        onSearchSubmit={handleSearchSubmit}
        quickResults={quickResults}
        onSelectArticle={(slug) => navigate({ view: 'article', slug })}
        onGoHome={() => {
          setSearchInput('');
          navigate({ view: 'home' });
        }}
        onToggleMobileMenu={() => setIsMobileMenuOpen((v) => !v)}
      />

      {/* Mobile Search Bar */}
      <div className="md:hidden px-4 py-3 bg-slate-50 border-b border-slate-200">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearchSubmit(searchInput);
          }}
          role="search"
          className="relative"
        >
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar tutoriais e dúvidas..."
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/20"
          />
        </form>
      </div>

      {/* Main Layout */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        <HelpCenterSidebar
          activeCategorySlug={activeCategory?.slug}
          activeArticleSlug={activeArticle?.slug}
          isHomeActive={route.view === 'home'}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleCollapse}
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          onSelectHome={() => {
            setSearchInput('');
            navigate({ view: 'home' });
          }}
          onSelectCategory={(slug) => navigate({ view: 'category', slug })}
          onSelectArticle={(slug) => navigate({ view: 'article', slug })}
        />

        <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-12 py-8 sm:py-10">
          {route.view === 'home' && (
            <HelpCenterHome
              searchQuery={searchInput}
              onSearchChange={setSearchInput}
              onSearchSubmit={handleSearchSubmit}
              onSelectCategory={(slug) => navigate({ view: 'category', slug })}
              onSelectArticle={(slug) => navigate({ view: 'article', slug })}
            />
          )}

          {route.view === 'search' && (
            <HelpCenterSearchResults
              query={route.query}
              results={fullSearchResults}
              onSelectArticle={(slug) => navigate({ view: 'article', slug })}
              onRunSuggestedQuery={(term) => {
                setSearchInput(term);
                navigate({ view: 'search', query: term });
              }}
              onBackHome={() => {
                setSearchInput('');
                navigate({ view: 'home' });
              }}
            />
          )}

          {route.view === 'category' && activeCategory && (
            <div className="max-w-3xl space-y-8">
              <div className="space-y-3 border-b border-slate-200 pb-6">
                <button
                  type="button"
                  onClick={() => navigate({ view: 'home' })}
                  className="text-xs font-medium text-sky-700 hover:text-sky-900"
                >
                  ← Voltar para o início da Central
                </button>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 text-sky-700 flex items-center justify-center shrink-0">
                    <HelpCenterIcon name={activeCategory.iconName} className="w-5 h-5" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                    {activeCategory.title}
                  </h1>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {activeCategory.description}
                </p>
              </div>

              <div className="space-y-8">
                {activeCategory.subcategories.map((sub) => {
                  const articles = getArticlesBySubcategory(activeCategory.slug, sub.slug);
                  if (articles.length === 0) return null;
                  return (
                    <section key={sub.slug} className="space-y-3">
                      <div className="space-y-0.5">
                        <h2 className="text-base font-bold text-slate-900">{sub.title}</h2>
                        <p className="text-xs text-slate-500">{sub.description}</p>
                      </div>
                      <div className="divide-y divide-slate-200 border-y border-slate-200">
                        {articles.map((art) => (
                          <button
                            key={art.slug}
                            type="button"
                            onClick={() => navigate({ view: 'article', slug: art.slug })}
                            className="group w-full text-left py-4 flex items-start justify-between gap-4 hover:bg-slate-50 px-2 transition-colors"
                          >
                            <div className="space-y-1">
                              <h3 className="text-sm font-bold text-slate-900 group-hover:text-sky-800">
                                {art.title}
                              </h3>
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {art.summary}
                              </p>
                            </div>
                            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-sky-700 shrink-0 mt-1" />
                          </button>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          {route.view === 'article' && activeArticle && activeCategory && (
            <HelpCenterArticleView
              article={activeArticle}
              category={activeCategory}
              subcategory={activeSubcategory}
              onSelectHome={() => navigate({ view: 'home' })}
              onSelectCategory={(slug) => navigate({ view: 'category', slug })}
              onSelectArticle={(slug) => navigate({ view: 'article', slug })}
            />
          )}
        </main>
      </div>

      {/* Footer */}
      <footer className="bg-slate-50 border-t border-slate-200 py-8 px-4 sm:px-6 text-xs text-slate-600">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-slate-600">
            Central de Ajuda <strong className="text-slate-900">{APP_BRAND.name}</strong> · Documentação pública da plataforma
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <a
              href={`https://${APP_DOMAINS.siteWwwHost}/`}
              className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors"
            >
              <span>Site comercial</span>
              <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>
            <span aria-hidden="true">·</span>
            <a
              href={`${APP_DOMAINS.appUrl}/`}
              className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors"
            >
              <span>Acessar o NexClin</span>
              <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>
            <span aria-hidden="true">·</span>
            <a
              href={`https://${APP_DOMAINS.siteWwwHost}/#contato`}
              className="hover:text-slate-900 transition-colors"
            >
              Suporte e treinamento presencial
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
