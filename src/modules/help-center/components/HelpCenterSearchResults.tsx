import React from 'react';
import { ArrowRight, SearchX } from 'lucide-react';
import { HelpSearchResult } from '../types';
import { getSuggestedQueries } from '../searchIndex';
import { HelpCenterHighlight } from './HelpCenterHighlight';

interface HelpCenterSearchResultsProps {
  query: string;
  results: HelpSearchResult[];
  onSelectArticle: (slug: string) => void;
  onRunSuggestedQuery: (term: string) => void;
  onBackHome: () => void;
}

export const HelpCenterSearchResults: React.FC<HelpCenterSearchResultsProps> = ({
  query,
  results,
  onSelectArticle,
  onRunSuggestedQuery,
  onBackHome,
}) => {
  const suggestions = getSuggestedQueries(query);

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="space-y-2 border-b border-slate-200 pb-4">
        <button
          type="button"
          onClick={onBackHome}
          className="text-xs font-medium text-sky-700 hover:text-sky-900"
        >
          ← Voltar para o início da Central
        </button>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
          Resultados para "{query}"
        </h1>
        <p className="text-xs text-slate-600 tabular-nums">
          {results.length === 0
            ? 'Nenhum artigo correspondeu diretamente à sua pesquisa.'
            : `${results.length} ${results.length === 1 ? 'guia encontrado' : 'guias encontrados'}.`}
        </p>
      </div>

      {results.length > 0 ? (
        <div className="divide-y divide-slate-200 border-y border-slate-200 bg-white">
          {results.map((res) => (
            <button
              key={res.article.slug}
              type="button"
              onClick={() => onSelectArticle(res.article.slug)}
              className="group w-full text-left py-5 px-2 sm:px-4 hover:bg-slate-50 transition-colors space-y-1.5"
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span className="font-semibold text-sky-700">{res.category.title}</span>
                {res.subcategory && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{res.subcategory.title}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{res.article.moduleName}</span>
              </div>
              <h2 className="text-base font-bold text-slate-900 group-hover:text-sky-800 flex items-center justify-between gap-3">
                <span>
                  <HelpCenterHighlight text={res.article.title} query={query} />
                </span>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-sky-700 shrink-0" />
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                <HelpCenterHighlight text={res.excerpt} query={query} />
              </p>
            </button>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
            <SearchX className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-sm font-bold text-slate-900">
              Não encontramos resultados exatos
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tente usar palavras mais curtas ou um dos temas relacionados abaixo. Você também pode navegar pelas 11 categorias no menu lateral.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 pt-2 text-xs">
            {suggestions.map((term, idx) => (
              <React.Fragment key={term}>
                {idx > 0 && <span aria-hidden="true" className="text-slate-300">·</span>}
                <button
                  type="button"
                  onClick={() => onRunSuggestedQuery(term)}
                  className="font-semibold text-sky-700 hover:text-sky-900 hover:underline underline-offset-2"
                >
                  {term}
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
