import { HelpArticle, HelpCategory, HelpSubcategory } from '../types';
import { HELP_CATEGORIES } from './categories';
import { HELP_ARTICLES_PART_1 } from './articles-part1';
import { HELP_ARTICLES_PART_2 } from './articles-part2';

export { HELP_CATEGORIES } from './categories';

export const HELP_ARTICLES: HelpArticle[] = [
  ...HELP_ARTICLES_PART_1,
  ...HELP_ARTICLES_PART_2,
];

export const PUBLISHED_HELP_ARTICLES: HelpArticle[] = HELP_ARTICLES.filter(
  (article) => article.status !== 'draft'
);

export function getCategoryBySlug(slug: string): HelpCategory | undefined {
  return HELP_CATEGORIES.find((cat) => cat.slug === slug);
}

export function getSubcategory(
  categorySlug: string,
  subcategorySlug: string
): HelpSubcategory | undefined {
  return getCategoryBySlug(categorySlug)?.subcategories.find(
    (sub) => sub.slug === subcategorySlug
  );
}

export function getArticleBySlug(slug: string): HelpArticle | undefined {
  return PUBLISHED_HELP_ARTICLES.find((a) => a.slug === slug);
}

export function getArticlesByCategory(categorySlug: string): HelpArticle[] {
  return PUBLISHED_HELP_ARTICLES.filter((a) => a.categorySlug === categorySlug).sort(
    (a, b) => a.order - b.order || a.title.localeCompare(b.title, 'pt-BR')
  );
}

export function getArticlesBySubcategory(
  categorySlug: string,
  subcategorySlug: string
): HelpArticle[] {
  return PUBLISHED_HELP_ARTICLES.filter(
    (a) => a.categorySlug === categorySlug && a.subcategorySlug === subcategorySlug
  ).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'pt-BR'));
}

export function getOrderedArticlesForNavigation(): HelpArticle[] {
  const ordered: HelpArticle[] = [];
  const cats = [...HELP_CATEGORIES].sort((a, b) => a.order - b.order);
  for (const cat of cats) {
    for (const sub of cat.subcategories) {
      ordered.push(...getArticlesBySubcategory(cat.slug, sub.slug));
    }
  }
  return ordered;
}

export function getPrevNextArticles(slug: string): {
  prev: HelpArticle | null;
  next: HelpArticle | null;
} {
  const ordered = getOrderedArticlesForNavigation();
  const idx = ordered.findIndex((a) => a.slug === slug);
  if (idx === -1) return { prev: null, next: null };
  return {
    prev: idx > 0 ? ordered[idx - 1] : null,
    next: idx < ordered.length - 1 ? ordered[idx + 1] : null,
  };
}

export function getRelatedArticles(article: HelpArticle): HelpArticle[] {
  return article.relatedSlugs
    .map((slug) => getArticleBySlug(slug))
    .filter((a): a is HelpArticle => Boolean(a));
}

export function getFeaturedArticles(): HelpArticle[] {
  return PUBLISHED_HELP_ARTICLES.filter((a) => a.featured);
}

export interface HelpCenterSitemapEntry {
  path: string;
  lastmod?: string;
  priority: string;
  changefreq: string;
}

export function getHelpCenterSitemapEntries(): HelpCenterSitemapEntry[] {
  const latestUpdate = PUBLISHED_HELP_ARTICLES.reduce(
    (latest, art) => (art.lastUpdated > latest ? art.lastUpdated : latest),
    '2026-12-29'
  );

  const entries: HelpCenterSitemapEntry[] = [
    { path: '/', lastmod: latestUpdate, priority: '1.0', changefreq: 'weekly' },
  ];

  for (const cat of [...HELP_CATEGORIES].sort((a, b) => a.order - b.order)) {
    const catArticles = getArticlesByCategory(cat.slug);
    const catLastmod = catArticles.reduce(
      (latest, art) => (art.lastUpdated > latest ? art.lastUpdated : latest),
      latestUpdate
    );
    entries.push({
      path: `/categoria/${cat.slug}`,
      lastmod: catLastmod,
      priority: '0.8',
      changefreq: 'weekly',
    });
  }

  for (const art of getOrderedArticlesForNavigation()) {
    entries.push({
      path: `/artigo/${art.slug}`,
      lastmod: art.lastUpdated,
      priority: '0.9',
      changefreq: 'monthly',
    });
  }

  return entries;
}
