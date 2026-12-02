import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Edit,
  Globe,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  BillingCycle,
  LicenseStatus,
  Plan,
  SaasAuditLog,
  SaasCheckoutIntent,
  SaasInvoice,
  SaasInvoiceStatus,
  SaasKiwifyPlanMapping,
  SaasPaymentWebhookEvent,
  WebhookProcessingStatus,
} from '../../types';
import {
  SaasAdminCloudService,
  SaasAdminTenantRecord,
  SuperAdminTransferStatusResult,
} from '../../services/saasCloudService';
import {
  calculatePlanCyclePricing,
  computeTrialLicenseState,
  formatBrl,
  sortPlansByCommercialOrder,
} from '../../services/saasCommercialUtils';
import { getSupabaseCredentials } from '../../services/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { DomainsManagement } from './DomainsManagement';
import {
  KiwifyMappingModal,
  ManualPaymentModal,
  OrganizationDetailModal,
  PlanDeleteConfirmModal,
  PlanEditorModal,
  ReconcileWebhookModal,
} from './SaasAdminModals';

interface SaasAdminDashboardProps {
  onSimulateDomain?: (domain: string) => void;
}

type AdminTab =
  | 'overview'
  | 'organizations'
  | 'licenses'
  | 'plans'
  | 'billing'
  | 'audit'
  | 'domains'
  | 'team';

type PeriodFilter = '7d' | '30d' | '90d' | 'all';
type LicenseFilter = 'ALL' | LicenseStatus | 'EXPIRING_SOON';

const STATUS_STYLE_MAP: Record<LicenseStatus, string> = {
  ATIVA: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  TESTE_ATIVO: 'bg-amber-50 text-amber-800 border-amber-200',
  TESTE_EXPIRADO: 'bg-rose-50 text-rose-800 border-rose-200',
  PAGAMENTO_PENDENTE: 'bg-sky-50 text-sky-800 border-sky-200',
  INADIMPLENTE: 'bg-rose-50 text-rose-800 border-rose-200',
  SUSPENSA: 'bg-slate-100 text-slate-700 border-slate-300',
  CANCELADA: 'bg-slate-100 text-slate-600 border-slate-300',
};

function isInsidePeriod(isoDate: string | undefined, period: PeriodFilter): boolean {
  if (period === 'all') return true;
  if (!isoDate) return false;
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return false;
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  return ts >= Date.now() - days * 24 * 60 * 60 * 1000;
}

export const SaasAdminDashboard: React.FC<SaasAdminDashboardProps> = ({
  onSimulateDomain,
}) => {
  const { impersonateClinic, refreshSessionProfile } = useAuth();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [tenants, setTenants] = useState<SaasAdminTenantRecord[]>([]);
  const [invoices, setInvoices] = useState<SaasInvoice[]>([]);
  const [auditLogs, setAuditLogs] = useState<SaasAuditLog[]>([]);
  const [kiwifyMappings, setKiwifyMappings] = useState<SaasKiwifyPlanMapping[]>([]);
  const [checkoutIntents, setCheckoutIntents] = useState<SaasCheckoutIntent[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<SaasPaymentWebhookEvent[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Filters
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('30d');
  const [overviewStatusFilter, setOverviewStatusFilter] = useState<LicenseFilter>('ALL');
  const [orgSearch, setOrgSearch] = useState('');
  const [orgStatusFilter, setOrgStatusFilter] = useState<LicenseFilter>('ALL');
  const [orgPlanFilter, setOrgPlanFilter] = useState<string>('ALL');
  const [orgCycleFilter, setOrgCycleFilter] = useState<'ALL' | BillingCycle>('ALL');
  const [licenseFilter, setLicenseFilter] = useState<LicenseFilter>('ALL');
  const [licensePlanFilter, setLicensePlanFilter] = useState<string>('ALL');
  const [licenseCycleFilter, setLicenseCycleFilter] = useState<'ALL' | BillingCycle>('ALL');
  const [billingSubTab, setBillingSubTab] = useState<'invoices' | 'mappings' | 'intents' | 'webhooks'>('invoices');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<'ALL' | SaasInvoiceStatus>('ALL');
  const [webhookStatusFilter, setWebhookStatusFilter] = useState<'ALL' | WebhookProcessingStatus>('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  // Modals
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<Plan | null>(null);
  const [togglingPlanId, setTogglingPlanId] = useState<string | null>(null);
  const [selectedTenant, setSelectedTenant] = useState<SaasAdminTenantRecord | null>(null);
  const [manualPaymentInvoice, setManualPaymentInvoice] = useState<SaasInvoice | null>(null);
  const [isManualPaymentOpen, setIsManualPaymentOpen] = useState(false);
  const [editingMapping, setEditingMapping] = useState<SaasKiwifyPlanMapping | null>(null);
  const [reconcilingEvent, setReconcilingEvent] = useState<SaasPaymentWebhookEvent | null>(null);

  // Platform Super Admin Identity Separation & Transfer state
  const [transferStatus, setTransferStatus] = useState<SuperAdminTransferStatusResult | null>(null);
  const [isLoadingTransferStatus, setIsLoadingTransferStatus] = useState(false);
  const [isInvitingSuperAdmin, setIsInvitingSuperAdmin] = useState(false);
  const [isFinalizingTransfer, setIsFinalizingTransfer] = useState(false);

  const loadSaasData = useCallback(async (): Promise<boolean> => {
    setIsLoading(true);
    setLoadError(null);
    const res = await SaasAdminCloudService.fetchDashboardData();
    if (!res.success || !res.data) {
      setLoadError(res.error || 'Erro ao carregar dados administrativos do servidor SaaS.');
      setIsLoading(false);
      return false;
    }
    setPlans(sortPlansByCommercialOrder(res.data.plans));
    setTenants(res.data.tenants);
    setInvoices(res.data.invoices);
    setAuditLogs(res.data.auditLogs);
    setKiwifyMappings(res.data.kiwifyMappings || []);
    setCheckoutIntents(res.data.checkoutIntents || []);
    setWebhookEvents(res.data.webhookEvents || []);
    setIsLoading(false);
    return true;
  }, []);

  useEffect(() => {
    void loadSaasData();
  }, [loadSaasData]);

  const showToast = async (msg: string) => {
    setErrorMessage(null);
    const refreshed = await loadSaasData();
    if (refreshed) {
      setFeedbackMessage(msg);
    } else {
      setFeedbackMessage(null);
      setErrorMessage('Alteração enviada, mas não foi possível confirmar a releitura no Supabase.');
    }
  };

  const handleOpenCreatePlan = () => {
    setEditingPlan({
      id: '',
      code: '',
      name: '',
      description: '',
      priceMonthly: 0,
      priceQuarterly: 0,
      priceYearly: 0,
      quarterlyDiscountPercent: 10,
      yearlyDiscountPercent: 20,
      displayOrder: Math.max(4, plans.length + 1),
      trialDays: 0,
      maxBranches: 1,
      maxUsers: 5,
      maxPatients: 1000,
      hasPatientSharing: false,
      hasWhatsAppAutomation: false,
      hasCustomWebsite: true,
      hasFinancialModule: true,
      hasAdvancedReports: false,
      isPopular: false,
      isActive: true,
    });
  };

  const handleToggleArchivePlan = async (plan: Plan) => {
    if (togglingPlanId) return;
    setErrorMessage(null);
    setFeedbackMessage(null);
    setTogglingPlanId(plan.id);
    try {
      const nextActive = !plan.isActive;
      const res = await SaasAdminCloudService.archivePlan(
        plan.id,
        nextActive,
        nextActive
          ? 'Plano reativado na Administração Geral SaaS'
          : 'Plano arquivado / desativado na Administração Geral SaaS'
      );
      if (!res.success) {
        if (res.notFound) {
          await loadSaasData();
        }
        setErrorMessage(res.error || 'Não foi possível alterar o status comercial do plano.');
        return;
      }
      await showToast(
        res.message ||
          (nextActive
            ? `Plano "${plan.name}" reativado para comercialização.`
            : `Plano "${plan.name}" arquivado preservando o histórico.`)
      );
    } finally {
      setTogglingPlanId(null);
    }
  };

  // Enrich tenants with canonical license calculation
  const enrichedTenants = useMemo(() => {
    return tenants.map((t) => {
      const state = computeTrialLicenseState(t.organization);
      return { ...t, licenseState: state };
    });
  }, [tenants]);

  const metrics = useMemo(() => {
    const filteredForCounts = enrichedTenants.filter((t) => {
      if (overviewStatusFilter === 'ALL') return true;
      if (overviewStatusFilter === 'EXPIRING_SOON') {
        return t.licenseState.isTrialActive && t.licenseState.daysRemaining <= 3;
      }
      return t.licenseState.licenseStatus === overviewStatusFilter;
    });

    const totalOrgs = enrichedTenants.length;
    const activePaidOrgs = enrichedTenants.filter((t) => {
      const hasPaidPlan = (t.plan?.priceMonthly || 0) > 0;
      return t.licenseState.licenseStatus === 'ATIVA' && hasPaidPlan;
    });
    const activeAllCount = enrichedTenants.filter(
      (t) => t.licenseState.licenseStatus === 'ATIVA'
    ).length;
    const activeTrialCount = enrichedTenants.filter(
      (t) => t.licenseState.licenseStatus === 'TESTE_ATIVO'
    ).length;
    const expiringTrialCount = enrichedTenants.filter(
      (t) => t.licenseState.isTrialActive && t.licenseState.daysRemaining <= 3
    ).length;
    const expiredTrialCount = enrichedTenants.filter(
      (t) => t.licenseState.licenseStatus === 'TESTE_EXPIRADO'
    ).length;
    const pendingPaymentCount = enrichedTenants.filter(
      (t) => t.licenseState.licenseStatus === 'PAGAMENTO_PENDENTE'
    ).length;
    const overdueCount = enrichedTenants.filter(
      (t) => t.licenseState.licenseStatus === 'INADIMPLENTE'
    ).length;
    const suspendedOrCancelledCount = enrichedTenants.filter(
      (t) =>
        t.licenseState.licenseStatus === 'SUSPENSA' ||
        t.licenseState.licenseStatus === 'CANCELADA'
    ).length;

    // MRR: exclusivamente assinaturas ATIVA com plano pago (normalizado mensal)
    const mrr = activePaidOrgs.reduce((acc, t) => {
      const plan = t.plan;
      if (!plan || plan.priceMonthly <= 0) return acc;
      const cycle = t.organization.billingCycle || 'monthly';
      const pricing = calculatePlanCyclePricing(
        plan,
        cycle === 'trial' ? 'monthly' : cycle
      );
      return acc + pricing.effectiveMonthly;
    }, 0);

    // Receita Recebida no Período: exclusivamente faturas status='paid' no período filtrado
    const receivedInPeriod = invoices
      .filter(
        (inv) =>
          inv.status === 'paid' && isInsidePeriod(inv.paidAt || inv.createdAt, periodFilter)
      )
      .reduce((acc, inv) => acc + inv.finalAmount, 0);

    const pendingInvoicesTotal = invoices
      .filter((inv) => inv.status === 'pending' || inv.status === 'overdue')
      .reduce((acc, inv) => acc + inv.finalAmount, 0);

    return {
      filteredForCounts,
      totalOrgs,
      activeAllCount,
      activePaidCount: activePaidOrgs.length,
      activeTrialCount,
      expiringTrialCount,
      expiredTrialCount,
      pendingPaymentCount,
      overdueCount,
      suspendedOrCancelledCount,
      mrr,
      receivedInPeriod,
      pendingInvoicesTotal,
    };
  }, [enrichedTenants, invoices, overviewStatusFilter, periodFilter]);

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    return enrichedTenants.filter((t) => {
      if (orgStatusFilter === 'EXPIRING_SOON') {
        if (!(t.licenseState.isTrialActive && t.licenseState.daysRemaining <= 3)) return false;
      } else if (orgStatusFilter !== 'ALL') {
        if (t.licenseState.licenseStatus !== orgStatusFilter) return false;
      }
      if (orgPlanFilter !== 'ALL') {
        const orgPlanCode = t.plan?.code || t.organization.planId;
        if (orgPlanCode !== orgPlanFilter && t.organization.planId !== orgPlanFilter) return false;
      }
      if (orgCycleFilter !== 'ALL') {
        const cycle = t.organization.billingCycle || 'trial';
        if (cycle !== orgCycleFilter) return false;
      }
      if (!q) return true;
      const haystack = [
        t.organization.name,
        t.organization.slug,
        t.organization.responsibleName,
        t.organization.contactEmail,
        t.clinic?.legalName,
        t.clinic?.tradeName,
        t.clinic?.documentNumber,
        t.subscription?.externalSubscriptionId,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedTenants, orgSearch, orgStatusFilter, orgPlanFilter, orgCycleFilter]);

  const filteredLicenses = useMemo(() => {
    return enrichedTenants.filter((t) => {
      if (licenseFilter === 'EXPIRING_SOON') {
        if (!(t.licenseState.isTrialActive && t.licenseState.daysRemaining <= 3)) return false;
      } else if (licenseFilter !== 'ALL') {
        if (t.licenseState.licenseStatus !== licenseFilter) return false;
      }
      if (licensePlanFilter !== 'ALL') {
        const orgPlanCode = t.plan?.code || t.organization.planId;
        if (orgPlanCode !== licensePlanFilter && t.organization.planId !== licensePlanFilter) return false;
      }
      if (licenseCycleFilter !== 'ALL') {
        const cycle = t.organization.billingCycle || 'trial';
        if (cycle !== licenseCycleFilter) return false;
      }
      return true;
    });
  }, [enrichedTenants, licenseFilter, licensePlanFilter, licenseCycleFilter]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (invoiceStatusFilter !== 'ALL' && inv.status !== invoiceStatusFilter) return false;
      return isInsidePeriod(inv.paidAt || inv.createdAt, periodFilter);
    });
  }, [invoices, invoiceStatusFilter, periodFilter]);

  const filteredWebhookEvents = useMemo(() => {
    if (webhookStatusFilter === 'ALL') return webhookEvents;
    return webhookEvents.filter((evt) => evt.processingStatus === webhookStatusFilter);
  }, [webhookEvents, webhookStatusFilter]);

  const unreconciledEventsCount = useMemo(
    () =>
      webhookEvents.filter(
        (evt) =>
          evt.processingStatus === 'unreconciled' ||
          evt.reconciliationStatus === 'unreconciled'
      ).length,
    [webhookEvents]
  );

  // Garante visualização das 6 combinações Plano Pago x Periodicidade para configuração Kiwify
  const resolvedKiwifyMappings = useMemo(() => {
    const paidPlans = plans.filter((p) => p.priceMonthly > 0 && p.code !== 'trial');
    const cycles: Array<'monthly' | 'quarterly' | 'yearly'> = ['monthly', 'quarterly', 'yearly'];
    const mapByKey = new Map<string, SaasKiwifyPlanMapping>();

    for (const m of kiwifyMappings) {
      mapByKey.set(`${m.planId}:${m.billingCycle}`, m);
    }

    const result: SaasKiwifyPlanMapping[] = [];
    for (const plan of paidPlans) {
      for (const cycle of cycles) {
        const key = `${plan.id}:${cycle}`;
        const existing = mapByKey.get(key);
        const calc = calculatePlanCyclePricing(plan, cycle);
        if (existing) {
          result.push({
            ...existing,
            planCode: existing.planCode || plan.code,
            planName: existing.planName || plan.name,
            expectedAmount: calc.finalPeriodAmount,
          });
        } else {
          result.push({
            id: `pending-${plan.id}-${cycle}`,
            planId: plan.id,
            planCode: plan.code,
            planName: plan.name,
            billingCycle: cycle,
            kiwifyProductId: null,
            kiwifyOfferId: null,
            kiwifyCheckoutUrl: null,
            expectedAmount: calc.finalPeriodAmount,
            isActive: false,
            notes: null,
          });
        }
      }
    }
    return result;
  }, [plans, kiwifyMappings]);

  const activeKiwifyMappingsCount = useMemo(
    () => resolvedKiwifyMappings.filter((m) => m.isActive && m.kiwifyOfferId && m.kiwifyCheckoutUrl).length,
    [resolvedKiwifyMappings]
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((log) =>
      [log.actorEmail, log.action, log.targetOrganizationName, log.reason, log.entity]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [auditLogs, auditSearch]);

  const loadTransferStatus = useCallback(async () => {
    setIsLoadingTransferStatus(true);
    try {
      const res = await SaasAdminCloudService.getSuperAdminTransferStatus();
      if (!res.success) {
        setErrorMessage(res.error || 'Falha ao consultar status do Super Administrador SaaS.');
        return;
      }
      setTransferStatus(res);
    } finally {
      setIsLoadingTransferStatus(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'team') {
      void loadTransferStatus();
    }
  }, [activeTab, loadTransferStatus]);

  const handleInviteNewSuperAdmin = async () => {
    setErrorMessage(null);
    setFeedbackMessage(null);
    setIsInvitingSuperAdmin(true);
    try {
      const res = await SaasAdminCloudService.inviteNewSuperAdmin();
      if (!res.success) {
        setErrorMessage(res.error || 'Não foi possível enviar o convite oficial.');
        return;
      }
      await loadTransferStatus();
      await loadSaasData();
      if (res.status === 'transferred') {
        await refreshSessionProfile();
      }
      setFeedbackMessage(
        res.message ||
          'Convite oficial enviado para beaverstraining@gmail.com via Supabase Auth.'
      );
    } finally {
      setIsInvitingSuperAdmin(false);
    }
  };

  const handleFinalizeTransfer = async () => {
    setErrorMessage(null);
    setFeedbackMessage(null);
    setIsFinalizingTransfer(true);
    try {
      const res = await SaasAdminCloudService.finalizeSuperAdminTransfer();
      if (!res.success) {
        setErrorMessage(res.error || 'Não foi possível concluir a transferência.');
        return;
      }
      await loadTransferStatus();
      await loadSaasData();
      await refreshSessionProfile();
      setFeedbackMessage(
        res.message ||
          'Transferência concluída com separação definitiva entre Plataforma SaaS e Clínica Dr. Newton Mureb.'
      );
    } finally {
      setIsFinalizingTransfer(false);
    }
  };

  const { url: supabaseUrl } = getSupabaseCredentials();
  const webhookEndpoint = supabaseUrl
    ? `${supabaseUrl}/functions/v1/nexclin-kiwify-ingest`
    : 'https://knmzzndugadmklzzgtaa.supabase.co/functions/v1/nexclin-kiwify-ingest';

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Dashboard Geral', icon: LayoutDashboard },
    { id: 'organizations', label: 'Organizações / Clientes', icon: Building2 },
    { id: 'licenses', label: 'Licenças', icon: KeyRound },
    { id: 'plans', label: 'Planos e Preços', icon: Sparkles },
    {
      id: 'billing',
      label:
        unreconciledEventsCount > 0
          ? `Financeiro & Kiwify (${unreconciledEventsCount})`
          : 'Financeiro & Kiwify',
      icon: CreditCard,
    },
    { id: 'audit', label: 'Histórico & Auditoria', icon: ClipboardList },
    { id: 'domains', label: 'Domínios & Sites', icon: Globe },
    { id: 'team', label: 'Super Admin SaaS', icon: Users },
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Privacy & Architecture Boundary Header */}
      <div className="p-4 bg-white rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 text-xs">
          <ShieldCheck className="w-5 h-5 text-purple-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <strong className="text-slate-900 block">
              NexClin Administração · Gestão Multi-Tenant
            </strong>
            <p className="text-slate-600">
              Controle comercial, assinaturas, licenças, faturas e auditoria. O administrador da plataforma não possui acesso aos prontuários clínicos dos pacientes.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={isLoading}
          onClick={() => void loadSaasData()}
          className="px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Atualizar Dados</span>
        </button>
      </div>

      {/* Feedback & Errors */}
      {feedbackMessage && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-semibold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{feedbackMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="text-emerald-700 font-bold"
          >
            ×
          </button>
        </div>
      )}

      {(errorMessage || loadError) && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            <span>{errorMessage || loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSaasData()}
            className="px-3 py-1 bg-white border border-rose-200 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav className="flex items-center gap-1.5 border-b border-slate-200 pb-2 overflow-x-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* TAB 1: DASHBOARD GERAL */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">Período da Receita:</span>
              <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1">
                {(
                  [
                    { id: '7d', label: '7 dias' },
                    { id: '30d', label: '30 dias' },
                    { id: '90d', label: '90 dias' },
                    { id: 'all', label: 'Todo período' },
                  ] as Array<{ id: PeriodFilter; label: string }>
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPeriodFilter(p.id)}
                    className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap ${
                      periodFilter === p.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">Filtrar Lista:</span>
              <select
                value={overviewStatusFilter}
                onChange={(e) => setOverviewStatusFilter(e.target.value as LicenseFilter)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos os status</option>
                <option value="ATIVA">Assinaturas Ativas</option>
                <option value="TESTE_ATIVO">Em Teste Gratuito</option>
                <option value="EXPIRING_SOON">Testes Vencendo (&le; 3 dias)</option>
                <option value="TESTE_EXPIRADO">Testes Expirados</option>
                <option value="PAGAMENTO_PENDENTE">Pagamento Pendente</option>
                <option value="INADIMPLENTE">Inadimplentes</option>
                <option value="SUSPENSA">Suspensas</option>
                <option value="CANCELADA">Canceladas</option>
              </select>
            </div>
          </div>

          {/* Primary Financial & Lifecycle KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-medium text-slate-500">
                MRR (Assinaturas Pagas Ativas)
              </span>
              <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                {isLoading ? '—' : `R$ ${formatBrl(metrics.mrr)}`}
              </div>
              <span className="text-[11px] text-slate-500 block mt-1 tabular-nums">
                {metrics.activePaidCount} assinaturas pagas ativas
              </span>
            </div>

            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-medium text-slate-500">
                Receita Recebida (Faturas Pagas)
              </span>
              <div className="mt-2 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {isLoading ? '—' : `R$ ${formatBrl(metrics.receivedInPeriod)}`}
              </div>
              <span className="text-[11px] text-slate-500 block mt-1">
                Somente faturas com status confirmado
              </span>
            </div>

            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-medium text-slate-500">
                Total de Organizações / Ativas
              </span>
              <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                {isLoading ? '—' : `${metrics.totalOrgs} / ${metrics.activeAllCount}`}
              </div>
              <span className="text-[11px] text-slate-500 block mt-1 tabular-nums">
                {metrics.suspendedOrCancelledCount} suspensas ou canceladas
              </span>
            </div>

            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-medium text-slate-500">
                Testes Ativos / Próx. Vencimento
              </span>
              <div className="mt-2 text-2xl font-extrabold text-amber-700 tabular-nums">
                {isLoading ? '—' : `${metrics.activeTrialCount} / ${metrics.expiringTrialCount}`}
              </div>
              <span className="text-[11px] text-slate-500 block mt-1 tabular-nums">
                {metrics.expiredTrialCount} testes expirados aguardando plano
              </span>
            </div>
          </div>

          {/* Secondary Status Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex items-center justify-between">
              <span className="text-slate-600">Ativas</span>
              <strong className="tabular-nums text-emerald-700">{metrics.activeAllCount}</strong>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex items-center justify-between">
              <span className="text-slate-600">Em Teste</span>
              <strong className="tabular-nums text-amber-700">{metrics.activeTrialCount}</strong>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex items-center justify-between">
              <span className="text-slate-600">Pgto Pendente</span>
              <strong className="tabular-nums text-sky-700">{metrics.pendingPaymentCount}</strong>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex items-center justify-between">
              <span className="text-slate-600">Inadimplentes</span>
              <strong className="tabular-nums text-rose-700">{metrics.overdueCount}</strong>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex items-center justify-between">
              <span className="text-slate-600">A Receber</span>
              <strong className="tabular-nums text-slate-900">
                R$ {formatBrl(metrics.pendingInvoicesTotal)}
              </strong>
            </div>
          </div>

          {/* Filtered Quick Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between text-xs">
              <h3 className="font-bold text-slate-900">
                Acompanhamento Prioritário de Clínicas ({metrics.filteredForCounts.length})
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('organizations')}
                className="text-purple-700 font-semibold hover:underline"
              >
                Ver tabela completa
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-4">Organização / Clínica</th>
                    <th className="py-2.5 px-4">Plano</th>
                    <th className="py-2.5 px-4">Licença</th>
                    <th className="py-2.5 px-4">Vencimento / Dias</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                        Carregando organizações...
                      </td>
                    </tr>
                  ) : metrics.filteredForCounts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Nenhuma organização encontrada para o filtro selecionado.
                      </td>
                    </tr>
                  ) : (
                    metrics.filteredForCounts.slice(0, 12).map((t) => (
                      <tr key={t.organization.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">
                            {t.clinic?.tradeName || t.organization.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {t.organization.responsibleName || '—'} ·{' '}
                            {t.organization.contactEmail || t.clinic?.email || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 font-medium">
                          {t.plan?.name || 'Sem plano'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              STATUS_STYLE_MAP[t.licenseState.licenseStatus]
                            }`}
                          >
                            {t.licenseState.badgeLabel}
                          </span>
                        </td>
                        <td className="py-3 px-4 tabular-nums text-slate-700">
                          {t.licenseState.formattedEndsAt}
                          {t.licenseState.isTrialActive && (
                            <span className="text-[11px] text-slate-500 ml-1.5">
                              ({t.licenseState.daysRemaining}d)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedTenant(t)}
                            className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold rounded-lg"
                          >
                            Gerenciar
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ORGANIZAÇÕES / CLIENTES */}
      {activeTab === 'organizations' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Buscar por clínica, responsável, e-mail, CNPJ ou assinatura..."
                value={orgSearch}
                onChange={(e) => setOrgSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={orgPlanFilter}
                onChange={(e) => setOrgPlanFilter(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos os planos</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.code}>
                    Plano: {p.name}
                  </option>
                ))}
              </select>

              <select
                value={orgCycleFilter}
                onChange={(e) => setOrgCycleFilter(e.target.value as 'ALL' | BillingCycle)}
                className="px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todas periodicidades</option>
                <option value="trial">Trial (10 dias)</option>
                <option value="monthly">Mensal</option>
                <option value="quarterly">Trimestral</option>
                <option value="yearly">Anual</option>
              </select>

              <select
                value={orgStatusFilter}
                onChange={(e) => setOrgStatusFilter(e.target.value as LicenseFilter)}
                className="px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos os status ({enrichedTenants.length})</option>
                <option value="ATIVA">Assinatura Ativa</option>
                <option value="TESTE_ATIVO">Teste Ativo</option>
                <option value="EXPIRING_SOON">Teste Vencendo (&le; 3 dias)</option>
                <option value="TESTE_EXPIRADO">Teste Expirado</option>
                <option value="PAGAMENTO_PENDENTE">Pagamento Pendente</option>
                <option value="INADIMPLENTE">Inadimplente</option>
                <option value="SUSPENSA">Suspensa</option>
                <option value="CANCELADA">Cancelada</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-3 px-4">Organização / Clínica</th>
                    <th className="py-3 px-4">Responsável & Contato</th>
                    <th className="py-3 px-4">Plano / Periodicidade</th>
                    <th className="py-3 px-4">Licença</th>
                    <th className="py-3 px-4">Cadastro / Vencimento</th>
                    <th className="py-3 px-4">Último Acesso</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrgs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        Nenhuma clínica encontrada.
                      </td>
                    </tr>
                  ) : (
                    filteredOrgs.map((t) => (
                      <tr key={t.organization.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">
                            {t.clinic?.legalName || t.organization.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {t.organization.slug} · {t.branchesCount} filiais · {t.activeUsersCount}{' '}
                            usuários
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-800">
                            {t.organization.responsibleName || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {t.organization.contactEmail || t.clinic?.email || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {t.plan?.name || 'Plano'}
                          </div>
                          <div className="text-[11px] text-slate-500 uppercase font-mono">
                            {t.organization.billingCycle || 'trial'}
                            {t.subscription?.externalSubscriptionId
                              ? ` · Kiwify ${t.subscription.externalSubscriptionId}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${
                              STATUS_STYLE_MAP[t.licenseState.licenseStatus]
                            }`}
                          >
                            {t.licenseState.badgeLabel}
                          </span>
                        </td>
                        <td className="py-3 px-4 tabular-nums text-slate-700">
                          <div>
                            Criada: {new Date(t.organization.createdAt).toLocaleDateString('pt-BR')}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Vence: {t.licenseState.formattedEndsAt}
                          </div>
                        </td>
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          {t.organization.lastAccessedAt
                            ? new Date(t.organization.lastAccessedAt).toLocaleDateString('pt-BR')
                            : '—'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedTenant(t)}
                              className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg"
                            >
                              Detalhes
                            </button>
                            <button
                              type="button"
                              onClick={() => impersonateClinic(t.clinic?.id || t.organization.id)}
                              className="p-1.5 text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg"
                              title="Acessar como suporte"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LICENÇAS */}
      {activeTab === 'licenses' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white rounded-2xl border border-slate-200 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'Todas' },
                  { id: 'ATIVA', label: 'Ativas' },
                  { id: 'TESTE_ATIVO', label: 'Em teste' },
                  { id: 'EXPIRING_SOON', label: 'Próx. vencimento (<=3d)' },
                  { id: 'TESTE_EXPIRADO', label: 'Expiradas' },
                  { id: 'PAGAMENTO_PENDENTE', label: 'Pgto. pendente' },
                  { id: 'INADIMPLENTE', label: 'Inadimplentes' },
                  { id: 'SUSPENSA', label: 'Suspensas' },
                  { id: 'CANCELADA', label: 'Canceladas' },
                ] as Array<{ id: LicenseFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setLicenseFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                    licenseFilter === pill.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={licensePlanFilter}
                onChange={(e) => setLicensePlanFilter(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos os planos</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                value={licenseCycleFilter}
                onChange={(e) => setLicenseCycleFilter(e.target.value as 'ALL' | BillingCycle)}
                className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todas periodicidades</option>
                <option value="trial">Trial</option>
                <option value="monthly">Mensal</option>
                <option value="quarterly">Trimestral</option>
                <option value="yearly">Anual</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-3 px-4">Organização / Responsável</th>
                    <th className="py-3 px-4">Plano & Periodicidade</th>
                    <th className="py-3 px-4">Valor / Desconto</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4">Ciclo & Vencimento</th>
                    <th className="py-3 px-4">Kiwify / Último Pagamento</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLicenses.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        Nenhuma licença neste filtro.
                      </td>
                    </tr>
                  ) : (
                    filteredLicenses.map((t) => {
                      const sub = t.subscription;
                      const cycle = t.organization.billingCycle || 'trial';
                      const pricing =
                        t.plan && cycle !== 'trial'
                          ? calculatePlanCyclePricing(t.plan, cycle)
                          : null;
                      const chargedAmount =
                        sub && sub.finalCycleAmount > 0
                          ? sub.finalCycleAmount
                          : pricing?.finalPeriodAmount ?? 0;
                      const grossAmount = pricing?.fullPeriodAmount ?? chargedAmount;
                      const discountPct =
                        sub && sub.discountPercent > 0
                          ? sub.discountPercent
                          : pricing?.discountPercent ?? 0;

                      return (
                        <tr key={t.organization.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">
                              {t.clinic?.tradeName || t.organization.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {t.organization.responsibleName || '—'} ·{' '}
                              {t.organization.contactEmail || t.clinic?.email || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">
                              {t.plan?.name || '—'}
                            </div>
                            <span className="font-mono uppercase text-[11px] text-slate-500">
                              {cycle}
                            </span>
                          </td>
                          <td className="py-3 px-4 tabular-nums">
                            {cycle === 'trial' || chargedAmount <= 0 ? (
                              <span className="text-slate-500">Gratuito (R$ 0,00)</span>
                            ) : (
                              <div>
                                <div className="font-bold text-slate-900">
                                  R$ {formatBrl(chargedAmount)}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {discountPct > 0
                                    ? `Bruto R$ ${formatBrl(grossAmount)} · ${discountPct}% OFF`
                                    : 'Sem desconto'}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${
                                STATUS_STYLE_MAP[t.licenseState.licenseStatus]
                              }`}
                            >
                              {t.licenseState.badgeLabel}
                            </span>
                            {t.licenseState.isInGracePeriod && t.licenseState.formattedGraceEndsAt && (
                              <span className="block text-[10px] text-amber-700 font-semibold mt-0.5">
                                Carência até {t.licenseState.formattedGraceEndsAt}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-slate-700">
                            <div>
                              Início:{' '}
                              {sub?.currentPeriodStart
                                ? new Date(sub.currentPeriodStart).toLocaleDateString('pt-BR')
                                : new Date(
                                    t.organization.trialStartedAt || t.organization.createdAt
                                  ).toLocaleDateString('pt-BR')}
                            </div>
                            <div className="text-[11px] text-slate-600 flex items-center gap-1">
                              <CalendarClock className="w-3 h-3 text-slate-400" />
                              <span>
                                Vence: {t.licenseState.formattedEndsAt} ({t.licenseState.daysRemaining}d)
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-600">
                            <div className="font-mono text-slate-800">
                              {sub?.externalSubscriptionId || 'Sem assinatura externa'}
                            </div>
                            <div>
                              {t.lastPaidAt
                                ? `Pago ${new Date(t.lastPaidAt).toLocaleDateString('pt-BR')} (${
                                    sub?.paymentProvider || 'manual/kiwify'
                                  })`
                                : 'Sem pagamento confirmado'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedTenant(t)}
                              className="px-3 py-1 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 font-semibold rounded-lg whitespace-nowrap"
                            >
                              Alterar Licença / Prazo
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PLANOS E PREÇOS */}
      {activeTab === 'plans' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Catálogo Comercial de Planos (Fonte Única de Verdade)
              </h2>
              <p className="text-slate-600">
                Alterações de preço mensal, descontos trimestrais/anuais, arquivamento, exclusão e ordem atualizam a Landing Page e o Checkout diretamente no Supabase.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenCreatePlan}
              className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white font-bold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Plano</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {plans.map((plan) => {
              const qCalc = calculatePlanCyclePricing(plan, 'quarterly');
              const yCalc = calculatePlanCyclePricing(plan, 'yearly');
              const isTrialPlan = plan.code === 'trial' || plan.priceMonthly <= 0;
              const isToggling = togglingPlanId === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`p-5 bg-white rounded-2xl border flex flex-col justify-between space-y-4 text-xs ${
                    plan.isActive ? 'border-slate-200' : 'border-slate-300 bg-slate-50/70'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] text-slate-400">
                          Ordem {plan.displayOrder ?? 1} · {plan.code}
                        </span>
                        <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${
                          plan.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : plan.archivedAt
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-300'
                        }`}
                      >
                        {plan.isActive ? 'Ativo' : plan.archivedAt ? 'Arquivado' : 'Oculto'}
                      </span>
                    </div>

                    <p className="text-slate-600 leading-relaxed">{plan.description}</p>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1 font-mono tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Mensal:</span>
                        <strong className="text-slate-900">
                          R$ {formatBrl(plan.priceMonthly)}
                          {isTrialPlan ? ` · ${plan.trialDays || 10} dias` : ''}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">
                          {isTrialPlan ? 'Trimestral:' : `Trimestral (${qCalc.discountPercent}% off):`}
                        </span>
                        <strong className={isTrialPlan ? 'text-slate-500 font-sans' : 'text-slate-900'}>
                          {isTrialPlan ? 'Não aplicável' : `R$ ${formatBrl(qCalc.finalPeriodAmount)}`}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">
                          {isTrialPlan ? 'Anual:' : `Anual (${yCalc.discountPercent}% off):`}
                        </span>
                        <strong className={isTrialPlan ? 'text-slate-500 font-sans' : 'text-slate-900'}>
                          {isTrialPlan ? 'Não aplicável' : `R$ ${formatBrl(yCalc.finalPeriodAmount)}`}
                        </strong>
                      </div>
                    </div>

                    <div className="space-y-1 text-slate-700 pt-1">
                      <div>
                        Filiais: <strong>{plan.maxBranches}</strong> · Usuários:{' '}
                        <strong>{plan.maxUsers}</strong> · Pacientes:{' '}
                        <strong>{plan.maxPatients.toLocaleString('pt-BR')}</strong>
                      </div>
                      <div>
                        Trial: <strong>{plan.trialDays} dias</strong> · WhatsApp API:{' '}
                        <strong>{plan.hasWhatsAppAutomation ? 'Sim' : 'Não'}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingPlan(plan)}
                      className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl inline-flex items-center justify-center gap-1.5"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>Editar Preços, Descontos e Limites</span>
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={plan.code === 'trial' || isToggling}
                        onClick={() => void handleToggleArchivePlan(plan)}
                        title={
                          plan.code === 'trial'
                            ? 'O plano Grátis é obrigatório para novos cadastros'
                            : plan.isActive
                            ? 'Arquivar / desativar comercialização'
                            : 'Reativar comercialização'
                        }
                        className="py-1.5 px-2.5 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-700 font-semibold rounded-xl inline-flex items-center justify-center gap-1"
                      >
                        {isToggling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : plan.isActive ? (
                          <Archive className="w-3.5 h-3.5" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        <span>{plan.isActive ? 'Arquivar' : 'Reativar'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={plan.code === 'trial'}
                        onClick={() => setDeletingPlan(plan)}
                        title={
                          plan.code === 'trial'
                            ? 'O plano Grátis sustenta o teste gratuito e não pode ser excluído'
                            : 'Excluir plano se não houver vínculos'
                        }
                        className="py-1.5 px-2.5 border border-rose-200 bg-rose-50/70 hover:bg-rose-100 disabled:opacity-45 text-rose-800 font-semibold rounded-xl inline-flex items-center justify-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Excluir</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: FINANCEIRO & KIWIFY */}
      {activeTab === 'billing' && (
        <div className="space-y-5">
          {/* Kiwify / n8n / Edge Integration Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Integração Kiwify → n8n → Supabase Edge Function
                </h2>
                <p className="text-slate-600">
                  Recebe eventos transacionais da Kiwify encaminhados pelo n8n, valida o segredo privado do gateway e aplica idempotência, trava de valor/oferta e atualização automática de licenças diretamente no banco.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManualPaymentInvoice(null);
                  setIsManualPaymentOpen(true);
                }}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Registrar Baixa Manual</span>
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
              <div className="font-semibold text-slate-700">
                Endpoint de Ingestão (n8n → Supabase Edge Function):
              </div>
              <div className="font-mono text-[11px] text-slate-900 break-all">
                {webhookEndpoint}
              </div>
              <div className="text-[11px] text-slate-500">
                Secrets de servidor requeridos nas Edge Functions: <code>NEXCLIN_KIWIFY_INGEST_SECRET</code>, <code>KIWIFY_WEBHOOK_SECRET</code> e <code>KIWIFY_SIGNATURE_ENFORCED</code>. Configure os IDs reais das 6 ofertas abaixo em <strong>Mapeamento Kiwify</strong>.
              </div>
            </div>

            {/* Sub-tabs Financeiro & Kiwify */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setBillingSubTab('invoices')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                  billingSubTab === 'invoices'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Faturas & Cobranças ({filteredInvoices.length})
              </button>
              <button
                type="button"
                onClick={() => setBillingSubTab('mappings')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                  billingSubTab === 'mappings'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Mapeamento Kiwify ({activeKiwifyMappingsCount}/{resolvedKiwifyMappings.length || 6})
              </button>
              <button
                type="button"
                onClick={() => setBillingSubTab('intents')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors ${
                  billingSubTab === 'intents'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Intenções de Checkout ({checkoutIntents.length})
              </button>
              <button
                type="button"
                onClick={() => setBillingSubTab('webhooks')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors inline-flex items-center gap-1.5 ${
                  billingSubTab === 'webhooks'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>Eventos Webhook Kiwify ({webhookEvents.length})</span>
                {unreconciledEventsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-extrabold">
                    {unreconciledEventsCount} pendente(s)
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* SUB-TAB 5.1: FATURAS */}
          {billingSubTab === 'invoices' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                <h3 className="font-bold text-slate-900">
                  Faturas & Cobranças SaaS ({filteredInvoices.length})
                </h3>
                <select
                  value={invoiceStatusFilter}
                  onChange={(e) =>
                    setInvoiceStatusFilter(e.target.value as 'ALL' | SaasInvoiceStatus)
                  }
                  className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                >
                  <option value="ALL">Todos os status</option>
                  <option value="paid">Pagas (Confirmadas)</option>
                  <option value="pending">Pendentes</option>
                  <option value="overdue">Em atraso</option>
                  <option value="cancelled">Canceladas</option>
                  <option value="refunded">Estornadas</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">Referência / Pedido Kiwify</th>
                      <th className="py-3 px-4">Organização</th>
                      <th className="py-3 px-4">Plano / Ciclo</th>
                      <th className="py-3 px-4">Bruto / Desconto / Cobrado</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Pagamento / Forma / Provedor</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-400">
                          Nenhuma fatura registrada no período selecionado.
                        </td>
                      </tr>
                    ) : (
                      filteredInvoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-mono font-semibold text-slate-800">
                              {inv.referenceCode}
                            </div>
                            {inv.externalOrderId && (
                              <div className="text-[11px] font-mono text-slate-500">
                                Order: {inv.externalOrderId}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">
                            {inv.organizationName || inv.organizationId}
                          </td>
                          <td className="py-3 px-4">
                            {inv.planName || '—'} ·{' '}
                            <span className="font-mono uppercase text-[11px] text-slate-500">
                              {inv.billingCycle}
                            </span>
                          </td>
                          <td className="py-3 px-4 tabular-nums">
                            <div className="font-bold text-slate-900">
                              R$ {formatBrl(inv.finalAmount)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {inv.discountPercent > 0
                                ? `Bruto R$ ${formatBrl(inv.grossAmount)} (${inv.discountPercent}% OFF)`
                                : 'Sem desconto'}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                inv.status === 'paid'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : inv.status === 'overdue'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : inv.status === 'pending'
                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-300'
                              }`}
                            >
                              {inv.status === 'paid'
                                ? 'Paga'
                                : inv.status === 'overdue'
                                ? 'Em atraso'
                                : inv.status === 'pending'
                                ? 'Pendente'
                                : inv.status === 'refunded'
                                ? 'Estornada'
                                : inv.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-600">
                            {inv.paidAt
                              ? `Pago em ${new Date(inv.paidAt).toLocaleDateString('pt-BR')} · ${
                                  inv.paymentMethod || '—'
                                } (${inv.paymentProvider || 'gateway'})`
                              : inv.dueDate
                              ? `Vence ${new Date(inv.dueDate).toLocaleDateString('pt-BR')} · ${
                                  inv.paymentMethod || inv.paymentProvider || 'Aguardando'
                                }`
                              : inv.paymentMethod || '—'}
                            {inv.manualConfirmationReason && (
                              <span className="block text-slate-500">
                                Obs: {inv.manualConfirmationReason}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {inv.status !== 'paid' && inv.status !== 'refunded' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setManualPaymentInvoice(inv);
                                  setIsManualPaymentOpen(true);
                                }}
                                className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg"
                              >
                                Baixa Manual
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 5.2: MAPEAMENTO KIWIFY (6 OFERTAS) */}
          {billingSubTab === 'mappings' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <h3 className="font-bold text-slate-900">
                    Mapeamento Oficial de Planos × Ofertas Kiwify ({resolvedKiwifyMappings.length})
                  </h3>
                  <p className="text-slate-500">
                    Vincule os Product IDs, Offer IDs e Links HTTPS reais criados na Kiwify. O checkout só libera uma combinação após o Offer ID e a URL estarem ativos.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">Plano</th>
                      <th className="py-3 px-4">Periodicidade</th>
                      <th className="py-3 px-4">Valor Oficial (Supabase)</th>
                      <th className="py-3 px-4">Kiwify Product ID</th>
                      <th className="py-3 px-4">Kiwify Offer ID</th>
                      <th className="py-3 px-4">Checkout HTTPS</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {resolvedKiwifyMappings.map((m) => (
                      <tr key={`${m.planId}-${m.billingCycle}`} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-bold text-slate-900">
                          {m.planName || m.planCode}
                        </td>
                        <td className="py-3 px-4 font-mono uppercase text-[11px] text-slate-700">
                          {m.billingCycle === 'monthly'
                            ? 'Mensal'
                            : m.billingCycle === 'quarterly'
                            ? 'Trimestral (-10%)'
                            : 'Anual (-20%)'}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold tabular-nums text-slate-900">
                          R$ {formatBrl(m.expectedAmount)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                          {m.kiwifyProductId || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                          {m.kiwifyOfferId || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600 max-w-[220px] truncate">
                          {m.kiwifyCheckoutUrl || 'Não configurada'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${
                              m.isActive && m.kiwifyOfferId && m.kiwifyCheckoutUrl
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {m.isActive && m.kiwifyOfferId && m.kiwifyCheckoutUrl
                              ? 'Ativa'
                              : 'Aguardando IDs Kiwify'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setEditingMapping(m)}
                            className="px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg"
                          >
                            Configurar Oferta
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 5.3: INTENÇÕES DE CHECKOUT */}
          {billingSubTab === 'intents' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 text-xs">
                <h3 className="font-bold text-slate-900">
                  Intenções de Contratação / Checkout ({checkoutIntents.length})
                </h3>
                <p className="text-slate-500">
                  Cada tentativa de contratação gera um token único (<code>s1</code> / <code>sck</code>) antes de redirecionar para a Kiwify, sem liberar acesso antecipado.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">Token / Referência</th>
                      <th className="py-3 px-4">Organização / Solicitante</th>
                      <th className="py-3 px-4">Plano / Periodicidade</th>
                      <th className="py-3 px-4">Valor Esperado</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Criada / Expira em</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {checkoutIntents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          Nenhuma intenção de checkout registrada ainda.
                        </td>
                      </tr>
                    ) : (
                      checkoutIntents.map((intent) => {
                        const preferredMethod =
                          typeof intent.metadata?.preferredPaymentMethod === 'string'
                            ? intent.metadata.preferredPaymentMethod
                            : null;
                        return (
                          <tr key={intent.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono">
                              <div className="font-bold text-slate-900">{intent.intentToken}</div>
                              <div className="text-[11px] text-slate-500">{intent.referenceCode}</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900">
                                {intent.organizationName || intent.organizationId}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {intent.requestedByEmail}
                                {preferredMethod ? ` · Pref: ${preferredMethod}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              {intent.planName || '—'} ·{' '}
                              <span className="font-mono uppercase text-[11px] text-slate-500">
                                {intent.billingCycle}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono font-bold tabular-nums text-slate-900">
                              R$ {formatBrl(intent.expectedAmount)}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                  intent.status === 'completed'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : intent.status === 'failed' || intent.status === 'expired'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-sky-50 text-sky-800 border-sky-200'
                                }`}
                              >
                                {intent.status}
                              </span>
                            </td>
                            <td className="py-3 px-4 tabular-nums text-[11px] text-slate-600">
                              <div>{new Date(intent.createdAt).toLocaleString('pt-BR')}</div>
                              {intent.expiresAt && (
                                <div className="text-slate-500">
                                  Expira: {new Date(intent.expiresAt).toLocaleString('pt-BR')}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 5.4: EVENTOS WEBHOOK KIWIFY & CONCILIAÇÃO */}
          {billingSubTab === 'webhooks' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <h3 className="font-bold text-slate-900">
                    Eventos Recebidos da Kiwify ({filteredWebhookEvents.length})
                  </h3>
                  <p className="text-slate-500">
                    Auditoria completa de payloads, idempotência, assinaturas e eventos pendentes de conciliação manual.
                  </p>
                </div>
                <select
                  value={webhookStatusFilter}
                  onChange={(e) =>
                    setWebhookStatusFilter(e.target.value as 'ALL' | WebhookProcessingStatus)
                  }
                  className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                >
                  <option value="ALL">Todos ({webhookEvents.length})</option>
                  <option value="unreconciled">Não conciliados ({unreconciledEventsCount})</option>
                  <option value="processed">Processados</option>
                  <option value="rejected">Rejeitados</option>
                  <option value="ignored">Ignorados</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">Data / Evento</th>
                      <th className="py-3 px-4">Organização / Pagador</th>
                      <th className="py-3 px-4">Pedido / Oferta</th>
                      <th className="py-3 px-4">Pago vs. Esperado</th>
                      <th className="py-3 px-4">Status / Assinatura</th>
                      <th className="py-3 px-4">Diagnóstico</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredWebhookEvents.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-400">
                          Nenhum evento webhook encontrado para o filtro selecionado.
                        </td>
                      </tr>
                    ) : (
                      filteredWebhookEvents.map((evt) => {
                        const canReconcile =
                          evt.processingStatus === 'unreconciled' ||
                          evt.reconciliationStatus === 'unreconciled';
                        return (
                          <tr key={evt.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4">
                              <div className="font-mono font-bold text-slate-900">
                                {evt.eventType}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {evt.providerEventId}
                              </div>
                              <div className="text-[11px] text-slate-400 tabular-nums">
                                {new Date(evt.createdAt).toLocaleString('pt-BR')}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900">
                                {evt.organizationName || 'Não vinculada'}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {evt.customerEmail || 'Sem e-mail'}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                              <div>Order: {evt.kiwifyOrderId || '—'}</div>
                              <div>Offer: {evt.kiwifyOfferId || '—'}</div>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums">
                              <div className="font-bold text-slate-900">
                                {evt.paidAmount !== null && evt.paidAmount !== undefined
                                  ? `R$ ${formatBrl(evt.paidAmount)}`
                                  : '—'}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Esp:{' '}
                                {evt.expectedAmount !== null && evt.expectedAmount !== undefined
                                  ? `R$ ${formatBrl(evt.expectedAmount)}`
                                  : '—'}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`px-2 py-0.5 rounded border text-[11px] font-semibold inline-block ${
                                  evt.processingStatus === 'processed'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : evt.processingStatus === 'unreconciled'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : evt.processingStatus === 'rejected'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-300'
                                }`}
                              >
                                {evt.processingStatus}
                              </span>
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {evt.signatureValid ? 'Assinatura OK' : 'Assinatura inválida'} ·{' '}
                                {evt.reconciliationStatus}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-[11px] text-slate-600 max-w-[260px]">
                              {evt.errorMessage || evt.reconciliationNotes || 'Processado normalmente'}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {canReconcile && (
                                <button
                                  type="button"
                                  onClick={() => setReconcilingEvent(evt)}
                                  className="px-3 py-1 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-lg whitespace-nowrap"
                                >
                                  Conciliar Manualmente
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: HISTÓRICO & AUDITORIA */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 flex items-center gap-3 text-xs">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Filtrar auditoria por ator, ação, clínica ou motivo..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              className="flex-1 outline-none text-slate-900"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-3 px-4">Data / Hora</th>
                    <th className="py-3 px-4">Ator</th>
                    <th className="py-3 px-4">Ação</th>
                    <th className="py-3 px-4">Organização Alvo</th>
                    <th className="py-3 px-4">Motivo / Registro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAuditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        Nenhum evento de auditoria SaaS registrado ainda.
                      </td>
                    </tr>
                  ) : (
                    filteredAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {log.actorEmail || 'sistema'}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {log.actorRole || 'service'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-800">{log.action}</td>
                        <td className="py-3 px-4 text-slate-700">
                          {log.targetOrganizationName || log.targetOrganizationId || 'Catálogo Global'}
                        </td>
                        <td className="py-3 px-4 text-slate-600">{log.reason || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: DOMÍNIOS & SITES */}
      {activeTab === 'domains' && <DomainsManagement onSimulateDomain={onSimulateDomain} />}

      {/* TAB 8: SEPARAÇÃO DE IDENTIDADES & SUPER ADMIN SAAS */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-purple-700" />
                  <span>Separação de Identidades · Plataforma SaaS vs. Clínica Cliente</span>
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Garante que o painel NexClin Administração pertença exclusivamente à Beaver Soluções em Tecnologia (beaverstraining@gmail.com) e preserva integralmente o acesso administrativo da Clínica Dr. Newton Mureb (admin@drnewtonmureb.com.br).
                </p>
              </div>
              <button
                type="button"
                disabled={isLoadingTransferStatus}
                onClick={() => void loadTransferStatus()}
                className="px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTransferStatus ? 'animate-spin' : ''}`} />
                <span>Verificar Status no Supabase</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl border border-purple-200 bg-purple-50/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-purple-900">1. Super Administrador SaaS (Plataforma)</span>
                  <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-mono text-[11px] font-bold">
                    super_admin
                  </span>
                </div>
                <div className="font-mono text-slate-900 font-semibold">
                  {transferStatus?.targetEmail || 'beaverstraining@gmail.com'}
                </div>
                <div className="text-[11px] text-slate-600 space-y-1">
                  <div>
                    Conta no Supabase Auth:{' '}
                    <strong>
                      {transferStatus?.targetAuthStatus?.exists
                        ? transferStatus.targetAuthStatus.emailConfirmedAt
                          ? 'Criada e e-mail confirmado'
                          : 'Criada (aguardando confirmação de e-mail)'
                        : 'Aguardando criação / convite oficial'}
                    </strong>
                  </div>
                  <div>
                    Vínculo operacional de clínica: <strong>Nenhum (escopo exclusivo de plataforma)</strong>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-sky-200 bg-sky-50/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-900">2. Administrador da Clínica Dr. Newton Mureb</span>
                  <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 font-mono text-[11px] font-bold">
                    {transferStatus?.clinicAdminProfile?.roleCode || 'clinic_admin'}
                  </span>
                </div>
                <div className="font-mono text-slate-900 font-semibold">
                  {transferStatus?.clinicAdminEmail || 'admin@drnewtonmureb.com.br'}
                </div>
                <div className="text-[11px] text-slate-600 space-y-1">
                  <div>
                    Organização:{' '}
                    <strong>
                      {transferStatus?.clinicAdminProfile?.organizationName || 'Clínica Dr Newton Mureb'}
                    </strong>
                  </div>
                  <div>
                    Status clínico:{' '}
                    <strong>
                      {transferStatus?.clinicAdminProfile?.isActive !== false
                        ? 'Ativo e preservado (prontuários, agenda, filiais, equipe, financeiro)'
                        : 'Inativo'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {transferStatus?.platformAdmins && transferStatus.platformAdmins.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-800">
                  Registros Oficiais em saas_platform_admins
                </h3>
                <div className="space-y-2">
                  {transferStatus.platformAdmins.map((admin) => (
                    <div
                      key={admin.id}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {admin.fullName} · <span className="font-mono text-purple-800">{admin.email}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {admin.activatedAt
                            ? `Ativado em ${new Date(admin.activatedAt).toLocaleString('pt-BR')}`
                            : admin.revokedAt
                            ? `Revogado da plataforma em ${new Date(admin.revokedAt).toLocaleString('pt-BR')}`
                            : 'Aguardando confirmação oficial no Supabase Auth'}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border self-start sm:self-auto ${
                          admin.status === 'active' && admin.isActive
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : admin.status === 'pending_activation'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-300'
                        }`}
                      >
                        {admin.status === 'active' && admin.isActive
                          ? 'Super Admin Ativo'
                          : admin.status === 'pending_activation'
                          ? 'Aguardando Ativação'
                          : 'Revogado da Plataforma'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isInvitingSuperAdmin || isLoadingTransferStatus}
                onClick={() => void handleInviteNewSuperAdmin()}
                className="px-4 py-2 text-xs font-bold text-white bg-purple-700 hover:bg-purple-800 disabled:opacity-60 rounded-xl inline-flex items-center gap-2"
              >
                {isInvitingSuperAdmin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Enviar Convite Oficial (Supabase Auth) para beaverstraining@gmail.com</span>
              </button>

              <button
                type="button"
                disabled={
                  isFinalizingTransfer ||
                  isLoadingTransferStatus ||
                  !transferStatus?.targetAuthStatus?.emailConfirmedAt
                }
                onClick={() => void handleFinalizeTransfer()}
                title={
                  transferStatus?.targetAuthStatus?.emailConfirmedAt
                    ? 'Ativar beaverstraining@gmail.com e restringir admin@drnewtonmureb.com.br exclusivamente à clínica'
                    : 'Disponível somente após beaverstraining@gmail.com confirmar o e-mail no Supabase Auth'
                }
                className="px-4 py-2 text-xs font-bold text-slate-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 disabled:opacity-50 rounded-xl inline-flex items-center gap-2"
              >
                {isFinalizingTransfer && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Concluir Separação & Transferência</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <PlanEditorModal
        plan={editingPlan}
        onClose={() => setEditingPlan(null)}
        onSaved={showToast}
        onRefreshList={loadSaasData}
      />

      <PlanDeleteConfirmModal
        plan={deletingPlan}
        onClose={() => setDeletingPlan(null)}
        onCompleted={showToast}
      />

      <OrganizationDetailModal
        tenant={selectedTenant}
        plans={plans}
        invoices={invoices}
        onClose={() => setSelectedTenant(null)}
        onUpdated={showToast}
        onImpersonate={(clinicId) => {
          setSelectedTenant(null);
          impersonateClinic(clinicId);
        }}
      />

      <ManualPaymentModal
        isOpen={isManualPaymentOpen}
        invoice={manualPaymentInvoice}
        tenants={tenants}
        plans={plans}
        onClose={() => {
          setIsManualPaymentOpen(false);
          setManualPaymentInvoice(null);
        }}
        onConfirmed={showToast}
      />

      <KiwifyMappingModal
        mapping={editingMapping}
        plans={plans}
        onClose={() => setEditingMapping(null)}
        onSaved={showToast}
      />

      <ReconcileWebhookModal
        event={reconcilingEvent}
        tenants={tenants}
        plans={plans}
        onClose={() => setReconcilingEvent(null)}
        onReconciled={showToast}
      />
    </div>
  );
};
