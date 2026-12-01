import React, { useState, useEffect } from 'react';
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
  User
} from 'lucide-react';
import { StorageService } from '../../services/storage';
import { getSupabase } from '../../services/supabaseClient';
import { WebsiteConfig, ColorPalette, Clinic, Branch, Professional, Service } from '../../types';
import { PatientPortal } from '../patient-portal/PatientPortal';
import { ClinicBrandLogo, CLINIC_OFFICIAL_DATA, isNewtonMurebTenant } from '../../components/ClinicBrandLogo';
import { DomainResolver, PRODUCTION_DOMAINS } from '../../services/domainResolver';
import { useTenant } from '../../contexts/TenantContext';

interface ClinicWebsitePreviewProps {
  onBackToPanel?: () => void;
  isProduction?: boolean;
}

export const ClinicWebsitePreview: React.FC<ClinicWebsitePreviewProps> = ({ onBackToPanel, isProduction = false }) => {
  const { tenantContext, organization, branches: tenantBranches } = useTenant();
  const [config, setConfig] = useState<WebsiteConfig>(() => StorageService.getWebsite());
  const [liveClinic, setLiveClinic] = useState<Clinic>(() => StorageService.getClinic());
  const [branches, setBranches] = useState<Branch[]>(() =>
    tenantBranches.length > 0 ? tenantBranches : StorageService.getBranches()
  );
  const [professionals, setProfessionals] = useState<Professional[]>(() =>
    StorageService.getProfessionals()
  );
  const [services, setServices] = useState<Service[]>(() => StorageService.getServices());
  const [isPatientPortalOpen, setIsPatientPortalOpen] = useState(false);

  useEffect(() => {
    if (tenantBranches.length > 0) {
      setBranches(tenantBranches);
    }
  }, [tenantBranches]);

  useEffect(() => {
    let mounted = true;

    const syncLocalSnapshots = (customWebsite?: WebsiteConfig, fetchedClinic?: Clinic) => {
      if (!mounted) return;
      if (customWebsite && customWebsite.paletteName) {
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
        typeof window !== 'undefined' ? window.location.hostname : '';
      const targetDomain =
        tenantContext.domain?.domain ||
        (currentHostname && !currentHostname.includes('localhost') ? currentHostname : '') ||
        config.customDomain;

      const { website, clinic: fetchedClinic } = await StorageService.fetchWebsiteFromCloud({
        customDomain: targetDomain,
        slug: organization.slug || config.slug,
        organizationId: tenantContext.organizationId || organization.id,
      });

      syncLocalSnapshots(website, fetchedClinic || undefined);
    };

    void loadWebsiteConfig();

    const handleWebsiteUpdated = (event?: Event) => {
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
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase) {
      channel = supabase
        .channel('public-website-live-sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'websites' },
          () => {
            void loadWebsiteConfig();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'clinics' },
          () => {
            void loadWebsiteConfig();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'branches' },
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
  }, [tenantContext.domain?.domain, tenantContext.organizationId, organization.slug, organization.id]);

  useEffect(() => {
    if (isProduction && config.title && typeof document !== 'undefined') {
      document.title = config.title;
    }
  }, [isProduction, config.title]);

  const clinic = liveClinic;
  const isMureb = isNewtonMurebTenant(organization, clinic);
  const hqBranch = branches.find((b) => b.isHeadquarters) || branches[0];
  const primaryProf = professionals[0];
  const clinicDisplayName =
    clinic.tradeName || clinic.legalName || organization.name || 'Clínica Médica';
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
  const displayPhone = config.contactPhone || clinic.phone || hqBranch?.phone || (isMureb ? CLINIC_OFFICIAL_DATA.phone : '');
  const displayWhatsapp = config.contactWhatsapp || clinic.whatsapp || hqBranch?.whatsapp || (isMureb ? CLINIC_OFFICIAL_DATA.whatsapp : '');
  const displayEmail = config.contactEmail || clinic.email || hqBranch?.email || (isMureb ? CLINIC_OFFICIAL_DATA.email : '');

  const handleOpenBookingPortal = () => {
    const clinicDomains = StorageService.getDomainsByClinic(clinic.id);
    const bookingDomain =
      clinicDomains.find((d) => d.domainType === 'clinic_booking' || d.domainType === 'booking')?.domain ||
      PRODUCTION_DOMAINS.CLINIC_BOOKING;

    if (DomainResolver.isRealProductionDomain()) {
      window.location.href = `https://${bookingDomain}`;
      return;
    }

    if (onBackToPanel) {
      onBackToPanel();
    }
    DomainResolver.setSimulatedDomain(bookingDomain);
  };

  // Theme styling definitions for the 5 palettes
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
          headerBg: 'bg-white text-emerald-950',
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
          headerBg: 'bg-stone-900 text-white',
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
          headerBg: 'bg-white text-slate-900',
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
          headerBg: 'bg-[#faf9f5] text-stone-900',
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
          headerBg: 'bg-white text-slate-900',
          badge: 'bg-sky-100 text-sky-800',
        };
    }
  };

  const theme = getThemeStyles(config.paletteName);

  return (
    <div className="min-h-screen bg-white text-slate-800 font-sans">
      
      {/* Floating Control Bar for Demo / Testing Palette (Only visible in editor preview) */}
      {!isProduction && onBackToPanel && (
        <div className="bg-slate-900 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 sticky top-0 z-30">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sky-400">Site Institucional:</span>
            <span className="text-slate-300 truncate max-w-xs sm:max-w-md">{config.title}</span>
            {config.customDomain && (
              <span className="text-slate-400 hidden sm:inline">({config.customDomain})</span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Paleta Ativa:</span>
              <select
                value={config.paletteName}
                onChange={(e) => {
                  const next = { ...config, paletteName: e.target.value as ColorPalette };
                  setConfig(next);
                  void StorageService.saveWebsiteToCloud(next);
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
              onClick={onBackToPanel}
              className="px-3 py-1 bg-white/10 hover:bg-white/20 text-white rounded-md transition font-medium"
            >
              Voltar ao Painel
            </button>
          </div>
        </div>
      )}

      {/* Website Top Bar */}
      <header className={`border-b border-slate-200/80 sticky ${!isProduction && onBackToPanel ? 'top-10' : 'top-0'} z-20 backdrop-blur-md ${theme.headerBg}`}>
        <div className="max-w-6xl mx-auto px-6 h-18 flex items-center justify-between gap-8">
          
          {/* Brand */}
          <div className="shrink-0">
            <ClinicBrandLogo
              variant={config.paletteName === 'elegancia' ? 'dark' : 'light'}
              layout="horizontal"
              size="sm"
              showSubtitle
              subtitle={specialtyLabel}
              clinic={clinic}
              organization={organization}
            />
          </div>

          {/* Navigation Links */}
          <nav
            className={`hidden md:flex items-center gap-7 text-xs font-semibold ${
              config.paletteName === 'elegancia' ? 'text-stone-300' : 'text-slate-600'
            }`}
          >
            <a
              href="#filosofia"
              className={`transition whitespace-nowrap ${
                config.paletteName === 'elegancia' ? 'hover:text-[#E5C158]' : 'hover:text-slate-900'
              }`}
            >
              Sobre & Filosofia
            </a>
            <a
              href="#tratamentos"
              className={`transition whitespace-nowrap ${
                config.paletteName === 'elegancia' ? 'hover:text-[#E5C158]' : 'hover:text-slate-900'
              }`}
            >
              Tratamentos
            </a>
            <a
              href="#corpo-clinico"
              className={`transition whitespace-nowrap ${
                config.paletteName === 'elegancia' ? 'hover:text-[#E5C158]' : 'hover:text-slate-900'
              }`}
            >
              {isMureb ? 'Dr. Newton Mureb' : 'Corpo Clínico'}
            </a>
            <a
              href="#unidades"
              className={`transition whitespace-nowrap ${
                config.paletteName === 'elegancia' ? 'hover:text-[#E5C158]' : 'hover:text-slate-900'
              }`}
            >
              {hqBranch?.city ? `Localização ${hqBranch.city}` : 'Unidades & Localização'}
            </a>
          </nav>

          {/* Action CTAs */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => setIsPatientPortalOpen(true)}
              className="px-3 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 border border-slate-300 rounded-xl transition flex items-center gap-1.5 bg-white shadow-2xs hover:bg-slate-50"
            >
              <User className="w-3.5 h-3.5 text-slate-500" />
              <span>Portal do Paciente</span>
            </button>

            {config.onlineBookingEnabled && (
              <button
                onClick={handleOpenBookingPortal}
                className={`px-4 py-2 text-xs font-bold rounded-xl shadow-xs transition whitespace-nowrap flex items-center gap-1.5 ${theme.primary}`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Agendar Consulta</span>
              </button>
            )}
          </div>

        </div>
      </header>

      {/* Hero Section */}
      <section className={`relative text-white py-24 sm:py-32 px-6 bg-gradient-to-b ${theme.heroGradient} overflow-hidden`}>
        <div className="max-w-5xl mx-auto space-y-6 relative z-10 text-center sm:text-left">
          
          <div
            className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-white/10 backdrop-blur-xs border ${
              isMureb
                ? 'text-[#E5C158] border-[#D4AF37]/30'
                : 'text-sky-200 border-white/20'
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 ${isMureb ? 'text-[#E5C158]' : 'text-sky-300'}`} />
            <span>
              {cityStateLabel}
              {displayWhatsapp ? ` · WhatsApp: ${displayWhatsapp}` : ''}
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight max-w-3xl">
            {config.heroHeadline || clinicDisplayName}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
            {config.heroSubheadline || clinic.institutionalBio || 'Atendimento médico humanizado e personalizado para sua saúde.'}
          </p>

          <div className="pt-4 flex flex-col sm:flex-row items-center gap-3">
            {config.onlineBookingEnabled && (
              <button
                onClick={handleOpenBookingPortal}
                className={`w-full sm:w-auto px-6 py-3.5 text-xs font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 ${theme.primary}`}
              >
                <Calendar className="w-4 h-4" />
                <span>Solicitar Agendamento Online</span>
              </button>
            )}
            <a
              href="#filosofia"
              className="w-full sm:w-auto px-6 py-3.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 rounded-xl transition border border-white/20 text-center"
            >
              Conhecer Nossa Abordagem
            </a>
          </div>

        </div>
      </section>

      {/* Filosofia & Abordagem Médica */}
      <section id="filosofia" className={`py-20 px-6 ${theme.lightBg}`}>
        <div className="max-w-5xl mx-auto space-y-12">
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <span className={`text-xs font-bold uppercase tracking-wider ${theme.primaryText}`}>
            {specialtyLabel}
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            {config.tagline || (isMureb ? 'Mais de 40 anos de experiência médica dedicados à saúde, bem-estar e longevidade.' : `Cuidado médico dedicado em ${clinicDisplayName}`)}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {config.aboutText || clinic.institutionalBio || (isMureb ? CLINIC_OFFICIAL_DATA.bio : 'Atendimento clínico estruturado com foco em prevenção, diagnóstico preciso e acompanhamento contínuo.')}
          </p>
        </div>

        {/* Pillars Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-xs ${theme.primary}`}>
              <Stethoscope className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">
              {isMureb ? 'Endocrinologia & Modulação Hormonal' : 'Avaliação Médica Especializada'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isMureb
                ? 'Investigação criteriosa das causas subjacentes dos distúrbios hormonais, tireoidianos e metabólicos com acompanhamento semanal individualizado.'
                : 'Consultas clínicas detalhadas com foco na investigação diagnóstica e plano terapêutico individualizado.'}
            </p>
          </div>

          <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-xs ${theme.primary}`}>
              <Activity className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">
              {isMureb ? 'Emagrecimento & Lipedema' : 'Prevenção & Diagnóstico Integrado'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isMureb
                ? 'Protocolos médicos para emagrecimento saudável, tratamentos injetáveis com análogos de GLP-1/GIP, manejo clínico do lipedema e avaliação por bioimpedância.'
                : 'Prontuário eletrônico integrado, solicitação de exames e acompanhamento contínuo da evolução de cada paciente.'}
            </p>
          </div>

          <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-xs ${theme.primary}`}>
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">
              {isMureb ? 'Longevidade & Assessoria 24/7' : 'Atendimento Humanizado & Ágil'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isMureb
                ? `Acompanhamento contínuo em soroterapia, hipertrofia, pós-bariátrica, fibromialgia e SOP com assessoria médica próxima via WhatsApp (${displayWhatsapp}).`
                : `Comunicação direta e acolhedora com a equipe da ${clinicDisplayName}${displayWhatsapp ? ` via WhatsApp (${displayWhatsapp})` : ''}.`}
            </p>
          </div>
        </div>

        {/* Ethical Transparency Box */}
        <div className={`p-6 rounded-2xl border text-xs space-y-2 ${theme.accentBg}`}>
          <h4 className="font-bold text-sm flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            <span>Compromisso Ético e Responsabilidade Médica (CFM)</span>
          </h4>
          <p className="leading-relaxed">
            {config.medicalApproach}
          </p>
        </div>
        </div>
      </section>

      {/* Tratamentos & Áreas de Atuação (12 Protocolos Oficiais) */}
      <section id="tratamentos" className="py-20 px-6 bg-white border-t border-slate-200">
        <div className="max-w-5xl mx-auto space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className={`text-xs font-bold uppercase tracking-wider ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`}>
              Áreas de Atuação Médica
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
              Tratamentos & Protocolos Especializados
            </h2>
            <p className="text-xs text-slate-500">
              Atendimento individualizado{hqBranch?.city ? ` em ${hqBranch.city}${hqBranch.state ? ` - ${hqBranch.state}` : ''}` : ''} com acompanhamento clínico contínuo.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {services.filter(s => s.isActive).map((srv) => (
              <div
                key={srv.id}
                className={`p-5 bg-slate-50 rounded-2xl border border-slate-200 transition flex flex-col justify-between space-y-4 ${
                  isMureb ? 'hover:border-[#D4AF37]/60' : 'hover:border-slate-300'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-slate-900 text-sm leading-snug">{srv.name}</h3>
                    <span className="text-[10px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 shrink-0 tabular-nums">
                      {srv.durationMinutes} min
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {srv.description || 'Avaliação e acompanhamento médico individualizado.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between text-xs">
                  <span className="text-[11px] font-medium text-slate-500">
                    Consulta Presencial{hqBranch?.city ? ` · ${hqBranch.city}` : ''}
                  </span>
                  <button
                    onClick={handleOpenBookingPortal}
                    className={`font-bold flex items-center gap-1 ${theme.primaryText} hover:underline`}
                  >
                    <span>Agendar</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Corpo Clínico Section */}
      <section id="corpo-clinico" className="py-20 px-6 bg-slate-50 border-y border-slate-200">
        <div className="max-w-4xl mx-auto space-y-10">
          
          <div className="text-center space-y-2">
            <span className={`text-xs font-bold uppercase tracking-wider ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`}>
              Responsável Técnico & Corpo Clínico
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">Atendimento Médico Direto</h2>
          </div>

          <div className="space-y-6">
            {professionals.length === 0 ? (
              <div className="p-8 bg-white rounded-3xl border border-slate-200 text-center text-xs text-slate-500">
                Corpo clínico cadastrado disponível no atendimento de {clinicDisplayName}.
              </div>
            ) : (
              professionals.map((p) => (
                <div key={p.id} className="p-8 bg-white rounded-3xl border border-slate-200 shadow-xs space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                    <div className="flex items-center gap-4">
                      {isMureb ? (
                        <ClinicBrandLogo variant="dark" layout="horizontal" size="md" clinic={clinic} organization={organization} />
                      ) : (
                        <div className="flex items-center gap-3">
                          <ClinicBrandLogo variant="light" layout="horizontal" size="sm" hideText clinic={clinic} organization={organization} />
                          <div>
                            <h3 className="text-lg font-extrabold text-slate-900">{p.fullName}</h3>
                            <p className="text-xs text-slate-500">{clinicDisplayName}</p>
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
                        {p.specialtyName || specialtyLabel}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {p.bio || (isMureb ? CLINIC_OFFICIAL_DATA.bio : `Atendimento médico com foco em excelência clínica em ${clinicDisplayName}.`)}
                  </p>

                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <MapPin className={`w-3.5 h-3.5 ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`} />
                      <span>
                        {cityStateLabel}
                        {displayWhatsapp ? ` · WhatsApp: ${displayWhatsapp}` : ''}
                      </span>
                    </span>
                    {config.onlineBookingEnabled && (
                      <button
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

      {/* Localização & Contato */}
      <section id="unidades" className="py-20 px-6 max-w-5xl mx-auto space-y-10">
        <div className="text-center space-y-2">
          <span className={`text-xs font-bold uppercase tracking-wider ${theme.primaryText}`}>Estrutura e Localização</span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            {hqBranch?.city ? `Atendimento em ${hqBranch.city}${hqBranch.state ? ` - ${hqBranch.state}` : ''}` : 'Nossas Unidades'}
          </h2>
        </div>

        <div className={`grid grid-cols-1 ${branches.length > 1 ? 'sm:grid-cols-2' : 'max-w-2xl mx-auto'} gap-6`}>
          {branches.map(b => (
            <div key={b.id} className={`p-6 bg-white rounded-2xl border ${theme.cardBorder} shadow-xs space-y-4`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-base text-slate-900">{b.name}</h3>
                {b.isHeadquarters && (
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded border shrink-0 ${theme.badge} ${theme.cardBorder}`}>
                    Sede Matriz
                  </span>
                )}
              </div>

              <div className="text-xs text-slate-600 space-y-2">
                <p className="flex items-start gap-2">
                  <MapPin className={`w-4 h-4 mt-0.5 shrink-0 ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`} />
                  <span>
                    {[b.street, b.number].filter(Boolean).join(', ')} {b.complement ? `(${b.complement})` : ''}
                    {b.neighborhood ? ` · ${b.neighborhood}` : ''}
                    {b.city ? `, ${b.city}` : ''}{b.state ? ` - ${b.state}` : ''}
                    {b.postalCode ? ` · CEP ${b.postalCode}` : ''}
                  </span>
                </p>
                {(displayPhone || b.phone || displayWhatsapp || b.whatsapp) && (
                  <p className="flex items-center gap-2">
                    <Phone className={`w-4 h-4 shrink-0 ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`} />
                    <span>
                      {(displayPhone || b.phone) ? `Telefone: ${displayPhone || b.phone}` : ''}
                      {(displayPhone || b.phone) && (displayWhatsapp || b.whatsapp) ? ' · ' : ''}
                      {(displayWhatsapp || b.whatsapp) ? `WhatsApp: ${displayWhatsapp || b.whatsapp}` : ''}
                    </span>
                  </p>
                )}
                {(displayEmail || b.email) && (
                  <p className="flex items-center gap-2">
                    <Mail className={`w-4 h-4 shrink-0 ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`} />
                    <span>{displayEmail || b.email}</span>
                  </p>
                )}
                <p className="flex items-center gap-2">
                  <Clock className={`w-4 h-4 shrink-0 ${isMureb ? 'text-[#9A7B2C]' : theme.primaryText}`} />
                  <span>{b.openingHours.weekday}{b.openingHours.saturday ? ` | ${b.openingHours.saturday}` : ''}</span>
                </p>
              </div>

              {config.onlineBookingEnabled && (
                <div className="pt-2">
                  <button
                    onClick={handleOpenBookingPortal}
                    className={`w-full py-2.5 text-xs font-bold rounded-xl text-center transition ${theme.primary}`}
                  >
                    {b.city ? `Solicitar Agendamento em ${b.city}` : 'Solicitar Agendamento'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer
        className={`bg-[#17191C] text-white py-12 px-6 border-t text-xs ${
          isMureb ? 'border-[#D4AF37]/30' : 'border-slate-800'
        }`}
      >
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-slate-400">
          <div className="space-y-1.5">
            <strong className={`block text-sm ${isMureb ? 'text-[#E5C158]' : 'text-white'}`}>
              {clinic.legalName || clinic.tradeName || organization.name || (isMureb ? CLINIC_OFFICIAL_DATA.legalName : 'Clínica Médica')}
            </strong>
            <p className="text-[11px] text-slate-300">
              {clinic.documentNumber ? `CNPJ: ${clinic.documentNumber}` : isMureb ? `CNPJ: ${CLINIC_OFFICIAL_DATA.cnpj}` : 'Unidade de Saúde'}
              {primaryProf
                ? ` · Resp. Técnico: ${primaryProf.fullName}${primaryProf.councilNumber ? ` (${primaryProf.councilNumber})` : ''}`
                : isMureb
                  ? ` · Resp. Técnico: ${CLINIC_OFFICIAL_DATA.physicianName} (${CLINIC_OFFICIAL_DATA.crm})`
                  : ''}
            </p>
            {(hqBranch?.street || isMureb) && (
              <p className="text-[10px] text-slate-400">
                {hqBranch?.street
                  ? `${hqBranch.street}${hqBranch.number ? `, ${hqBranch.number}` : ''}${hqBranch.complement ? `, ${hqBranch.complement}` : ''} · ${hqBranch.city} - ${hqBranch.state}${hqBranch.postalCode ? ` · CEP ${hqBranch.postalCode}` : ''}`
                  : `${CLINIC_OFFICIAL_DATA.street}, ${CLINIC_OFFICIAL_DATA.number}, ${CLINIC_OFFICIAL_DATA.complement} · ${CLINIC_OFFICIAL_DATA.city} - ${CLINIC_OFFICIAL_DATA.state} · CEP ${CLINIC_OFFICIAL_DATA.cep}`}
              </p>
            )}
            {isMureb && (
              <p className="text-[10px] text-slate-500">
                CNAE 86.30-5-01 · {CLINIC_OFFICIAL_DATA.secondaryCnaes}
              </p>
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
            <p>© {new Date().getFullYear()} {config.title || clinicDisplayName}. Todos os direitos reservados.</p>
          </div>
        </div>
      </footer>

      {/* Patient Portal Modal */}
      {isPatientPortalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-8">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-sky-400" />
                <span className="font-bold text-xs uppercase tracking-wider">
                  Portal do Paciente · {clinic.tradeName}
                </span>
              </div>
              <button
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
