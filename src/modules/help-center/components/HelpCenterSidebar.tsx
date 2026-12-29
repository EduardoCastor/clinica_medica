import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Home, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { HELP_CATEGORIES, getArticlesBySubcategory } from '../content';
import { HelpCenterIcon } from './HelpCenterIcon';

interface HelpCenterSidebarProps {
  activeCategorySlug?: string;
  activeArticleSlug?: string;
  isHomeActive: boolean;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectHome: () => void;
  onSelectCategory: (slug: string) => void;
  onSelectArticle: (slug: string) => void;
}

export const HelpCenterSidebar: React.FC<HelpCenterSidebarProps> = ({
  activeCategorySlug,
  activeArticleSlug,
  isHomeActive,
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onCloseMobile,
  onSelectHome,
  onSelectCategory,
  onSelectArticle,
}) => {
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(() => {
    const initial = new Set<string>(['primeiros-passos', 'agenda-e-agendamentos']);
    if (activeCategorySlug) initial.add(activeCategorySlug);
    return initial;
  });

  useEffect(() => {
    if (activeCategorySlug) {
      setExpandedCategories((prev) => {
        if (prev.has(activeCategorySlug)) return prev;
        const next = new Set(prev);
        next.add(activeCategorySlug);
        return next;
      });
    }
  }, [activeCategorySlug]);

  const toggleCategory = (slug: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const renderTree = (compact: boolean, mobileMode: boolean) => (
    <div className="flex flex-col h-full">
      {/* Top Sidebar Control */}
      <div
        className={`flex items-center ${
          compact ? 'justify-center px-2' : 'justify-between px-4'
        } py-3 border-b border-slate-100 shrink-0`}
      >
        {!compact && (
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Documentação
          </span>
        )}
        {mobileMode ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fechar navegação"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!compact}
            aria-label={compact ? 'Expandir navegação' : 'Recolher navegação'}
            title={compact ? 'Expandir navegação' : 'Recolher navegação'}
            className="p-1.5 rounded-lg text-slate-500 hover:text-sky-700 hover:bg-sky-50 transition-colors"
          >
            {compact ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      {/* Scrollable Navigation Tree */}
      <nav
        aria-label="Categorias da Central de Ajuda"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-1"
      >
        <button
          type="button"
          onClick={() => {
            onSelectHome();
            if (mobileMode) onCloseMobile();
          }}
          title={compact ? 'Início' : undefined}
          className={`w-full flex items-center ${
            compact ? 'justify-center px-2' : 'gap-2.5 px-2.5'
          } py-2 rounded-lg text-xs font-medium transition-colors ${
            isHomeActive
              ? 'bg-sky-50 text-sky-800 font-semibold'
              : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Home className={`w-4 h-4 shrink-0 ${isHomeActive ? 'text-sky-700' : 'text-slate-400'}`} />
          {!compact && <span className="truncate">Início da Central</span>}
        </button>

        <div className="pt-2 space-y-1">
          {HELP_CATEGORIES.map((category) => {
            const isExpanded = expandedCategories.has(category.slug);
            const isCatActive = activeCategorySlug === category.slug && !activeArticleSlug;

            if (compact) {
              return (
                <button
                  key={category.slug}
                  type="button"
                  title={category.title}
                  aria-label={category.title}
                  onClick={() => onSelectCategory(category.slug)}
                  className={`w-full flex items-center justify-center p-2 rounded-lg transition-colors ${
                    activeCategorySlug === category.slug
                      ? 'bg-sky-50 text-sky-700'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <HelpCenterIcon name={category.iconName} className="w-4 h-4" />
                </button>
              );
            }

            return (
              <div key={category.slug} className="space-y-0.5">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => toggleCategory(category.slug)}
                    aria-expanded={isExpanded}
                    aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} ${category.title}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCategory(category.slug);
                      if (!isExpanded) toggleCategory(category.slug);
                      if (mobileMode) onCloseMobile();
                    }}
                    className={`flex-1 flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors min-w-0 ${
                      isCatActive
                        ? 'bg-sky-50 text-sky-800 font-semibold'
                        : 'text-slate-800 font-medium hover:bg-slate-50'
                    }`}
                  >
                    <HelpCenterIcon
                      name={category.iconName}
                      className={`w-3.5 h-3.5 shrink-0 ${
                        activeCategorySlug === category.slug ? 'text-sky-700' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{category.shortTitle}</span>
                  </button>
                </div>

                {isExpanded && (
                  <div className="ml-6 pl-3 border-l border-slate-200 space-y-2 py-1">
                    {category.subcategories.map((sub) => {
                      const subArticles = getArticlesBySubcategory(category.slug, sub.slug);
                      if (subArticles.length === 0) return null;
                      return (
                        <div key={sub.slug} className="space-y-0.5">
                          <p className="px-2 pt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            {sub.title}
                          </p>
                          {subArticles.map((article) => {
                            const isActive = activeArticleSlug === article.slug;
                            return (
                              <button
                                key={article.slug}
                                type="button"
                                onClick={() => {
                                  onSelectArticle(article.slug);
                                  if (mobileMode) onCloseMobile();
                                }}
                                className={`w-full text-left px-2 py-1.5 rounded-md text-xs leading-snug transition-colors ${
                                  isActive
                                    ? 'bg-sky-50 text-sky-800 font-semibold'
                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                                }`}
                              >
                                {article.title}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`${
          isCollapsed ? 'w-14' : 'w-72'
        } hidden lg:flex flex-col shrink-0 bg-white border-r border-slate-200 sticky top-16 h-[calc(100vh-4rem)] transition-all duration-200`}
      >
        {renderTree(isCollapsed, false)}
      </aside>

      {/* Mobile Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-80 max-w-[88vw] bg-white border-r border-slate-200 h-full shadow-2xl">
            {renderTree(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
