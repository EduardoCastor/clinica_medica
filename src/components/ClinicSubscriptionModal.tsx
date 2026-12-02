import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  QrCode,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Organization, Plan, SaasCheckoutIntent, SaasInvoice } from '../types';
import {
  ClinicBillingCloudService,
  fetchPublicPlansStrict,
  KiwifyOfferAvailabilityItem,
} from '../services/saasCloudService';
import {
  calculatePlanCyclePricing,
  formatBrl,
  sortPlansByCommercialOrder,
  TrialLicenseState,
} from '../services/saasCommercialUtils';
import { StorageService } from '../services/storage';

interface ClinicSubscriptionModalProps {
  isOpen: boolean;
  organization: Organization;
  licenseState: TrialLicenseState;
  onClose: () => void;
}

type PaidCycle = 'monthly' | 'quarterly' | 'yearly';
type PaymentMethodOption = 'credit_card' | 'pix' | 'boleto';

const CYCLE_LABEL_MAP: Record<PaidCycle, string> = {
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  yearly: 'Anual',
};

const PAYMENT_METHOD_OPTIONS: Array<{
  id: PaymentMethodOption;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'credit_card',
    label: 'Cartão de crédito',
    hint: 'Aprovação imediata e renovação recorrente',
    icon: CreditCard,
  },
  {
    id: 'pix',
    label: 'PIX',
    hint: 'Compensação instantânea após pagamento',
    icon: QrCode,
  },
  {
    id: 'boleto',
    label: 'Boleto bancário',
    hint: 'Liberação automática após compensação',
    icon: ReceiptText,
  },
];

export const ClinicSubscriptionModal: React.FC<ClinicSubscriptionModalProps> = ({
  isOpen,
  organization,
  licenseState,
  onClose,
}) => {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [trialPlan, setTrialPlan] = useState<Plan | null>(null);
  const [offerAvailability, setOfferAvailability] = useState<KiwifyOfferAvailabilityItem[]>([]);
  const [isLoadingPlans, setIsLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<PaidCycle>('monthly');
  const [confirmingPlan, setConfirmingPlan] = useState<Plan | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodOption>('credit_card');
  const [submittingPlanCode, setSubmittingPlanCode] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [createdCheckout, setCreatedCheckout] = useState<{
    invoice?: SaasInvoice;
    intent?: SaasCheckoutIntent;
    checkoutUrl?: string | null;
    gatewayConfigured?: boolean;
    message?: string;
  } | null>(null);

  const loadStrictPlans = useCallback(async () => {
    setIsLoadingPlans(true);
    setPlansError(null);
    const [plansRes, statusRes] = await Promise.all([
      fetchPublicPlansStrict({ includeInactive: false }),
      ClinicBillingCloudService.getOrgBillingStatus(organization.id),
    ]);

    if (!plansRes.success) {
      setPlans([]);
      setTrialPlan(null);
      setPlansError(plansRes.error || 'Erro ao carregar planos comerciais do Supabase.');
    } else {
      const sorted = sortPlansByCommercialOrder(plansRes.plans);
      setTrialPlan(sorted.find((p) => p.code === 'trial') || null);
      const commercialPaid = sorted.filter((p) => p.code !== 'trial' && p.priceMonthly > 0);
      setPlans(commercialPaid);
      if (commercialPaid.length === 0) {
        setPlansError('Nenhum plano pago ativo encontrado no catálogo comercial.');
      }
    }

    if (statusRes.success && Array.isArray(statusRes.kiwifyOfferAvailability)) {
      setOfferAvailability(statusRes.kiwifyOfferAvailability);
    }

    setIsLoadingPlans(false);
  }, [organization.id]);

  useEffect(() => {
    if (!isOpen) return;
    setCheckoutError(null);
    setCreatedCheckout(null);
    setConfirmingPlan(null);
    setPaymentMethod('credit_card');
    void loadStrictPlans();
  }, [isOpen, loadStrictPlans]);

  if (!isOpen) return null;

  const isOfferReady = (planId: string, cycle: PaidCycle): boolean => {
    const matched = offerAvailability.find(
      (item) => item.planId === planId && item.billingCycle === cycle
    );
    return Boolean(matched?.hasCheckoutUrl);
  };

  const handleConfirmCheckout = async () => {
    if (!confirmingPlan || submittingPlanCode) return;
    setSubmittingPlanCode(confirmingPlan.code);
    setCheckoutError(null);

    const res = await ClinicBillingCloudService.createCheckoutSession({
      organizationId: organization.id,
      planCode: confirmingPlan.code,
      billingCycle,
      paymentMethod,
    });

    if (!res.success) {
      setCheckoutError(res.error || 'Não foi possível gerar a cobrança do plano.');
      setSubmittingPlanCode(null);
      return;
    }

    setCreatedCheckout({
      invoice: res.invoice,
      intent: res.intent,
      checkoutUrl: res.checkoutUrl,
      gatewayConfigured: res.gatewayConfigured,
      message: res.message,
    });
    setConfirmingPlan(null);

    const billingRes = await ClinicBillingCloudService.getOrgBillingStatus(organization.id);
    if (billingRes.success && billingRes.organization) {
      StorageService.updateOrganizationCache(billingRes.organization);
    }

    setSubmittingPlanCode(null);
  };

  const confirmingPricing = confirmingPlan
    ? calculatePlanCyclePricing(confirmingPlan, billingCycle)
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-4xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-6">
        <div className="p-6 bg-slate-950 text-white flex items-start justify-between gap-4 border-b border-slate-800">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-400">
              <CreditCard className="w-4 h-4" />
              <span>Assinatura & Conversão da Clínica</span>
            </div>
            <h2 className="text-lg font-extrabold tracking-tight">
              Escolha seu plano para continuar com a mesma clínica ({organization.name})
            </h2>
            <p className="text-xs text-slate-300">
              Status atual: <strong>{licenseState.badgeLabel}</strong> · Todos os pacientes, prontuários e configurações serão mantidos automaticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-xs">
          {/* Segmented Cycle Toggle (only while choosing plan) */}
          {!createdCheckout && !confirmingPlan && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <span className="text-slate-700 font-semibold block">
                  Valores oficiais carregados diretamente do servidor Supabase:
                </span>
                {trialPlan && (
                  <span className="text-[11px] text-slate-500 block">
                    Plano {trialPlan.name}: R$ 0,00 · {trialPlan.trialDays || 10} dias corridos · Não aplicável para contratação trimestral ou anual.
                  </span>
                )}
              </div>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 self-start">
                {(
                  [
                    { id: 'monthly', label: 'Mensal' },
                    { id: 'quarterly', label: 'Trimestral (-10%)' },
                    { id: 'yearly', label: 'Anual (-20%)' },
                  ] as Array<{ id: PaidCycle; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setBillingCycle(tab.id)}
                    className={`px-3.5 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap shrink-0 ${
                      billingCycle === tab.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {checkoutError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{checkoutError}</span>
            </div>
          )}

          {createdCheckout ? (
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    Intenção de contratação registrada · Aguardando confirmação de pagamento
                  </h3>
                  <p className="text-slate-600 leading-relaxed">
                    {createdCheckout.message ||
                      'Pedido registrado no servidor. A licença muda para Ativa automaticamente assim que a Kiwify confirmar o pagamento.'}
                  </p>
                </div>
              </div>

              {createdCheckout.invoice && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3.5 bg-white rounded-xl border border-slate-200">
                  <div>
                    <span className="text-slate-500 block">Referência</span>
                    <strong className="font-mono text-slate-900">
                      {createdCheckout.invoice.referenceCode}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Token do Checkout</span>
                    <strong className="font-mono text-slate-900">
                      {createdCheckout.intent?.intentToken || '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Valor Total Cobrado</span>
                    <strong className="tabular-nums text-slate-900">
                      R$ {formatBrl(createdCheckout.invoice.finalAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Status da Fatura</span>
                    <strong className="text-sky-700">Pendente de Pagamento</strong>
                  </div>
                </div>
              )}

              {!createdCheckout.checkoutUrl && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                  O link específico desta oferta na Kiwify ainda não está ativo no Super Admin. Sua intenção e fatura pendente ficaram registradas para liberação assim que a oferta for configurada ou quitada.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {createdCheckout.checkoutUrl && (
                  <a
                    href={createdCheckout.checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 bg-sky-700 hover:bg-sky-800 text-white font-bold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <span>Ir para Checkout Kiwify</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl"
                >
                  Fechar
                </button>
              </div>
            </div>
          ) : confirmingPlan && confirmingPricing ? (
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-5">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Resumo da Contratação Antes do Checkout
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Confira o valor total oficial do ciclo e selecione sua forma de pagamento preferida.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmingPlan(null)}
                  disabled={Boolean(submittingPlanCode)}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-semibold rounded-lg inline-flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Trocar plano</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-white rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-500 block">Plano</span>
                  <strong className="text-slate-900 text-sm">{confirmingPlan.name}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Periodicidade</span>
                  <strong className="text-slate-900">{CYCLE_LABEL_MAP[billingCycle]}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Desconto</span>
                  <strong className="text-emerald-700 tabular-nums">
                    {confirmingPricing.discountPercent}%
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Valor Total da Cobrança</span>
                  <strong className="text-slate-900 text-sm font-mono tabular-nums">
                    R$ {formatBrl(confirmingPricing.finalPeriodAmount)}
                  </strong>
                </div>
              </div>

              <div className="text-[11px] text-slate-600 px-1">
                {billingCycle === 'monthly'
                  ? `Cobrança mensal de R$ ${formatBrl(confirmingPricing.finalPeriodAmount)}.`
                  : billingCycle === 'quarterly'
                  ? `Equivalente a R$ ${formatBrl(confirmingPricing.effectiveMonthly)}/mês · Cobrança de R$ ${formatBrl(confirmingPricing.finalPeriodAmount)} por trimestre.`
                  : `Equivalente a R$ ${formatBrl(confirmingPricing.effectiveMonthly)}/mês · Cobrança de R$ ${formatBrl(confirmingPricing.finalPeriodAmount)} por ano.`}
              </div>

              <div className="space-y-2">
                <span className="font-bold text-slate-800 block">Forma de Pagamento</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {PAYMENT_METHOD_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const selected = paymentMethod === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setPaymentMethod(option.id)}
                        className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                          selected
                            ? 'border-sky-600 bg-sky-50 text-slate-900'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            selected ? 'text-sky-700' : 'text-slate-400'
                          }`}
                        />
                        <div>
                          <strong className="block text-xs">{option.label}</strong>
                          <span className="text-[11px] text-slate-500 block leading-snug mt-0.5">
                            {option.hint}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setConfirmingPlan(null)}
                  disabled={Boolean(submittingPlanCode)}
                  className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={Boolean(submittingPlanCode)}
                  onClick={() => void handleConfirmCheckout()}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold rounded-xl inline-flex items-center gap-2"
                >
                  {submittingPlanCode ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Registrando intenção e gerando checkout...</span>
                    </>
                  ) : (
                    <span>
                      Confirmar e Prosseguir (R$ {formatBrl(confirmingPricing.finalPeriodAmount)})
                    </span>
                  )}
                </button>
              </div>
            </div>
          ) : isLoadingPlans ? (
            <div className="py-12 text-center text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-700" />
              <span>Carregando planos oficiais do Supabase...</span>
            </div>
          ) : plansError ? (
            <div className="p-6 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-3">
              <AlertTriangle className="w-6 h-6 text-rose-700 mx-auto" />
              <p className="text-rose-900 font-semibold">{plansError}</p>
              <button
                type="button"
                onClick={() => void loadStrictPlans()}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Tentar novamente</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {plans.map((plan) => {
                const pricing = calculatePlanCyclePricing(plan, billingCycle);
                const readyOnKiwify = isOfferReady(plan.id, billingCycle);

                return (
                  <div
                    key={plan.id}
                    className="p-5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                          <p className="text-slate-600 mt-0.5">{plan.description}</p>
                        </div>
                        {pricing.discountPercent > 0 && (
                          <span className="font-mono font-bold text-emerald-700 whitespace-nowrap shrink-0">
                            -{pricing.discountPercent}%
                          </span>
                        )}
                      </div>

                      <div className="pt-1">
                        <div className="flex items-baseline gap-1">
                          <span className="font-semibold text-slate-600">R$</span>
                          <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
                            {formatBrl(pricing.effectiveMonthly)}
                          </span>
                          <span className="text-slate-500">/mês</span>
                        </div>
                        <p className="text-[11px] text-slate-700 font-mono tabular-nums mt-0.5">
                          {billingCycle === 'monthly'
                            ? `Cobrança mensal de R$ ${formatBrl(pricing.finalPeriodAmount)}`
                            : billingCycle === 'quarterly'
                            ? `Cobrança de R$ ${formatBrl(pricing.finalPeriodAmount)} por trimestre`
                            : `Cobrança de R$ ${formatBrl(pricing.finalPeriodAmount)} por ano`}
                        </p>
                      </div>

                      <ul className="space-y-1.5 pt-2 border-t border-slate-200 text-slate-700">
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                          <span>
                            Até <strong>{plan.maxBranches}</strong>{' '}
                            {plan.maxBranches === 1 ? 'unidade/filial' : 'unidades integradas'} ·{' '}
                            <strong>{plan.maxUsers}</strong> usuários ·{' '}
                            <strong>{plan.maxPatients.toLocaleString('pt-BR')}</strong> pacientes
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                          <span>
                            {plan.hasWhatsAppAutomation
                              ? 'Automação WhatsApp Oficial + Lembretes'
                              : 'Confirmação manual via WhatsApp'}
                          </span>
                        </li>
                        {plan.hasFinancialModule && (
                          <li className="flex items-center gap-2">
                            <Check className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                            <span>Módulo Financeiro, Caixa e Recibos</span>
                          </li>
                        )}
                      </ul>
                    </div>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        disabled={Boolean(submittingPlanCode)}
                        onClick={() => {
                          setCheckoutError(null);
                          setConfirmingPlan(plan);
                        }}
                        className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <span>Contratar {plan.name}</span>
                      </button>
                      {!readyOnKiwify && offerAvailability.length > 0 && (
                        <span className="block text-[10px] text-slate-500 text-center">
                          Checkout online Kiwify aguardando vinculação da oferta neste ciclo
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
            <span>
              Nenhuma licença paga é ativada apenas pelo retorno do navegador; a liberação ocorre somente após confirmação automática da Kiwify ou baixa manual auditada.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
