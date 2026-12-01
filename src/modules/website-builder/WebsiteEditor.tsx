import React, { useState, useEffect, useMemo } from 'react';
import {
  Palette,
  Globe,
  Eye,
  Save,
  Check,
  Phone,
  Loader2,
  Upload,
  Trash2,
  Rocket,
  EyeOff,
  Copy,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  Plus,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Lock,
  Sparkles,
  Users,
  Stethoscope,
  Search,
  LayoutGrid,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  WebsiteConfig,
  ColorPalette,
  WebsiteTemplateConfig,
  ClinicDomain,
  WebsiteSectionKey,
  WebsiteHighlightItem,
  WebsiteTreatmentItem,
  WebsitePracticeAreaItem,
  WebsiteTeamMemberConfig,
} from '../../types';
import { StorageService } from '../../services/storage';
import { useTenant } from '../../contexts/TenantContext';
import { useAuth } from '../../contexts/AuthContext';
import {
  CUSTOM_DOMAIN_LIFECYCLE_META,
  applyTemplateToWebsiteConfig,
  deriveDomainLifecycleStatus,
  getClinicWebsitePublicUrl,
  invokeClinicDomainManager,
  isReservedNexclinSubdomain,
  mapDbClinicDomainRow,
  normalizeWebsiteSubdomainSlug,
  removeWebsiteMediaFromStorage,
  resolveEffectiveTemplateConfig,
  uploadWebsiteMediaToStorage,
  WebsiteMediaFolder,
} from '../../services/websiteTemplateService';

interface WebsiteEditorProps {
  onOpenPreview: () => void;
}

type EditorTab =
  | 'theme'
  | 'hero_about'
  | 'treatments'
  | 'team_contact'
  | 'sections_seo'
  | 'domains';

export const WebsiteEditor: React.FC<WebsiteEditorProps> = ({ onOpenPreview }) => {
  const { clinic, organization, branches } = useTenant();
  const { canEditInMenu, canAdminMenu, isPlatformSuperAdmin } = useAuth();

  const canEditWebsite =
    canEditInMenu('website_builder') || canAdminMenu('website_builder') || isPlatformSuperAdmin;
  const canPublishWebsite =
    canAdminMenu('website_builder') || canEditInMenu('website_builder') || isPlatformSuperAdmin;

  const [activeTab, setActiveTab] = useState<EditorTab>('theme');
  const [config, setConfig] = useState<WebsiteConfig>(() => StorageService.getWebsite());
  const [template, setTemplate] = useState<WebsiteTemplateConfig>(() =>
    resolveEffectiveTemplateConfig({
      website: StorageService.getWebsite(),
      clinic,
      organization,
      branches,
      mode: 'draft',
    })
  );

  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Domain & Subdomain state
  const [subdomainInput, setSubdomainInput] = useState<string>(
    () => config.subdomain || config.slug || organization.slug || ''
  );
  const [subdomainAvailability, setSubdomainAvailability] = useState<{
    checked: boolean;
    available?: boolean;
    reason?: string;
    message?: string;
  }>({ checked: false });
  const [isCheckingSubdomain, setIsCheckingSubdomain] = useState(false);
  const [isClaimingSubdomain, setIsClaimingSubdomain] = useState(false);

  const [domains, setDomains] = useState<ClinicDomain[]>(() =>
    StorageService.getDomainsByClinic(clinic.id)
  );
  const [newCustomDomain, setNewCustomDomain] = useState('');
  const [isRegisteringDomain, setIsRegisteringDomain] = useState(false);
  const [domainActionId, setDomainActionId] = useState<string | null>(null);
  const [confirmDeleteDomainId, setConfirmDeleteDomainId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  useEffect(() => {
    let mounted = true;
    const syncLatest = async () => {
      const { website } = await StorageService.fetchWebsiteFromCloud({
        customDomain: config.customDomain,
        slug: organization.slug || config.slug,
        organizationId: organization.id,
      });
      if (!mounted) return;
      setConfig(website);
      setSubdomainInput(website.subdomain || website.slug || organization.slug || '');
      setTemplate(
        resolveEffectiveTemplateConfig({
          website,
          clinic,
          organization,
          branches,
          mode: 'draft',
        })
      );

      if (organization.id) {
        const res = await invokeClinicDomainManager<{ domains: Record<string, unknown>[] }>(
          'list_domains',
          { organizationId: organization.id }
        );
        if (mounted && res.success && Array.isArray(res.data?.domains)) {
          const mapped = res.data.domains.map((row) =>
            mapDbClinicDomainRow({ ...row, clinic_name: clinic.tradeName })
          );
          setDomains(mapped);
        } else if (mounted) {
          setDomains(StorageService.getDomainsByClinic(clinic.id));
        }
      }
    };
    void syncLatest();
    return () => {
      mounted = false;
    };
  }, [organization.id, organization.slug, clinic.id]);

  const palettes: Array<{ id: ColorPalette; name: string; colors: string[]; desc: string }> = [
    {
      id: 'azul-clinico',
      name: '1. Azul-Clínico',
      colors: ['#0f172a', '#0284c7', '#38bdf8', '#f8fafc'],
      desc: 'Azul-marinho, azul-claro e branco. Serenidade, rigor técnico e autoridade médica.',
    },
    {
      id: 'verde-saude',
      name: '2. Verde-Saúde',
      colors: ['#064e3b', '#059669', '#34d399', '#f0fdf4'],
      desc: 'Verde-escuro, verde-suave e branco. Saúde integral, prevenção e vitalidade.',
    },
    {
      id: 'elegancia',
      name: '3. Elegância',
      colors: ['#1c1917', '#b45309', '#f59e0b', '#fffbeb'],
      desc: 'Grafite, dourado suave e branco. Estética editorial para consultórios de referência.',
    },
    {
      id: 'minimalista',
      name: '4. Minimalista',
      colors: ['#334155', '#64748b', '#94a3b8', '#ffffff'],
      desc: 'Grafite, ardósia e branco puro. Estilo limpo e leitura clínica imediata.',
    },
    {
      id: 'natural',
      name: '5. Natural',
      colors: ['#365314', '#65a30d', '#a3e635', '#fefce8'],
      desc: 'Verde-oliva e tons orgânicos. Medicina integrativa e bem-estar.',
    },
  ];

  const publicUrl = useMemo(
    () => getClinicWebsitePublicUrl(config, domains),
    [config, domains]
  );

  const customWebsiteDomains = useMemo(
    () =>
      domains.filter(
        (d) =>
          !d.isSubdomain &&
          d.domainType !== 'app' &&
          d.domainType !== 'clinic_app' &&
          d.domainType !== 'booking' &&
          d.domainType !== 'clinic_booking'
      ),
    [domains]
  );

  const handleCopy = (value: string, id: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const handleMediaUpload = async (
    file: File | undefined,
    folder: WebsiteMediaFolder,
    key: string,
    previousUrl: string | undefined,
    onApplyUrl: (url: string) => void
  ) => {
    if (!file || !canEditWebsite) return;
    if (!organization.id) {
      showToast('error', 'Organização ativa não identificada para enviar mídia.');
      return;
    }

    setUploadingKey(key);
    const res = await uploadWebsiteMediaToStorage({
      file,
      organizationId: organization.id,
      folder,
    });
    setUploadingKey(null);

    if (!res.success || !res.url) {
      showToast('error', res.error || 'Falha no envio da imagem.');
      return;
    }

    onApplyUrl(res.url);
    if (previousUrl && previousUrl !== res.url) {
      void removeWebsiteMediaFromStorage(previousUrl, organization.id);
    }
    showToast('success', 'Imagem enviada! Lembre-se de salvar ou publicar o site.');
  };

  const handleMediaRemove = async (
    currentUrl: string | undefined,
    onClearUrl: () => void
  ) => {
    if (!canEditWebsite) return;
    if (currentUrl && organization.id) {
      await removeWebsiteMediaFromStorage(currentUrl, organization.id);
    }
    onClearUrl();
    showToast('success', 'Imagem removida do rascunho.');
  };

  const persistWebsite = async (target: 'draft' | 'publish' | 'unpublish') => {
    if (!canEditWebsite) {
      showToast('error', 'Seu perfil possui acesso apenas de leitura ao construtor de site.');
      return;
    }

    const busySetter = target === 'draft' ? setIsSaving : setIsPublishing;
    busySetter(true);

    let nextWebsite: WebsiteConfig;
    if (target === 'unpublish') {
      nextWebsite = {
        ...applyTemplateToWebsiteConfig(config, template, 'draft'),
        isPublished: false,
        unpublishedAt: new Date().toISOString(),
      };
    } else {
      nextWebsite = applyTemplateToWebsiteConfig(
        config,
        template,
        target === 'publish' ? 'publish' : 'draft'
      );
    }

    nextWebsite = {
      ...nextWebsite,
      organizationId: nextWebsite.organizationId || organization.id,
      clinicId: nextWebsite.clinicId || clinic.id,
      slug: nextWebsite.slug || normalizeWebsiteSubdomainSlug(subdomainInput) || organization.slug || '',
      subdomain: normalizeWebsiteSubdomainSlug(subdomainInput) || nextWebsite.subdomain,
    };

    const result = await StorageService.saveWebsiteToCloud(nextWebsite, {
      publishAction:
        target === 'publish'
          ? 'published'
          : target === 'unpublish'
            ? 'unpublished'
            : 'draft_saved',
    });

    setConfig(result.website);
    busySetter(false);

    if (result.error) {
      showToast(
        'error',
        `Alterações aplicadas localmente, mas houve erro ao sincronizar: ${result.error}`
      );
      return;
    }

    if (target === 'publish') {
      showToast('success', 'Site publicado no ar com sucesso!');
    } else if (target === 'unpublish') {
      showToast('success', 'Site retirado do ar. Apenas o rascunho interno permanece salvo.');
    } else {
      showToast('success', 'Rascunho salvo com sucesso (o site publicado não foi alterado).');
    }
  };

  const handleCheckSubdomain = async () => {
    const clean = normalizeWebsiteSubdomainSlug(subdomainInput);
    setSubdomainInput(clean);
    if (!clean || clean.length < 3) {
      setSubdomainAvailability({
        checked: true,
        available: false,
        reason: 'INVALID_FORMAT',
        message: 'Informe ao menos 3 caracteres (letras minúsculas, números ou hífen).',
      });
      return;
    }
    if (isReservedNexclinSubdomain(clean)) {
      setSubdomainAvailability({
        checked: true,
        available: false,
        reason: 'RESERVED',
        message: `O subdomínio "${clean}.nexclin.com.br" é reservado pela plataforma.`,
      });
      return;
    }

    setIsCheckingSubdomain(true);
    const res = await invokeClinicDomainManager<{
      available: boolean;
      reason?: string;
      message?: string;
    }>('check_subdomain_availability', {
      organizationId: organization.id,
      subdomain: clean,
    });
    setIsCheckingSubdomain(false);

    if (!res.success || !res.data) {
      setSubdomainAvailability({
        checked: true,
        available: false,
        message: res.error || 'Não foi possível validar o subdomínio.',
      });
      return;
    }

    setSubdomainAvailability({
      checked: true,
      available: Boolean(res.data.available),
      reason: res.data.reason,
      message:
        res.data.message ||
        (res.data.available
          ? `Subdomínio ${clean}.nexclin.com.br disponível!`
          : 'Subdomínio indisponível.'),
    });
  };

  const handleClaimSubdomain = async () => {
    const clean = normalizeWebsiteSubdomainSlug(subdomainInput);
    setSubdomainInput(clean);
    if (!clean || clean.length < 3 || isReservedNexclinSubdomain(clean)) {
      showToast('error', 'Informe um subdomínio válido e não reservado.');
      return;
    }

    setIsClaimingSubdomain(true);
    const res = await invokeClinicDomainManager<{
      subdomain: string;
      domain?: Record<string, unknown>;
    }>('claim_subdomain', {
      organizationId: organization.id,
      clinicId: clinic.id,
      subdomain: clean,
    });
    setIsClaimingSubdomain(false);

    if (!res.success) {
      showToast('error', res.error || 'Não foi possível vincular este subdomínio.');
      return;
    }

    const updated = { ...config, subdomain: clean, slug: config.slug || clean };
    setConfig(updated);
    StorageService.updateWebsite(updated);
    setSubdomainAvailability({
      checked: true,
      available: true,
      message: `Subdomínio ativo em https://${clean}.nexclin.com.br`,
    });

    const listRes = await invokeClinicDomainManager<{ domains: Record<string, unknown>[] }>(
      'list_domains',
      { organizationId: organization.id }
    );
    if (listRes.success && Array.isArray(listRes.data?.domains)) {
      setDomains(
        listRes.data.domains.map((row) =>
          mapDbClinicDomainRow({ ...row, clinic_name: clinic.tradeName })
        )
      );
    }

    showToast('success', `Subdomínio https://${clean}.nexclin.com.br vinculado com sucesso!`);
  };

  const refreshDomainsFromCloud = async () => {
    if (!organization.id) return;
    const listRes = await invokeClinicDomainManager<{ domains: Record<string, unknown>[] }>(
      'list_domains',
      { organizationId: organization.id }
    );
    if (listRes.success && Array.isArray(listRes.data?.domains)) {
      const mapped = listRes.data.domains.map((row) =>
        mapDbClinicDomainRow({ ...row, clinic_name: clinic.tradeName })
      );
      setDomains(mapped);
    }
  };

  const handleRegisterCustomDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCustomDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!clean || !clean.includes('.')) {
      showToast('error', 'Informe um domínio próprio válido (ex: www.suaclinica.com.br).');
      return;
    }

    setIsRegisteringDomain(true);
    const res = await invokeClinicDomainManager<{ domain: Record<string, unknown> }>(
      'register_custom_domain',
      {
        organizationId: organization.id,
        clinicId: clinic.id,
        domain: clean,
        domainType: 'custom_website',
      }
    );
    setIsRegisteringDomain(false);

    if (!res.success) {
      showToast('error', res.error || 'Falha ao cadastrar domínio personalizado.');
      return;
    }

    setNewCustomDomain('');
    await refreshDomainsFromCloud();
    showToast(
      'success',
      `Domínio ${clean} registrado! Publique os registros DNS e TXT abaixo antes de validar.`
    );
  };

  const handleVerifyDomainDns = async (domain: ClinicDomain) => {
    setDomainActionId(domain.id);
    const res = await invokeClinicDomainManager<{
      domain: Record<string, unknown>;
      message?: string;
    }>('verify_custom_domain_dns', {
      organizationId: organization.id,
      domainId: domain.id,
    });
    setDomainActionId(null);

    if (!res.success) {
      showToast('error', res.error || 'Falha ao verificar DNS.');
      return;
    }

    await refreshDomainsFromCloud();
    const updatedRow = res.data?.domain ? mapDbClinicDomainRow(res.data.domain) : null;
    const isOk = updatedRow?.isVerified;
    showToast(
      isOk ? 'success' : 'error',
      res.data?.message ||
        (isOk
          ? 'DNS verificado com sucesso!'
          : 'Registros DNS ainda não propagados ou com divergência.')
    );
  };

  const handleCheckDomainSsl = async (domain: ClinicDomain) => {
    setDomainActionId(domain.id);
    const res = await invokeClinicDomainManager<{
      sslOk?: boolean;
      message?: string;
    }>('check_custom_domain_ssl', {
      organizationId: organization.id,
      domainId: domain.id,
    });
    setDomainActionId(null);

    if (!res.success) {
      showToast('error', res.error || 'Falha ao consultar certificado SSL/TLS.');
      return;
    }

    await refreshDomainsFromCloud();
    showToast(
      res.data?.sslOk ? 'success' : 'error',
      res.data?.message || 'Status do SSL atualizado.'
    );
  };

  const handleSetPrimaryDomainMode = async (
    mode: 'subdomain' | 'custom_domain',
    domainId?: string
  ) => {
    const res = await invokeClinicDomainManager('set_primary_domain', {
      organizationId: organization.id,
      primaryMode: mode,
      domainId,
    });
    if (!res.success) {
      showToast('error', res.error || 'Não foi possível definir o domínio principal.');
      return;
    }
    const nextConfig: WebsiteConfig = {
      ...config,
      primaryDomainMode: mode,
      ...(domainId
        ? { customDomain: domains.find((d) => d.id === domainId)?.domain || config.customDomain }
        : {}),
    };
    setConfig(nextConfig);
    StorageService.updateWebsite(nextConfig);
    await refreshDomainsFromCloud();
    showToast('success', 'Domínio principal atualizado com sucesso.');
  };

  const handleToggleDomainActive = async (domain: ClinicDomain) => {
    setDomainActionId(domain.id);
    const res = await invokeClinicDomainManager('toggle_domain_status', {
      organizationId: organization.id,
      domainId: domain.id,
      isActive: !domain.isActive,
    });
    setDomainActionId(null);
    if (!res.success) {
      showToast('error', res.error || 'Falha ao alterar status do domínio.');
      return;
    }
    await refreshDomainsFromCloud();
    showToast('success', domain.isActive ? 'Domínio pausado.' : 'Domínio reativado.');
  };

  const handleDeleteCustomDomain = async (domain: ClinicDomain) => {
    setDomainActionId(domain.id);
    const res = await invokeClinicDomainManager('remove_custom_domain', {
      organizationId: organization.id,
      domainId: domain.id,
    });
    setDomainActionId(null);
    setConfirmDeleteDomainId(null);
    if (!res.success) {
      showToast('error', res.error || 'Falha ao remover domínio.');
      return;
    }
    await refreshDomainsFromCloud();
    showToast('success', `Domínio ${domain.domain} removido.`);
  };

  const moveSection = (key: WebsiteSectionKey, direction: 'up' | 'down') => {
    const sorted = [...template.sections].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((s) => s.key === key);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return;
    const swapped = [...sorted];
    const tmp = swapped[idx];
    swapped[idx] = swapped[targetIdx];
    swapped[targetIdx] = tmp;
    const normalized = swapped.map((item, i) => ({ ...item, order: i + 1 }));
    setTemplate({ ...template, sections: normalized });
  };

  const tabs: Array<{ id: EditorTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'theme', label: 'Identidade & Tema', icon: Palette },
    { id: 'hero_about', label: 'Banner & Sobre', icon: Sparkles },
    { id: 'treatments', label: 'Serviços & Áreas', icon: Stethoscope },
    { id: 'team_contact', label: 'Equipe & Contato', icon: Users },
    { id: 'sections_seo', label: 'Seções & SEO', icon: Search },
    { id: 'domains', label: 'Subdomínio & Domínio', icon: Globe },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header + Publish Status Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                Site Institucional Multi-Tenant
              </h1>
              {config.isPublished ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Publicado no Ar {config.publishedVersion ? `· v${config.publishedVersion}` : ''}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                  <Clock className="w-3 h-3" />
                  Apenas Rascunho (Fora do Ar)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Edite com segurança no rascunho de <strong>{clinic.tradeName || organization.name}</strong> e publique quando estiver pronto.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenPreview}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition inline-flex items-center gap-1.5"
            >
              <Eye className="w-4 h-4" />
              <span>Pré-visualizar Rascunho</span>
            </button>

            <button
              type="button"
              disabled={isSaving || !canEditWebsite}
              onClick={() => void persistWebsite('draft')}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-xl transition inline-flex items-center gap-1.5"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>Salvar Rascunho</span>
            </button>

            {config.isPublished && canPublishWebsite && (
              <button
                type="button"
                disabled={isPublishing}
                onClick={() => void persistWebsite('unpublish')}
                className="px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-50 rounded-xl transition inline-flex items-center gap-1.5"
              >
                <EyeOff className="w-4 h-4" />
                <span>Retirar do Ar</span>
              </button>
            )}

            <button
              type="button"
              disabled={isPublishing || !canPublishWebsite}
              onClick={() => void persistWebsite('publish')}
              className="px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-xl shadow-xs transition inline-flex items-center gap-1.5"
            >
              {isPublishing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Rocket className="w-4 h-4" />
              )}
              <span>{config.isPublished ? 'Atualizar Site no Ar' : 'Publicar no Ar'}</span>
            </button>
          </div>
        </div>

        {/* Public URL Strip */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-500 font-medium">Endereço Público:</span>
            <code className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sky-800 font-semibold">
              {publicUrl}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(publicUrl, 'main_public_url')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-600 hover:bg-slate-100 border border-slate-200 transition"
            >
              {copiedId === 'main_public_url' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>Copiar</span>
            </button>
          </div>

          {config.isPublished && (
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline"
            >
              <span>Abrir site publicado</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100"
          >
            ×
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 min-w-[140px] px-3 py-2 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                active
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: IDENTIDADE & TEMA */}
      {activeTab === 'theme' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Paleta de Cores & Estilo Visual</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {palettes.map((p) => {
                const isSelected = template.theme.paletteName === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setTemplate({
                        ...template,
                        theme: { ...template.theme, paletteName: p.id },
                      })
                    }
                    className={`p-4 rounded-xl border-2 text-left transition text-xs space-y-2.5 ${
                      isSelected
                        ? 'border-sky-600 bg-sky-50/40 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-slate-900">
                      <span>{p.name}</span>
                      {isSelected && <span className="w-2 h-2 rounded-full bg-sky-600" />}
                    </div>
                    <div className="flex items-center gap-1.5 h-6">
                      {p.colors.map((c, i) => (
                        <div
                          key={i}
                          className="flex-1 h-full rounded-md border border-black/10"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-tight">{p.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Estilo do Cabeçalho</label>
                <select
                  value={template.theme.headerStyle || 'light'}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      theme: {
                        ...template.theme,
                        headerStyle: e.target.value as 'light' | 'dark',
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="light">Claro (Fundo Branco)</option>
                  <option value="dark">Escuro (Editorial Dark)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tipografia dos Títulos</label>
                <select
                  value={template.theme.fontPairing || 'clinical-sans'}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      theme: {
                        ...template.theme,
                        fontPairing: e.target.value as 'clinical-sans' | 'editorial-serif',
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="clinical-sans">Moderna Clínica (Sans-Serif)</option>
                  <option value="editorial-serif">Editorial Médica (Serif)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Alinhamento do Banner</label>
                <select
                  value={template.theme.heroAlignment || 'left'}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      theme: {
                        ...template.theme,
                        heroAlignment: e.target.value as 'left' | 'center',
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="left">Alinhado à Esquerda</option>
                  <option value="center">Centralizado</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900">Cabeçalho, Logotipo & Botões de Ação</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Logotipo exclusivo do site</span>
                  {template.header.customLogoUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleMediaRemove(template.header.customLogoUrl, () =>
                          setTemplate({
                            ...template,
                            header: { ...template.header, customLogoUrl: '' },
                          })
                        )
                      }
                      className="text-rose-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remover
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Opcional. Se não enviar uma arte específica, o site exibirá automaticamente o logotipo oficial salvo em Configurações da Clínica.
                </p>
                {template.header.customLogoUrl && (
                  <img
                    src={template.header.customLogoUrl}
                    alt="Logo do site"
                    className="h-14 object-contain bg-white p-2 rounded-lg border border-slate-200"
                  />
                )}
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer font-semibold">
                  {uploadingKey === 'header_logo' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 text-sky-600" />
                  )}
                  <span>Enviar PNG/JPG/WEBP (máx 5MB)</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleMediaUpload(
                        file,
                        'logo',
                        'header_logo',
                        template.header.customLogoUrl,
                        (url) =>
                          setTemplate((prev) => ({
                            ...prev,
                            header: { ...prev.header, customLogoUrl: url },
                          }))
                      );
                    }}
                  />
                </label>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Texto do Botão Principal (Header)</label>
                  <input
                    type="text"
                    value={template.header.ctaLabel}
                    onChange={(e) =>
                      setTemplate({
                        ...template,
                        header: { ...template.header, ctaLabel: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="font-semibold text-slate-800">Exibir nome ao lado da logo</span>
                  <input
                    type="checkbox"
                    checked={template.header.showClinicName !== false}
                    onChange={(e) =>
                      setTemplate({
                        ...template,
                        header: { ...template.header, showClinicName: e.target.checked },
                      })
                    }
                    className="w-4 h-4 text-sky-600 rounded"
                  />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="font-semibold text-slate-800">Exibir botão "Portal do Paciente"</span>
                  <input
                    type="checkbox"
                    checked={template.header.showPatientPortalButton !== false}
                    onChange={(e) =>
                      setTemplate({
                        ...template,
                        header: {
                          ...template.header,
                          showPatientPortalButton: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4 text-sky-600 rounded"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BANNER & SOBRE */}
      {activeTab === 'hero_about' && (
        <div className="space-y-6 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Banner Principal (Hero)</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Etiqueta Superior (Cidade / Destaque)</label>
                <input
                  type="text"
                  value={template.hero.eyebrow}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      hero: { ...template.hero, eyebrow: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Opacidade do Contraste ({template.hero.overlayOpacity ?? 65}%)
                </label>
                <input
                  type="range"
                  min={25}
                  max={90}
                  value={template.hero.overlayOpacity ?? 65}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      hero: { ...template.hero, overlayOpacity: Number(e.target.value) },
                    })
                  }
                  className="w-full mt-2"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Título Principal (Headline H1)</label>
              <input
                type="text"
                value={template.hero.headline}
                onChange={(e) =>
                  setTemplate({
                    ...template,
                    hero: { ...template.hero, headline: e.target.value },
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-medium"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Subtítulo Explicativo</label>
              <textarea
                rows={2}
                value={template.hero.subheadline}
                onChange={(e) =>
                  setTemplate({
                    ...template,
                    hero: { ...template.hero, subheadline: e.target.value },
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Botão Primário (Agendamento)</label>
                <input
                  type="text"
                  value={template.hero.primaryCtaLabel}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      hero: { ...template.hero, primaryCtaLabel: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Botão Secundário (Âncora)</label>
                <input
                  type="text"
                  value={template.hero.secondaryCtaLabel}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      hero: { ...template.hero, secondaryCtaLabel: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">Imagem de Fundo do Banner</span>
                {template.hero.bannerImageUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleMediaRemove(template.hero.bannerImageUrl, () =>
                        setTemplate({
                          ...template,
                          hero: { ...template.hero, bannerImageUrl: '' },
                        })
                      )
                    }
                    className="text-rose-600 hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover banner
                  </button>
                )}
              </div>
              {template.hero.bannerImageUrl && (
                <img
                  src={template.hero.bannerImageUrl}
                  alt="Banner Hero"
                  className="w-full max-h-44 object-cover rounded-xl border border-slate-200"
                />
              )}
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer font-semibold">
                {uploadingKey === 'hero_banner' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4 text-sky-600" />
                )}
                <span>Enviar Imagem do Banner (PNG/JPG/WEBP · máx 5MB)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleMediaUpload(
                      file,
                      'banners',
                      'hero_banner',
                      template.hero.bannerImageUrl,
                      (url) =>
                        setTemplate((prev) => ({
                          ...prev,
                          hero: { ...prev.hero, bannerImageUrl: url },
                        }))
                    );
                  }}
                />
              </label>
            </div>
          </div>

          {/* Apresentação & Compromisso Ético */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Apresentação, Imagem Institucional & Ética Médica</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Sobretítulo (Especialidade / Área)</label>
                <input
                  type="text"
                  value={template.about.eyebrow}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      about: { ...template.about, eyebrow: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Título da Apresentação</label>
                <input
                  type="text"
                  value={template.about.title}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      about: { ...template.about, title: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Texto Institucional da Clínica</label>
              <textarea
                rows={4}
                value={template.about.description}
                onChange={(e) =>
                  setTemplate({
                    ...template,
                    about: { ...template.about, description: e.target.value },
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg leading-relaxed"
              />
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">Foto Institucional (Consultório / Estrutura)</span>
                {template.about.imageUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleMediaRemove(template.about.imageUrl, () =>
                        setTemplate({
                          ...template,
                          about: { ...template.about, imageUrl: '' },
                        })
                      )
                    }
                    className="text-rose-600 hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover foto
                  </button>
                )}
              </div>
              {template.about.imageUrl && (
                <img
                  src={template.about.imageUrl}
                  alt="Foto institucional"
                  className="max-h-40 rounded-xl border border-slate-200 object-cover"
                />
              )}
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer font-semibold">
                {uploadingKey === 'about_image' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4 text-sky-600" />
                )}
                <span>Enviar Foto Institucional (PNG/JPG/WEBP · máx 5MB)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleMediaUpload(
                      file,
                      'sections',
                      'about_image',
                      template.about.imageUrl,
                      (url) =>
                        setTemplate((prev) => ({
                          ...prev,
                          about: { ...prev.about, imageUrl: url },
                        }))
                    );
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Título do Bloco Ético</label>
                <input
                  type="text"
                  value={template.about.ethicalTitle}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      about: { ...template.about, ethicalTitle: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Texto de Responsabilidade Médica (CFM/LGPD)</label>
                <textarea
                  rows={3}
                  value={template.about.ethicalText}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      about: { ...template.about, ethicalText: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900">Pilares & Diferenciais ({template.about.highlights.length})</h4>
                <button
                  type="button"
                  onClick={() => {
                    const nextItem: WebsiteHighlightItem = {
                      id: `hl_${Date.now()}`,
                      title: 'Novo Diferencial',
                      description: 'Descreva este diferencial da clínica.',
                      icon: 'sparkles',
                    };
                    setTemplate({
                      ...template,
                      about: {
                        ...template.about,
                        highlights: [...template.about.highlights, nextItem],
                      },
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Pilar
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {template.about.highlights.map((hl, idx) => (
                  <div key={hl.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={hl.icon}
                        onChange={(e) => {
                          const next = [...template.about.highlights];
                          next[idx] = { ...hl, icon: e.target.value as WebsiteHighlightItem['icon'] };
                          setTemplate({ ...template, about: { ...template.about, highlights: next } });
                        }}
                        className="px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                      >
                        <option value="stethoscope">Estetoscópio</option>
                        <option value="activity">Atividade</option>
                        <option value="shield">Escudo</option>
                        <option value="sparkles">Destaque</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const next = template.about.highlights.filter((_, i) => i !== idx);
                          setTemplate({ ...template, about: { ...template.about, highlights: next } });
                        }}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={hl.title}
                      onChange={(e) => {
                        const next = [...template.about.highlights];
                        next[idx] = { ...hl, title: e.target.value };
                        setTemplate({ ...template, about: { ...template.about, highlights: next } });
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold bg-white"
                    />
                    <textarea
                      rows={3}
                      value={hl.description}
                      onChange={(e) => {
                        const next = [...template.about.highlights];
                        next[idx] = { ...hl, description: e.target.value };
                        setTemplate({ ...template, about: { ...template.about, highlights: next } });
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TRATAMENTOS & ÁREAS DE ATUAÇÃO */}
      {activeTab === 'treatments' && (
        <div className="space-y-6 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Tratamentos & Serviços Exibidos</h3>
                <p className="text-[11px] text-slate-500">
                  Combine automaticamente os serviços cadastrados na clínica ou crie cartões editoriais próprios com fotos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const item: WebsiteTreatmentItem = {
                    id: `tr_${Date.now()}`,
                    title: 'Novo Tratamento / Protocolo',
                    description: 'Descrição clínica clara voltada ao paciente.',
                    durationLabel: '40 min',
                    enabled: true,
                  };
                  setTemplate({
                    ...template,
                    treatments: {
                      ...template.treatments,
                      items: [...template.treatments.items, item],
                    },
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Card Personalizado
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Sobretítulo</label>
                <input
                  type="text"
                  value={template.treatments.eyebrow}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      treatments: { ...template.treatments, eyebrow: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Título da Seção</label>
                <input
                  type="text"
                  value={template.treatments.title}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      treatments: { ...template.treatments, title: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Origem dos Cards</label>
                <select
                  value={template.treatments.mode}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      treatments: {
                        ...template.treatments,
                        mode: e.target.value as 'services_and_custom' | 'custom_only',
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="services_and_custom">Serviços da Clínica + Personalizados</option>
                  <option value="custom_only">Somente Cards Personalizados</option>
                </select>
              </div>
            </div>

            {template.treatments.items.length > 0 && (
              <div className="space-y-3 pt-2">
                {template.treatments.items.map((item, idx) => (
                  <div key={item.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={item.enabled}
                          onChange={(e) => {
                            const next = [...template.treatments.items];
                            next[idx] = { ...item, enabled: e.target.checked };
                            setTemplate({
                              ...template,
                              treatments: { ...template.treatments, items: next },
                            });
                          }}
                        />
                        <span>Exibir no site</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.imageUrl && organization.id) {
                            void removeWebsiteMediaFromStorage(item.imageUrl, organization.id);
                          }
                          const next = template.treatments.items.filter((_, i) => i !== idx);
                          setTemplate({
                            ...template,
                            treatments: { ...template.treatments, items: next },
                          });
                        }}
                        className="text-rose-600 hover:underline inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remover
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={item.title}
                        placeholder="Nome do procedimento"
                        onChange={(e) => {
                          const next = [...template.treatments.items];
                          next[idx] = { ...item, title: e.target.value };
                          setTemplate({
                            ...template,
                            treatments: { ...template.treatments, items: next },
                          });
                        }}
                        className="px-3 py-2 border border-slate-300 rounded-lg bg-white font-semibold"
                      />
                      <input
                        type="text"
                        value={item.durationLabel || ''}
                        placeholder="Duração (ex: 50 min)"
                        onChange={(e) => {
                          const next = [...template.treatments.items];
                          next[idx] = { ...item, durationLabel: e.target.value };
                          setTemplate({
                            ...template,
                            treatments: { ...template.treatments, items: next },
                          });
                        }}
                        className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                      <input
                        type="text"
                        value={item.tag || ''}
                        placeholder="Tag (ex: Destaque)"
                        onChange={(e) => {
                          const next = [...template.treatments.items];
                          next[idx] = { ...item, tag: e.target.value };
                          setTemplate({
                            ...template,
                            treatments: { ...template.treatments, items: next },
                          });
                        }}
                        className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={item.description}
                      onChange={(e) => {
                        const next = [...template.treatments.items];
                        next[idx] = { ...item, description: e.target.value };
                        setTemplate({
                          ...template,
                          treatments: { ...template.treatments, items: next },
                        });
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Áreas de Atuação */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Áreas de Atuação / Especialidades</h3>
                <p className="text-[11px] text-slate-500">
                  Ative a seção na aba "Seções & SEO" para exibir estas áreas na página inicial.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const item: WebsitePracticeAreaItem = {
                    id: `pa_${Date.now()}`,
                    title: 'Nova Especialidade',
                    description: 'Abordagem médica detalhada para esta especialidade.',
                    enabled: true,
                  };
                  setTemplate({
                    ...template,
                    practiceAreas: {
                      ...template.practiceAreas,
                      items: [...template.practiceAreas.items, item],
                    },
                  });
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 text-white font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Área
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {template.practiceAreas.items.map((area, idx) => (
                <div key={area.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={area.enabled}
                        onChange={(e) => {
                          const next = [...template.practiceAreas.items];
                          next[idx] = { ...area, enabled: e.target.checked };
                          setTemplate({
                            ...template,
                            practiceAreas: { ...template.practiceAreas, items: next },
                          });
                        }}
                      />
                      <span>Ativo</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const next = template.practiceAreas.items.filter((_, i) => i !== idx);
                        setTemplate({
                          ...template,
                          practiceAreas: { ...template.practiceAreas, items: next },
                        });
                      }}
                      className="text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={area.title}
                    onChange={(e) => {
                      const next = [...template.practiceAreas.items];
                      next[idx] = { ...area, title: e.target.value };
                      setTemplate({
                        ...template,
                        practiceAreas: { ...template.practiceAreas, items: next },
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  />
                  <textarea
                    rows={2}
                    value={area.description}
                    onChange={(e) => {
                      const next = [...template.practiceAreas.items];
                      next[idx] = { ...area, description: e.target.value };
                      setTemplate({
                        ...template,
                        practiceAreas: { ...template.practiceAreas, items: next },
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: EQUIPE, CONTATO & RODAPÉ */}
      {activeTab === 'team_contact' && (
        <div className="space-y-6 text-xs">
          {/* Equipe */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Corpo Clínico & Fotos da Equipe</h3>
                <p className="text-[11px] text-slate-500">
                  Os profissionais ativos da clínica são exibidos automaticamente. Adicione perfis extras ou fotos exclusivas para o site abaixo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const member: WebsiteTeamMemberConfig = {
                    id: `tm_${Date.now()}`,
                    fullName: 'Novo Profissional',
                    roleTitle: 'Médico(a) Especialista',
                    councilNumber: '',
                    specialty: '',
                    bio: 'Formação e abordagem clínica.',
                    photoUrl: '',
                    enabled: true,
                    order: template.team.members.length + 1,
                  };
                  setTemplate({
                    ...template,
                    team: { ...template.team, members: [...template.team.members, member] },
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Card de Profissional
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Sobretítulo</label>
                <input
                  type="text"
                  value={template.team.eyebrow}
                  onChange={(e) =>
                    setTemplate({ ...template, team: { ...template.team, eyebrow: e.target.value } })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Título</label>
                <input
                  type="text"
                  value={template.team.title}
                  onChange={(e) =>
                    setTemplate({ ...template, team: { ...template.team, title: e.target.value } })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Origem da Equipe</label>
                <select
                  value={template.team.displayMode}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      team: {
                        ...template.team,
                        displayMode: e.target.value as 'directory_and_custom' | 'custom_only',
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="directory_and_custom">Cadastro da Clínica + Extras</option>
                  <option value="custom_only">Somente Cards do Editor</option>
                </select>
              </div>
            </div>

            {template.team.members.map((member, idx) => (
              <div key={member.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 font-bold">
                    <input
                      type="checkbox"
                      checked={member.enabled}
                      onChange={(e) => {
                        const next = [...template.team.members];
                        next[idx] = { ...member, enabled: e.target.checked };
                        setTemplate({ ...template, team: { ...template.team, members: next } });
                      }}
                    />
                    <span>Visível no site</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (member.photoUrl && organization.id) {
                        void removeWebsiteMediaFromStorage(member.photoUrl, organization.id);
                      }
                      const next = template.team.members.filter((_, i) => i !== idx);
                      setTemplate({ ...template, team: { ...template.team, members: next } });
                    }}
                    className="text-rose-600 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <input
                    type="text"
                    value={member.fullName}
                    placeholder="Nome completo"
                    onChange={(e) => {
                      const next = [...template.team.members];
                      next[idx] = { ...member, fullName: e.target.value };
                      setTemplate({ ...template, team: { ...template.team, members: next } });
                    }}
                    className="px-3 py-2 border border-slate-300 rounded-lg bg-white font-semibold"
                  />
                  <input
                    type="text"
                    value={member.councilNumber || ''}
                    placeholder="CRM / Registro"
                    onChange={(e) => {
                      const next = [...template.team.members];
                      next[idx] = { ...member, councilNumber: e.target.value };
                      setTemplate({ ...template, team: { ...template.team, members: next } });
                    }}
                    className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    type="text"
                    value={member.specialty || ''}
                    placeholder="Especialidade"
                    onChange={(e) => {
                      const next = [...template.team.members];
                      next[idx] = { ...member, specialty: e.target.value };
                      setTemplate({ ...template, team: { ...template.team, members: next } });
                    }}
                    className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <div className="flex items-center gap-2">
                    <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer font-semibold">
                      {uploadingKey === `prof_${member.id}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-sky-600" />
                      )}
                      <span>{member.photoUrl ? 'Trocar Foto' : 'Enviar Foto'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleMediaUpload(
                            file,
                            'professionals',
                            `prof_${member.id}`,
                            member.photoUrl,
                            (url) =>
                              setTemplate((prev) => {
                                const next = [...prev.team.members];
                                next[idx] = { ...next[idx], photoUrl: url };
                                return { ...prev, team: { ...prev.team, members: next } };
                              })
                          );
                        }}
                      />
                    </label>
                    {member.photoUrl && (
                      <img
                        src={member.photoUrl}
                        alt={member.fullName}
                        className="w-9 h-9 rounded-lg object-cover border border-slate-300"
                      />
                    )}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={member.bio}
                  onChange={(e) => {
                    const next = [...template.team.members];
                    next[idx] = { ...member, bio: e.target.value };
                    setTemplate({ ...template, team: { ...template.team, members: next } });
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            ))}
          </div>

          {/* Contato, Redes & Rodapé */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Phone className="w-4 h-4 text-sky-600" />
              Canais de Contato, Redes Sociais & Rodapé
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Telefone Principal</label>
                <input
                  type="text"
                  value={template.contact.phone}
                  onChange={(e) =>
                    setTemplate({ ...template, contact: { ...template.contact, phone: e.target.value } })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">WhatsApp Público</label>
                <input
                  type="text"
                  value={template.contact.whatsapp}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      contact: { ...template.contact, whatsapp: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">E-mail de Contato</label>
                <input
                  type="email"
                  value={template.contact.email}
                  onChange={(e) =>
                    setTemplate({ ...template, contact: { ...template.contact, email: e.target.value } })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Instagram</label>
                <input
                  type="url"
                  placeholder="https://instagram.com/..."
                  value={template.contact.socialLinks?.instagram || ''}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      contact: {
                        ...template.contact,
                        socialLinks: {
                          ...(template.contact.socialLinks || {}),
                          instagram: e.target.value,
                        },
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Facebook</label>
                <input
                  type="url"
                  placeholder="https://facebook.com/..."
                  value={template.contact.socialLinks?.facebook || ''}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      contact: {
                        ...template.contact,
                        socialLinks: {
                          ...(template.contact.socialLinks || {}),
                          facebook: e.target.value,
                        },
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">LinkedIn</label>
                <input
                  type="url"
                  placeholder="https://linkedin.com/..."
                  value={template.contact.socialLinks?.linkedin || ''}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      contact: {
                        ...template.contact,
                        socialLinks: {
                          ...(template.contact.socialLinks || {}),
                          linkedin: e.target.value,
                        },
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">YouTube</label>
                <input
                  type="url"
                  placeholder="https://youtube.com/..."
                  value={template.contact.socialLinks?.youtube || ''}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      contact: {
                        ...template.contact,
                        socialLinks: {
                          ...(template.contact.socialLinks || {}),
                          youtube: e.target.value,
                        },
                      },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Razão Social (Rodapé)</label>
                <input
                  type="text"
                  value={template.footer.legalName}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      footer: { ...template.footer, legalName: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">CNPJ (Rodapé)</label>
                <input
                  type="text"
                  value={template.footer.documentNumber || ''}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      footer: { ...template.footer, documentNumber: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Responsável Técnico (CRM)</label>
                <input
                  type="text"
                  value={template.footer.technicalResponsible || ''}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      footer: { ...template.footer, technicalResponsible: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <label className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <span className="font-bold text-slate-800 block">Agendamento Online Público Ativo</span>
                <span className="text-[11px] text-slate-500">
                  Habilita os botões de solicitação de consulta diretamente pelo site institucional.
                </span>
              </div>
              <input
                type="checkbox"
                checked={config.onlineBookingEnabled}
                onChange={(e) =>
                  setConfig({ ...config, onlineBookingEnabled: e.target.checked })
                }
                className="w-4 h-4 text-sky-600 rounded"
              />
            </label>
          </div>
        </div>
      )}

      {/* TAB 5: ORDEM DAS SEÇÕES & SEO */}
      {activeTab === 'sections_seo' && (
        <div className="space-y-6 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-sky-600" />
              Visibilidade e Ordem das Seções
            </h3>
            <div className="space-y-2">
              {[...template.sections]
                .sort((a, b) => a.order - b.order)
                .map((sec, idx, arr) => (
                  <div
                    key={sec.key}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <label className="flex items-center gap-2.5 font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={sec.enabled}
                        onChange={(e) => {
                          const next = template.sections.map((s) =>
                            s.key === sec.key ? { ...s, enabled: e.target.checked } : s
                          );
                          setTemplate({ ...template, sections: next });
                        }}
                        className="w-4 h-4 text-sky-600 rounded"
                      />
                      <span>
                        {idx + 1}. {sec.label}
                      </span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(sec.key, 'up')}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 disabled:opacity-40 hover:bg-slate-100"
                        title="Mover para cima"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === arr.length - 1}
                        onClick={() => moveSection(sec.key, 'down')}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 disabled:opacity-40 hover:bg-slate-100"
                        title="Mover para baixo"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Search className="w-4 h-4 text-sky-600" />
              SEO, Metadados & Compartilhamento Social
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Título SEO (Tag Title)</label>
                <input
                  type="text"
                  value={template.seo.title}
                  onChange={(e) =>
                    setTemplate({ ...template, seo: { ...template.seo, title: e.target.value } })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Domínio Canônico (Opcional)</label>
                <input
                  type="text"
                  placeholder="www.suaclinica.com.br"
                  value={template.seo.canonicalDomain || ''}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      seo: { ...template.seo, canonicalDomain: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Meta Description (Google / WhatsApp)</label>
              <textarea
                rows={2}
                value={template.seo.metaDescription}
                onChange={(e) =>
                  setTemplate({
                    ...template,
                    seo: { ...template.seo, metaDescription: e.target.value },
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Palavras-chave (separadas por vírgula)</label>
              <input
                type="text"
                value={template.seo.keywords || ''}
                onChange={(e) =>
                  setTemplate({ ...template, seo: { ...template.seo, keywords: e.target.value } })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Favicon do Site</span>
                  {template.seo.faviconUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleMediaRemove(template.seo.faviconUrl, () =>
                          setTemplate({ ...template, seo: { ...template.seo, faviconUrl: '' } })
                        )
                      }
                      className="text-rose-600"
                    >
                      Remover
                    </button>
                  )}
                </div>
                {template.seo.faviconUrl && (
                  <img src={template.seo.faviconUrl} alt="Favicon" className="w-8 h-8 rounded object-contain" />
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 rounded-lg cursor-pointer font-semibold">
                  <Upload className="w-3.5 h-3.5 text-sky-600" />
                  <span>Enviar Favicon</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleMediaUpload(file, 'seo', 'seo_favicon', template.seo.faviconUrl, (url) =>
                        setTemplate((prev) => ({ ...prev, seo: { ...prev.seo, faviconUrl: url } }))
                      );
                    }}
                  />
                </label>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Imagem OpenGraph (Compartilhamento)</span>
                  {template.seo.ogImageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleMediaRemove(template.seo.ogImageUrl, () =>
                          setTemplate({ ...template, seo: { ...template.seo, ogImageUrl: '' } })
                        )
                      }
                      className="text-rose-600"
                    >
                      Remover
                    </button>
                  )}
                </div>
                {template.seo.ogImageUrl && (
                  <img src={template.seo.ogImageUrl} alt="OG" className="h-14 rounded object-cover" />
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 rounded-lg cursor-pointer font-semibold">
                  <Upload className="w-3.5 h-3.5 text-sky-600" />
                  <span>Enviar Imagem OG</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleMediaUpload(file, 'seo', 'seo_og', template.seo.ogImageUrl, (url) =>
                        setTemplate((prev) => ({ ...prev, seo: { ...prev.seo, ogImageUrl: url } }))
                      );
                    }}
                  />
                </label>
              </div>
            </div>

            <label className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
              <div>
                <span className="font-bold text-slate-800 block">Permitir indexação no Google (robots index/follow)</span>
                <span className="text-[11px] text-slate-500">
                  Pré-visualizações em rascunho aplicam automaticamente noindex.
                </span>
              </div>
              <input
                type="checkbox"
                checked={template.seo.robotsIndex !== false}
                onChange={(e) =>
                  setTemplate({ ...template, seo: { ...template.seo, robotsIndex: e.target.checked } })
                }
                className="w-4 h-4 text-sky-600 rounded"
              />
            </label>
          </div>
        </div>
      )}

      {/* TAB 6: SUBDOMÍNIO & DOMÍNIO PRÓPRIO */}
      {activeTab === 'domains' && (
        <div className="space-y-6 text-xs">
          {/* Subdomínio automático *.nexclin.com.br */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">1. Subdomínio Automático NexClin</h3>
                <p className="text-[11px] text-slate-500">
                  Todo cliente recebe um endereço gratuito pronto com HTTPS sob <code>*.nexclin.com.br</code>.
                </p>
              </div>
              {config.subdomain && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[11px]">
                  Ativo: {config.subdomain}.nexclin.com.br
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 flex items-center rounded-xl border border-slate-300 bg-slate-50 overflow-hidden focus-within:ring-2 focus-within:ring-sky-500">
                <span className="px-3 text-slate-500 font-mono">https://</span>
                <input
                  type="text"
                  value={subdomainInput}
                  onChange={(e) => {
                    setSubdomainInput(normalizeWebsiteSubdomainSlug(e.target.value));
                    setSubdomainAvailability({ checked: false });
                  }}
                  placeholder="sua-clinica"
                  className="flex-1 px-2 py-2.5 bg-white font-mono text-slate-900 font-semibold focus:outline-none"
                />
                <span className="px-3 text-slate-600 font-mono bg-slate-100 border-l border-slate-300 py-2.5">
                  .nexclin.com.br
                </span>
              </div>

              <button
                type="button"
                disabled={isCheckingSubdomain}
                onClick={() => void handleCheckSubdomain()}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5"
              >
                {isCheckingSubdomain ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Verificar</span>
              </button>

              <button
                type="button"
                disabled={isClaimingSubdomain}
                onClick={() => void handleClaimSubdomain()}
                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center justify-center gap-1.5"
              >
                {isClaimingSubdomain ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>Salvar Subdomínio</span>
              </button>
            </div>

            {subdomainAvailability.checked && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                  subdomainAvailability.available
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {subdomainAvailability.available ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{subdomainAvailability.message}</span>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
              <div>
                <span className="font-bold text-slate-800 block">Endereço Principal do Site</span>
                <span className="text-[11px] text-slate-500">
                  Define o link canônico exibido em SEO e botões de compartilhamento.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSetPrimaryDomainMode('subdomain')}
                  className={`px-3 py-1.5 rounded-lg border font-semibold ${
                    config.primaryDomainMode !== 'custom_domain'
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Usar Subdomínio NexClin
                </button>
              </div>
            </div>
          </div>

          {/* Domínio Personalizado */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">2. Domínio Próprio Personalizado</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Conecte seu domínio próprio (ex: <code>www.suaclinica.com.br</code>). A validação de propriedade (TXT), DNS (CNAME/A) e SSL é executada de forma real nos servidores públicos de DNS e TLS.
              </p>
            </div>

            <form onSubmit={(e) => void handleRegisterCustomDomain(e)} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newCustomDomain}
                onChange={(e) => setNewCustomDomain(e.target.value)}
                placeholder="Ex: www.suaclinica.com.br"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-slate-900 focus:ring-2 focus:ring-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isRegisteringDomain}
                className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold inline-flex items-center justify-center gap-1.5"
              >
                {isRegisteringDomain ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Adicionar Domínio Próprio</span>
              </button>
            </form>

            {customWebsiteDomains.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 flex items-center gap-3">
                <Globe className="w-5 h-5 text-slate-400 shrink-0" />
                <div>
                  <strong className="text-slate-800 block">
                    {CUSTOM_DOMAIN_LIFECYCLE_META.NOT_CONFIGURED.label}
                  </strong>
                  <span className="text-[11px]">
                    {CUSTOM_DOMAIN_LIFECYCLE_META.NOT_CONFIGURED.description}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {customWebsiteDomains.map((dom) => {
                  const status = deriveDomainLifecycleStatus(dom);
                  const meta = CUSTOM_DOMAIN_LIFECYCLE_META[status];
                  const txtHost = dom.txtRecordHost || `_nexclin-verification.${dom.domain}`;
                  const busy = domainActionId === dom.id;
                  const isApex = dom.domain.split('.').length <= 2 || !dom.domain.startsWith('www.');

                  return (
                    <div
                      key={dom.id}
                      className="p-5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-slate-900">
                              {dom.domain}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            {dom.isPrimary && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-900 text-white">
                                Principal
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">{meta.description}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleVerifyDomainDns(dom)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                            <span>Verificar DNS</span>
                          </button>

                          {dom.isVerified && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCheckDomainSsl(dom)}
                              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold inline-flex items-center gap-1.5"
                            >
                              <Lock className="w-3.5 h-3.5 text-sky-600" />
                              <span>Verificar SSL</span>
                            </button>
                          )}

                          {dom.isVerified && dom.isActive && !dom.isPrimary && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleSetPrimaryDomainMode('custom_domain', dom.id)
                              }
                              className="px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 font-semibold"
                            >
                              Definir Principal
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleDomainActive(dom)}
                            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-semibold"
                          >
                            {dom.isActive ? 'Pausar' : 'Reativar'}
                          </button>

                          {confirmDeleteDomainId === dom.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteCustomDomain(dom)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-bold"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDomainId(null)}
                                className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDomainId(dom.id)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                              title="Remover domínio"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Instruções reais de DNS (TXT + CNAME/A) */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                        <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5 font-mono text-[11px]">
                          <div className="flex items-center justify-between font-sans">
                            <span className="font-bold text-slate-900">1. Registro TXT de Propriedade</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(dom.verificationToken, `txt_${dom.id}`)}
                              className="text-sky-700 hover:underline inline-flex items-center gap-1"
                            >
                              {copiedId === `txt_${dom.id}` ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>Copiar Token</span>
                            </button>
                          </div>
                          <p>Tipo: <strong>TXT</strong></p>
                          <p className="break-all">Host/Nome: <strong>{txtHost}</strong></p>
                          <p className="break-all text-sky-800">Valor: <strong>{dom.verificationToken}</strong></p>
                        </div>

                        <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5 font-mono text-[11px]">
                          <div className="flex items-center justify-between font-sans">
                            <span className="font-bold text-slate-900">2. Apontamento de Tráfego</span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(
                                  isApex ? '76.76.21.21' : dom.expectedCname || 'cname.vercel-dns.com',
                                  `cname_${dom.id}`
                                )
                              }
                              className="text-sky-700 hover:underline inline-flex items-center gap-1"
                            >
                              {copiedId === `cname_${dom.id}` ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>Copiar Destino</span>
                            </button>
                          </div>
                          {isApex ? (
                            <>
                              <p>Tipo: <strong>A</strong> (Domínio raiz) ou CNAME (www)</p>
                              <p>Host/Nome: <strong>@</strong></p>
                              <p className="text-sky-800">Destino: <strong>76.76.21.21</strong></p>
                            </>
                          ) : (
                            <>
                              <p>Tipo: <strong>CNAME</strong></p>
                              <p>Host/Nome: <strong>{dom.domain.split('.')[0]}</strong></p>
                              <p className="text-sky-800">
                                Destino: <strong>{dom.expectedCname || 'cname.vercel-dns.com'}</strong>
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      {dom.lastError && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                          <span>{dom.lastError}</span>
                        </div>
                      )}

                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-4">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                          DNS: <strong className="text-slate-700">{dom.dnsStatus}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Lock className="w-3.5 h-3.5 text-slate-400" />
                          SSL: <strong className="text-slate-700">{dom.sslStatus}</strong>
                        </span>
                        {dom.lastDnsCheckAt && (
                          <span>
                            Última verificação DNS: {new Date(dom.lastDnsCheckAt).toLocaleString('pt-BR')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
