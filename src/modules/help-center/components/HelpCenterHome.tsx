import React from 'react';
import { ArrowRight, BookOpen, Search } from 'lucide-react';
import { HELP_CATEGORIES, getArticlesByCategory, getFeaturedArticles } from '../content';
import { RECOMMENDED_SEARCH_TERMS } from '../searchIndex';
import { HelpCenterIcon } from './HelpCenterIcon';

interface HelpCenterHomeProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onSelectCategory: (slug: string) => void;
  onSelectArticle: (slug: string) => void;
}

export const HelpCenterHome: React.FC<HelpCenterHomeProps> = ({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onSelectCategory,
  onSelectArticle,
}) => {
  const featured = getFeaturedArticles();

  return (
    <div className="space-y-12">
      {/* Welcome Hero with prominent search */}
      <section className="rounded-2xl bg-slate-50 border border-slate-200 p-6 sm:p-10 space-y-6">
        <div className="space-y-3 max-w-2xl">
          <p className="text-xs font-semibold text-sky-700">Documentação oficial do NexClin</p>
          <h1
            className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight"
            style={{ textWrap: 'balance' }}
          >
            Como podemos ajudar sua clínica hoje?
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Guias práticos e passo a passo para configurar unidades, profissionais, agenda, prontuário eletrônico, financeiro, permissões e site da clínica.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          role="search"
          aria-label="Pesquisar tutoriais na Central de Ajuda"
          className="max-w-2xl flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Ex.: marcar consulta, esqueci minha senha, horário do médico..."
              className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/20"
            />
          </div>
          <button
            type="submit"
            className="h-11 px-5 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            Buscar na ajuda
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-600">
          <span className="font-medium text-slate-500">Buscas frequentes:</span>
          {RECOMMENDED_SEARCH_TERMS.slice(0, 5).map((term, idx) => (
            <React.Fragment key={term}>
              {idx > 0 && <span aria-hidden="true" className="text-slate-300">·</span>}
              <button
                type="button"
                onClick={() => {
                  onSearchChange(term);
                  onSearchSubmit(term);
                }}
                className="font-medium text-sky-700 hover:text-sky-900 underline-offset-2 hover:underline"
              >
                {term}
              </button>
            </React.Fragment>
          ))}
        </div>
      </section>

      {/* Featured Guides */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Guias essenciais</h2>
          <span className="text-xs text-slate-500 tabular-nums">{featured.length} em destaque</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {featured.map((article) => (
            <button
              key={article.slug}
              type="button"
              onClick={() => onSelectArticle(article.slug)}
              className="group text-left p-5 rounded-xl bg-white border border-slate-200 hover:border-sky-300 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <p className="text-[11px] font-medium text-sky-700">{article.moduleName}</p>
                <h3 className="text-sm font-bold text-slate-900 group-hover:text-sky-800 leading-snug">
                  {article.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                  {article.summary}
                </p>
              </div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 group-hover:text-sky-700 pt-2 border-t border-slate-100">
                <span>Ler tutorial</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* All 11 Module Categories */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">
            Navegar por módulo
          </h2>
          <p className="text-xs text-slate-600">
            Explore todos os guias organizados conforme os módulos reais do NexClin.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {HELP_CATEGORIES.map((category) => {
            const count = getArticlesByCategory(category.slug).length;
            return (
              <button
                key={category.slug}
                type="button"
                onClick={() => onSelectCategory(category.slug)}
                className="group text-left p-5 rounded-xl bg-white border border-slate-200 hover:border-sky-300 transition-colors flex items-start gap-4"
              >
                <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 text-sky-700 flex items-center justify-center shrink-0">
                  <HelpCenterIcon name={category.iconName} className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 group-hover:text-sky-800">
                      {category.title}
                    </h3>
                    <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                      {count} {count === 1 ? 'guia' : 'guias'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {category.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Honest Scope Note */}
      <section className="rounded-xl bg-slate-50 border border-slate-200 p-5 flex items-start gap-3 text-xs text-slate-600 leading-relaxed">
        <BookOpen className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-slate-900">Documentação viva e pública</p>
          <p className="mt-1">
            Esta Central de Ajuda não exige login e documenta exclusivamente os fluxos existentes do NexClin. Algumas integrações externas (como Google Calendar e Megaapi/WhatsApp) dependem de credenciais ativas da própria clínica.
          </p>
        </div>
      </section>
    </div>
  );
};
