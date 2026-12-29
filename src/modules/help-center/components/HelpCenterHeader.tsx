import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Menu, Search, X } from 'lucide-react';
import { NexClinBrandLogo } from '../../../components/NexClinBrandLogo';
import { APP_DOMAINS } from '../../../config/appConfig';
import { HelpSearchResult } from '../types';
import { HelpCenterHighlight } from './HelpCenterHighlight';

interface HelpCenterHeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  quickResults: HelpSearchResult[];
  onSelectArticle: (slug: string) => void;
  onGoHome: () => void;
  onToggleMobileMenu: () => void;
}

export const HelpCenterHeader: React.FC<HelpCenterHeaderProps> = ({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  quickResults,
  onSelectArticle,
  onGoHome,
  onToggleMobileMenu,
}) => {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsDropdownOpen(false);
    onSearchSubmit(searchQuery);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Left: Mobile Drawer Button + Brand */}
        <div className="flex items-center gap-3 shrink-0 min-w-0">
          <button
            type="button"
            onClick={onToggleMobileMenu}
            aria-label="Abrir menu de categorias"
            className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus:outline-none"
            aria-label="Voltar para o início da Central de Ajuda NexClin"
          >
            <NexClinBrandLogo variant="light" size="sm" />
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">
              |
            </span>
            <span className="hidden sm:inline text-xs font-semibold text-slate-700">
              Central de Ajuda
            </span>
          </button>
        </div>

        {/* Center: Prominent Search */}
        <div ref={searchBoxRef} className="relative flex-1 max-w-xl hidden md:block">
          <form onSubmit={handleSubmit} role="search" aria-label="Buscar na Central de Ajuda">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => {
                if (searchQuery.trim().length > 0) setIsDropdownOpen(true);
              }}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setIsDropdownOpen(e.target.value.trim().length > 0);
              }}
              placeholder="Buscar tutoriais, módulos ou dúvidas (ex.: marcar consulta)..."
              aria-label="Buscar na Central de Ajuda"
              className="w-full h-10 pl-9 pr-9 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-sky-600 focus:ring-2 focus:ring-sky-600/20"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setIsDropdownOpen(false);
                }}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          {isDropdownOpen && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-50">
              {quickResults.length > 0 ? (
                <div className="divide-y divide-slate-100">
                  {quickResults.slice(0, 6).map((res) => (
                    <button
                      key={res.article.slug}
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        onSelectArticle(res.article.slug);
                      }}
                      className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                    >
                      <p className="text-xs font-semibold text-slate-900">
                        <HelpCenterHighlight text={res.article.title} query={searchQuery} />
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {res.category.shortTitle} · {res.article.moduleName}
                      </p>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setIsDropdownOpen(false);
                      onSearchSubmit(searchQuery);
                    }}
                    className="w-full px-4 py-2.5 text-xs font-semibold text-sky-700 bg-slate-50 hover:bg-sky-50 text-center transition-colors"
                  >
                    Ver todos os resultados para "{searchQuery.trim()}"
                  </button>
                </div>
              ) : (
                <div className="px-4 py-4 text-xs text-slate-600">
                  Nenhum artigo encontrado para "{searchQuery.trim()}". Pressione Enter para ver sugestões relacionadas.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: External Links */}
        <nav className="flex items-center gap-2 sm:gap-3 shrink-0" aria-label="Links do ecossistema NexClin">
          <a
            href={`https://${APP_DOMAINS.siteWwwHost}/`}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Site comercial</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>
          <a
            href={`${APP_DOMAINS.appUrl}/`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Entrar no NexClin</span>
          </a>
        </nav>
      </div>
    </header>
  );
};
