import {
  Branch,
  Clinic,
  ClinicDomain,
  ColorPalette,
  CustomDomainLifecycleStatus,
  Organization,
  Professional,
  Service,
  UnknownDomainReason,
  WebsiteConfig,
  WebsiteNavLinkConfig,
  WebsiteSectionOrderItem,
  WebsiteSeoConfig,
  WebsiteTemplateConfig,
} from '../types';
import { CLINIC_OFFICIAL_DATA, isNewtonMurebTenant } from '../config/newtonMurebIdentity';
import {
  CLINIC_BRANDING_BUCKET,
  appendCacheBuster,
  isValidUuid,
  validateClinicLogoFile,
} from './clinicBrandingService';
import { getSupabase, hasCloudBackend } from './supabaseClient';

export const CLINIC_WEBSITES_BUCKET = 'clinic-websites';

export const RESERVED_NEXCLIN_SUBDOMAINS = new Set<string>([
  'app',
  'www',
  'api',
  'admin',
  'mail',
  'smtp',
  'imap',
  'pop',
  'cdn',
  'static',
  'assets',
  'support',
  'suporte',
  'docs',
  'blog',
  'status',
  'auth',
  'login',
  'panel',
  'painel',
  'agenda',
  'saas',
  'superadmin',
  'staging',
  'dev',
  'test',
  'root',
  'ns1',
  'ns2',
  'ftp',
  'webmail',
  'webhook',
  'webhooks',
  'portal',
  'billing',
  'checkout',
  'pay',
  'nexclin',
  'medsync',
  'help',
  'ajuda',
  'contato',
  'comercial',
]);

export const SUBDOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$/;

export function normalizeWebsiteSubdomainSlug(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

export function isReservedNexclinSubdomain(slug: string): boolean {
  return RESERVED_NEXCLIN_SUBDOMAINS.has((slug || '').trim().toLowerCase());
}

export function isValidWebsiteSubdomainSlug(slug: string): boolean {
  const clean = (slug || '').trim().toLowerCase();
  return clean.length >= 3 && SUBDOMAIN_PATTERN.test(clean) && !isReservedNexclinSubdomain(clean);
}

export function extractNexclinSubdomainFromHost(hostname: string): string | null {
  const clean = (hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .split(':')[0]
    .replace(/\.+$/, '');

  const suffix = '.nexclin.com.br';
  if (!clean.endsWith(suffix)) return null;
  const label = clean.slice(0, -suffix.length);
  if (!label || label.includes('.')) return null;
  return label;
}

export const DEFAULT_WEBSITE_SECTIONS: WebsiteSectionOrderItem[] = [
  { key: 'hero', label: 'Banner Principal', enabled: true, order: 1 },
  { key: 'about', label: 'Apresentação & Filosofia', enabled: true, order: 2 },
  { key: 'highlights', label: 'Pilares & Diferenciais', enabled: true, order: 3 },
  { key: 'treatments', label: 'Tratamentos & Serviços', enabled: true, order: 4 },
  { key: 'practiceAreas', label: 'Áreas de Atuação', enabled: false, order: 5 },
  { key: 'team', label: 'Corpo Clínico', enabled: true, order: 6 },
  { key: 'contact', label: 'Unidades & Contato', enabled: true, order: 7 },
  { key: 'footer', label: 'Rodapé Institucional', enabled: true, order: 8 },
];

export const DEFAULT_NAV_LINKS: WebsiteNavLinkConfig[] = [
  { id: 'nav_about', label: 'Sobre a Clínica', targetSection: 'about', enabled: true },
  { id: 'nav_treatments', label: 'Tratamentos', targetSection: 'treatments', enabled: true },
  { id: 'nav_team', label: 'Corpo Clínico', targetSection: 'team', enabled: true },
  { id: 'nav_contact', label: 'Unidades & Localização', targetSection: 'contact', enabled: true },
];

export function buildMurebWebsiteTemplate(
  clinic?: Partial<Clinic> | null,
  organization?: Partial<Organization> | null
): WebsiteTemplateConfig {
  const trade = clinic?.tradeName?.trim() || organization?.name?.trim() || CLINIC_OFFICIAL_DATA.tradeName;
  const legal = clinic?.legalName?.trim() || CLINIC_OFFICIAL_DATA.legalName;
  const phone = clinic?.phone?.trim() || CLINIC_OFFICIAL_DATA.phone;
  const whatsapp = clinic?.whatsapp?.trim() || CLINIC_OFFICIAL_DATA.whatsapp;
  const email = clinic?.email?.trim() || CLINIC_OFFICIAL_DATA.email;

  return {
    version: 1,
    theme: {
      paletteName: 'elegancia',
      accentColor: '#D4AF37',
      headerStyle: 'dark',
      fontPairing: 'editorial-serif',
      heroAlignment: 'left',
    },
    header: {
      showClinicName: true,
      showLogo: true,
      ctaLabel: 'Agendar Consulta',
      showPatientPortalButton: true,
      customLogoUrl: clinic?.logoUrl || '',
      navLinks: [
        { id: 'nav_about', label: 'Sobre & Filosofia', targetSection: 'about', enabled: true },
        { id: 'nav_treatments', label: 'Tratamentos', targetSection: 'treatments', enabled: true },
        { id: 'nav_team', label: 'Dr. Newton Mureb', targetSection: 'team', enabled: true },
        { id: 'nav_contact', label: 'Localização Cabo Frio', targetSection: 'contact', enabled: true },
      ],
    },
    hero: {
      eyebrow: `${CLINIC_OFFICIAL_DATA.city} - ${CLINIC_OFFICIAL_DATA.state}`,
      headline: 'Clínica Médica, Endocrinologia e Metabologia com Acompanhamento Individualizado',
      subheadline:
        'Com mais de 40 anos de experiência médica, tratamos as causas subjacentes de desequilíbrios metabólicos, hormonais, lipedema e emagrecimento saudável em Cabo Frio - RJ.',
      primaryCtaLabel: 'Solicitar Agendamento Online',
      secondaryCtaLabel: 'Conhecer Nossa Abordagem',
      bannerImageUrl: '',
      overlayOpacity: 68,
      showLocationBadge: true,
    },
    about: {
      eyebrow: CLINIC_OFFICIAL_DATA.specialty,
      title: 'Mais de 40 anos de experiência médica dedicados à saúde, bem-estar e longevidade.',
      description: clinic?.institutionalBio?.trim() || CLINIC_OFFICIAL_DATA.bio,
      ethicalTitle: 'Compromisso Ético e Responsabilidade Médica (CFM)',
      ethicalText:
        'Nossa atuação médica é pautada pela ética, evidência científica e atenção integral ao paciente. Realizamos modulação hormonal bioidêntica, emagrecimento saudável, tratamentos injetáveis (análogos de GLP-1 e GIP), tratamento de lipedema, soroterapia, implantes hormonais bioidênticos, acompanhamento pós-bariátrica e manejo de distúrbios da tireoide, SOP e fibromialgia, com acompanhamento semanal individualizado e assessoria próxima via WhatsApp 24/7.',
      highlights: [
        {
          id: 'hl_1',
          title: 'Endocrinologia & Modulação Hormonal',
          description:
            'Investigação criteriosa das causas subjacentes dos distúrbios hormonais, tireoidianos e metabólicos com acompanhamento semanal individualizado.',
          icon: 'stethoscope',
        },
        {
          id: 'hl_2',
          title: 'Emagrecimento & Lipedema',
          description:
            'Protocolos médicos para emagrecimento saudável, tratamentos injetáveis com análogos de GLP-1/GIP, manejo clínico do lipedema e avaliação por bioimpedância.',
          icon: 'activity',
        },
        {
          id: 'hl_3',
          title: 'Longevidade & Assessoria 24/7',
          description: `Acompanhamento contínuo em soroterapia, hipertrofia, pós-bariátrica, fibromialgia e SOP com assessoria médica próxima via WhatsApp (${whatsapp}).`,
          icon: 'shield',
        },
      ],
    },
    treatments: {
      eyebrow: 'Áreas de Atuação Médica',
      title: 'Tratamentos & Protocolos Especializados',
      subtitle: 'Atendimento individualizado em Cabo Frio - RJ com acompanhamento clínico contínuo.',
      mode: 'services_and_custom',
      items: [],
    },
    practiceAreas: {
      eyebrow: 'Especialidades & Condições Tratadas',
      title: 'Abordagem Integrativa e Baseada em Evidências',
      subtitle: 'Cuidado focado na saúde metabólica e qualidade de vida.',
      items: [
        {
          id: 'pa_1',
          title: 'Endocrinologia Clínica e Metabologia',
          description: 'Avaliação completa de distúrbios metabólicos, resistência insulínica e tireoide.',
          enabled: true,
        },
        {
          id: 'pa_2',
          title: 'Emagrecimento Saudável & Lipedema',
          description: 'Estratégias clínicas individualizadas com bioimpedância e suporte nutricional.',
          enabled: true,
        },
        {
          id: 'pa_3',
          title: 'Modulação Hormonal & Longevidade',
          description: 'Equilíbrio hormonal seguro com acompanhamento laboratorial rigoroso.',
          enabled: true,
        },
      ],
    },
    team: {
      eyebrow: 'Responsável Técnico & Corpo Clínico',
      title: 'Atendimento Médico Direto',
      subtitle: `Equipe conduzida por ${CLINIC_OFFICIAL_DATA.physicianName} em ${trade}.`,
      displayMode: 'directory_and_custom',
      members: [],
    },
    contact: {
      eyebrow: 'Estrutura e Localização',
      title: 'Atendimento em Cabo Frio - RJ',
      subtitle: 'Entre em contato com nossa recepção para agendar sua avaliação.',
      phone,
      whatsapp,
      email,
      scheduleNote: 'Segunda a Sexta · Sábados mediante agendamento prévio',
      addressNote: `${CLINIC_OFFICIAL_DATA.street}, ${CLINIC_OFFICIAL_DATA.number}, ${CLINIC_OFFICIAL_DATA.complement}`,
      showBranchesMapLink: true,
      socialLinks: {},
    },
    footer: {
      legalName: legal,
      documentNumber: clinic?.documentNumber?.trim() || CLINIC_OFFICIAL_DATA.cnpj,
      technicalResponsible: `${CLINIC_OFFICIAL_DATA.physicianName} (${CLINIC_OFFICIAL_DATA.crm})`,
      cnaeNote: `CNAE 86.30-5-01 · ${CLINIC_OFFICIAL_DATA.secondaryCnaes}`,
      extraNote: '',
      copyrightText: '',
    },
    seo: {
      title: 'Dr. Newton Mureb | Clínica Médica, Endocrinologia e Metabologia em Cabo Frio',
      metaDescription:
        'Mais de 40 anos de experiência médica em Endocrinologia, Metabologia, Emagrecimento Saudável e Lipedema em Cabo Frio - RJ.',
      keywords:
        'Dr. Newton Mureb, Endocrinologia Cabo Frio, Metabologia, Emagrecimento, Lipedema, Modulação Hormonal',
      faviconUrl: '',
      ogImageUrl: '',
      canonicalDomain: 'www.drnewtonmureb.com.br',
      robotsIndex: true,
    },
    sections: DEFAULT_WEBSITE_SECTIONS.map((s) => ({ ...s })),
  };
}

export type ExclusiveWebsiteVariant = 'newton_mureb' | 'standard';

function isNonClinicNexclinHost(cleanHost: string): boolean {
  if (!cleanHost) return true;
  if (
    cleanHost === 'localhost' ||
    cleanHost === '127.0.0.1' ||
    cleanHost.endsWith('.localhost') ||
    cleanHost.endsWith('.vercel.app') ||
    cleanHost.includes('.run.app') ||
    cleanHost.includes('.web.app') ||
    cleanHost.includes('usercontent.goog') ||
    cleanHost.includes('aistudio.google.com') ||
    cleanHost.includes('github.io')
  ) {
    return true;
  }
  return (
    cleanHost === 'nexclin.com.br' ||
    cleanHost === 'www.nexclin.com.br' ||
    cleanHost === 'app.nexclin.com.br' ||
    cleanHost === 'app.nexclin.local' ||
    cleanHost === 'admin.nexclin.com.br'
  );
}

/**
 * Multi-tenant exclusivity guard:
 * Returns 'newton_mureb' ONLY when the resolved tenant identity belongs to
 * Clínica Dr. Newton Mureb AND the public hostname does not explicitly belong
 * to any other NexClin client.
 */
export function resolveExclusiveWebsiteVariant(params: {
  organization?: Partial<Pick<Organization, 'id' | 'slug' | 'name'>> | null;
  clinic?: Partial<Pick<Clinic, 'organizationId' | 'tradeName' | 'legalName'>> | null;
  hostname?: string | null;
}): ExclusiveWebsiteVariant {
  const cleanHost = (params.hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .split(':')[0]
    .replace(/\.+$/, '');

  if (cleanHost && !isNonClinicNexclinHost(cleanHost)) {
    const isNewtonHost =
      cleanHost === 'drnewtonmureb.com.br' ||
      cleanHost === 'www.drnewtonmureb.com.br' ||
      cleanHost === 'app.drnewtonmureb.com.br' ||
      cleanHost === 'agenda.drnewtonmureb.com.br' ||
      cleanHost === 'dr-newton-mureb.nexclin.com.br';

    if (!isNewtonHost) {
      return 'standard';
    }
  }

  return isNewtonMurebTenant(params.organization, params.clinic) ? 'newton_mureb' : 'standard';
}

export function buildStarterWebsiteTemplate(
  clinic?: Partial<Clinic> | null,
  organization?: Partial<Organization> | null,
  branches?: Branch[]
): WebsiteTemplateConfig {
  if (isNewtonMurebTenant(organization, clinic)) {
    return buildMurebWebsiteTemplate(clinic, organization);
  }

  const hq = branches?.find((b) => b.isHeadquarters) || branches?.[0];
  const displayName =
    clinic?.tradeName?.trim() ||
    clinic?.legalName?.trim() ||
    organization?.name?.trim() ||
    'Clínica Médica';
  const legalName = clinic?.legalName?.trim() || displayName;
  const phone = clinic?.phone?.trim() || hq?.phone?.trim() || '';
  const whatsapp = clinic?.whatsapp?.trim() || hq?.whatsapp?.trim() || '';
  const email = clinic?.email?.trim() || hq?.email?.trim() || '';
  const cityLabel = hq?.city ? `${hq.city}${hq.state ? ` - ${hq.state}` : ''}` : 'Atendimento Especializado';
  const slug = normalizeWebsiteSubdomainSlug(organization?.slug || displayName) || 'minha-clinica';

  return {
    version: 1,
    theme: {
      paletteName: 'azul-clinico',
      accentColor: clinic?.primaryColor || '#0284c7',
      headerStyle: 'light',
      fontPairing: 'clinical-sans',
      heroAlignment: 'left',
    },
    header: {
      showClinicName: true,
      showLogo: true,
      ctaLabel: 'Agendar Consulta',
      showPatientPortalButton: true,
      customLogoUrl: clinic?.logoUrl || '',
      navLinks: DEFAULT_NAV_LINKS.map((l) => ({ ...l })),
    },
    hero: {
      eyebrow: cityLabel,
      headline: `${displayName} — Cuidado médico integrado com atendimento humanizado`,
      subheadline:
        clinic?.institutionalBio?.trim() ||
        'Agende sua consulta, conheça nossa equipe médica e acompanhe seu atendimento com praticidade e segurança.',
      primaryCtaLabel: 'Solicitar Agendamento Online',
      secondaryCtaLabel: 'Conhecer Nossa Abordagem',
      bannerImageUrl: '',
      overlayOpacity: 64,
      showLocationBadge: true,
    },
    about: {
      eyebrow: 'Sobre a Clínica',
      title: `Cuidado médico dedicado em ${displayName}`,
      description:
        clinic?.institutionalBio?.trim() ||
        'Atendimento clínico estruturado com foco em prevenção, diagnóstico preciso e acompanhamento contínuo para cada paciente.',
      ethicalTitle: 'Compromisso Ético e Responsabilidade Médica (CFM)',
      ethicalText:
        'Atendimento médico pautado pela ética profissional, diretrizes do Conselho Federal de Medicina (CFM) e proteção integral dos dados do paciente (LGPD).',
      highlights: [
        {
          id: 'hl_1',
          title: 'Avaliação Médica Especializada',
          description:
            'Consultas clínicas detalhadas com foco na investigação diagnóstica e plano terapêutico individualizado.',
          icon: 'stethoscope',
        },
        {
          id: 'hl_2',
          title: 'Prevenção & Diagnóstico Integrado',
          description:
            'Prontuário eletrônico integrado, solicitação de exames e acompanhamento contínuo da evolução clínica.',
          icon: 'activity',
        },
        {
          id: 'hl_3',
          title: 'Atendimento Humanizado & Ágil',
          description: `Comunicação direta e acolhedora com a equipe da ${displayName}${whatsapp ? ` via WhatsApp (${whatsapp})` : ''}.`,
          icon: 'shield',
        },
      ],
    },
    treatments: {
      eyebrow: 'Áreas de Atuação Médica',
      title: 'Consultas & Procedimentos',
      subtitle: `Atendimento individualizado${hq?.city ? ` em ${cityLabel}` : ''} com acompanhamento contínuo.`,
      mode: 'services_and_custom',
      items: [],
    },
    practiceAreas: {
      eyebrow: 'Especialidades',
      title: 'Nossas Áreas de Atuação',
      subtitle: `Protocolos clínicos estruturados pela equipe da ${displayName}.`,
      items: [],
    },
    team: {
      eyebrow: 'Corpo Clínico',
      title: 'Profissionais de Saúde',
      subtitle: `Especialistas dedicados ao atendimento em ${displayName}.`,
      displayMode: 'directory_and_custom',
      members: [],
    },
    contact: {
      eyebrow: 'Estrutura e Localização',
      title: hq?.city ? `Atendimento em ${cityLabel}` : 'Nossas Unidades',
      subtitle: 'Escolha a unidade mais próxima ou fale diretamente com nossa recepção.',
      phone,
      whatsapp,
      email,
      scheduleNote: '',
      addressNote: '',
      showBranchesMapLink: true,
      socialLinks: {},
    },
    footer: {
      legalName,
      documentNumber: clinic?.documentNumber?.trim() || '',
      technicalResponsible: '',
      cnaeNote: '',
      extraNote: '',
      copyrightText: '',
    },
    seo: {
      title: `${displayName} | Atendimento Médico`,
      metaDescription: `Conheça os profissionais, especialidades e agendamento online de ${displayName}.`,
      keywords: `${displayName}, clínica médica, consultas, agendamento online`,
      faviconUrl: '',
      ogImageUrl: '',
      canonicalDomain: `${slug}.nexclin.com.br`,
      robotsIndex: true,
    },
    sections: DEFAULT_WEBSITE_SECTIONS.map((s) => ({ ...s })),
  };
}

function mergeTemplateWithStarter(
  starter: WebsiteTemplateConfig,
  partial?: Partial<WebsiteTemplateConfig> | null
): WebsiteTemplateConfig {
  if (!partial || typeof partial !== 'object') {
    return starter;
  }

  const validSections =
    Array.isArray(partial.sections) && partial.sections.length > 0
      ? DEFAULT_WEBSITE_SECTIONS.map((defSec) => {
          const found = partial.sections?.find((s) => s.key === defSec.key);
          return found ? { ...defSec, ...found } : { ...defSec };
        }).sort((a, b) => a.order - b.order)
      : starter.sections;

  return {
    version: partial.version || starter.version,
    theme: { ...starter.theme, ...(partial.theme || {}) },
    header: {
      ...starter.header,
      ...(partial.header || {}),
      navLinks:
        Array.isArray(partial.header?.navLinks) && partial.header.navLinks.length > 0
          ? partial.header.navLinks
          : starter.header.navLinks,
    },
    hero: { ...starter.hero, ...(partial.hero || {}) },
    about: {
      ...starter.about,
      ...(partial.about || {}),
      highlights: Array.isArray(partial.about?.highlights)
        ? partial.about.highlights
        : starter.about.highlights,
    },
    treatments: {
      ...starter.treatments,
      ...(partial.treatments || {}),
      items: Array.isArray(partial.treatments?.items)
        ? partial.treatments.items
        : starter.treatments.items,
    },
    practiceAreas: {
      ...starter.practiceAreas,
      ...(partial.practiceAreas || {}),
      items: Array.isArray(partial.practiceAreas?.items)
        ? partial.practiceAreas.items
        : starter.practiceAreas.items,
    },
    team: {
      ...starter.team,
      ...(partial.team || {}),
      members: Array.isArray(partial.team?.members)
        ? partial.team.members
        : starter.team.members,
    },
    contact: {
      ...starter.contact,
      ...(partial.contact || {}),
      socialLinks: {
        ...(starter.contact.socialLinks || {}),
        ...(partial.contact?.socialLinks || {}),
      },
    },
    footer: { ...starter.footer, ...(partial.footer || {}) },
    seo: { ...starter.seo, ...(partial.seo || {}) },
    sections: validSections,
  };
}

export function resolveEffectiveTemplateConfig(params: {
  website: Partial<WebsiteConfig>;
  clinic?: Partial<Clinic> | null;
  organization?: Partial<Organization> | null;
  branches?: Branch[];
  mode: 'draft' | 'published';
}): WebsiteTemplateConfig {
  const { website, clinic, organization, branches, mode } = params;
  const starter = buildStarterWebsiteTemplate(clinic, organization, branches);

  const legacyOverlay: Partial<WebsiteTemplateConfig> = {
    theme: {
      paletteName: website.paletteName || starter.theme.paletteName,
      ...(website.themeConfig || {}),
    },
    hero: {
      ...starter.hero,
      ...(website.heroHeadline ? { headline: website.heroHeadline } : {}),
      ...(website.heroSubheadline ? { subheadline: website.heroSubheadline } : {}),
    },
    about: {
      ...starter.about,
      ...(website.tagline ? { title: website.tagline } : {}),
      ...(website.aboutText ? { description: website.aboutText } : {}),
      ...(website.medicalApproach ? { ethicalText: website.medicalApproach } : {}),
    },
    contact: {
      ...starter.contact,
      ...(website.contactPhone ? { phone: website.contactPhone } : {}),
      ...(website.contactWhatsapp ? { whatsapp: website.contactWhatsapp } : {}),
      ...(website.contactEmail ? { email: website.contactEmail } : {}),
    },
    seo: {
      ...starter.seo,
      ...(website.title ? { title: website.title } : {}),
      ...(website.seoConfig || {}),
    },
  };

  if (mode === 'published') {
    const pub = website.publishedConfig;
    if (pub && typeof pub === 'object' && Object.keys(pub).length > 0) {
      return mergeTemplateWithStarter(starter, pub);
    }
    return mergeTemplateWithStarter(starter, legacyOverlay);
  }

  const draft = website.draftConfig;
  if (draft && typeof draft === 'object' && Object.keys(draft).length > 0) {
    return mergeTemplateWithStarter(starter, draft);
  }

  const pubFallback = website.publishedConfig;
  if (pubFallback && typeof pubFallback === 'object' && Object.keys(pubFallback).length > 0) {
    return mergeTemplateWithStarter(starter, pubFallback);
  }

  return mergeTemplateWithStarter(starter, legacyOverlay);
}

export function applyTemplateToWebsiteConfig(
  current: WebsiteConfig,
  template: WebsiteTemplateConfig,
  target: 'draft' | 'publish'
): WebsiteConfig {
  const validPalette: ColorPalette = template.theme.paletteName || current.paletteName || 'azul-clinico';
  const baseFields: Partial<WebsiteConfig> = {
    title: template.seo.title || current.title,
    tagline: template.about.title || current.tagline,
    paletteName: validPalette,
    heroHeadline: template.hero.headline,
    heroSubheadline: template.hero.subheadline,
    aboutText: template.about.description,
    medicalApproach: template.about.ethicalText,
    contactPhone: template.contact.phone,
    contactWhatsapp: template.contact.whatsapp,
    contactEmail: template.contact.email,
    seoConfig: template.seo,
    themeConfig: template.theme,
    draftConfig: template,
    draftVersion: (current.draftVersion || 1) + 1,
    updatedAt: new Date().toISOString(),
  };

  if (target === 'publish') {
    return {
      ...current,
      ...baseFields,
      isPublished: true,
      publishedConfig: template,
      publishedAt: new Date().toISOString(),
      publishedVersion: (current.publishedVersion || 0) + 1,
    };
  }

  return {
    ...current,
    ...baseFields,
  };
}

export function getClinicWebsitePublicUrl(
  website: Pick<WebsiteConfig, 'subdomain' | 'slug' | 'customDomain' | 'primaryDomainMode'>,
  domains?: ClinicDomain[]
): string {
  const verifiedCustom = (domains || []).find(
    (d) =>
      !d.isSubdomain &&
      d.isVerified &&
      d.isActive &&
      d.domainType !== 'app' &&
      d.domainType !== 'clinic_app' &&
      d.domainType !== 'booking' &&
      d.domainType !== 'clinic_booking'
  );

  if (website.primaryDomainMode === 'custom_domain' && verifiedCustom?.domain) {
    return `https://${verifiedCustom.domain}`;
  }
  if (website.primaryDomainMode === 'custom_domain' && website.customDomain) {
    return `https://${website.customDomain.replace(/^https?:\/\//, '')}`;
  }

  const subSlug = normalizeWebsiteSubdomainSlug(website.subdomain || website.slug || '');
  if (subSlug && !isReservedNexclinSubdomain(subSlug)) {
    return `https://${subSlug}.nexclin.com.br`;
  }
  if (verifiedCustom?.domain) {
    return `https://${verifiedCustom.domain}`;
  }
  return 'https://app.nexclin.com.br';
}

export function deriveDomainLifecycleStatus(
  domain?: Partial<ClinicDomain> | null
): CustomDomainLifecycleStatus {
  if (!domain || !domain.domain) return 'NOT_CONFIGURED';
  if (domain.lifecycleStatus) return domain.lifecycleStatus;
  if (domain.isActive === false) return 'DISABLED';
  if (domain.isVerified && domain.sslStatus === 'active') return 'ACTIVE';
  if (domain.isVerified && (domain.sslStatus === 'pending' || domain.sslStatus === 'provisioning')) {
    return 'AWAITING_SSL';
  }
  if (domain.dnsStatus === 'error' || domain.sslStatus === 'error') return 'CONFIG_ERROR';
  if (domain.dnsStatus === 'verified') return 'DOMAIN_VALIDATED';
  if (domain.dnsStatus === 'dns_configured' || domain.dnsStatus === 'propagating') {
    return 'AWAITING_DNS';
  }
  return 'PENDING_VALIDATION';
}

export const CUSTOM_DOMAIN_LIFECYCLE_META: Record<
  CustomDomainLifecycleStatus,
  { label: string; badgeClass: string; description: string }
> = {
  NOT_CONFIGURED: {
    label: 'NÃO CONFIGURADO',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    description: 'Nenhum domínio personalizado cadastrado. O site utiliza o subdomínio automático NexClin.',
  },
  PENDING_VALIDATION: {
    label: 'PENDENTE DE VALIDAÇÃO',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    description: 'Domínio registrado. Gere e publique o registro TXT e o apontamento DNS no provedor.',
  },
  AWAITING_DNS: {
    label: 'AGUARDANDO DNS',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    description: 'Aguardando detecção do registro TXT e do apontamento CNAME/A no DNS público.',
  },
  DOMAIN_VALIDATED: {
    label: 'DOMÍNIO VALIDADO',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    description: 'Propriedade e DNS confirmados. Provisionando roteamento seguro.',
  },
  AWAITING_SSL: {
    label: 'AGUARDANDO SSL',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    description: 'DNS validado com sucesso. Certificado HTTPS/TLS em emissão automática.',
  },
  ACTIVE: {
    label: 'ATIVO',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    description: 'Domínio verificado, SSL ativo e pronto para responder pelo site institucional da clínica.',
  },
  CONFIG_ERROR: {
    label: 'ERRO DE CONFIGURAÇÃO',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    description: 'Divergência nos registros DNS ou TLS. Revise o diagnóstico abaixo e revalide.',
  },
  DISABLED: {
    label: 'DESATIVADO',
    badgeClass: 'bg-slate-200 text-slate-700 border-slate-300',
    description: 'Domínio pausado pelo administrador da clínica.',
  },
};

export type WebsiteMediaFolder = 'logo' | 'banners' | 'sections' | 'professionals' | 'seo';

export async function uploadWebsiteMediaToStorage(params: {
  file: File;
  organizationId: string;
  folder: WebsiteMediaFolder;
}): Promise<{
  success: boolean;
  url?: string;
  storagePath?: string;
  bucket?: string;
  error?: string;
}> {
  const validation = validateClinicLogoFile(params.file);
  if (!validation.valid || !validation.extension || !validation.contentType) {
    return { success: false, error: validation.error || 'Arquivo de imagem inválido.' };
  }

  if (!isValidUuid(params.organizationId)) {
    return {
      success: false,
      error: 'Organização inválida para armazenamento isolado da mídia do site.',
    };
  }

  const supabase = getSupabase();
  if (!supabase || !hasCloudBackend()) {
    return {
      success: false,
      error: 'Conexão com o Supabase Storage não configurada neste ambiente.',
    };
  }

  const timestamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  const websitePath = `websites/${params.organizationId}/${params.folder}/media_${timestamp}_${rand}.${validation.extension}`;

  let targetBucket = CLINIC_WEBSITES_BUCKET;
  let objectPath = websitePath;

  const { data: uploadRes, error: uploadErr } = await supabase.storage
    .from(CLINIC_WEBSITES_BUCKET)
    .upload(objectPath, params.file, {
      cacheControl: '3600',
      contentType: validation.contentType,
      upsert: false,
    });

  if (uploadErr) {
    // Fallback compatível apenas caso a migration do bucket clinic-websites ainda não tenha sido aplicada
    const msgLower = uploadErr.message.toLowerCase();
    if (msgLower.includes('bucket') || msgLower.includes('not found')) {
      targetBucket = CLINIC_BRANDING_BUCKET;
      objectPath = `${params.organizationId}/website_${params.folder}_${timestamp}_${rand}.${validation.extension}`;
      const fallbackRes = await supabase.storage
        .from(CLINIC_BRANDING_BUCKET)
        .upload(objectPath, params.file, {
          cacheControl: '3600',
          contentType: validation.contentType,
          upsert: false,
        });
      if (fallbackRes.error || !fallbackRes.data?.path) {
        return {
          success: false,
          error: fallbackRes.error?.message || 'Falha ao enviar mídia do site para o Storage.',
        };
      }
      objectPath = fallbackRes.data.path;
    } else {
      return { success: false, error: uploadErr.message };
    }
  } else if (uploadRes?.path) {
    objectPath = uploadRes.path;
  }

  const { data: pubData } = supabase.storage.from(targetBucket).getPublicUrl(objectPath);
  const rawUrl = pubData?.publicUrl || '';
  if (!rawUrl) {
    await supabase.storage.from(targetBucket).remove([objectPath]);
    return { success: false, error: 'Não foi possível obter a URL pública da imagem enviada.' };
  }

  return {
    success: true,
    url: appendCacheBuster(rawUrl, timestamp),
    storagePath: objectPath,
    bucket: targetBucket,
  };
}

export async function removeWebsiteMediaFromStorage(
  url: string | undefined,
  organizationId: string
): Promise<void> {
  if (!url || !isValidUuid(organizationId)) return;
  const supabase = getSupabase();
  if (!supabase) return;

  const trimmed = url.trim();
  const buckets = [CLINIC_WEBSITES_BUCKET, CLINIC_BRANDING_BUCKET];
  for (const bucket of buckets) {
    const markerPublic = `/storage/v1/object/public/${bucket}/`;
    const idx = trimmed.indexOf(markerPublic);
    if (idx < 0) continue;
    const rawPath = trimmed.slice(idx + markerPublic.length).split('?')[0].split('#')[0];
    const cleanPath = decodeURIComponent(rawPath).replace(/^\/+/, '');
    const orgLower = organizationId.toLowerCase();
    const scoped =
      cleanPath.toLowerCase().startsWith(`websites/${orgLower}/`) ||
      cleanPath.toLowerCase().startsWith(`${orgLower}/`);
    if (scoped) {
      await supabase.storage.from(bucket).remove([cleanPath]);
    }
    return;
  }
}

export interface HostnameResolutionResult {
  found: boolean;
  reason?: UnknownDomainReason;
  hostname: string;
  isSubdomain?: boolean;
  domain?: ClinicDomain;
  organization?: Organization;
  clinic?: Clinic;
  website?: WebsiteConfig;
  branches?: Branch[];
  professionals?: Professional[];
  services?: Service[];
}

function mapRawWebsiteRow(row: Record<string, unknown>): WebsiteConfig {
  const validPalettes: ColorPalette[] = [
    'azul-clinico',
    'verde-saude',
    'elegancia',
    'minimalista',
    'natural',
  ];
  const rawPal = String(row.palette_name || 'azul-clinico') as ColorPalette;
  return {
    id: String(row.id || ''),
    organizationId: String(row.organization_id || ''),
    clinicId: String(row.clinic_id || ''),
    slug: String(row.slug || ''),
    subdomain: row.subdomain ? String(row.subdomain) : undefined,
    customDomain: row.custom_domain ? String(row.custom_domain) : '',
    primaryDomainMode:
      row.primary_domain_mode === 'custom_domain' ? 'custom_domain' : 'subdomain',
    title: String(row.title || 'Clínica Médica'),
    tagline: String(row.tagline || ''),
    paletteName: validPalettes.includes(rawPal) ? rawPal : 'azul-clinico',
    heroHeadline: String(row.hero_headline || ''),
    heroSubheadline: String(row.hero_subheadline || ''),
    aboutText: String(row.about_text || ''),
    medicalApproach: String(row.medical_approach || ''),
    onlineBookingEnabled: row.online_booking_enabled !== false,
    contactPhone: String(row.contact_phone || ''),
    contactWhatsapp: String(row.contact_whatsapp || ''),
    contactEmail: String(row.contact_email || ''),
    isPublished: row.is_published !== false,
    draftConfig:
      row.draft_config && typeof row.draft_config === 'object'
        ? (row.draft_config as WebsiteTemplateConfig)
        : undefined,
    publishedConfig:
      row.published_config && typeof row.published_config === 'object'
        ? (row.published_config as WebsiteTemplateConfig)
        : undefined,
    seoConfig:
      row.seo_config && typeof row.seo_config === 'object'
        ? (row.seo_config as WebsiteSeoConfig)
        : undefined,
    themeConfig:
      row.theme_config && typeof row.theme_config === 'object'
        ? (row.theme_config as WebsiteTemplateConfig['theme'])
        : undefined,
    publishedAt: row.published_at ? String(row.published_at) : undefined,
    unpublishedAt: row.unpublished_at ? String(row.unpublished_at) : undefined,
    draftVersion: typeof row.draft_version === 'number' ? row.draft_version : undefined,
    publishedVersion:
      typeof row.published_version === 'number' ? row.published_version : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function mapDbClinicDomainRow(row: Record<string, unknown>): ClinicDomain {
  const domainTypeRaw = String(row.domain_type || 'website') as ClinicDomain['domainType'];
  return {
    id: String(row.id || ''),
    organizationId: String(row.organization_id || ''),
    clinicId: String(row.clinic_id || ''),
    clinicName: row.clinic_name ? String(row.clinic_name) : undefined,
    domain: String(row.domain || '').toLowerCase(),
    domainType: domainTypeRaw,
    isVerified: Boolean(row.is_verified),
    isActive: row.is_active !== false,
    verificationToken: String(row.verification_token || ''),
    dnsStatus: (row.dns_status as ClinicDomain['dnsStatus']) || 'pending',
    sslStatus: (row.ssl_status as ClinicDomain['sslStatus']) || 'pending',
    lifecycleStatus: row.lifecycle_status
      ? (String(row.lifecycle_status) as CustomDomainLifecycleStatus)
      : undefined,
    isPrimary: typeof row.is_primary === 'boolean' ? row.is_primary : undefined,
    isSubdomain: typeof row.is_subdomain === 'boolean' ? row.is_subdomain : undefined,
    txtRecordHost: row.txt_record_host ? String(row.txt_record_host) : undefined,
    dnsRecordsSnapshot:
      row.dns_records_snapshot && typeof row.dns_records_snapshot === 'object'
        ? (row.dns_records_snapshot as Record<string, unknown>)
        : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
    expectedCname: String(row.expected_cname || 'cname.vercel-dns.com'),
    verifiedAt: row.verified_at ? String(row.verified_at) : undefined,
    lastDnsCheckAt: row.last_dns_check_at ? String(row.last_dns_check_at) : undefined,
    sslCheckedAt: row.ssl_checked_at ? String(row.ssl_checked_at) : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export async function resolveClinicWebsiteByHostname(
  hostname: string
): Promise<HostnameResolutionResult> {
  const cleanHost = (hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .split(':')[0]
    .replace(/\.+$/, '');

  if (!cleanHost) {
    return { found: false, reason: 'DOMAIN_NOT_FOUND', hostname: cleanHost };
  }

  const supabase = getSupabase();
  if (!supabase) {
    return { found: false, reason: 'DOMAIN_NOT_FOUND', hostname: cleanHost };
  }

  try {
    const { data: rpcPayload, error: rpcErr } = await supabase.rpc(
      'medsync_resolve_public_website_by_hostname',
      { p_hostname: cleanHost }
    );

    if (!rpcErr && rpcPayload && typeof rpcPayload === 'object') {
      const payload = rpcPayload as Record<string, unknown>;
      if (payload.found !== true) {
        return {
          found: false,
          reason: (payload.reason as UnknownDomainReason) || 'DOMAIN_NOT_FOUND',
          hostname: cleanHost,
        };
      }

      const orgRaw = (payload.organization || {}) as Record<string, unknown>;
      const clinicRaw = (payload.clinic || {}) as Record<string, unknown>;
      const siteRaw = (payload.website || {}) as Record<string, unknown>;
      const domRaw = payload.domain as Record<string, unknown> | null;

      const resolvedOrg: Organization = {
        id: String(orgRaw.id || clinicRaw.organization_id || ''),
        name: String(orgRaw.name || clinicRaw.trade_name || 'Clínica Médica'),
        slug: String(orgRaw.slug || ''),
        planId: '',
        status: (orgRaw.status as Organization['status']) || 'active',
        trialEndsAt: orgRaw.trial_ends_at ? String(orgRaw.trial_ends_at) : '',
        subscriptionRenewsAt: orgRaw.subscription_renews_at
          ? String(orgRaw.subscription_renews_at)
          : '',
        createdAt: orgRaw.created_at ? String(orgRaw.created_at) : '',
      };

      const resolvedClinic: Clinic = {
        id: String(clinicRaw.id || ''),
        organizationId: String(clinicRaw.organization_id || resolvedOrg.id),
        legalName: String(clinicRaw.legal_name || clinicRaw.trade_name || resolvedOrg.name),
        tradeName: String(clinicRaw.trade_name || clinicRaw.legal_name || resolvedOrg.name),
        documentNumber: String(clinicRaw.document_number || ''),
        municipalRegistration: clinicRaw.municipal_registration
          ? String(clinicRaw.municipal_registration)
          : undefined,
        email: String(clinicRaw.email || ''),
        phone: String(clinicRaw.phone || ''),
        whatsapp: String(clinicRaw.whatsapp || clinicRaw.phone || ''),
        logoUrl: clinicRaw.logo_url ? String(clinicRaw.logo_url) : '',
        primaryColor: clinicRaw.primary_color ? String(clinicRaw.primary_color) : '#0284c7',
        institutionalBio: clinicRaw.institutional_bio ? String(clinicRaw.institutional_bio) : '',
        n8nWebhookDisponibilidade: clinicRaw.n8n_webhook_disponibilidade
          ? String(clinicRaw.n8n_webhook_disponibilidade)
          : '',
        n8nWebhookAgendamento: clinicRaw.n8n_webhook_agendamento
          ? String(clinicRaw.n8n_webhook_agendamento)
          : '',
        autoSelectProfessional: Boolean(clinicRaw.auto_select_professional),
        createdAt: clinicRaw.created_at ? String(clinicRaw.created_at) : '',
      };

      const resolvedBranches: Branch[] = Array.isArray(payload.branches)
        ? (payload.branches as Array<Record<string, unknown>>).map((b) => ({
            id: String(b.id),
            organizationId: String(b.organization_id || resolvedOrg.id),
            clinicId: String(b.clinic_id || resolvedClinic.id),
            name: String(b.name || 'Unidade'),
            code: String(b.code || 'FILIAL'),
            isHeadquarters: Boolean(b.is_headquarters),
            documentNumber: String(b.document_number || ''),
            phone: String(b.phone || ''),
            whatsapp: String(b.whatsapp || b.phone || ''),
            email: String(b.email || ''),
            postalCode: String(b.postal_code || ''),
            street: String(b.street || ''),
            number: String(b.number || ''),
            complement: b.complement ? String(b.complement) : undefined,
            neighborhood: String(b.neighborhood || ''),
            city: String(b.city || ''),
            state: String(b.state || ''),
            openingHours:
              b.opening_hours && typeof b.opening_hours === 'object'
                ? (b.opening_hours as Branch['openingHours'])
                : { weekday: '08:00 - 18:00' },
            patientSharingMode: b.patient_sharing_mode === 'model_a' ? 'model_a' : 'model_b',
            isActive: b.is_active !== false,
          }))
        : [];

      const resolvedProfessionals: Professional[] = Array.isArray(payload.professionals)
        ? (payload.professionals as Array<Record<string, unknown>>).map((p) => ({
            id: String(p.id),
            organizationId: String(p.organization_id || resolvedOrg.id),
            fullName: String(p.full_name || ''),
            councilNumber: String(p.council_number || ''),
            specialtyId: String(p.specialty_id || ''),
            specialtyName: p.specialty_name ? String(p.specialty_name) : undefined,
            branchIds: [],
            phone: '',
            email: '',
            bio: String(p.bio || ''),
            color: String(p.color || '#0284c7'),
            avatarUrl: p.avatar_url ? String(p.avatar_url) : undefined,
            isActive: p.is_active !== false,
          }))
        : [];

      const resolvedServices: Service[] = Array.isArray(payload.services)
        ? (payload.services as Array<Record<string, unknown>>).map((s) => ({
            id: String(s.id),
            organizationId: String(s.organization_id || resolvedOrg.id),
            name: String(s.name || ''),
            durationMinutes: Number(s.duration_minutes || 40),
            price: Number(s.price || 0),
            description: s.description ? String(s.description) : undefined,
            specialtyId: s.specialty_id ? String(s.specialty_id) : undefined,
            isActive: s.is_active !== false,
          }))
        : [];

      const resolvedDomain: ClinicDomain | undefined = domRaw
        ? mapDbClinicDomainRow({ ...domRaw, clinic_name: resolvedClinic.tradeName })
        : {
            id: `sub_${resolvedOrg.id}`,
            organizationId: resolvedOrg.id,
            clinicId: resolvedClinic.id,
            clinicName: resolvedClinic.tradeName,
            domain: cleanHost,
            domainType: payload.is_subdomain ? 'subdomain' : 'custom_website',
            isVerified: true,
            isActive: true,
            verificationToken: '',
            dnsStatus: 'verified',
            sslStatus: 'active',
            lifecycleStatus: 'ACTIVE',
            isSubdomain: Boolean(payload.is_subdomain),
            expectedCname: 'cname.vercel-dns.com',
            createdAt: '',
          };

      return {
        found: true,
        hostname: cleanHost,
        isSubdomain: Boolean(payload.is_subdomain),
        domain: resolvedDomain,
        organization: resolvedOrg,
        clinic: resolvedClinic,
        website: mapRawWebsiteRow(siteRaw),
        branches: resolvedBranches,
        professionals: resolvedProfessionals,
        services: resolvedServices,
      };
    }

    // Fallback seguro caso a nova RPC ainda não tenha sido aplicada no banco remoto
    const sub = extractNexclinSubdomainFromHost(cleanHost);
    if (sub && isReservedNexclinSubdomain(sub)) {
      return { found: false, reason: 'RESERVED_HOST', hostname: cleanHost };
    }

    const { data: legacyRpc } = await supabase.rpc('medsync_get_public_clinic_identity', {
      p_domain: cleanHost,
      p_slug: sub || null,
      p_organization_id: null,
    });
    const legacy = legacyRpc as Record<string, unknown> | null;
    if (legacy && legacy.found === true && legacy.website && legacy.clinic) {
      return {
        found: true,
        hostname: cleanHost,
        isSubdomain: Boolean(sub),
        website: mapRawWebsiteRow(legacy.website as Record<string, unknown>),
      };
    }

    return { found: false, reason: 'DOMAIN_NOT_FOUND', hostname: cleanHost };
  } catch {
    return { found: false, reason: 'DOMAIN_NOT_FOUND', hostname: cleanHost };
  }
}

export async function invokeClinicDomainManager<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown>
): Promise<{ success: boolean; data?: T; error?: string }> {
  const supabase = getSupabase();
  if (!supabase || !hasCloudBackend()) {
    return {
      success: false,
      error: 'Backend Supabase não configurado para operações reais de domínio e DNS.',
    };
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) {
      return {
        success: false,
        error: 'Faça login novamente para gerenciar domínios da clínica.',
      };
    }

    const { data, error } = await supabase.functions.invoke('clinic-website-domains', {
      body: { action, ...payload },
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (error) {
      let msg = error.message || 'Erro ao comunicar com o serviço de domínios.';
      try {
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === 'function') {
          const errJson = (await ctx.json()) as { error?: string };
          if (errJson?.error) msg = errJson.error;
        }
      } catch {
        // mantém mensagem original
      }
      return { success: false, error: msg };
    }

    const parsed = (data || {}) as { error?: string } & T;
    if (parsed.error) {
      return { success: false, error: parsed.error };
    }

    return { success: true, data: parsed };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Falha ao executar ação de domínio.',
    };
  }
}
