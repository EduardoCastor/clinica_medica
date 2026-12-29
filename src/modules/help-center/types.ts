export type HelpArticleStatus = 'published' | 'partial' | 'draft';

export type HelpCalloutVariant = 'info' | 'warning' | 'tip' | 'permission' | 'limitation';

export interface HelpImageAnnotation {
  number: number;
  xPercent: number;
  yPercent: number;
  label: string;
}

export interface HelpImageMedia {
  type: 'image';
  id: string;
  /** Caminho estático em public/images/help/<modulo>/*.svg (resolvido com BASE_URL). */
  src?: string;
  alt: string;
  caption: string;
  /** Orientação opcional caso um item ainda aguarde captura futura. */
  captureGuide?: string;
  width?: number;
  height?: number;
  /** Identifica ilustrações demonstrativas criadas com dados fictícios. */
  isIllustrative?: boolean;
  /** Quando verdadeiro, os marcadores numerados já estão embutidos na imagem SVG. */
  pinsBakedIn?: boolean;
  annotations?: HelpImageAnnotation[];
}

export interface HelpVideoMedia {
  type: 'video';
  id: string;
  provider: 'youtube' | 'vimeo';
  /** ID oficial real do vídeo (ex.: dQw4w9WgXcQ). Nunca preencha com URLs fictícias. */
  videoId: string;
  title: string;
  caption?: string;
  duration?: string;
}

export type HelpMediaItem = HelpImageMedia | HelpVideoMedia;

export interface HelpCallout {
  variant: HelpCalloutVariant;
  title: string;
  body: string;
}

export interface HelpStepItem {
  title: string;
  description: string;
  details?: string[];
  callout?: HelpCallout;
  media?: HelpMediaItem;
}

export interface HelpArticleSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  callout?: HelpCallout;
  media?: HelpMediaItem;
}

export interface HelpTroubleshootingItem {
  problem: string;
  cause: string;
  solution: string;
}

export interface HelpArticle {
  slug: string;
  title: string;
  summary: string;
  categorySlug: string;
  subcategorySlug: string;
  moduleName: string;
  status: HelpArticleStatus;
  audience: string[];
  requiredPermissions?: string[];
  lastUpdated: string; // YYYY-MM-DD
  readingMinutes: number;
  keywords: string[];
  synonyms: string[];
  objective: string;
  prerequisites?: string[];
  steps: HelpStepItem[];
  sections?: HelpArticleSection[];
  practicalExample?: {
    title: string;
    scenario: string;
    outcome: string;
  };
  expectedResult: string;
  callouts?: HelpCallout[];
  troubleshooting?: HelpTroubleshootingItem[];
  relatedSlugs: string[];
  media?: HelpMediaItem[];
  video?: HelpVideoMedia;
  featured?: boolean;
  /** Ordem editorial dentro da subcategoria */
  order: number;
}

export interface HelpSubcategory {
  slug: string;
  title: string;
  description: string;
}

export interface HelpCategory {
  slug: string;
  title: string;
  shortTitle: string;
  description: string;
  iconName:
    | 'rocket'
    | 'building'
    | 'stethoscope'
    | 'users'
    | 'calendar'
    | 'file-text'
    | 'clipboard-list'
    | 'layout-dashboard'
    | 'globe'
    | 'shield'
    | 'life-buoy';
  subcategories: HelpSubcategory[];
  order: number;
}

export interface HelpSearchResult {
  article: HelpArticle;
  category: HelpCategory;
  subcategory: HelpSubcategory | undefined;
  score: number;
  excerpt: string;
  matchedIn: Array<'title' | 'summary' | 'keywords' | 'synonyms' | 'module' | 'content'>;
}
