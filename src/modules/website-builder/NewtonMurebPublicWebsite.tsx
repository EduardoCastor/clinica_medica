import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronRight,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  Menu,
  Phone,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  Branch,
  Clinic,
  Organization,
  Professional,
  Service,
  WebsiteTemplateConfig,
} from '../../types';
import { CLINIC_OFFICIAL_DATA } from '../../config/newtonMurebIdentity';

export type NewtonMurebSectionId =
  | 'inicio'
  | 'sobre-nos'
  | 'tratamentos'
  | 'protocolos'
  | 'bioimpedancia'
  | 'depoimentos'
  | 'contato';

export interface NewtonMurebAuthorizedTestimonial {
  id: string;
  authorName: string;
  context?: string;
  quote: string;
  dateLabel?: string;
}

export const NEWTON_MUREB_REFERENCE_IMAGE = '/assets/aistudio/identidade_visual_f7ed76ab.jpeg';
export const NEWTON_MUREB_WHATSAPP_DISPLAY = '(22) 99908-9122';
export const NEWTON_MUREB_WHATSAPP_URL = 'https://wa.me/5522999089122';
export const NEWTON_MUREB_CRM_DISPLAY = 'CRM-RJ 52.44498-5';

export const NEWTON_MUREB_NAV_ITEMS: ReadonlyArray<{
  id: NewtonMurebSectionId;
  label: string;
}> = [
  { id: 'inicio', label: 'Início' },
  { id: 'sobre-nos', label: 'Sobre Nós' },
  { id: 'tratamentos', label: 'Tratamentos' },
  { id: 'protocolos', label: 'Protocolos' },
  { id: 'bioimpedancia', label: 'Bioimpedância' },
  { id: 'depoimentos', label: 'Depoimentos' },
  { id: 'contato', label: 'Contato' },
];

export const NEWTON_MUREB_THEME_TOKENS = {
  navyDeep: '#061326',
  navyPrimary: '#081B33',
  navySurface: '#0B213D',
  navyElevated: '#0E2849',
  goldLight: '#F4D57B',
  goldMid: '#E2B94D',
  goldMetallic: '#C89D3C',
  goldDeep: '#9E7318',
  textPrimary: '#FFFFFF',
  textOffWhite: '#E8EDF5',
  textMuted: '#B8C5D6',
  darkInk: '#0A1320',
  serifFont: "'Cormorant Garamond', Georgia, 'Times New Roman', serif",
} as const;

export interface NewtonMurebPublicWebsiteProps {
  organization: Partial<Organization>;
  clinic: Clinic;
  branches: Branch[];
  professionals: Professional[];
  services: Service[];
  effectiveTemplate: WebsiteTemplateConfig;
  onlineBookingEnabled: boolean;
  onOpenBookingPortal: () => void;
  hasTopPreviewBar?: boolean;
  authorizedTestimonials?: NewtonMurebAuthorizedTestimonial[];
}

/**
 * Emblema oficial exclusivo da Clínica Dr. Newton Mureb (Árvore estilizada + Monograma NM)
 * desenhado fielmente à referência oficial em dourado metálico.
 */
const NewtonMurebEmblem: React.FC<{ className?: string }> = ({ className = 'w-12 h-11' }) => (
  <svg
    viewBox="0 0 120 108"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="nmGoldCrestGrad" x1="15%" y1="0%" x2="85%" y2="100%">
        <stop offset="0%" stopColor="#F6DC88" />
        <stop offset="48%" stopColor="#DFB448" />
        <stop offset="100%" stopColor="#A97B1D" />
      </linearGradient>
    </defs>

    {/* Copa da árvore estilizada */}
    <g fill="url(#nmGoldCrestGrad)">
      {/* Folha central superior */}
      <path d="M60 4C57.2 8.5 57.2 14.5 60 18.8C62.8 14.5 62.8 8.5 60 4Z" />
      {/* Camada superior lateral */}
      <path d="M47 9.5C47.5 14.5 50.8 18.5 55.2 20C54.6 15.2 51.3 11.2 47 9.5Z" />
      <path d="M73 9.5C68.7 11.2 65.4 15.2 64.8 20C69.2 18.5 72.5 14.5 73 9.5Z" />
      {/* Camada média */}
      <path d="M35.5 17C37.5 22 42.2 25.2 47.4 25.4C45.4 20.6 40.7 17.4 35.5 17Z" />
      <path d="M84.5 17C79.3 17.4 74.6 20.6 72.6 25.4C77.8 25.2 82.5 22 84.5 17Z" />
      <path d="M51 19.5C52 24 54.8 27.5 58.2 29C57.6 24.4 54.9 20.9 51 19.5Z" />
      <path d="M69 19.5C65.1 20.9 62.4 24.4 61.8 29C65.2 27.5 68 24 69 19.5Z" />
      {/* Camada inferior esquerda e direita */}
      <path d="M27.5 27.5C30.8 31.8 36 33.8 41.2 32.8C38.1 28.5 32.9 26.5 27.5 27.5Z" />
      <path d="M92.5 27.5C87.1 26.5 81.9 28.5 78.8 32.8C84 33.8 89.2 31.8 92.5 27.5Z" />
      <path d="M40.5 29.5C43 33.6 47.3 35.8 52 35.4C49.7 31.4 45.3 29.1 40.5 29.5Z" />
      <path d="M79.5 29.5C74.7 29.1 70.3 31.4 68 35.4C72.7 35.8 77 33.6 79.5 29.5Z" />
      <path d="M32 39C36.4 41.8 41.8 42.1 46.3 39.8C42.1 37 36.7 36.7 32 39Z" />
      <path d="M88 39C83.3 36.7 77.9 37 73.7 39.8C78.2 42.1 83.6 41.8 88 39Z" />
      {/* Tronco central e raízes se fundindo ao monograma NM */}
      <path d="M58.4 29.5C58.4 39.5 55.2 47.5 48 53.5L51.5 55.2C56.8 50.8 59.5 45.2 60 39.2C60.5 45.2 63.2 50.8 68.5 55.2L72 53.5C64.8 47.5 61.6 39.5 61.6 29.5H58.4Z" />
    </g>

    {/* Monograma Serifado NM */}
    <text
      x="60"
      y="96"
      textAnchor="middle"
      fill="url(#nmGoldCrestGrad)"
      style={{
        fontFamily: NEWTON_MUREB_THEME_TOKENS.serifFont,
        fontSize: '54px',
        fontWeight: 600,
        letterSpacing: '-0.06em',
      }}
    >
      NM
    </text>
  </svg>
);

const IconMetabolicCalendar: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <rect x="4" y="6.5" width="28" height="25" rx="3.5" stroke="#E4BD57" strokeWidth="1.9" />
    <path d="M11 3.5V8.5M25 3.5V8.5M4 13H32" stroke="#E4BD57" strokeWidth="1.9" strokeLinecap="round" />
    <path
      d="M8.5 22H13L15.5 17.5L18.8 26L21.5 20.5L23.2 22H27.5"
      stroke="#E4BD57"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const IconQuarterlyLabFlask: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <path
      d="M13.5 5H22.5M15 5V13.2L8 25.8C6.9 27.8 8.3 30.5 10.7 30.5H25.3C27.7 30.5 29.1 27.8 28 25.8L21 13.2V5"
      stroke="#E4BD57"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M11 23.5H25" stroke="#E4BD57" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M16.5 26.8H19.5" stroke="#E4BD57" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

const IconWeeklyCareGroup: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <circle cx="18" cy="12" r="3.8" stroke="#E4BD57" strokeWidth="1.8" />
    <circle cx="9.2" cy="15" r="3" stroke="#E4BD57" strokeWidth="1.7" />
    <circle cx="26.8" cy="15" r="3" stroke="#E4BD57" strokeWidth="1.7" />
    <path
      d="M11.8 27.5C11.8 23.6 14.6 20.8 18 20.8C21.4 20.8 24.2 23.6 24.2 27.5"
      stroke="#E4BD57"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M4.5 27.5C4.5 24.5 6.5 22.3 9.2 22.3C10.5 22.3 11.7 22.8 12.5 23.7"
      stroke="#E4BD57"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    <path
      d="M31.5 27.5C31.5 24.5 29.5 22.3 26.8 22.3C25.5 22.3 24.3 22.8 23.5 23.7"
      stroke="#E4BD57"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
  </svg>
);

const IconWhatsAppGold: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <path
      d="M18 4.5C10.55 4.5 4.5 10.42 4.5 17.72C4.5 20.38 5.31 22.86 6.7 24.94L5.1 30.8L11.15 29.24C13.18 30.35 15.52 30.95 18 30.95C25.45 30.95 31.5 25.03 31.5 17.72C31.5 10.42 25.45 4.5 18 4.5Z"
      stroke="#E4BD57"
      strokeWidth="1.95"
      strokeLinejoin="round"
    />
    <path
      d="M14.1 12.7C13.8 12.1 13.45 12.08 13.15 12.07C12.88 12.06 12.57 12.06 12.26 12.06C11.95 12.06 11.45 12.18 11.03 12.64C10.61 13.1 9.42 14.2 9.42 16.45C9.42 18.7 11.07 20.88 11.3 21.18C11.53 21.48 14.48 26.25 19.16 28.09C23.04 29.62 23.83 29.32 24.68 29.24C25.53 29.16 27.43 28.12 27.82 27.03C28.21 25.94 28.21 25.01 28.09 24.81C27.97 24.61 27.66 24.49 27.2 24.26C26.74 24.03 24.48 22.92 24.06 22.77C23.64 22.62 23.33 22.54 23.02 23C22.71 23.46 21.82 24.5 21.55 24.81C21.28 25.12 21.01 25.16 20.55 24.93C20.09 24.7 18.61 24.22 16.86 22.66C15.5 21.45 14.58 19.95 14.31 19.49C14.04 19.03 14.28 18.78 14.51 18.55C14.72 18.34 14.97 18.01 15.2 17.74C15.43 17.47 15.51 17.28 15.66 16.97C15.81 16.66 15.74 16.39 15.62 16.16C15.5 15.93 14.59 13.68 14.1 12.7Z"
      fill="#E4BD57"
    />
  </svg>
);

const IconHeroCalendar: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <rect x="3.5" y="5.5" width="21" height="19" rx="2.5" stroke="#0A1320" strokeWidth="2.1" />
    <path d="M9 3V7M19 3V7M3.5 11.2H24.5" stroke="#0A1320" strokeWidth="2.1" strokeLinecap="round" />
    <circle cx="9" cy="15.2" r="1.35" fill="#0A1320" />
    <circle cx="14" cy="15.2" r="1.35" fill="#0A1320" />
    <circle cx="19" cy="15.2" r="1.35" fill="#0A1320" />
    <circle cx="9" cy="19.6" r="1.35" fill="#0A1320" />
    <circle cx="14" cy="19.6" r="1.35" fill="#0A1320" />
    <circle cx="19" cy="19.6" r="1.35" fill="#0A1320" />
  </svg>
);

function formatBrazilianPhoneOrFallback(raw?: string): string {
  const val = (raw || '').trim();
  return val || NEWTON_MUREB_WHATSAPP_DISPLAY;
}

function buildWhatsAppHref(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return NEWTON_MUREB_WHATSAPP_URL;
  const normalized = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${normalized}`;
}

export const NewtonMurebPublicWebsite: React.FC<NewtonMurebPublicWebsiteProps> = ({
  organization,
  clinic,
  branches,
  professionals,
  services,
  effectiveTemplate,
  onlineBookingEnabled,
  onOpenBookingPortal,
  hasTopPreviewBar = false,
  authorizedTestimonials = [],
}) => {
  const [activeSection, setActiveSection] = useState<NewtonMurebSectionId>('inicio');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const hqBranch = useMemo(
    () => branches.find((b) => b.isHeadquarters) || branches[0],
    [branches]
  );

  const primaryProf = useMemo(
    () => professionals.find((p) => p.isActive !== false) || professionals[0],
    [professionals]
  );

  const displayWhatsapp = formatBrazilianPhoneOrFallback(
    effectiveTemplate.contact.whatsapp || clinic.whatsapp || hqBranch?.whatsapp
  );
  const displayPhone = (
    effectiveTemplate.contact.phone ||
    clinic.phone ||
    hqBranch?.phone ||
    CLINIC_OFFICIAL_DATA.phone
  ).trim();
  const displayEmail = (
    effectiveTemplate.contact.email ||
    clinic.email ||
    hqBranch?.email ||
    CLINIC_OFFICIAL_DATA.email
  ).trim();
  const whatsappHref = buildWhatsAppHref(displayWhatsapp);

  // Tratamentos reais cadastrados pela clínica (preserva 100% os serviços ativos + itens configurados)
  const activeTreatments = useMemo(() => {
    const fromServices = services
      .filter((s) => s.isActive !== false)
      .map((s) => ({
        id: s.id,
        title: s.name,
        description:
          s.description?.trim() ||
          'Avaliação metabólica e acompanhamento clínico individualizado.',
        durationLabel: s.durationMinutes ? `${s.durationMinutes} min` : '',
      }));

    const customItems = (effectiveTemplate.treatments.items || [])
      .filter((item) => item.enabled)
      .map((item) => ({
        id: `custom_${item.id}`,
        title: item.title,
        description: item.description,
        durationLabel: item.durationLabel || '',
      }));

    if (effectiveTemplate.treatments.mode === 'custom_only' && customItems.length > 0) {
      return customItems;
    }
    return [...customItems, ...fromServices];
  }, [services, effectiveTemplate.treatments]);

  // Protocolos existentes autorizados para publicação
  const publishedProtocols = useMemo(
    () => (effectiveTemplate.practiceAreas.items || []).filter((item) => item.enabled),
    [effectiveTemplate.practiceAreas.items]
  );

  // Serviço real de Bioimpedância cadastrado na clínica
  const bioimpedanceService = useMemo(
    () =>
      services.find(
        (s) =>
          s.isActive !== false &&
          (s.id === 'srv_bioimpedancia' ||
            s.name.toLowerCase().includes('bioimped'))
      ),
    [services]
  );

  const visibleTestimonials = useMemo(
    () =>
      authorizedTestimonials.filter(
        (t) => Boolean(t.quote?.trim()) && Boolean(t.authorName?.trim())
      ),
    [authorizedTestimonials]
  );

  const scrollToSection = (sectionId: NewtonMurebSectionId) => {
    setActiveSection(sectionId);
    setIsMobileMenuOpen(false);
    if (typeof document === 'undefined') return;
    if (sectionId === 'inicio') {
      const topEl = document.getElementById('inicio');
      if (topEl) {
        topEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Scroll spy para destacar automaticamente a seção ativa no menu superior
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const sectionIds = NEWTON_MUREB_NAV_ITEMS.map((item) => item.id);
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveSection(visible[0].target.id as NewtonMurebSectionId);
        }
      },
      {
        rootMargin: '-22% 0px -55% 0px',
        threshold: [0.1, 0.35, 0.6],
      }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const aboutParagraph =
    effectiveTemplate.about.description?.trim() ||
    clinic.institutionalBio?.trim() ||
    CLINIC_OFFICIAL_DATA.bio;

  const goldButtonStyle: React.CSSProperties = {
    background: 'linear-gradient(180deg, #F5DA82 0%, #E0B243 55%, #C48F23 100%)',
    boxShadow:
      '0 8px 24px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 248, 220, 0.65)',
  };

  const goldDividerLineStyle: React.CSSProperties = {
    background:
      'linear-gradient(90deg, rgba(169,123,29,0.28) 0%, #E8C563 50%, rgba(169,123,29,0.28) 100%)',
  };

  return (
    <div
      className="min-h-screen text-white selection:bg-[#E2B94D] selection:text-[#0A1320]"
      style={{
        backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyPrimary,
        fontFamily: NEWTON_MUREB_THEME_TOKENS.serifFont,
      }}
    >
      {/* =====================================================================
          CABEÇALHO EXCLUSIVO — IDENTIDADE OFICIAL DR. NEWTON MUREB
          ===================================================================== */}
      <header
        className={`sticky ${hasTopPreviewBar ? 'top-10' : 'top-0'} z-40`}
        style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 h-20 sm:h-24 flex items-center justify-between gap-4">
          {/* Marca à esquerda: Emblema NM + Barra Dourada + Nome + CRM-RJ */}
          <button
            type="button"
            onClick={() => scrollToSection('inicio')}
            className="flex items-center gap-3.5 sm:gap-4 text-left shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B94D] rounded-lg py-1"
            aria-label="Voltar ao início — Dr. Newton Mureb"
          >
            <NewtonMurebEmblem className="w-11 h-10 sm:w-14 sm:h-12 shrink-0" />
            <span
              className="w-px h-10 sm:h-12 shrink-0"
              style={{ backgroundColor: 'rgba(200, 157, 60, 0.85)' }}
              aria-hidden="true"
            />
            <div className="leading-tight text-center">
              <span className="block text-lg sm:text-[26px] font-semibold tracking-tight text-white whitespace-nowrap">
                Dr. Newton Mureb
              </span>
              <span className="block text-xs sm:text-[14px] font-semibold tracking-[0.04em] text-[#DFBA58] mt-0.5 whitespace-nowrap tabular-nums">
                {NEWTON_MUREB_CRM_DISPLAY}
              </span>
            </div>
          </button>

          {/* Menu de Navegação Desktop (7 itens exatos em fonte serifada) */}
          <nav
            aria-label="Menu principal"
            className="hidden lg:flex items-center gap-2 xl:gap-5"
          >
            {NEWTON_MUREB_NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection(item.id);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  style={isActive ? goldButtonStyle : undefined}
                  className={`px-3.5 xl:px-4 py-1.5 rounded-lg text-[15px] xl:text-[17px] whitespace-nowrap shrink-0 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-[#E2B94D] ${
                    isActive
                      ? 'text-[#0A1320] font-bold shadow-sm'
                      : 'text-[#F3F5F8] font-medium hover:text-[#F4D57B]'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Botão Menu Mobile */}
          <div className="flex items-center gap-2 lg:hidden shrink-0">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              aria-expanded={isMobileMenuOpen}
              aria-label={isMobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
              className="p-2.5 rounded-lg border border-[#C89D3C]/60 text-[#F4D57B] hover:bg-[#0B213D] transition-colors"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Linha Dourada Divisória do Cabeçalho */}
        <div className="h-[1.5px] w-full" style={goldDividerLineStyle} />

        {/* Drawer Mobile */}
        {isMobileMenuOpen && (
          <div
            className="lg:hidden border-b border-[#C89D3C]/40 px-4 py-4 space-y-2"
            style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
          >
            <nav aria-label="Menu mobile" className="grid grid-cols-1 gap-1.5">
              {NEWTON_MUREB_NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection(item.id);
                    }}
                    style={isActive ? goldButtonStyle : undefined}
                    className={`px-4 py-2.5 rounded-lg text-base transition-colors ${
                      isActive
                        ? 'text-[#0A1320] font-bold'
                        : 'text-[#F3F5F8] font-medium hover:bg-[#0B213D] hover:text-[#F4D57B]'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>

            {onlineBookingEnabled && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenBookingPortal();
                }}
                style={goldButtonStyle}
                className="w-full mt-2 px-5 py-3 rounded-full text-[#0A1320] font-bold text-base flex items-center justify-center gap-2.5"
              >
                <IconHeroCalendar className="w-5 h-5 shrink-0" />
                <span>Agende sua Consulta</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            )}
          </div>
        )}
      </header>

      {/* =====================================================================
          SEÇÃO PRINCIPAL — HERO + FAIXA INFORMATIVA INFERIOR (FIEL À 16:9)
          ===================================================================== */}
      <section
        id="inicio"
        className="relative overflow-hidden scroll-mt-24"
        style={{ backgroundColor: '#06182F' }}
      >
        {/* DESKTOP (lg+): Composição 16:9 preservando 100% da fotografia original na metade direita */}
        <div className="relative max-w-[1600px] mx-auto lg:aspect-[1600/615] flex items-center">
          {/* Camada de fundo Desktop com a imagem oficial preservada sem cortes no médico/uniforme/logo */}
          <div className="hidden lg:block absolute inset-0 overflow-hidden pointer-events-none">
            <img
              src={NEWTON_MUREB_REFERENCE_IMAGE}
              alt="Dr. Newton Mureb — CRM-RJ 52.44498-5 no consultório"
              referrerPolicy="no-referrer"
              className="w-full max-w-none select-none"
              style={{
                position: 'absolute',
                left: 0,
                width: '100%',
                height: '146.34%',
                top: '-20.7%',
                objectFit: 'cover',
                objectPosition: 'center center',
              }}
            />

            {/* Máscara azul-marinho suave apenas atrás da coluna esquerda para substituir o texto estático por texto real interativo */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, #06182F 0%, #071A33 38%, rgba(7, 26, 51, 0.96) 42.5%, rgba(7, 26, 51, 0) 50.5%)',
              }}
            />

            {/* Brilho quente discreto no canto inferior esquerdo, igual à referência */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 2.5% 96%, rgba(235, 195, 92, 0.34) 0%, rgba(235, 195, 92, 0.1) 10%, transparent 22%)',
              }}
            />
          </div>

          {/* Conteúdo do Hero (Coluna Esquerda no Desktop + Bloco Estruturado no Mobile/Tablet) */}
          <div className="relative z-10 w-full px-5 sm:px-8 lg:px-14 xl:px-20 py-10 sm:py-12 lg:py-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-8 lg:gap-0">
              {/* Coluna Esquerda */}
              <div className="lg:col-span-6 xl:col-span-5 max-w-[540px] space-y-5 sm:space-y-6">
                {/* Filete dourado superior */}
                <div
                  className="w-28 h-[2px]"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
                  aria-hidden="true"
                />

                <h1 className="text-[34px] sm:text-[44px] lg:text-[42px] xl:text-[52px] font-semibold text-white leading-[1.12] tracking-[-0.01em] text-balance">
                  Ortomolecular,
                  <br />
                  Medicina Integrativa e
                  <br />
                  <em
                    className="italic font-semibold"
                    style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
                  >
                    Longevidade de Vida
                  </em>
                </h1>

                {/* Filete dourado intermediário */}
                <div
                  className="w-28 h-[2px]"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
                  aria-hidden="true"
                />

                <p className="text-[18px] sm:text-[21px] lg:text-[20px] xl:text-[23px] text-[#EEF2F7] leading-[1.42] font-normal max-w-[440px]">
                  Avaliação metabólica integral,
                  <br className="hidden sm:inline" /> tratamentos individualizados e
                  <br className="hidden sm:inline" /> acompanhamento contínuo.
                </p>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onOpenBookingPortal}
                    style={goldButtonStyle}
                    className="inline-flex items-center justify-center gap-3.5 px-7 sm:px-9 py-3.5 sm:py-4 rounded-full text-[#0A1320] text-[18px] sm:text-[22px] font-semibold tracking-[-0.01em] transition-transform duration-200 hover:scale-[1.015] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4D57B] cursor-pointer whitespace-nowrap"
                  >
                    <IconHeroCalendar className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
                    <span>Agende sua Consulta</span>
                    <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6 shrink-0 stroke-[2.2]" />
                  </button>
                </div>
              </div>

              {/* Mobile / Tablet (< lg): Enquadramento dedicado da fotografia original preservando 100% do médico e logo da parede */}
              <div className="lg:hidden">
                <div className="relative w-full max-w-2xl mx-auto aspect-[912/621] rounded-2xl overflow-hidden border border-[#C89D3C]/50 shadow-2xl bg-[#071A33]">
                  <img
                    src={NEWTON_MUREB_REFERENCE_IMAGE}
                    alt="Dr. Newton Mureb — CRM-RJ 52.44498-5"
                    referrerPolicy="no-referrer"
                    className="max-w-none select-none"
                    style={{
                      position: 'absolute',
                      width: '175.44%',
                      left: '-75.44%',
                      height: '144.93%',
                      top: '-20.29%',
                      objectFit: 'cover',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =====================================================================
            FAIXA INFORMATIVA INFERIOR (AZUL-MARINHO + DIVISÓRIAS DOURADAS)
            ===================================================================== */}
        <div
          className="relative z-10 border-b border-[#C89D3C]/35"
          style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
        >
          {/* Linha superior dourada luminosa */}
          <div className="h-[2px] w-full" style={goldDividerLineStyle} />

          <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-10 py-6 sm:py-7">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 items-center">
              {/* Destaque 1 */}
              <div className="flex items-center gap-4 lg:justify-center lg:px-5 lg:border-r lg:border-[#C89D3C]/60">
                <IconMetabolicCalendar className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
                <span className="text-[17px] sm:text-[18px] leading-snug text-[#F3F5F8] font-normal">
                  Avaliação metabólica
                  <br className="hidden sm:inline" /> integral criteriosa
                </span>
              </div>

              {/* Destaque 2 */}
              <div className="flex items-center gap-4 lg:justify-center lg:px-5 lg:border-r lg:border-[#C89D3C]/60">
                <IconQuarterlyLabFlask className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
                <span className="text-[17px] sm:text-[18px] leading-snug text-[#F3F5F8] font-normal">
                  Exames trimestrais
                  <br className="hidden sm:inline" /> de acompanhamento
                </span>
              </div>

              {/* Destaque 3 */}
              <div className="flex items-center gap-4 lg:justify-center lg:px-5 lg:border-r lg:border-[#C89D3C]/60">
                <IconWeeklyCareGroup className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
                <span className="text-[17px] sm:text-[18px] leading-snug text-[#F3F5F8] font-normal">
                  Consultas semanais
                  <br className="hidden sm:inline" /> quando necessário
                </span>
              </div>

              {/* WhatsApp Oficial */}
              <div className="flex items-center lg:justify-center lg:px-5">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Conversar via WhatsApp ${displayWhatsapp}`}
                  className="inline-flex items-center gap-3.5 group rounded-xl py-1 px-2 -mx-2 hover:bg-white/5 transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B94D]"
                >
                  <IconWhatsAppGold className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 transition-transform duration-200 group-hover:scale-105" />
                  <span
                    className="text-[22px] sm:text-[25px] font-semibold tracking-[0.01em] whitespace-nowrap tabular-nums group-hover:underline"
                    style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
                  >
                    {displayWhatsapp}
                  </span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO: SOBRE NÓS (#sobre-nos)
          ===================================================================== */}
      <section
        id="sobre-nos"
        className="scroll-mt-24 py-16 sm:py-24 px-5 sm:px-8 lg:px-12 border-b border-[#C89D3C]/25"
        style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyPrimary }}
      >
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-3">
                <div
                  className="w-16 h-[1.5px]"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
                  aria-hidden="true"
                />
                <p
                  className="text-sm sm:text-base uppercase tracking-[0.14em] font-semibold"
                  style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
                >
                  {effectiveTemplate.about.eyebrow || CLINIC_OFFICIAL_DATA.specialty}
                </p>
                <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold text-white leading-[1.15] text-balance">
                  {effectiveTemplate.about.title ||
                    'Mais de 40 anos de experiência médica dedicados à saúde, bem-estar e longevidade.'}
                </h2>
              </div>

              <p className="text-lg sm:text-xl text-[#E2E8F0] leading-relaxed whitespace-pre-line font-normal">
                {aboutParagraph}
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-[#DFBA58] border-t border-[#C89D3C]/25">
                <span className="font-semibold text-white">
                  {primaryProf?.fullName || CLINIC_OFFICIAL_DATA.physicianName}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{NEWTON_MUREB_CRM_DISPLAY}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {hqBranch?.city && hqBranch?.state
                    ? `${hqBranch.city} - ${hqBranch.state}`
                    : `${CLINIC_OFFICIAL_DATA.city} - ${CLINIC_OFFICIAL_DATA.state}`}
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div
                className="p-7 sm:p-8 rounded-2xl border border-[#C89D3C]/35 space-y-4"
                style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
              >
                <div className="flex items-center gap-3">
                  <ShieldCheck className="w-6 h-6 text-[#E2B94D] shrink-0" />
                  <h3 className="text-xl sm:text-2xl font-semibold text-[#F4D57B]">
                    {effectiveTemplate.about.ethicalTitle ||
                      'Compromisso Ético e Responsabilidade Médica'}
                  </h3>
                </div>
                <div className="h-px w-full bg-[#C89D3C]/25" />
                <p className="text-base sm:text-lg text-[#DCE4EE] leading-relaxed whitespace-pre-line">
                  {effectiveTemplate.about.ethicalText ||
                    'Atuação médica pautada pela ética, evidência clínica e acompanhamento individualizado conforme diretrizes do Conselho Federal de Medicina (CFM).'}
                </p>
              </div>
            </div>
          </div>

          {effectiveTemplate.about.highlights && effectiveTemplate.about.highlights.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {effectiveTemplate.about.highlights.map((item) => (
                <div
                  key={item.id}
                  className="p-6 sm:p-7 rounded-2xl border border-[#C89D3C]/30 space-y-3"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navySurface }}
                >
                  <div
                    className="w-10 h-[1.5px]"
                    style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
                    aria-hidden="true"
                  />
                  <h3 className="text-xl font-semibold text-[#F4D57B]">{item.title}</h3>
                  <p className="text-base sm:text-[17px] text-[#DCE4EE] leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO: TRATAMENTOS (#tratamentos)
          ===================================================================== */}
      <section
        id="tratamentos"
        className="scroll-mt-24 py-16 sm:py-24 px-5 sm:px-8 lg:px-12 border-b border-[#C89D3C]/25"
        style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
      >
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="max-w-3xl space-y-3">
            <div
              className="w-16 h-[1.5px]"
              style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
              aria-hidden="true"
            />
            <p
              className="text-sm sm:text-base uppercase tracking-[0.14em] font-semibold"
              style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
            >
              {effectiveTemplate.treatments.eyebrow || 'Áreas de Atuação Médica'}
            </p>
            <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold text-white leading-tight text-balance">
              {effectiveTemplate.treatments.title || 'Tratamentos Especializados'}
            </h2>
            <p className="text-lg sm:text-xl text-[#D4DEE9]">
              {effectiveTemplate.treatments.subtitle ||
                'Atendimento médico individualizado com acompanhamento clínico contínuo.'}
            </p>
          </div>

          {activeTreatments.length === 0 ? (
            <div
              className="p-8 rounded-2xl border border-[#C89D3C]/30 text-center text-lg text-[#D4DEE9]"
              style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navySurface }}
            >
              Os tratamentos disponíveis da clínica podem ser consultados diretamente com nossa recepção ou pelo agendamento online.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {activeTreatments.map((item) => (
                <article
                  key={item.id}
                  className="p-6 sm:p-7 rounded-2xl border border-[#C89D3C]/30 hover:border-[#E2B94D]/70 transition-colors flex flex-col justify-between gap-5"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navySurface }}
                >
                  <div className="space-y-3">
                    <h3 className="text-xl sm:text-[22px] font-semibold text-white leading-snug">
                      {item.title}
                    </h3>
                    <div className="h-px w-12 bg-[#C89D3C]/60" />
                    <p className="text-base sm:text-[17px] text-[#DCE4EE] leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#C89D3C]/20 flex items-center justify-between gap-3 text-sm sm:text-base">
                    <span className="text-[#B8C5D6] tabular-nums">
                      {item.durationLabel
                        ? `Duração estimada: ${item.durationLabel}`
                        : `Atendimento presencial · ${CLINIC_OFFICIAL_DATA.city}`}
                    </span>
                    {onlineBookingEnabled && (
                      <button
                        type="button"
                        onClick={onOpenBookingPortal}
                        className="inline-flex items-center gap-1.5 font-semibold text-[#F4D57B] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Agendar</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO: PROTOCOLOS (#protocolos)
          ===================================================================== */}
      <section
        id="protocolos"
        className="scroll-mt-24 py-16 sm:py-24 px-5 sm:px-8 lg:px-12 border-b border-[#C89D3C]/25"
        style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyPrimary }}
      >
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="max-w-3xl space-y-3">
            <div
              className="w-16 h-[1.5px]"
              style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
              aria-hidden="true"
            />
            <p
              className="text-sm sm:text-base uppercase tracking-[0.14em] font-semibold"
              style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
            >
              {effectiveTemplate.practiceAreas.eyebrow || 'Protocolos Clínicos'}
            </p>
            <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold text-white leading-tight text-balance">
              {effectiveTemplate.practiceAreas.title ||
                'Abordagem Integrativa e Baseada em Evidências'}
            </h2>
            <p className="text-lg sm:text-xl text-[#D4DEE9]">
              {effectiveTemplate.practiceAreas.subtitle ||
                'Cuidado médico focado na saúde metabólica e qualidade de vida.'}
            </p>
          </div>

          {publishedProtocols.length === 0 ? (
            <div
              className="p-8 rounded-2xl border border-[#C89D3C]/30 text-center text-lg text-[#D4DEE9]"
              style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
            >
              Os protocolos clínicos individualizados são definidos após avaliação médica presencial em consulta.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {publishedProtocols.map((protocol, index) => (
                <div
                  key={protocol.id}
                  className="p-7 rounded-2xl border border-[#C89D3C]/35 space-y-4"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
                >
                  <span className="block text-sm font-semibold tracking-[0.16em] text-[#DFBA58] tabular-nums">
                    {String(index + 1).padStart(2, '0')}. PROTOCOLO CLÍNICO
                  </span>
                  <h3 className="text-2xl font-semibold text-white leading-snug">
                    {protocol.title}
                  </h3>
                  <div className="h-px w-full bg-[#C89D3C]/25" />
                  <p className="text-base sm:text-lg text-[#DCE4EE] leading-relaxed">
                    {protocol.description}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO: BIOIMPEDÂNCIA (#bioimpedancia)
          ===================================================================== */}
      <section
        id="bioimpedancia"
        className="scroll-mt-24 py-16 sm:py-24 px-5 sm:px-8 lg:px-12 border-b border-[#C89D3C]/25"
        style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
      >
        <div className="max-w-5xl mx-auto">
          <div
            className="p-8 sm:p-12 rounded-3xl border border-[#C89D3C]/45 space-y-8"
            style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navySurface }}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-8 space-y-4">
                <div
                  className="w-16 h-[1.5px]"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
                  aria-hidden="true"
                />
                <p
                  className="text-sm sm:text-base uppercase tracking-[0.14em] font-semibold"
                  style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
                >
                  Avaliação da Composição Corporal
                </p>
                <h2 className="text-3xl sm:text-4xl font-semibold text-white leading-tight">
                  {bioimpedanceService?.name || 'Bioimpedância'}
                </h2>
                <p className="text-lg sm:text-xl text-[#E2E8F0] leading-relaxed">
                  {bioimpedanceService?.description?.trim() ||
                    'Avaliação corporal disponível mediante agendamento junto à recepção da clínica.'}
                </p>
                {bioimpedanceService && (
                  <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-[#DFBA58] tabular-nums">
                    <span>Duração média: {bioimpedanceService.durationMinutes} min</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {hqBranch?.name || 'Unidade Matriz Cabo Frio (Centro)'}
                    </span>
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 flex flex-col items-start lg:items-end gap-4">
                {onlineBookingEnabled && (
                  <button
                    type="button"
                    onClick={onOpenBookingPortal}
                    style={goldButtonStyle}
                    className="w-full lg:w-auto inline-flex items-center justify-center gap-3 px-7 py-4 rounded-full text-[#0A1320] text-lg font-semibold transition-transform duration-200 hover:scale-[1.02] cursor-pointer whitespace-nowrap"
                  >
                    <Calendar className="w-5 h-5 shrink-0" />
                    <span>Agendar Avaliação</span>
                    <ChevronRight className="w-5 h-5 shrink-0" />
                  </button>
                )}
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-base text-[#F4D57B] hover:underline whitespace-nowrap"
                >
                  <span>Dúvidas via WhatsApp: {displayWhatsapp}</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO: DEPOIMENTOS (#depoimentos) — SOMENTE DADOS REAIS AUTORIZADOS
          ===================================================================== */}
      <section
        id="depoimentos"
        className="scroll-mt-24 py-16 sm:py-24 px-5 sm:px-8 lg:px-12 border-b border-[#C89D3C]/25"
        style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyPrimary }}
      >
        <div className="max-w-5xl mx-auto space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <div
              className="w-16 h-[1.5px] mx-auto"
              style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
              aria-hidden="true"
            />
            <p
              className="text-sm sm:text-base uppercase tracking-[0.14em] font-semibold"
              style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
            >
              Experiência dos Pacientes
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold text-white">Depoimentos</h2>
          </div>

          {visibleTestimonials.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {visibleTestimonials.map((item) => (
                <blockquote
                  key={item.id}
                  className="p-7 rounded-2xl border border-[#C89D3C]/35 space-y-4"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
                >
                  <p className="text-lg sm:text-xl italic text-[#F1F5F9] leading-relaxed">
                    “{item.quote}”
                  </p>
                  <footer className="pt-3 border-t border-[#C89D3C]/20 flex flex-wrap items-center gap-2 text-sm sm:text-base text-[#DFBA58]">
                    <span className="font-semibold text-white">{item.authorName}</span>
                    {item.context && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.context}</span>
                      </>
                    )}
                    {item.dateLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.dateLabel}</span>
                      </>
                    )}
                  </footer>
                </blockquote>
              ))}
            </div>
          ) : (
            <div
              className="p-8 sm:p-10 rounded-2xl border border-[#C89D3C]/30 text-center max-w-3xl mx-auto space-y-3"
              style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
            >
              <p className="text-lg sm:text-xl text-[#E8EDF5]">
                Em respeito à privacidade médica (LGPD) e às normas de publicidade do Conselho Federal de Medicina (CFM), exibimos nesta área exclusivamente relatos de pacientes formalmente autorizados para divulgação.
              </p>
              <p className="text-base text-[#B8C5D6]">
                Nenhum depoimento autorizado foi publicado até o momento.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO: CONTATO (#contato)
          ===================================================================== */}
      <section
        id="contato"
        className="scroll-mt-24 py-16 sm:py-24 px-5 sm:px-8 lg:px-12 border-b border-[#C89D3C]/30"
        style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navyDeep }}
      >
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <div
              className="w-16 h-[1.5px] mx-auto"
              style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.goldMid }}
              aria-hidden="true"
            />
            <p
              className="text-sm sm:text-base uppercase tracking-[0.14em] font-semibold"
              style={{ color: NEWTON_MUREB_THEME_TOKENS.goldLight }}
            >
              {effectiveTemplate.contact.eyebrow || 'Estrutura e Localização'}
            </p>
            <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold text-white">
              {effectiveTemplate.contact.title || 'Contato & Atendimento'}
            </h2>
            <p className="text-lg sm:text-xl text-[#D4DEE9]">
              {effectiveTemplate.contact.subtitle ||
                'Entre em contato com nossa equipe para agendar sua avaliação médica.'}
            </p>
          </div>

          <div
            className={`grid grid-cols-1 ${
              branches.length > 1 ? 'md:grid-cols-2' : 'max-w-3xl mx-auto'
            } gap-6`}
          >
            {(branches.length > 0
              ? branches
              : [
                  {
                    id: 'hq_fallback',
                    name: 'Unidade Matriz Cabo Frio (Centro)',
                    street: CLINIC_OFFICIAL_DATA.street,
                    number: CLINIC_OFFICIAL_DATA.number,
                    complement: CLINIC_OFFICIAL_DATA.complement,
                    neighborhood: CLINIC_OFFICIAL_DATA.neighborhood,
                    city: CLINIC_OFFICIAL_DATA.city,
                    state: CLINIC_OFFICIAL_DATA.state,
                    postalCode: CLINIC_OFFICIAL_DATA.cep,
                    phone: displayPhone,
                    whatsapp: displayWhatsapp,
                    email: displayEmail,
                    openingHours: {
                      weekday: '08:00 às 19:00 · Assessoria WhatsApp 24/7',
                      saturday: '08:00 às 13:00',
                    },
                    isHeadquarters: true,
                  } as Branch,
                ]
            ).map((branch) => {
              const fullAddress = [
                [branch.street, branch.number].filter(Boolean).join(', '),
                branch.complement,
                branch.neighborhood,
                branch.city,
                branch.state,
                branch.postalCode,
              ]
                .filter(Boolean)
                .join(', ');
              const mapsUrl = fullAddress
                ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`
                : null;
              const branchWhatsapp = formatBrazilianPhoneOrFallback(
                branch.whatsapp || displayWhatsapp
              );
              const branchWhatsappHref = buildWhatsAppHref(branchWhatsapp);

              return (
                <div
                  key={branch.id}
                  className="p-7 sm:p-9 rounded-3xl border border-[#C89D3C]/40 space-y-6"
                  style={{ backgroundColor: NEWTON_MUREB_THEME_TOKENS.navySurface }}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#C89D3C]/25 pb-4">
                    <h3 className="text-2xl font-semibold text-[#F4D57B]">
                      {branch.name}
                    </h3>
                    {branch.isHeadquarters && (
                      <span className="text-sm uppercase tracking-[0.12em] text-[#B8C5D6]">
                        Sede Matriz
                      </span>
                    )}
                  </div>

                  <div className="space-y-4 text-base sm:text-lg text-[#E8EDF5]">
                    <p className="flex items-start gap-3">
                      <MapPin className="w-5 h-5 text-[#E2B94D] mt-1 shrink-0" />
                      <span>
                        {[branch.street, branch.number].filter(Boolean).join(', ')}
                        {branch.complement ? `, ${branch.complement}` : ''}
                        {branch.neighborhood ? ` · ${branch.neighborhood}` : ''}
                        {branch.city ? `, ${branch.city}` : ''}
                        {branch.state ? ` - ${branch.state}` : ''}
                        {branch.postalCode ? ` · CEP ${branch.postalCode}` : ''}
                      </span>
                    </p>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                      <a
                        href={branchWhatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2.5 text-[#F4D57B] font-semibold hover:underline tabular-nums"
                      >
                        <Phone className="w-4 h-4 shrink-0" />
                        <span>WhatsApp: {branchWhatsapp}</span>
                      </a>
                      {(branch.phone || displayPhone) && (
                        <span className="text-[#DCE4EE] tabular-nums">
                          Tel: {branch.phone || displayPhone}
                        </span>
                      )}
                    </div>

                    {(branch.email || displayEmail) && (
                      <p className="flex items-center gap-3">
                        <Mail className="w-5 h-5 text-[#E2B94D] shrink-0" />
                        <a
                          href={`mailto:${branch.email || displayEmail}`}
                          className="hover:underline"
                        >
                          {branch.email || displayEmail}
                        </a>
                      </p>
                    )}

                    <p className="flex items-center gap-3 text-[#DCE4EE]">
                      <Clock className="w-5 h-5 text-[#E2B94D] shrink-0" />
                      <span className="tabular-nums">
                        {branch.openingHours?.weekday || '08:00 às 19:00'}
                        {branch.openingHours?.saturday
                          ? ` · Sábados: ${branch.openingHours.saturday}`
                          : ''}
                      </span>
                    </p>
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row gap-3">
                    {onlineBookingEnabled && (
                      <button
                        type="button"
                        onClick={onOpenBookingPortal}
                        style={goldButtonStyle}
                        className="flex-1 inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-full text-[#0A1320] text-lg font-semibold transition-transform duration-200 hover:scale-[1.01] cursor-pointer"
                      >
                        <Calendar className="w-5 h-5 shrink-0" />
                        <span>Agende sua Consulta</span>
                        <ChevronRight className="w-5 h-5 shrink-0" />
                      </button>
                    )}
                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full border border-[#C89D3C]/55 text-[#F4D57B] hover:bg-white/5 text-base font-medium transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-4 h-4 shrink-0" />
                        <span>Ver Localização</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          RODAPÉ INSTITUCIONAL EXCLUSIVO
          ===================================================================== */}
      <footer
        className="py-12 px-5 sm:px-8 lg:px-12"
        style={{ backgroundColor: '#040D1B' }}
      >
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
          <div className="flex items-start gap-4">
            <NewtonMurebEmblem className="w-12 h-11 shrink-0 mt-0.5" />
            <div className="space-y-1 text-sm sm:text-base text-[#B8C5D6]">
              <strong className="block text-lg sm:text-xl text-[#F4D57B] font-semibold">
                {effectiveTemplate.footer.legalName ||
                  clinic.legalName ||
                  organization.name ||
                  CLINIC_OFFICIAL_DATA.legalName}
              </strong>
              <p className="tabular-nums">
                CNPJ: {effectiveTemplate.footer.documentNumber || clinic.documentNumber || CLINIC_OFFICIAL_DATA.cnpj}
                {' · '}
                Resp. Técnico: {effectiveTemplate.footer.technicalResponsible || `${CLINIC_OFFICIAL_DATA.physicianName} (${NEWTON_MUREB_CRM_DISPLAY})`}
              </p>
              <p className="text-sm text-[#8FA2BA]">
                {effectiveTemplate.footer.cnaeNote ||
                  `CNAE 86.30-5-01 · ${CLINIC_OFFICIAL_DATA.secondaryCnaes}`}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 text-sm sm:text-base text-[#B8C5D6] md:text-right">
            <p className="tabular-nums">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#F4D57B] hover:underline font-medium"
              >
                WhatsApp: {displayWhatsapp}
              </a>
              {displayPhone ? ` · Tel: ${displayPhone}` : ''}
            </p>
            {displayEmail && <p>{displayEmail}</p>}
            <p className="text-sm text-[#8FA2BA]">
              {effectiveTemplate.footer.copyrightText?.trim() ||
                `© ${new Date().getFullYear()} ${CLINIC_OFFICIAL_DATA.tradeName}. Todos os direitos reservados.`}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};
