import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Info,
  Lightbulb,
  Lock,
  Wrench,
} from 'lucide-react';
import { HelpArticle, HelpCallout, HelpCategory, HelpSubcategory } from '../types';
import { getPrevNextArticles, getRelatedArticles } from '../content';
import { HelpCenterMedia } from './HelpCenterMedia';

interface HelpCenterArticleViewProps {
  article: HelpArticle;
  category: HelpCategory;
  subcategory?: HelpSubcategory;
  onSelectHome: () => void;
  onSelectCategory: (slug: string) => void;
  onSelectArticle: (slug: string) => void;
}

function formatPtBrDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

const CalloutBox: React.FC<{ callout: HelpCallout }> = ({ callout }) => {
  const styles: Record<HelpCallout['variant'], { container: string; icon: React.ReactNode }> = {
    info: {
      container: 'bg-sky-50 border-sky-200 text-sky-950',
      icon: <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />,
    },
    tip: {
      container: 'bg-emerald-50 border-emerald-200 text-emerald-950',
      icon: <Lightbulb className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />,
    },
    warning: {
      container: 'bg-amber-50 border-amber-200 text-amber-950',
      icon: <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />,
    },
    permission: {
      container: 'bg-slate-50 border-slate-300 text-slate-900',
      icon: <Lock className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />,
    },
    limitation: {
      container: 'bg-rose-50/70 border-rose-200 text-rose-950',
      icon: <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />,
    },
  };

  const theme = styles[callout.variant];
  return (
    <div className={`p-4 rounded-xl border text-xs leading-relaxed flex items-start gap-3 ${theme.container}`}>
      {theme.icon}
      <div className="space-y-1">
        <p className="font-bold">{callout.title}</p>
        <p className="opacity-90">{callout.body}</p>
      </div>
    </div>
  );
};

export const HelpCenterArticleView: React.FC<HelpCenterArticleViewProps> = ({
  article,
  category,
  subcategory,
  onSelectHome,
  onSelectCategory,
  onSelectArticle,
}) => {
  const related = getRelatedArticles(article);
  const { prev, next } = getPrevNextArticles(article.slug);

  return (
    <article className="max-w-3xl space-y-8">
      {/* Breadcrumbs */}
      <nav aria-label="Caminho de navegação" className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        <button
          type="button"
          onClick={onSelectHome}
          className="hover:text-slate-900 transition-colors"
        >
          Central de Ajuda
        </button>
        <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
        <button
          type="button"
          onClick={() => onSelectCategory(category.slug)}
          className="hover:text-slate-900 transition-colors"
        >
          {category.title}
        </button>
        {subcategory && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
            <span>{subcategory.title}</span>
          </>
        )}
      </nav>

      {/* Header */}
      <header className="space-y-4 border-b border-slate-200 pb-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="font-semibold text-sky-700">{article.moduleName}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">Atualizado em {formatPtBrDate(article.lastUpdated)}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{article.readingMinutes} min de leitura</span>
        </div>

        <h1
          className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight leading-tight"
          style={{ textWrap: 'balance' }}
        >
          {article.title}
        </h1>

        <p className="text-base text-slate-600 leading-relaxed">{article.summary}</p>

        <div className="pt-1 text-xs text-slate-600 space-y-1">
          <p>
            <strong className="text-slate-900">Indicado para:</strong>{' '}
            {article.audience.join(' · ')}
          </p>
          {article.requiredPermissions && article.requiredPermissions.length > 0 && (
            <p>
              <strong className="text-slate-900">Permissões necessárias:</strong>{' '}
              {article.requiredPermissions.join('; ')}
            </p>
          )}
        </div>
      </header>

      {/* Objective */}
      <section id="objetivo" className="space-y-2">
        <h2 className="text-lg font-bold text-slate-900 tracking-tight">Objetivo</h2>
        <p className="text-sm text-slate-700 leading-relaxed">{article.objective}</p>
      </section>

      {/* Prerequisites */}
      {article.prerequisites && article.prerequisites.length > 0 && (
        <section id="pre-requisitos" className="rounded-xl bg-slate-50 border border-slate-200 p-5 space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900">Pré-requisitos</h2>
          <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
            {article.prerequisites.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Optional Video */}
      {article.video && (
        <section id="video" className="space-y-2.5">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Vídeo demonstrativo</h2>
          <HelpCenterMedia media={article.video} />
        </section>
      )}

      {/* Numbered Steps */}
      <section id="passo-a-passo" className="space-y-5">
        <h2 className="text-lg font-bold text-slate-900 tracking-tight">Passo a passo</h2>
        <ol className="space-y-5">
          {article.steps.map((step, idx) => (
            <li key={idx} className="flex items-start gap-4">
              <span className="w-7 h-7 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                {idx + 1}
              </span>
              <div className="flex-1 min-w-0 space-y-2">
                <h3 className="text-sm font-bold text-slate-900">{step.title}</h3>
                <p className="text-sm text-slate-700 leading-relaxed">{step.description}</p>
                {step.details && step.details.length > 0 && (
                  <ul className="space-y-1 text-sm text-slate-600 list-disc pl-5 pt-1">
                    {step.details.map((detail, dIdx) => (
                      <li key={dIdx} className="leading-relaxed">
                        {detail}
                      </li>
                    ))}
                  </ul>
                )}
                {step.callout && <CalloutBox callout={step.callout} />}
                {step.media && (
                  <div className="pt-2">
                    <HelpCenterMedia media={step.media} />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Visual Media Slots */}
      {article.media && article.media.length > 0 && (
        <section id="capturas" className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Referência visual</h2>
          <div className="space-y-4">
            {article.media.map((item) => (
              <HelpCenterMedia key={item.id} media={item} />
            ))}
          </div>
        </section>
      )}

      {/* Extra Sections */}
      {article.sections &&
        article.sections.map((section) => (
          <section key={section.id} id={section.id} className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">{section.heading}</h2>
            {section.paragraphs?.map((p, idx) => (
              <p key={idx} className="text-sm text-slate-700 leading-relaxed">
                {p}
              </p>
            ))}
            {section.bullets && (
              <ul className="space-y-1.5 text-sm text-slate-700 list-disc pl-5">
                {section.bullets.map((b, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {b}
                  </li>
                ))}
              </ul>
            )}
            {section.callout && <CalloutBox callout={section.callout} />}
            {section.media && <HelpCenterMedia media={section.media} />}
          </section>
        ))}

      {/* Practical Example */}
      {article.practicalExample && (
        <section id="exemplo-pratico" className="rounded-xl bg-slate-50 border border-slate-200 p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900">{article.practicalExample.title}</h2>
          <p className="text-sm text-slate-700 leading-relaxed">
            <strong className="text-slate-900">Cenário:</strong>{' '}
            {article.practicalExample.scenario}
          </p>
          <p className="text-sm text-slate-700 leading-relaxed">
            <strong className="text-slate-900">Como resolver:</strong>{' '}
            {article.practicalExample.outcome}
          </p>
        </section>
      )}

      {/* Callouts */}
      {article.callouts && article.callouts.length > 0 && (
        <section className="space-y-3">
          {article.callouts.map((c, idx) => (
            <CalloutBox key={idx} callout={c} />
          ))}
        </section>
      )}

      {/* Expected Result */}
      <section id="resultado-esperado" className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-5 flex items-start gap-3">
        <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-emerald-950">Resultado esperado</h2>
          <p className="text-sm text-emerald-900 leading-relaxed">{article.expectedResult}</p>
        </div>
      </section>

      {/* Troubleshooting */}
      {article.troubleshooting && article.troubleshooting.length > 0 && (
        <section id="problemas-comuns" className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Wrench className="w-4 h-4 text-sky-700" />
            <span>Problemas comuns</span>
          </h2>
          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {article.troubleshooting.map((item, idx) => (
              <div key={idx} className="py-4 space-y-1.5 text-sm">
                <p className="font-bold text-slate-900">{item.problem}</p>
                <p className="text-slate-600 leading-relaxed">
                  <strong className="text-slate-800">Causa provável:</strong> {item.cause}
                </p>
                <p className="text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Como resolver:</strong> {item.solution}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Related Articles */}
      {related.length > 0 && (
        <section className="space-y-3 pt-2">
          <h2 className="text-base font-bold text-slate-900 tracking-tight">Artigos relacionados</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {related.map((rel) => (
              <button
                key={rel.slug}
                type="button"
                onClick={() => onSelectArticle(rel.slug)}
                className="group text-left p-4 rounded-xl border border-slate-200 hover:border-sky-300 bg-white transition-colors space-y-1"
              >
                <p className="text-[11px] text-sky-700 font-medium">{rel.moduleName}</p>
                <p className="text-xs font-bold text-slate-900 group-hover:text-sky-800 leading-snug">
                  {rel.title}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Prev / Next Navigation */}
      <nav
        aria-label="Navegação entre artigos"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-6 border-t border-slate-200"
      >
        {prev ? (
          <button
            type="button"
            onClick={() => onSelectArticle(prev.slug)}
            className="text-left p-4 rounded-xl border border-slate-200 hover:border-sky-300 bg-white transition-colors space-y-1"
          >
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <ArrowLeft className="w-3.5 h-3.5" />
              Artigo anterior
            </span>
            <p className="text-xs font-bold text-slate-900 leading-snug">{prev.title}</p>
          </button>
        ) : (
          <div />
        )}

        {next && (
          <button
            type="button"
            onClick={() => onSelectArticle(next.slug)}
            className="text-left sm:text-right p-4 rounded-xl border border-slate-200 hover:border-sky-300 bg-white transition-colors space-y-1"
          >
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 sm:justify-end w-full">
              Próximo artigo
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
            <p className="text-xs font-bold text-slate-900 leading-snug">{next.title}</p>
          </button>
        )}
      </nav>
    </article>
  );
};
