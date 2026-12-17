import React, { useState, useEffect, useMemo } from 'react';
import {
  MapPin,
  Phone,
  Mail,
  Clock,
  Calendar,
  Stethoscope,
  Activity,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  X,
  User,
  Menu,
  ExternalLink,
  Instagram,
  Facebook,
  Linkedin,
  Youtube,
  Globe,
  CheckCircle2,
} from 'lucide-react';
import { StorageService } from '../../services/storage';
import { getSupabase } from '../../services/supabaseClient';
import {
  WebsiteConfig,
  ColorPalette,
  Clinic,
  Branch,
  Professional,
  Service,
  WebsiteSectionKey,
  WebsiteHighlightItem,
} from '../../types';
import { PatientPortal } from '../patient-portal/PatientPortal';
import { NewtonMurebPublicWebsite } from './NewtonMurebPublicWebsite';
import { ClinicBrandLogo, CLINIC_OFFICIAL_DATA, isNewtonMurebTenant } from '../../components/ClinicBrandLogo';
import { DomainResolver } from '../../services/domainResolver';
import { useTenant } from '../../contexts/TenantContext';
import { UnknownClinicDomainPage } from '../../components/UnknownClinicDomainPage';
import {
  applyTemplateToWebsiteConfig,
  getClinicWebsitePublicUrl,
  resolveEffectiveTemplateConfig,
  resolveExclusiveWebsiteVariant,
} from '../../services/websiteTemplateService';

interface ClinicWebsitePreviewProps {
  onBackToPanel?: () => void;
  isProduction?: boolean;
  previewMode?: 'draft' | 'published';
  overrideWebsite?: WebsiteConfig;
}

const SECTION_DOM_IDS: Record<WebsiteSectionKey, string> = {
  hero: 'topo',
  about: 'filosofia',
  highlights: 'diferenciais',
  treatments: 'tratamentos',
  practiceAreas: 'areas-atuacao',
  team: 'corpo-clinico',
  contact: 'unidades',
  footer: 'rodape',
};

function sanitizeExternalUrl(raw?: string): string | null {
  const val = (raw || '').trim();
  if (!val) return null;
  if (/^https?:\/\//i.test(val)) return val;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(val)) return `https://${val}`;
  return null;
}

export const ClinicWebsitePreview: React.FC<ClinicWebsitePreviewProps> = ({
  onBackToPanel,
  isProduction = false,
  previewMode,
  overrideWebsite,
}) => {
  const {
    tenantContext,
    organization,
    branches: tenantBranches,
    publicHostnameResolution,
  } = useTenant();

  const [config, setConfig] = useState<WebsiteConfig>(
    () => overrideWebsite || publicHostnameResolution?.website || StorageService.getWebsite()
  );
  const [liveClinic, setLiveClinic] = useState<Clinic>(
    () => publicHostnameResolution?.clinic || StorageService.getClinic()
  );
  const [branches, setBranches] = useState<Branch[]>(() =>
    publicHostnameResolution?.branches && publicHostnameResolution.branches.length > 0
      ? publicHostnameResolution.branches
      : tenantBranches.length > 0
        ? tenantBranches
        : StorageService.getBranches()
  );
  const [professionals, setProfessionals] = useState<Professional[]>(() =>
    publicHostnameResolution?.professionals && publicHostnameResolution.professionals.length > 0
      ? publicHostnameResolution.professionals
      : StorageService.getProfessionals()
  );
  const [services, setServices] = useState<Service[]>(() =>
    publicHostnameResolution?.services && publicHostnameResolution.services.length > 0
      ? publicHostnameResolution.services
      : StorageService.getServices()
  );
  const [isPatientPortalOpen, setIsPatientPortalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const effectiveRenderMode: 'draft' | 'published' =
    previewMode || (isProduction ? 'published' : 'draft');

  useEffect(() => {
    if (overrideWebsite) {
      setConfig(overrideWebsite);
    }
  }, [overrideWebsite]);

  useEffect(() => {
    if (tenantBranches.length > 0 && !publicHostnameResolution?.branches?.length) {
      setBranches(tenantBranches);
    }
  }, [tenantBranches, publicHostnameResolution?.branches]);

  useEffect(() => {
    if (!isProduction || !publicHostnameResolution?.found) return;
    if (publicHostnameResolution.website) setConfig(publicHostnameResolution.website);
    if (publicHostnameResolution.clinic) setLiveClinic(publicHostnameResolution.clinic);
    if (publicHostnameResolution.branches) setBranches(publicHostnameResolution.branches);
    if (publicHostnameResolution.professionals) {
      setProfessionals(publicHostnameResolution.professionals);
    }
    if (publicHostnameResolution.services) setServices(publicHostnameResolution.services);
  }, [isProduction, publicHostnameResolution]);

  useEffect(() => {
    let mounted = true;

    const syncLocalSnapshots = (customWebsite?: WebsiteConfig, fetchedClinic?: Clinic) => {
      if (!mounted) return;
      if (overrideWebsite && !customWebsite) {
        setConfig(overrideWebsite);
      } else if (customWebsite && customWebsite.paletteName) {
        setConfig(customWebsite);
      } else {
        setConfig(StorageService.getWebsite());
      }
      setLiveClinic(fetchedClinic || StorageService.getClinic());
      setBranches(StorageService.getBranches());
      setProfessionals(StorageService.getProfessionals());
      setServices(StorageService.getServices());
    };

    const loadWebsiteConfig = async () => {
      const currentHostname =
        DomainResolver.getEffectiveHostname() ||
        (typeof window !== 'undefined' ? window.location.hostname : '');
      const targetDomain =
        tenantContext.domain?.domain ||
        (currentHostname && !currentHostname.includes('localhost') ? currentHostname : '') ||
        config.customDomain;

      const { website, clinic: fetchedClinic } = await StorageService.fetchWebsiteFromCloud({
        customDomain: targetDomain,
        slug: tenantContext.subdomainSlug || organization.slug || config.slug,
        organizationId: tenantContext.organizationId || organization.id,
        preferPublicHostname: isProduction,
      });

      syncLocalSnapshots(overrideWebsite || website, fetchedClinic || undefined);
    };

    if (!isProduction || !publicHostnameResolution?.found) {
      void loadWebsiteConfig();
    }

    const handleWebsiteUpdated = (event?: Event) => {
      if (isProduction) return;
      const customEvt = event as CustomEvent<WebsiteConfig> | undefined;
      syncLocalSnapshots(customEvt?.detail);
    };

    const handleCrossTabStorage = (e: StorageEvent) => {
      if (
        e.key === 'medsync_website' ||
        e.key === 'medsync_clinic' ||
        e.key === 'medsync_branches' ||
        e.key === 'medsync_professionals' ||
        e.key === 'medsync_services' ||
        e.key === null
      ) {
        syncLocalSnapshots();
      }
    };

    window.addEventListener('medsync-website-updated', handleWebsiteUpdated);
    window.addEventListener('medsync-clinic-updated', handleWebsiteUpdated);
    window.addEventListener('medsync_storage_update', handleWebsiteUpdated);
    window.addEventListener('storage', handleCrossTabStorage);

    const supabase = getSupabase();
    const targetOrgId = tenantContext.organizationId || organization.id || config.organizationId;
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase) {
      channel = supabase
        .channel(`public-website-live-sync-${targetOrgId || 'global'}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'websites',
            ...(targetOrgId ? { filter: `organization_id=eq.${targetOrgId}` } : {}),
          },
          () => {
            void loadWebsiteConfig();
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'clinics',
            ...(targetOrgId ? { filter: `organization_id=eq.${targetOrgId}` } : {}),
          },
          () => {
            void loadWebsiteConfig();
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'branches',
            ...(targetOrgId ? { filter: `organization_id=eq.${targetOrgId}` } : {}),
          },
          () => {
            void loadWebsiteConfig();
          }
        )
        .subscribe();
    }

    return () => {
      mounted = false;
      window.removeEventListener('medsync-website-updated', handleWebsiteUpdated);
      window.removeEventListener('medsync-clinic-updated', handleWebsiteUpdated);
      window.removeEventListener('medsync_storage_update', handleWebsiteUpdated);
      window.removeEventListener('storage', handleCrossTabStorage);
      if (supabase && channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [
    isProduction,
    overrideWebsite,
    publicHostnameResolution?.found,
    tenantContext.domain?.domain,
    tenantContext.organizationId,
    tenantContext.subdomainSlug,
    organization.slug,
    organization.id,
  ]);

  const clinic = liveClinic;
  const resolvedOrganization = publicHostnameResolution?.organization || organization;
  const isMureb = isNewtonMurebTenant(resolvedOrganization, clinic);
  const exclusiveVariant = resolveExclusiveWebsiteVariant({
    organization: resolvedOrganization,
    clinic,
    hostname: tenantContext.hostname || DomainResolver.getEffectiveHostname(),
  });

  const effectiveTemplate = useMemo(
    () =>
      resolveEffectiveTemplateConfig({
        website: config,
        clinic,
        organization: resolvedOrganization,
        branches,
        mode: effectiveRenderMode,
      }),
    [config, clinic, resolvedOrganization, branches, effectiveRenderMode]
  );

  // SEO Dinâmico por clínica + Schema.org MedicalClinic quando publicado em produção
  useEffect(() => {
    if (!isProduction || typeof document === 'undefined') return;
    if (config.isPublished === false) return;

    const seo = effectiveTemplate.seo;
    const hq = branches.find((b) => b.isHeadquarters) || branches[0];
    const clinicName =
      clinic.tradeName || clinic.legalName || resolvedOrganization.name || config.title || 'Clínica Médica';
    const pageTitle = seo.title?.trim() || `${clinicName} | Atendimento Médico`;
    const metaDesc =
      seo.metaDescription?.trim() ||
      effectiveTemplate.hero.subheadline ||
      effectiveTemplate.about.description ||
      `Atendimento médico especializado em ${clinicName}.`;
    const canonicalHost = (seo.canonicalDomain || '').trim()
      ? sanitizeExternalUrl(seo.canonicalDomain) || getClinicWebsitePublicUrl(config)
      : getClinicWebsitePublicUrl(config);

    document.title = pageTitle;

    const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
      if (!content) return;
      let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    upsertMeta('name', 'description', metaDesc);
    if (seo.keywords?.trim()) {
      upsertMeta('name', 'keywords', seo.keywords.trim());
    }
    upsertMeta('property', 'og:title', pageTitle);
    upsertMeta('property', 'og:description', metaDesc);
    upsertMeta('property', 'og:type', 'website');
    if (canonicalHost) {
      upsertMeta('property', 'og:url', canonicalHost);
    }
    if (seo.ogImageUrl?.trim()) {
      upsertMeta('property', 'og:image', seo.ogImageUrl.trim());
    } else if (effectiveTemplate.hero.bannerImageUrl?.trim()) {
      upsertMeta('property', 'og:image', effectiveTemplate.hero.bannerImageUrl.trim());
    }

    const robotsValue =
      effectiveRenderMode === 'draft' || seo.robotsIndex === false
        ? 'noindex, nofollow'
        : 'index, follow';
    upsertMeta('name', 'robots', robotsValue);

    if (canonicalHost) {
      let canonicalLink = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.rel = 'canonical';
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.href = canonicalHost;
    }

    if (seo.faviconUrl?.trim()) {
      let iconLink = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
      if (!iconLink) {
        iconLink = document.createElement('link');
        iconLink.rel = 'icon';
        document.head.appendChild(iconLink);
      }
      iconLink.href = seo.faviconUrl.trim();
    }

    const jsonLdId = 'nexclin-clinic-schema-jsonld';
    let scriptEl = document.getElementById(jsonLdId) as HTMLScriptElement | null;
    if (!scriptEl) {
      scriptEl = document.createElement('script');
      scriptEl.id = jsonLdId;
      scriptEl.type = 'application/ld+json';
      document.head.appendChild(scriptEl);
    }

    const medicalClinicSchema = {
      '@context': 'https://schema.org',
      '@type': 'MedicalClinic',
      name: clinicName,
      url: canonicalHost || undefined,
      description: metaDesc,
      telephone: effectiveTemplate.contact.phone || effectiveTemplate.contact.whatsapp || undefined,
      email: effectiveTemplate.contact.email || undefined,
      image: seo.ogImageUrl || effectiveTemplate.hero.bannerImageUrl || clinic.logoUrl || undefined,
      address: hq
        ? {
            '@type': 'PostalAddress',
            streetAddress: [hq.street, hq.number, hq.complement].filter(Boolean).join(', '),
            addressLocality: hq.city || undefined,
            addressRegion: hq.state || undefined,
            postalCode: hq.postalCode || undefined,
            addressCountry: 'BR',
          }
        : undefined,
    };
    scriptEl.textContent = JSON.stringify(medicalClinicSchema);

    return () => {
      const existing = document.getElementById(jsonLdId);
      if (existing) existing.remove();
    };
  }, [isProduction, config, effectiveTemplate, branches, clinic, resolvedOrganization.name, effectiveRenderMode]);

  // Falha segura: nunca exibir rascunho em URL pública caso site não esteja publicado
  if (isProduction && config.isPublished === false) {
    return (
      <UnknownClinicDomainPage
        hostname={tenantContext.hostname || DomainResolver.getEffectiveHostname()}
        reason="SITE_UNPUBLISHED"
      />
    );
  }

  const hqBranch = branches.find((b) => b.isHeadquarters) || branches[0];
  const primaryProf = professionals[0];
  const clinicDisplayName =
    clinic.tradeName || clinic.legalName || resolvedOrganization.name || 'Clínica Médica';
  const cityStateLabel =
    hqBranch?.city && hqBranch?.state
      ? `${hqBranch.city} - ${hqBranch.state}`
      : isMureb
        ? `${CLINIC_OFFICIAL_DATA.city} - ${CLINIC_OFFICIAL_DATA.state}`
        : 'Atendimento Presencial & Telemedicina';
  const specialtyLabel =
    clinic.institutionalBio?.trim() ||
    primaryProf?.specialtyName ||
    (isMureb ? CLINIC_OFFICIAL_DATA.specialty : 'Atendimento Médico Especializado');

  const displayPhone =
    effectiveTemplate.contact.phone ||
    config.contactPhone ||
    clinic.phone ||
    hqBranch?.phone ||
    (isMureb ? CLINIC_OFFICIAL_DATA.phone : '');
  const displayWhatsapp =
    effectiveTemplate.contact.whatsapp ||
    config.contactWhatsapp ||
    clinic.whatsapp ||
    hqBranch?.whatsapp ||
    (isMureb ? CLINIC_OFFICIAL_DATA.whatsapp : '');
  const displayEmail =
    effectiveTemplate.contact.email ||
    config.contactEmail ||
    clinic.email ||
    hqBranch?.email ||
    (isMureb ? CLINIC_OFFICIAL_DATA.email : '');

  const handleOpenBookingPortal = () => {
    const clinicDomains = StorageService.getDomainsByClinic(clinic.id);
    const verifiedBookingDomain = clinicDomains.find(
      (d) =>
        d.isVerified &&
        d.isActive &&
        (d.domainType === 'clinic_booking' || d.domainType === 'booking')
    )?.domain;

    if (verifiedBookingDomain && DomainResolver.isRealProductionDomain()) {
      window.location.href = `https://${verifiedBookingDomain}`;
      return;
    }

    // Abre diretamente o fluxo de agendamento do paciente isolado para esta clínica (zero fallback cross-tenant)
    setIsPatientPortalOpen(true);
  };

  const activePalette = effectiveTemplate.theme.paletteName || config.paletteName || 'azul-clinico';

  const getThemeStyles = (palette: ColorPalette) => {
    switch (palette) {
      case 'verde-saude':
        return {
          primary: 'bg-emerald-700 hover:bg-emerald-800 text-white',
          primaryText: 'text-emerald-800',
          primaryBorder: 'border-emerald-600',
          accentBg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          heroGradient: 'from-emerald-950 via-slate-900 to-emerald-900',
          lightBg: 'bg-[#f0fdf4]',
          cardBorder: 'border-emerald-100',
          headerBg:
            effectiveTemplate.theme.headerStyle === 'dark'
              ? 'bg-emerald-950 text-white'
              : 'bg-white text-emerald-950',
          badge: 'bg-emerald-100 text-emerald-800',
        };
      case 'elegancia':
        return {
          primary: 'bg-amber-700 hover:bg-amber-800 text-white',
          primaryText: 'text-amber-800',
          primaryBorder: 'border-amber-600',
          accentBg: 'bg-amber-50 text-amber-900 border-amber-200',
          heroGradient: 'from-stone-950 via-neutral-900 to-stone-900',
          lightBg: 'bg-[#fffbeb]',
          cardBorder: 'border-amber-200/60',
          headerBg:
            effectiveTemplate.theme.headerStyle === 'light'
              ? 'bg-white text-stone-900'
              : 'bg-stone-900 text-white',
          badge: 'bg-amber-100 text-amber-900',
        };
      case 'minimalista':
        return {
          primary: 'bg-slate-900 hover:bg-slate-800 text-white',
          primaryText: 'text-slate-900',
          primaryBorder: 'border-slate-800',
          accentBg: 'bg-slate-100 text-slate-800 border-slate-300',
          heroGradient: 'from-slate-900 via-slate-800 to-slate-900',
          lightBg: 'bg-slate-50',
          cardBorder: 'border-slate-200',
          headerBg:
            effectiveTemplate.theme.headerStyle === 'dark'
              ? 'bg-slate-900 text-white'
              : 'bg-white text-slate-900',
          badge: 'bg-slate-200 text-slate-800',
        };
      case 'natural':
        return {
          primary: 'bg-lime-800 hover:bg-lime-900 text-white',
          primaryText: 'text-lime-900',
          primaryBorder: 'border-lime-700',
          accentBg: 'bg-lime-50 text-lime-900 border-lime-200',
          heroGradient: 'from-lime-950 via-stone-900 to-stone-950',
          lightBg: 'bg-[#fcfbf7]',
          cardBorder: 'border-lime-200',
          headerBg:
            effectiveTemplate.theme.headerStyle === 'dark'
              ? 'bg-stone-900 text-white'
              : 'bg-[#faf9f5] text-stone-900',
          badge: 'bg-lime-100 text-lime-900',
        };
      case 'azul-clinico':
      default:
        return {
          primary: 'bg-sky-600 hover:bg-sky-700 text-white',
          primaryText: 'text-sky-700',
          primaryBorder: 'border-sky-500',
          accentBg: 'bg-sky-50 text-sky-800 border-sky-200',
          heroGradient: 'from-slate-950 via-slate-900 to-sky-950',
          lightBg: 'bg-slate-50',
          cardBorder: 'border-slate-200',
          headerBg:
            effectiveTemplate.theme.headerStyle === 'dark'
              ? 'bg-slate-900 text-white'
              : 'bg-white text-slate-900',
          badge: 'bg-sky-100 text-sky-800',
        };
    }
  };

  const theme = getThemeStyles(activePalette);
  const isDarkHeader =
    theme.headerBg.includes('bg-stone-900') ||
    theme.headerBg.includes('bg-slate-900') ||
    theme.headerBg.includes('bg-emerald-950');
  const headingFontClass =
    effectiveTemplate.theme.fontPairing === 'editorial-serif' ? 'font-serif' : 'font-sans';

  const enabledSections = [...effectiveTemplate.sections]
    .filter((s) => s.enabled)
    .sort((a, b) => a.order - b.order);
  const enabledSectionSet = new Set(enabledSections.map((s) => s.key));

  const renderHighlightIcon = (icon: WebsiteHighlightItem['icon']) => {
    switch (icon) {
      case 'activity':
        return <Activity className="w-5 h-5" />;
      case 'shield':
        return <ShieldCheck className="w-5 h-5" />;
      case 'sparkles':
        return <Sparkles className="w-5 h-5" />;
      case 'stethoscope':
      default:
        return <Stethoscope className="w-5 h-5" />;
    }
  };

  // Unificação de tratamentos (Serviços ativos da clínica + itens personalizados do editor)
  const combinedTreatments = useMemo(() => {
    const customEnabled = (effectiveTemplate.treatments.items || []).filter((item) => item.enabled);
    if (effectiveTemplate.treatments.mode === 'custom_only') {
      return customEnabled.map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        badge: item.durationLabel || '',
        tag: item.tag || '',
        imageUrl: item.imageUrl || '',
      }));
    }

    const fromServices = services
      .filter((s) => s.isActive)
      .map((s) => ({
        id: `srv_${s.id}`,
        title: s.name,
        description: s.description || 'Avaliação e acompanhamento médico individualizado.',
        badge: `${s.durationMinutes} min`,
        tag: '',
        imageUrl: '',
      }));

    const fromCustom = customEnabled.map((item) => ({
      id: `custom_${item.id}`,
      title: item.title,
      description: item.description,
      badge: item.durationLabel || '',
      tag: item.tag || '',
      imageUrl: item.imageUrl || '',
    }));

    return [...fromCustom, ...fromServices];
  }, [effectiveTemplate.treatments, services]);

  // Unificação do corpo clínico (Equipe cadastrada na clínica + customizações/fotos do editor)
  const combinedTeamMembers = useMemo(() => {
    const customMembers = [...(effectiveTemplate.team.members || [])]
      .filter((m) => m.enabled)
      .sort((a, b) => a.order - b.order);

    if (effectiveTemplate.team.displayMode === 'custom_only') {
      return customMembers;
    }

    const overrideByProfId = new Map(
      customMembers
        .filter((m) => m.linkedProfessionalId)
        .map((m) => [m.linkedProfessionalId as string, m])
    );

    const fromDirectory = professionals
      .filter((p) => p.isActive !== false)
      .map((p, index) => {
        const override = overrideByProfId.get(p.id);
        return {
          id: override?.id || p.id,
          linkedProfessionalId: p.id,
          fullName: override?.fullName || p.fullName,
          roleTitle: override?.roleTitle || '',
          councilNumber: override?.councilNumber || p.councilNumber,
          specialty: override?.specialty || p.specialtyName || specialtyLabel,
          bio:
            override?.bio ||
            p.bio ||
            (isMureb
              ? CLINIC_OFFICIAL_DATA.bio
              : `Atendimento médico com foco em excelência clínica em ${clinicDisplayName}.`),
          photoUrl: override?.photoUrl || p.avatarUrl || '',
          enabled: override ? override.enabled : true,
          order: override?.order ?? index + 1,
        };
      });

    const unlinkedCustom = customMembers.filter((m) => !m.linkedProfessionalId);
    return [...fromDirectory, ...unlinkedCustom].sort((a, b) => a.order - b.order);
  }, [effectiveTemplate.team, professionals, specialtyLabel, isMureb, clinicDisplayName]);

  const navLinks = (effectiveTemplate.header.navLinks || []).filter(
    (link) => link.enabled && enabledSectionSet.has(link.targetSection)
  );

  const customLogoClinic = useMemo<Clinic>(
    () => ({
      ...clinic,
      logoUrl: effectiveTemplate.header.customLogoUrl?.trim() || clinic.logoUrl,
    }),
    [clinic, effectiveTemplate.header.customLogoUrl]
  );

  const renderSection = (key: WebsiteSectionKey) => {
    switch (key) {
      case 'hero': {
        const heroBanner = effectiveTemplate.hero.bannerImageUrl?.trim();
        const overlayOpacity = Math.min(92, Math.max(25, effectiveTemplate.hero.overlayOpacity ?? 68));
        const isCentered = effectiveTemplate.theme.heroAlignment === 'center';

        return (
          <section
            key="hero"
            id={SECTION_DOM_IDS.hero}
            className={`relative text-white py-24 sm:py-32 px-6 bg-gradient-to-b ${theme.heroGradient} overflow-hidden`}
          >
            {heroBanner && (
              <>
                <img
                  src={heroBanner}
                  alt={effectiveTemplate.hero.headline || clinicDisplayName}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0 bg-slate-950"
                  style={{ opacity: overlayOpacity / 100 }}
                />
              </>
            )}

            <div
              className={`max-w-5xl mx-auto space-y-6 relative z-10 ${
                isCentered ? 'text-center flex flex-col items-center' : 'text-center sm:text-left'
              }`}
            >
              {effectiveTemplate.hero.showLocationBadge !== false && (
                <div
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-white/10 backdrop-blur-xs border ${
                    isMureb
                      ? 'text-[#E5C158] border-[#D4AF37]/30'
                      : 'text-sky-200 border-white/20'
                  }`}
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isMureb ? 'text-[#E5C158]' : 'text-sky-300'}`} />
                  <span>
                    {effectiveTemplate.hero.eyebrow || cityStateLabel}
                    {displayWhatsapp ? ` · WhatsApp: ${displayWhatsapp}` : ''}
                  </span>
                </div>
              )}

              <h1
                className={`text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight max-w-3xl ${headingFontClass}`}
              >
                {effectiveTemplate.hero.headline || clinicDisplayName}
              </h1>

              <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
                {effectiveTemplate.hero.subheadline ||
                  clinic.institutionalBio ||
                  'Atendimento médico humanizado e personalizado para sua saúde.'}
              </p>

              <div
                className={`pt-4 flex flex-col sm:flex-row items-center gap-3 ${
                  isCentered ? 'justify-center' : ''
                }`}
              >
                {config.onlineBookingEnabled && (
                  <button
                    type="button"
                    onClick={handleOpenBookingPortal}
                    className={`w-full sm:w-auto px-6 py-3.5 text-xs font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 ${theme.primary}`}
                  >
                    <Calendar className="w-4 h-4" />
                    <span>
                      {effectiveTemplate.hero.primaryCtaLabel || 'Solicitar Agendamento Online'}
                    </span>
                  </button>
                )}
                {enabledSectionSet.has('about') && (
                  <a
                    href={`#${SECTION_DOM_IDS.about}`}
                    className="w-full sm:w-auto px-6 py-3.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 rounded-xl transition border border-white/20 text-center"
                  >
                    {effectiveTemplate.hero.secondaryCtaLabel || 'Conhecer Nossa Abordagem'}
                  </a>
                )}
              </div>
            </div>
          </section>
        );
      }

      case 'about': {
        const aboutImage = effectiveTemplate.about.imageUrl?.trim();
        return (
          <section key="about" id={SECTION_DOM_IDS.about} className={`py-20 px-6 ${theme.lightBg}`}>
            <div className="max-w-5xl mx-auto space-y-10">
              <div
                className={`grid grid-cols-1 ${
                  aboutImage ? 'lg:grid-cols-12 items-center gap-10' : ''
                }`}
              >
                <div
                  className={
                    aboutImage
                      ? 'lg:col-span-7 space-y-4 text-left'
                      : 'text-center max-w-3xl mx-auto space-y-3'
                  }
                >
                  <span className={`text-xs font-bold uppercase tracking-wider ${theme.primaryText}`}>
                    {effectiveTemplate.about.eyebrow || specialtyLabel}
                  </span>
                  <h2 className={`text-2xl sm:text-3xl font-extrabold text-slate-900 ${headingFontClass}`}>
                    {effectiveTemplate.about.title ||
                      (isMureb
                        ? 'Mais de 40 anos de experiência médica dedicados à saúde, bem-estar e longevidade.'
                        : `Cuidado médico dedicado em ${clinicDisplayName}`)}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                    {effectiveTemplate.about.description ||
                      clinic.institutionalBio ||
                      (isMureb
                        ? CLINIC_OFFICIAL_DATA.bio
                        : 'Atendimento clínico estruturado com foco em prevenção, diagnóstico preciso e acompanhamento contínuo.')}
                  </p>
                </div>

                {aboutImage && (
                  <div className="lg:col-span-5">
                    <div className="rounded-3xl overflow-hidden border border-slate-200 shadow-md bg-white aspect-[4/3]">
                      <img
                        src={aboutImage}
                        alt={effectiveTemplate.about.title || clinicDisplayName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                )}
              </div>

              {effectiveTemplate.about.ethicalText && (
                <div className={`p-6 rounded-2xl border text-xs space-y-2 ${theme.accentBg}`}>
                  <h4 className="font-bold text-sm flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      {effectiveTemplate.about.ethicalTitle ||
                        'Compromisso Ético e Responsabilidade Médica (CFM)'}
                    </span>
                  </h4>
                  <p className="leading-relaxed whitespace-pre-line">
                    {effectiveTemplate.about.ethicalText}
                  </p>
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'highlights': {
        const highlights = effectiveTemplate.about.highlights || [];
        if (highlights.length === 0) return null;
        return (
          <section
            key="highlights"
            id={SECTION_DOM_IDS.highlights}
            className="py-16 px-6 bg-white border-t border-slate-100"
          >
            <div className="max-w-5xl mx-auto">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {highlights.map((hl) => (
                  <div
                    key={hl.id}
                    className="p-6 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-xs ${theme.primary}`}
                    >
                      {renderHighlightIcon(hl.icon)}
                    </div>
                    <h3 className="font-bold text-slate-900 text-sm">{hl.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{hl.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      }

      case 'treatments':
        return (
          <section
            key="treatments"
            id={SECTION_DOM_IDS.treatments}
            className="py-20 px-6 bg-white border-t border-slate-200"
          >
            <div className="max-w-5xl mx-auto space-y-10">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <span
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isMureb ? 'text-[#9A7B2C]' : theme.primaryText
                  }`}
                >
                  {effectiveTemplate.treatments.eyebrow || 'Áreas de Atuação Médica'}
                </span>
                <h2 className={`text-2xl sm:text-3xl font-extrabold text-slate-900 ${headingFontClass}`}>
                  {effectiveTemplate.treatments.title || 'Tratamentos & Protocolos Especializados'}
                </h2>
                <p className="text-xs text-slate-500">
                  {effectiveTemplate.treatments.subtitle ||
                    `Atendimento individualizado${
                      hqBranch?.city ? ` em ${hqBranch.city}${hqBranch.state ? ` - ${hqBranch.state}` : ''}` : ''
                    } com acompanhamento clínico contínuo.`}
                </p>
              </div>

              {combinedTreatments.length === 0 ? (
                <div className="p-8 bg-slate-50 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
                  Consultas e procedimentos especializados disponíveis mediante agendamento com nossa recepção.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {combinedTreatments.map((item) => (
                    <div
                      key={item.id}
                      className={`p-5 bg-slate-50 rounded-2xl border border-slate-200 transition flex flex-col justify-between space-y-4 ${
                        isMureb ? 'hover:border-[#D4AF37]/60' : 'hover:border-slate-300'
                      }`}
                    >
                      <div className="space-y-3">
                        {item.imageUrl && (
                          <div className="h-36 w-full rounded-xl overflow-hidden border border-slate-200 bg-white">
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-bold text-slate-900 text-sm leading-snug">
                              {item.title}
                            </h3>
                            {(item.badge || item.tag) && (
                              <span className="text-[10px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 shrink-0 tabular-nums">
                                {item.tag || item.badge}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {item.description}
                          </p>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs">
                        <span className="text-[11px] font-medium text-slate-500">
                          {item.badge && item.tag
                            ? item.badge
                            : `Consulta Presencial${hqBranch?.city ? ` · ${hqBranch.city}` : ''}`}
                        </span>
                        {config.onlineBookingEnabled && (
                          <button
                            type="button"
                            onClick={handleOpenBookingPortal}
                            className={`font-bold flex items-center gap-1 ${theme.primaryText} hover:underline`}
                          >
                            <span>Agendar</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        );

      case 'practiceAreas': {
        const areas = (effectiveTemplate.practiceAreas.items || []).filter((a) => a.enabled);
        if (areas.length === 0) return null;
        return (
          <section
            key="practiceAreas"
            id={SECTION_DOM_IDS.practiceAreas}
            className={`py-20 px-6 ${theme.lightBg} border-t border-slate-200`}
          >
            <div className="max-w-5xl mx-auto space-y-10">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <span className={`text-xs font-bold uppercase tracking-wider ${theme.primaryText}`}>
                  {effectiveTemplate.practiceAreas.eyebrow || 'Áreas de Atuação'}
                </span>
                <h2 className={`text-2xl sm:text-3xl font-extrabold text-slate-900 ${headingFontClass}`}>
                  {effectiveTemplate.practiceAreas.title || 'Especialidades & Abordagens'}
                </h2>
                {effectiveTemplate.practiceAreas.subtitle && (
                  <p className="text-xs text-slate-500">{effectiveTemplate.practiceAreas.subtitle}</p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {areas.map((area) => (
                  <div
                    key={area.id}
                    className={`p-6 bg-white rounded-2xl border ${theme.cardBorder} shadow-2xs space-y-2.5`}
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${theme.primaryText}`} />
                      <h3 className="font-bold text-slate-900 text-sm">{area.title}</h3>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{area.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      }

      case 'team':
        return (
          <section
            key="team"
            id={SECTION_DOM_IDS.team}
            className="py-20 px-6 bg-slate-50 border-y border-slate-200"
          >
            <div className="max-w-4xl mx-auto space-y-10">
              <div className="text-center space-y-2">
                <span
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isMureb ? 'text-[#9A7B2C]' : theme.primaryText
                  }`}
                >
                  {effectiveTemplate.team.eyebrow || 'Responsável Técnico & Corpo Clínico'}
                </span>
                <h2 className={`text-2xl sm:text-3xl font-extrabold text-slate-900 ${headingFontClass}`}>
                  {effectiveTemplate.team.title || 'Atendimento Médico Direto'}
                </h2>
                {effectiveTemplate.team.subtitle && (
                  <p className="text-xs text-slate-500">{effectiveTemplate.team.subtitle}</p>
                )}
              </div>

              <div className="space-y-6">
                {combinedTeamMembers.length === 0 ? (
                  <div className="p-8 bg-white rounded-3xl border border-slate-200 text-center text-xs text-slate-500">
                    Corpo clínico cadastrado disponível no atendimento de {clinicDisplayName}.
                  </div>
                ) : (
                  combinedTeamMembers.map((p) => (
                    <div
                      key={p.id}
                      className="p-8 bg-white rounded-3xl border border-slate-200 shadow-xs space-y-5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                        <div className="flex items-center gap-4">
                          {p.photoUrl ? (
                            <div className="flex items-center gap-4">
                              <img
                                src={p.photoUrl}
                                alt={p.fullName}
                                className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shadow-2xs shrink-0"
                              />
                              <div>
                                <h3 className="text-lg font-extrabold text-slate-900">{p.fullName}</h3>
                                <p className="text-xs text-slate-500">
                                  {p.roleTitle || clinicDisplayName}
                                </p>
                              </div>
                            </div>
                          ) : isMureb ? (
                            <ClinicBrandLogo
                              variant="dark"
                              layout="horizontal"
                              size="md"
                              clinic={customLogoClinic}
                              organization={resolvedOrganization}
                            />
                          ) : (
                            <div className="flex items-center gap-3">
                              <ClinicBrandLogo
                                variant="light"
                                layout="horizontal"
                                size="sm"
                                hideText
                                clinic={customLogoClinic}
                                organization={resolvedOrganization}
                              />
                              <div>
                                <h3 className="text-lg font-extrabold text-slate-900">{p.fullName}</h3>
                                <p className="text-xs text-slate-500">
                                  {p.roleTitle || clinicDisplayName}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="text-left sm:text-right">
                          {p.councilNumber && (
                            <span
                              className={`inline-block px-3 py-1 rounded-full text-xs font-bold border ${
                                isMureb
                                  ? 'bg-[#1E2024] text-[#E5C158] border-[#D4AF37]/40'
                                  : `${theme.badge} ${theme.cardBorder}`
                              }`}
                            >
                              {p.councilNumber}
                            </span>
                          )}
                          <p className="text-[11px] text-slate-500 mt-1 font-medium">
                            {p.specialty || specialtyLabel}
                          </p>
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                        {p.bio}
                      </p>

                      <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
                        <span className="flex items-center gap-1.5">
                          <MapPin
                            className={`w-3.5 h-3.5 ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`}
                          />
                          <span>
                            {cityStateLabel}
                            {displayWhatsapp ? ` · WhatsApp: ${displayWhatsapp}` : ''}
                          </span>
                        </span>
                        {config.onlineBookingEnabled && (
                          <button
                            type="button"
                            onClick={handleOpenBookingPortal}
                            className={`px-4 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition ${theme.primary}`}
                          >
                            <span>Agendar Consulta</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        );

      case 'contact': {
        const socials = effectiveTemplate.contact.socialLinks || {};
        const socialItems = [
          { label: 'Instagram', url: sanitizeExternalUrl(socials.instagram), icon: Instagram },
          { label: 'Facebook', url: sanitizeExternalUrl(socials.facebook), icon: Facebook },
          { label: 'LinkedIn', url: sanitizeExternalUrl(socials.linkedin), icon: Linkedin },
          { label: 'YouTube', url: sanitizeExternalUrl(socials.youtube), icon: Youtube },
          { label: 'Site / Link', url: sanitizeExternalUrl(socials.website), icon: Globe },
        ].filter((item) => Boolean(item.url));

        return (
          <section
            key="contact"
            id={SECTION_DOM_IDS.contact}
            className="py-20 px-6 max-w-5xl mx-auto space-y-10"
          >
            <div className="text-center space-y-2">
              <span className={`text-xs font-bold uppercase tracking-wider ${theme.primaryText}`}>
                {effectiveTemplate.contact.eyebrow || 'Estrutura e Localização'}
              </span>
              <h2 className={`text-2xl sm:text-3xl font-extrabold text-slate-900 ${headingFontClass}`}>
                {effectiveTemplate.contact.title ||
                  (hqBranch?.city
                    ? `Atendimento em ${hqBranch.city}${hqBranch.state ? ` - ${hqBranch.state}` : ''}`
                    : 'Nossas Unidades')}
              </h2>
              {effectiveTemplate.contact.subtitle && (
                <p className="text-xs text-slate-500">{effectiveTemplate.contact.subtitle}</p>
              )}
            </div>

            {branches.length === 0 ? (
              <div className="max-w-2xl mx-auto p-6 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs text-slate-600">
                <h3 className="font-bold text-base text-slate-900">{clinicDisplayName}</h3>
                {effectiveTemplate.contact.addressNote && (
                  <p className="flex items-start gap-2">
                    <MapPin className={`w-4 h-4 mt-0.5 shrink-0 ${theme.primaryText}`} />
                    <span>{effectiveTemplate.contact.addressNote}</span>
                  </p>
                )}
                {(displayPhone || displayWhatsapp) && (
                  <p className="flex items-center gap-2">
                    <Phone className={`w-4 h-4 shrink-0 ${theme.primaryText}`} />
                    <span>
                      {displayPhone ? `Telefone: ${displayPhone}` : ''}
                      {displayPhone && displayWhatsapp ? ' · ' : ''}
                      {displayWhatsapp ? `WhatsApp: ${displayWhatsapp}` : ''}
                    </span>
                  </p>
                )}
                {displayEmail && (
                  <p className="flex items-center gap-2">
                    <Mail className={`w-4 h-4 shrink-0 ${theme.primaryText}`} />
                    <span>{displayEmail}</span>
                  </p>
                )}
                {effectiveTemplate.contact.scheduleNote && (
                  <p className="flex items-center gap-2">
                    <Clock className={`w-4 h-4 shrink-0 ${theme.primaryText}`} />
                    <span>{effectiveTemplate.contact.scheduleNote}</span>
                  </p>
                )}
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 ${
                  branches.length > 1 ? 'sm:grid-cols-2' : 'max-w-2xl mx-auto'
                } gap-6`}
              >
                {branches.map((b) => {
                  const fullAddress = [
                    [b.street, b.number].filter(Boolean).join(', '),
                    b.complement,
                    b.neighborhood,
                    b.city,
                    b.state,
                    b.postalCode,
                  ]
                    .filter(Boolean)
                    .join(', ');
                  const mapsUrl =
                    effectiveTemplate.contact.showBranchesMapLink !== false && fullAddress
                      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`
                      : null;

                  return (
                    <div
                      key={b.id}
                      className={`p-6 bg-white rounded-2xl border ${theme.cardBorder} shadow-xs space-y-4`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-bold text-base text-slate-900">{b.name}</h3>
                        {b.isHeadquarters && (
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded border shrink-0 ${theme.badge} ${theme.cardBorder}`}
                          >
                            Sede Matriz
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-600 space-y-2">
                        <p className="flex items-start gap-2">
                          <MapPin
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              isMureb ? 'text-[#9A7B2C]' : theme.primaryText
                            }`}
                          />
                          <span>
                            {[b.street, b.number].filter(Boolean).join(', ')}{' '}
                            {b.complement ? `(${b.complement})` : ''}
                            {b.neighborhood ? ` · ${b.neighborhood}` : ''}
                            {b.city ? `, ${b.city}` : ''}
                            {b.state ? ` - ${b.state}` : ''}
                            {b.postalCode ? ` · CEP ${b.postalCode}` : ''}
                          </span>
                        </p>
                        {(displayPhone || b.phone || displayWhatsapp || b.whatsapp) && (
                          <p className="flex items-center gap-2">
                            <Phone
                              className={`w-4 h-4 shrink-0 ${
                                isMureb ? 'text-[#9A7B2C]' : theme.primaryText
                              }`}
                            />
                            <span>
                              {displayPhone || b.phone ? `Telefone: ${displayPhone || b.phone}` : ''}
                              {(displayPhone || b.phone) && (displayWhatsapp || b.whatsapp)
                                ? ' · '
                                : ''}
                              {displayWhatsapp || b.whatsapp
                                ? `WhatsApp: ${displayWhatsapp || b.whatsapp}`
                                : ''}
                            </span>
                          </p>
                        )}
                        {(displayEmail || b.email) && (
                          <p className="flex items-center gap-2">
                            <Mail
                              className={`w-4 h-4 shrink-0 ${
                                isMureb ? 'text-[#9A7B2C]' : theme.primaryText
                              }`}
                            />
                            <span>{displayEmail || b.email}</span>
                          </p>
                        )}
                        <p className="flex items-center gap-2">
                          <Clock
                            className={`w-4 h-4 shrink-0 ${
                              isMureb ? 'text-[#9A7B2C]' : theme.primaryText
                            }`}
                          />
                          <span>
                            {b.openingHours.weekday}
                            {b.openingHours.saturday ? ` | ${b.openingHours.saturday}` : ''}
                          </span>
                        </p>
                      </div>

                      <div className="pt-2 flex flex-col sm:flex-row gap-2">
                        {config.onlineBookingEnabled && (
                          <button
                            type="button"
                            onClick={handleOpenBookingPortal}
                            className={`flex-1 py-2.5 px-3 text-xs font-bold rounded-xl text-center transition ${theme.primary}`}
                          >
                            {b.city ? `Agendar em ${b.city}` : 'Solicitar Agendamento'}
                          </button>
                        )}
                        {mapsUrl && (
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Ver no Mapa</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {socialItems.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                {socialItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <a
                      key={item.label}
                      href={item.url as string}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
                    >
                      <Icon className={`w-3.5 h-3.5 ${theme.primaryText}`} />
                      <span>{item.label}</span>
                    </a>
                  );
                })}
              </div>
            )}
          </section>
        );
      }

      case 'footer':
        return (
          <footer
            key="footer"
            id={SECTION_DOM_IDS.footer}
            className={`bg-[#17191C] text-white py-12 px-6 border-t text-xs ${
              isMureb ? 'border-[#D4AF37]/30' : 'border-slate-800'
            }`}
          >
            <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-slate-400">
              <div className="space-y-1.5">
                <strong className={`block text-sm ${isMureb ? 'text-[#E5C158]' : 'text-white'}`}>
                  {effectiveTemplate.footer.legalName ||
                    clinic.legalName ||
                    clinic.tradeName ||
                    resolvedOrganization.name ||
                    (isMureb ? CLINIC_OFFICIAL_DATA.legalName : 'Clínica Médica')}
                </strong>
                <p className="text-[11px] text-slate-300">
                  {effectiveTemplate.footer.documentNumber || clinic.documentNumber
                    ? `CNPJ: ${effectiveTemplate.footer.documentNumber || clinic.documentNumber}`
                    : isMureb
                      ? `CNPJ: ${CLINIC_OFFICIAL_DATA.cnpj}`
                      : 'Unidade de Saúde'}
                  {effectiveTemplate.footer.technicalResponsible
                    ? ` · Resp. Técnico: ${effectiveTemplate.footer.technicalResponsible}`
                    : primaryProf
                      ? ` · Resp. Técnico: ${primaryProf.fullName}${
                          primaryProf.councilNumber ? ` (${primaryProf.councilNumber})` : ''
                        }`
                      : isMureb
                        ? ` · Resp. Técnico: ${CLINIC_OFFICIAL_DATA.physicianName} (${CLINIC_OFFICIAL_DATA.crm})`
                        : ''}
                </p>
                {(hqBranch?.street || effectiveTemplate.contact.addressNote || isMureb) && (
                  <p className="text-[10px] text-slate-400">
                    {hqBranch?.street
                      ? `${hqBranch.street}${hqBranch.number ? `, ${hqBranch.number}` : ''}${
                          hqBranch.complement ? `, ${hqBranch.complement}` : ''
                        } · ${hqBranch.city} - ${hqBranch.state}${
                          hqBranch.postalCode ? ` · CEP ${hqBranch.postalCode}` : ''
                        }`
                      : effectiveTemplate.contact.addressNote
                        ? effectiveTemplate.contact.addressNote
                        : `${CLINIC_OFFICIAL_DATA.street}, ${CLINIC_OFFICIAL_DATA.number}, ${CLINIC_OFFICIAL_DATA.complement} · ${CLINIC_OFFICIAL_DATA.city} - ${CLINIC_OFFICIAL_DATA.state} · CEP ${CLINIC_OFFICIAL_DATA.cep}`}
                  </p>
                )}
                {(effectiveTemplate.footer.cnaeNote || isMureb) && (
                  <p className="text-[10px] text-slate-500">
                    {effectiveTemplate.footer.cnaeNote ||
                      `CNAE 86.30-5-01 · ${CLINIC_OFFICIAL_DATA.secondaryCnaes}`}
                  </p>
                )}
                {effectiveTemplate.footer.extraNote && (
                  <p className="text-[10px] text-slate-400">{effectiveTemplate.footer.extraNote}</p>
                )}
              </div>
              <div className="text-left sm:text-right text-[11px] space-y-1">
                {(displayPhone || displayWhatsapp) && (
                  <p>
                    {displayPhone ? `Tel: ${displayPhone}` : ''}
                    {displayPhone && displayWhatsapp ? ' · ' : ''}
                    {displayWhatsapp ? `WhatsApp: ${displayWhatsapp}` : ''}
                  </p>
                )}
                {displayEmail && <p>{displayEmail}</p>}
                <p>
                  {effectiveTemplate.footer.copyrightText?.trim() ||
                    `© ${new Date().getFullYear()} ${clinicDisplayName}. Todos os direitos reservados.`}
                </p>
              </div>
            </div>
          </footer>
        );

      default:
        return null;
    }
  };

  if (exclusiveVariant === 'newton_mureb') {
    const hasTopPreviewBar = Boolean(!isProduction && onBackToPanel);
    return (
      <>
        {hasTopPreviewBar && onBackToPanel && (
          <div className="bg-slate-900 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 sticky top-0 z-50">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold text-[10px] uppercase">
                Pré-visualização Exclusiva ({effectiveRenderMode === 'draft' ? 'Rascunho' : 'Publicado'})
              </span>
              <span className="text-slate-300 truncate max-w-xs sm:max-w-md font-medium">
                {effectiveTemplate.seo.title || config.title || clinicDisplayName}
              </span>
              <span className="text-slate-400 hidden sm:inline font-mono text-[11px]">
                ({getClinicWebsitePublicUrl(config).replace(/^https?:\/\//, '')})
              </span>
            </div>
            <button
              type="button"
              onClick={onBackToPanel}
              className="px-3 py-1 bg-white/10 hover:bg-white/20 text-white rounded-md transition font-medium"
            >
              Voltar ao Painel
            </button>
          </div>
        )}

        <NewtonMurebPublicWebsite
          organization={resolvedOrganization}
          clinic={clinic}
          branches={branches}
          professionals={professionals}
          services={services}
          effectiveTemplate={effectiveTemplate}
          onlineBookingEnabled={config.onlineBookingEnabled}
          onOpenBookingPortal={handleOpenBookingPortal}
          hasTopPreviewBar={hasTopPreviewBar}
        />

        {isPatientPortalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4 overflow-y-auto">
            <div className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-[#C89D3C]/40 overflow-hidden my-8">
              <div className="p-4 bg-[#061326] text-white flex items-center justify-between border-b border-[#C89D3C]/40">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-[#E2B94D]" />
                  <span className="font-bold text-xs uppercase tracking-wider text-[#F4D57B]">
                    Agendamento Online · {clinicDisplayName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPatientPortalOpen(false)}
                  className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
                  title="Fechar agendamento"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-4 sm:p-6 max-h-[85vh] overflow-y-auto">
                <PatientPortal />
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-white text-slate-800 font-sans">
      {/* Control Bar for Editor Preview (Never displayed on public production websites) */}
      {!isProduction && onBackToPanel && (
        <div className="bg-slate-900 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 sticky top-0 z-30">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold text-[10px] uppercase">
              Pré-visualização ({effectiveRenderMode === 'draft' ? 'Rascunho' : 'Publicado'})
            </span>
            <span className="text-slate-300 truncate max-w-xs sm:max-w-md font-medium">
              {effectiveTemplate.seo.title || config.title || clinicDisplayName}
            </span>
            <span className="text-slate-400 hidden sm:inline font-mono text-[11px]">
              ({getClinicWebsitePublicUrl(config).replace(/^https?:\/\//, '')})
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Paleta:</span>
              <select
                value={activePalette}
                onChange={(e) => {
                  const paletteName = e.target.value as ColorPalette;
                  const nextTemplate = {
                    ...effectiveTemplate,
                    theme: { ...effectiveTemplate.theme, paletteName },
                  };
                  const nextConfig = applyTemplateToWebsiteConfig(config, nextTemplate, 'draft');
                  setConfig(nextConfig);
                  void StorageService.saveWebsiteToCloud(nextConfig);
                }}
                className="bg-slate-800 text-white px-2.5 py-1 rounded-md border border-slate-700 text-xs focus:ring-1 focus:ring-sky-500 font-medium"
              >
                <option value="azul-clinico">1. Azul-Clínico</option>
                <option value="verde-saude">2. Verde-Saúde</option>
                <option value="elegancia">3. Elegância</option>
                <option value="minimalista">4. Minimalista</option>
                <option value="natural">5. Natural</option>
              </select>
            </div>

            <button
              type="button"
              onClick={onBackToPanel}
              className="px-3 py-1 bg-white/10 hover:bg-white/20 text-white rounded-md transition font-medium"
            >
              Voltar ao Painel
            </button>
          </div>
        </div>
      )}

      {/* Website Header */}
      <header
        className={`border-b border-slate-200/80 sticky ${
          !isProduction && onBackToPanel ? 'top-10' : 'top-0'
        } z-20 backdrop-blur-md ${theme.headerBg}`}
      >
        <div className="max-w-6xl mx-auto px-6 h-18 flex items-center justify-between gap-6">
          {/* Brand */}
          <div className="shrink-0">
            <ClinicBrandLogo
              variant={isDarkHeader ? 'dark' : 'light'}
              layout="horizontal"
              size="sm"
              showSubtitle
              subtitle={specialtyLabel}
              hideText={effectiveTemplate.header.showClinicName === false}
              clinic={customLogoClinic}
              organization={resolvedOrganization}
            />
          </div>

          {/* Desktop Navigation Links */}
          <nav
            className={`hidden md:flex items-center gap-7 text-xs font-semibold ${
              isDarkHeader ? 'text-stone-300' : 'text-slate-600'
            }`}
          >
            {navLinks.map((link) => (
              <a
                key={link.id}
                href={`#${SECTION_DOM_IDS[link.targetSection]}`}
                className={`transition whitespace-nowrap ${
                  activePalette === 'elegancia' && isDarkHeader
                    ? 'hover:text-[#E5C158]'
                    : isDarkHeader
                      ? 'hover:text-white'
                      : 'hover:text-slate-900'
                }`}
              >
                {link.label}
              </a>
            ))}
          </nav>

          {/* Action CTAs + Mobile Menu Button */}
          <div className="flex items-center gap-2.5 shrink-0">
            {effectiveTemplate.header.showPatientPortalButton !== false && (
              <button
                type="button"
                onClick={() => setIsPatientPortalOpen(true)}
                className="hidden sm:inline-flex px-3 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 border border-slate-300 rounded-xl transition items-center gap-1.5 bg-white shadow-2xs hover:bg-slate-50"
              >
                <User className="w-3.5 h-3.5 text-slate-500" />
                <span>Portal do Paciente</span>
              </button>
            )}

            {config.onlineBookingEnabled && (
              <button
                type="button"
                onClick={handleOpenBookingPortal}
                className={`px-4 py-2 text-xs font-bold rounded-xl shadow-xs transition whitespace-nowrap flex items-center gap-1.5 ${theme.primary}`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>{effectiveTemplate.header.ctaLabel || 'Agendar Consulta'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg border border-slate-300/60 hover:bg-black/5 transition"
              aria-label="Menu do site"
            >
              {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {isMobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200/30 px-6 py-4 space-y-2.5 text-xs font-semibold">
            {navLinks.map((link) => (
              <a
                key={link.id}
                href={`#${SECTION_DOM_IDS[link.targetSection]}`}
                onClick={() => setIsMobileMenuOpen(false)}
                className="block py-1.5"
              >
                {link.label}
              </a>
            ))}
            {effectiveTemplate.header.showPatientPortalButton !== false && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsPatientPortalOpen(true);
                }}
                className="w-full mt-2 px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 flex items-center justify-center gap-1.5"
              >
                <User className="w-3.5 h-3.5" />
                <span>Portal do Paciente</span>
              </button>
            )}
          </div>
        )}
      </header>

      {/* Dynamic Sections in Configured Order */}
      {enabledSections.map((section) => renderSection(section.key))}

      {/* Patient Portal & Public Booking Modal */}
      {isPatientPortalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-8">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-sky-400" />
                <span className="font-bold text-xs uppercase tracking-wider">
                  Portal do Paciente · {clinicDisplayName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsPatientPortalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                title="Fechar portal do paciente"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-6 max-h-[85vh] overflow-y-auto">
              <PatientPortal />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
