import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  DollarSign,
  FileText,
  Globe,
  GraduationCap,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  X,
} from 'lucide-react';
import { Plan } from '../../types';
import {
  fetchPublicPlansStrict,
  registerTrialClinic,
} from '../../services/saasCloudService';
import {
  calculatePlanCyclePricing,
  formatBrl,
  sortPlansByCommercialOrder,
} from '../../services/saasCommercialUtils';
import { useAuth } from '../../contexts/AuthContext';
import { NexClinBrandLogo } from '../../components/NexClinBrandLogo';
import { APP_BRAND, APP_DOMAINS } from '../../config/appConfig';
import { DomainResolver } from '../../services/domainResolver';
import { InstitutionalContactForm } from '../../components/InstitutionalContactForm';
import { InstitutionalContactReason } from '../../services/contactEmailService';
import {
  BEAVER_INSTAGRAM_URL,
  BEAVER_LINKEDIN_URL,
  BEAVER_ORG_NAME,
  BEAVER_SITE_URL,
  NEXCLIN_FOOTER_ATTRIBUTION_PREFIX,
} from '../../services/institutionalIdentity';
import doctorConsultationPhoto from '../../assets/images/nexclin_doctor_consultation_1798034996415.jpg';
import multiprofessionalTeamPhoto from '../../assets/images/nexclin_multiprofessional_team_1798034996442.jpg';

interface LandingPageProps {
  onAccessClinic: () => void;
  onAccessSuperAdmin: () => void;
}

type CommercialCycle = 'monthly' | 'quarterly' | 'yearly';

export const LandingPage: React.FC<LandingPageProps> = ({
  onAccessClinic,
  onAccessSuperAdmin,
}) => {
  const { refreshSessionProfile } = useAuth();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [isLoadingPlans, setIsLoadingPlans] = useState<boolean>(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<CommercialCycle>('monthly');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [teamImgFailed, setTeamImgFailed] = useState(false);

  // Estado do modal interno de solicitação de demonstração e suporte
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [contactModalReason, setContactModalReason] =
    useState<InstitutionalContactReason>('demo');

  const openContactModal = (reason: InstitutionalContactReason = 'demo') => {
    setContactModalReason(reason);
    setIsContactModalOpen(true);
  };

  const loadPlansStrict = useCallback(async () => {
    setIsLoadingPlans(true);
    const result = await fetchPublicPlansStrict({ includeInactive: false });
    if (!result.success) {
      setPlans([]);
      setPlansError(
        result.error ||
          'Não foi possível carregar os planos comerciais diretamente do banco de dados.'
      );
    } else {
      setPlans(sortPlansByCommercialOrder(result.plans));
      setPlansError(null);
    }
    setIsLoadingPlans(false);
  }, []);

  useEffect(() => {
    void loadPlansStrict();

    const handleFocus = () => {
      void loadPlansStrict();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadPlansStrict();
      }
    };
    const handlePlansUpdated = () => {
      void loadPlansStrict();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('medsync-plans-updated', handlePlansUpdated);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('medsync-plans-updated', handlePlansUpdated);
    };
  }, [loadPlansStrict]);

  const maxQuarterlyDiscount = useMemo(() => {
    const paidPlans = plans.filter((p) => p.priceMonthly > 0);
    if (paidPlans.length === 0) return 0;
    return Math.max(
      ...paidPlans.map((p) => calculatePlanCyclePricing(p, 'quarterly').discountPercent)
    );
  }, [plans]);

  const maxYearlyDiscount = useMemo(() => {
    const paidPlans = plans.filter((p) => p.priceMonthly > 0);
    if (paidPlans.length === 0) return 0;
    return Math.max(
      ...paidPlans.map((p) => calculatePlanCyclePricing(p, 'yearly').discountPercent)
    );
  }, [plans]);

  // Modal real de cadastro + provisionamento de teste gratuito de 10 dias
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [clinicName, setClinicName] = useState('');
  const [responsibleName, setResponsibleName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [documentNumber, setDocumentNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [selectedPlanCode, setSelectedPlanCode] = useState('trial');
  const [isSubmittingSignup, setIsSubmittingSignup] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);
  const [signupSuccessNotice, setSignupSuccessNotice] = useState<{
    message: string;
    requiresEmailConfirmation: boolean;
    trialEndsAt?: string;
  } | null>(null);

  const openTrialModal = (planCode = 'trial') => {
    setSelectedPlanCode(planCode);
    setSignupError(null);
    setSignupSuccessNotice(null);
    setIsRegisterModalOpen(true);
  };

  const handleRegisterClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingSignup) return;
    setSignupError(null);
    setSignupSuccessNotice(null);
    setIsSubmittingSignup(true);

    try {
      const res = await registerTrialClinic({
        clinicName,
        responsibleName,
        email,
        phone,
        documentNumber: documentNumber.trim() || undefined,
        password,
        confirmPassword,
        planCode: selectedPlanCode,
      });

      if (!res.success) {
        setSignupError(res.error || 'Não foi possível criar sua clínica de teste.');
        return;
      }

      if (res.requiresEmailConfirmation || !res.signedIn) {
        setSignupSuccessNotice({
          requiresEmailConfirmation: true,
          trialEndsAt: res.trialEndsAt,
          message:
            'Conta criada com sucesso. Confirme o link enviado ao seu e-mail comercial para acessar o painel da clínica com 10 dias de avaliação gratuita.',
        });
        return;
      }

      await refreshSessionProfile();
      setIsRegisterModalOpen(false);
      onAccessClinic();
    } finally {
      setIsSubmittingSignup(false);
    }
  };

  const capabilities = [
    {
      index: '01.',
      title: 'Agenda Multiprofissional e Google Calendar',
      description:
        'Organize consultas por filial, especialidade, procedimento e profissional habilitado. Cada profissional mantém sua própria subagenda no Google Calendar com validação contra sobreposição, bloqueios e controle de expediente.',
      icon: Calendar,
      span: 'md:col-span-2',
    },
    {
      index: '02.',
      title: 'Prontuário Eletrônico (SOAP e Evolução Livre)',
      description:
        'Registros clínicos com anamnese, alternância entre SOAP e evolução livre, anexos individuais por campo, prescrições, atestados e impressão padronizada com a identidade de cada clínica.',
      icon: FileText,
      span: 'md:col-span-1',
    },
    {
      index: '03.',
      title: 'Operação Multiunidade (Modelos A e B)',
      description:
        'Gerencie matriz e filiais em um único painel. Adote base isolada por unidade (Modelo A) ou prontuário compartilhado entre filiais autorizadas (Modelo B).',
      icon: Building2,
      span: 'md:col-span-1',
    },
    {
      index: '04.',
      title: 'Automação via WhatsApp e n8n',
      description:
        'Fluxo integrado de confirmações, lembretes de consulta, portal de agendamento online e painel de chamada na recepção para organizar o fluxo de atendimento.',
      icon: MessageSquare,
      span: 'md:col-span-2',
    },
    {
      index: '05.',
      title: 'Financeiro, Caixa e Recibos',
      description:
        'Controle contas a receber por filial e profissional, emita recibos e acompanhe a movimentação diária da clínica.',
      icon: DollarSign,
      span: 'md:col-span-1',
    },
    {
      index: '06.',
      title: 'Site White-Label e Domínio Próprio',
      description:
        'Cada clínica conta com identidade visual própria, domínio personalizado e página de agendamento online conectada à agenda da equipe.',
      icon: Globe,
      span: 'md:col-span-2',
    },
  ];

  const benefits = [
    {
      title: 'Isolamento rigoroso entre clínicas e filiais',
      description:
        'Cada organização acessa exclusivamente seus próprios pacientes, agendas, documentos e configurações, com validação por perfil e unidade no servidor.',
    },
    {
      title: 'Controle granular de permissões por perfil',
      description:
        'Configure o que recepção, profissionais de saúde, financeiro e administradores podem visualizar, criar, editar ou administrar em cada módulo.',
    },
    {
      title: 'Preservação integral do histórico clínico',
      description:
        'Inativar profissionais, procedimentos ou pacientes não apaga registros anteriores. Prontuários, evoluções e consultas passadas continuam rastreáveis.',
    },
    {
      title: 'Continuidade direta após os 10 dias grátis',
      description:
        'Os dados cadastrados durante o período de avaliação gratuita permanecem intactos na migração para qualquer plano comercial.',
    },
  ];

  const faqs = [
    {
      q: 'Como funciona o teste gratuito de 10 dias?',
      a: 'Ao concluir o cadastro, provisionamos automaticamente sua organização, clínica, unidade matriz e usuário administrador com acesso completo por 10 dias corridos, sem cobrança antecipada. Se o período expirar antes da contratação de um plano, os cadastros e prontuários permanecem preservados até a ativação da assinatura.',
    },
    {
      q: 'Como funciona a integração com o Google Calendar para vários profissionais?',
      a: 'A clínica conecta sua conta Google via autorização OAuth segura e cada profissional ativo recebe sua própria agenda individual vinculada ao NexClin. As consultas respeitam expediente, bloqueios, duração do procedimento e regras de não sobreposição.',
    },
    {
      q: 'Posso migrar do teste grátis para o plano pago sem perder meus dados?',
      a: 'Sim. A contratação do plano mensal, trimestral ou anual converte a mesma clínica e mantém pacientes, agenda, prontuários, equipe e configurações cadastradas durante os 10 dias de teste.',
    },
    {
      q: 'Qual é a diferença entre Modelo A e Modelo B nas filiais?',
      a: 'No Modelo A, cada filial mantém sua base isolada de pacientes. No Modelo B, as filiais autorizadas compartilham cadastro e prontuário eletrônico completo com controle de permissões por usuário.',
    },
    {
      q: 'Os preços mostrados na página são garantidos?',
      a: 'Sim. Todos os valores, descontos trimestrais e anuais e limites de usuários, filiais e pacientes são carregados diretamente do servidor oficial de planos comerciais do NexClin.',
    },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans">
      {/* Top Bar Contract: 3 zonas equilibradas */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#conheca"
            className="whitespace-nowrap shrink-0 flex items-center"
            aria-label={APP_BRAND.name}
          >
            <NexClinBrandLogo variant="light" size="sm" />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#solucoes"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Soluções
            </a>
            <a
              href="#beneficios"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Benefícios
            </a>
            <a
              href="#planos"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Planos
            </a>
            <a
              href="#contato"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Contato
            </a>
            <a
              href={`${APP_DOMAINS.helpUrl}/`}
              onClick={(e) => {
                if (DomainResolver.isSimulationAllowed()) {
                  e.preventDefault();
                  DomainResolver.navigateToHelpCenter('/');
                }
              }}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Central de Ajuda
            </a>
            <button
              type="button"
              onClick={onAccessClinic}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Entrar na Clínica
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onAccessClinic}
              className="md:hidden px-3 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => openTrialModal('trial')}
              className="px-4 py-2 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Teste grátis 10 dias
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section — Editorial Split */}
      <section
        id="conheca"
        className="pt-12 pb-16 sm:pt-16 sm:pb-20 px-6 bg-slate-50 border-b border-slate-200"
      >
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-semibold text-sky-700">
                {APP_BRAND.name} · {APP_BRAND.slogan}
              </p>

              <h1
                className="font-extrabold tracking-tight text-slate-900 leading-[1.08]"
                style={{
                  fontSize: 'clamp(2.15rem, 3.6vw, 3.25rem)',
                  textWrap: 'balance',
                }}
              >
                Gestão clínica clara para consultórios e redes com múltiplas filiais.
              </h1>

              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Reúna agenda multiprofissional integrada ao Google Calendar, prontuário eletrônico completo, controle de filiais, financeiro e site white-label em uma plataforma com isolamento real por clínica.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => openTrialModal('trial')}
                  className="px-6 py-3 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span>Começar Teste Grátis de 10 Dias</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => openContactModal('demo')}
                  className="px-6 py-3 text-xs font-semibold text-slate-800 hover:text-slate-950 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl transition-colors text-center whitespace-nowrap shrink-0"
                >
                  Solicitar demonstração
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] sm:min-h-[340px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-200 relative">
                {!heroImgFailed ? (
                  <img
                    src={doctorConsultationPhoto}
                    alt="Médico utilizando sistema de gestão clínica em consultório moderno"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-100 to-sky-50">
                    <Stethoscope className="w-10 h-10 text-sky-700 mb-3" />
                    <span className="text-sm font-bold text-slate-800">
                      Gestão Clínica Integrada
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full-width factual pillars row */}
          <div className="pt-8 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-xs">
            <div className="space-y-1">
              <span className="block text-sm font-bold text-slate-900 tabular-nums">
                10 dias grátis
              </span>
              <span className="text-slate-600 leading-relaxed block">
                Teste completo sem cartão de crédito e sem cobrança antecipada.
              </span>
            </div>
            <div className="space-y-1">
              <span className="block text-sm font-bold text-slate-900">
                Google Calendar individual
              </span>
              <span className="text-slate-600 leading-relaxed block">
                Subagendas separadas por profissional com proteção contra conflito.
              </span>
            </div>
            <div className="space-y-1">
              <span className="block text-sm font-bold text-slate-900">
                Modelos A e B
              </span>
              <span className="text-slate-600 leading-relaxed block">
                Base isolada por unidade ou prontuário unificado entre filiais.
              </span>
            </div>
            <div className="space-y-1">
              <span className="block text-sm font-bold text-slate-900">
                LGPD e CFM
              </span>
              <span className="text-slate-600 leading-relaxed block">
                Controle granular de acesso por perfil e trilha de auditoria.
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Soluções para Clínicas */}
      <section id="solucoes" className="py-20 px-6 max-w-6xl mx-auto space-y-12">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-semibold text-sky-700">Soluções para Clínicas</p>
          <h2
            className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Do primeiro agendamento ao prontuário e fechamento financeiro
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Cada clínica opera em ambiente próprio, com módulos conectados entre recepção, corpo clínico e administração sem retrabalho.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {capabilities.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.index}
                className={`${cap.span} p-6 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-5`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-slate-500 tabular-nums">
                    {cap.index}
                  </span>
                  <Icon className="w-5 h-5 text-sky-700" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-base font-bold text-slate-900">{cap.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{cap.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Benefícios Operacionais — Equipe Multiprofissional */}
      <section id="beneficios" className="py-20 px-6 bg-slate-50 border-y border-slate-200">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-5">
            <div className="h-full min-h-[300px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-200 relative">
              {!teamImgFailed ? (
                <img
                  src={multiprofessionalTeamPhoto}
                  alt="Equipe médica e de gestão em clínica moderna"
                  referrerPolicy="no-referrer"
                  onError={() => setTeamImgFailed(true)}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-100 to-sky-50">
                  <Building2 className="w-10 h-10 text-sky-700 mb-3" />
                  <span className="text-sm font-bold text-slate-800">
                    Equipes Multiprofissionais
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-center space-y-8">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-sky-700">Benefícios</p>
              <h2
                className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                Feito para clínicas que crescem com segurança e organização
              </h2>
            </div>

            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {benefits.map((item) => (
                <div key={item.title} className="py-4 space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Pricing Section — Fonte Única de Verdade (Supabase) */}
      <section id="planos" className="py-20 px-6 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold text-sky-700">
                Planos Comerciais · Tabela Oficial em Tempo Real
              </p>
              <h2
                className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                Escolha o plano compatível com o porte da sua clínica
              </h2>
              <p className="text-sm text-slate-600">
                Comece com 10 dias gratuitos e contrate o ciclo mensal, trimestral ou anual quando estiver pronto.
              </p>
            </div>

            {/* Segmented Control Mensal / Trimestral / Anual */}
            <div
              role="tablist"
              aria-label="Periodicidade de cobrança"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 self-start md:self-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={billingCycle === 'monthly'}
                onClick={() => setBillingCycle('monthly')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  billingCycle === 'monthly'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mensal
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={billingCycle === 'quarterly'}
                onClick={() => setBillingCycle('quarterly')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  billingCycle === 'quarterly'
                    ? 'bg-sky-700 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Trimestral{maxQuarterlyDiscount > 0 ? ` (-${maxQuarterlyDiscount}%)` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={billingCycle === 'yearly'}
                onClick={() => setBillingCycle('yearly')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  billingCycle === 'yearly'
                    ? 'bg-sky-700 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Anual{maxYearlyDiscount > 0 ? ` (-${maxYearlyDiscount}%)` : ''}
              </button>
            </div>
          </div>

          {/* Loading Skeleton / Explicit Error / Real Plans */}
          {isLoadingPlans ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="rounded-2xl p-6 bg-slate-50 border border-slate-200 space-y-4 animate-pulse"
                >
                  <div className="h-5 w-36 bg-slate-200 rounded" />
                  <div className="h-3 w-full bg-slate-200/70 rounded" />
                  <div className="h-9 w-32 bg-slate-200 rounded mt-4" />
                  <div className="h-px bg-slate-200 my-4" />
                  <div className="space-y-2.5">
                    <div className="h-3 w-4/5 bg-slate-200/70 rounded" />
                    <div className="h-3 w-3/4 bg-slate-200/70 rounded" />
                    <div className="h-3 w-5/6 bg-slate-200/70 rounded" />
                  </div>
                  <div className="h-10 w-full bg-slate-200 rounded-xl mt-6" />
                </div>
              ))}
            </div>
          ) : plansError || plans.length === 0 ? (
            <div className="p-8 bg-slate-50 rounded-2xl border border-rose-200 text-center space-y-4 max-w-2xl mx-auto">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900">
                  Não foi possível carregar os planos oficiais no momento
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {plansError ||
                    'Nenhum plano comercial ativo retornado pelo servidor. Para evitar divergência de valores, os preços não são exibidos fora do banco de dados.'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void loadPlansStrict()}
                  className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Tentar novamente</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              {plans.map((plan) => {
                const isPopular = Boolean(plan.isPopular);
                const pricing = calculatePlanCyclePricing(plan, billingCycle);
                const isTrial = pricing.isTrial;
                const isTrialNonApplicableCycle =
                  isTrial && (billingCycle === 'quarterly' || billingCycle === 'yearly');

                return (
                  <div
                    key={plan.id}
                    className={`rounded-2xl p-6 flex flex-col justify-between transition ${
                      isPopular
                        ? 'bg-slate-900 text-white border border-slate-900'
                        : 'bg-slate-50 text-slate-900 border border-slate-200'
                    }`}
                  >
                    <div className="space-y-5">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`font-medium ${
                              isPopular ? 'text-sky-300' : 'text-slate-500'
                            }`}
                          >
                            {isTrial
                              ? `Avaliação gratuita · ${plan.trialDays || 10} dias corridos`
                              : isPopular
                              ? 'Mais escolhido pelas clínicas'
                              : 'Plano comercial'}
                          </span>
                        </div>
                        <h3 className="text-lg font-bold">{plan.name}</h3>
                        <p
                          className={`text-xs leading-relaxed ${
                            isPopular ? 'text-slate-300' : 'text-slate-600'
                          }`}
                        >
                          {plan.description}
                        </p>
                      </div>

                      <div className="pt-1 space-y-1">
                        {isTrialNonApplicableCycle ? (
                          <>
                            <div className="text-2xl font-extrabold text-slate-700">
                              Não aplicável
                            </div>
                            <p className="text-[11px] font-mono tabular-nums text-slate-500">
                              Plano Grátis: R$ 0,00 por {plan.trialDays || 10} dias corridos
                            </p>
                          </>
                        ) : (
                          <>
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-xs font-semibold">R$</span>
                              <span className="text-3xl font-extrabold tabular-nums">
                                {isTrial ? '0,00' : formatBrl(pricing.effectiveMonthly)}
                              </span>
                              <span
                                className={`text-xs ${
                                  isPopular ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                {isTrial ? `/ ${plan.trialDays || 10} dias corridos` : '/mês'}
                              </span>
                            </div>

                            {isTrial && (
                              <p className="text-[11px] font-mono text-slate-500">
                                Ativo para novos cadastros sem cartão
                              </p>
                            )}
                            {!isTrial && billingCycle === 'monthly' && (
                              <p
                                className={`text-[11px] font-mono tabular-nums ${
                                  isPopular ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                Cobrança mensal de R$ {formatBrl(pricing.finalPeriodAmount)}
                              </p>
                            )}
                            {!isTrial && billingCycle === 'quarterly' && (
                              <p
                                className={`text-[11px] font-mono tabular-nums ${
                                  isPopular ? 'text-sky-300' : 'text-emerald-700'
                                }`}
                              >
                                Cobrança de R$ {formatBrl(pricing.finalPeriodAmount)} por trimestre
                                {pricing.discountPercent > 0
                                  ? ` (${pricing.discountPercent}% OFF)`
                                  : ''}
                              </p>
                            )}
                            {!isTrial && billingCycle === 'yearly' && (
                              <p
                                className={`text-[11px] font-mono tabular-nums ${
                                  isPopular ? 'text-sky-300' : 'text-emerald-700'
                                }`}
                              >
                                Cobrança de R$ {formatBrl(pricing.finalPeriodAmount)} por ano
                                {pricing.discountPercent > 0
                                  ? ` (${pricing.discountPercent}% OFF)`
                                  : ''}
                              </p>
                            )}
                          </>
                        )}
                      </div>

                      <div
                        className={`h-px ${isPopular ? 'bg-slate-800' : 'bg-slate-200'}`}
                      />

                      <ul className="space-y-2.5 text-xs">
                        <li className="flex items-center gap-2">
                          <Check
                            className={`w-4 h-4 shrink-0 ${
                              isPopular ? 'text-sky-400' : 'text-sky-700'
                            }`}
                          />
                          <span>
                            Até <strong className="tabular-nums">{plan.maxBranches}</strong>{' '}
                            {plan.maxBranches === 1 ? 'unidade/filial' : 'unidades integradas'}
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check
                            className={`w-4 h-4 shrink-0 ${
                              isPopular ? 'text-sky-400' : 'text-sky-700'
                            }`}
                          />
                          <span>
                            Até <strong className="tabular-nums">{plan.maxUsers}</strong>{' '}
                            usuários da equipe
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check
                            className={`w-4 h-4 shrink-0 ${
                              isPopular ? 'text-sky-400' : 'text-sky-700'
                            }`}
                          />
                          <span>
                            Até{' '}
                            <strong className="tabular-nums">
                              {plan.maxPatients.toLocaleString('pt-BR')}
                            </strong>{' '}
                            pacientes cadastrados
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check
                            className={`w-4 h-4 shrink-0 ${
                              isPopular ? 'text-sky-400' : 'text-sky-700'
                            }`}
                          />
                          <span>
                            {plan.hasPatientSharing
                              ? 'Compartilhamento Modelo A & B entre filiais'
                              : 'Base isolada por unidade (Modelo A)'}
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check
                            className={`w-4 h-4 shrink-0 ${
                              isPopular ? 'text-sky-400' : 'text-sky-700'
                            }`}
                          />
                          <span>
                            {plan.hasCustomWebsite
                              ? 'Site White-Label + Agendamento Online'
                              : 'Agendamento interno da recepção'}
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check
                            className={`w-4 h-4 shrink-0 ${
                              isPopular ? 'text-sky-400' : 'text-sky-700'
                            }`}
                          />
                          <span>
                            {plan.hasWhatsAppAutomation
                              ? 'Automação WhatsApp Oficial + Lembretes'
                              : 'Confirmação manual via WhatsApp'}
                          </span>
                        </li>
                        {plan.hasFinancialModule && (
                          <li className="flex items-center gap-2">
                            <Check
                              className={`w-4 h-4 shrink-0 ${
                                isPopular ? 'text-sky-400' : 'text-sky-700'
                              }`}
                            />
                            <span>Módulo Financeiro, Caixa & Recibos</span>
                          </li>
                        )}
                        {plan.hasAdvancedReports && (
                          <li className="flex items-center gap-2">
                            <Check
                              className={`w-4 h-4 shrink-0 ${
                                isPopular ? 'text-sky-400' : 'text-sky-700'
                              }`}
                            />
                            <span>Indicadores Gerenciais e Produtividade</span>
                          </li>
                        )}
                      </ul>
                    </div>

                    <div className="pt-6">
                      <button
                        type="button"
                        onClick={() => openTrialModal(plan.code)}
                        className={`w-full py-2.5 px-4 text-xs font-bold rounded-xl transition-colors whitespace-nowrap ${
                          isPopular
                            ? 'bg-sky-600 hover:bg-sky-500 text-white'
                            : 'bg-slate-900 hover:bg-slate-800 text-white'
                        }`}
                      >
                        {isTrial
                          ? 'Experimente grátis por 10 dias'
                          : `Testar 10 dias · ${plan.name}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Implantação Assistida e Treinamento Presencial */}
      <section
        id="treinamento-presencial"
        className="py-20 px-6 bg-white border-b border-slate-200"
      >
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-6 space-y-5">
              <p className="text-xs font-semibold text-sky-700 inline-flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4" />
                <span>Serviço opcional sob consulta</span>
              </p>
              <h2
                className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight leading-tight"
                style={{ textWrap: 'balance' }}
              >
                Implantação assistida e treinamento presencial
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Além da documentação online e do uso intuitivo da plataforma, sua clínica pode contratar um acompanhamento presencial opcional para apoiar a configuração inicial e a capacitação prática da equipe diretamente no dia a dia da operação.
              </p>
              <p className="text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                Atendimento presencial mediante consulta de disponibilidade e orçamento.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => openContactModal('training')}
                  className="px-6 py-3 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span>Consultar treinamento presencial</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-7 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">
                  O que pode ser contemplado no acompanhamento
                </h3>
                <ul className="space-y-3 text-sm text-slate-700">
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                    <span>Auxílio na configuração inicial e parametrização da clínica e filiais.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                    <span>Apoio na organização de agendas, profissionais, usuários e permissões.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                    <span>Orientação operacional prática para recepcionistas, administradores e profissionais de saúde.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                    <span>Esclarecimento de dúvidas em tempo real e apoio durante a transição de processos.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                    <span>Adaptação dos fluxos de atendimento à rotina específica da sua clínica.</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* Divulgação da Central de Ajuda */}
          <div className="rounded-2xl border border-slate-200 bg-slate-900 text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold text-sky-300 inline-flex items-center gap-1.5">
                <BookOpen className="w-4 h-4" />
                <span>Documentação aberta em ajuda.nexclin.com.br</span>
              </p>
              <h3 className="text-xl font-bold tracking-tight">
                Aprenda a utilizar o NexClin no seu ritmo.
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Consulte tutoriais passo a passo, guias de configuração, solução de problemas e explicações organizadas por módulo na nossa Central de Ajuda pública — sem necessidade de login.
              </p>
            </div>
            <div className="shrink-0">
              <a
                href={`${APP_DOMAINS.helpUrl}/`}
                onClick={(e) => {
                  if (DomainResolver.isSimulationAllowed()) {
                    e.preventDefault();
                    DomainResolver.navigateToHelpCenter('/');
                  }
                }}
                className="px-5 py-3 text-xs font-bold text-slate-900 bg-white hover:bg-slate-100 rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <span>Acessar Central de Ajuda</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Contato e Solicitação de Demonstração */}
      <section id="contato" className="py-20 px-6 bg-slate-50 border-b border-slate-200">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-5">
            <p className="text-xs font-semibold text-sky-700">Contato</p>
            <h2
              className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              Solicite uma demonstração ou fale com nossa equipe
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Conheça como o NexClin pode ajudar sua clínica a organizar atendimentos, profissionais, pacientes e processos de gestão em uma plataforma integrada.
            </p>
            <div className="space-y-3 pt-2 text-xs text-slate-700">
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-sky-700 shrink-0" />
                <button
                  type="button"
                  onClick={() => openContactModal('support')}
                  className="font-semibold hover:text-sky-700 transition-colors"
                >
                  Fale com o suporte
                </button>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => openTrialModal('trial')}
                  className="px-5 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors inline-flex items-center gap-2"
                >
                  <span>Ou iniciar teste grátis agora</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="bg-white rounded-2xl border border-slate-200 p-6">
              <InstitutionalContactForm idPrefix="inline-contact" initialReason="demo" />
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="duvidas" className="py-20 px-6 max-w-4xl mx-auto space-y-10">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500">Perguntas Frequentes</p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Dúvidas sobre contratação, filiais e agenda
          </h2>
        </div>

        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {faqs.map((f, i) => (
            <div key={i} className="py-5 space-y-2">
              <h3 className="font-bold text-sm text-slate-900">{f.q}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{f.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-slate-950 text-slate-400 py-10 px-6 border-t border-slate-800 text-xs">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-white">
              <NexClinBrandLogo
                variant="dark"
                size="sm"
                showSubtitle
                subtitle={APP_BRAND.slogan}
              />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <a
                href={`${APP_DOMAINS.helpUrl}/`}
                onClick={(e) => {
                  if (DomainResolver.isSimulationAllowed()) {
                    e.preventDefault();
                    DomainResolver.navigateToHelpCenter('/');
                  }
                }}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Central de Ajuda
              </a>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onAccessClinic}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Acesso Clínica
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onAccessSuperAdmin}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                {APP_BRAND.adminName}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => openContactModal('support')}
                className="hover:text-white transition-colors whitespace-nowrap"
              >
                Fale com o suporte
              </button>
              <span aria-hidden="true">·</span>
              <span>Conformidade LGPD & CFM</span>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-400">
            <p className="text-center sm:text-left leading-relaxed">
              {NEXCLIN_FOOTER_ATTRIBUTION_PREFIX}
              <a
                href={BEAVER_SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-200 underline decoration-slate-600 underline-offset-2 hover:text-white hover:decoration-white transition-colors"
              >
                {BEAVER_ORG_NAME}
              </a>
              .
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 whitespace-nowrap">
              <span className="text-slate-500">Canais da {BEAVER_ORG_NAME}:</span>
              <a
                href={BEAVER_INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Instagram oficial da ${BEAVER_ORG_NAME}`}
                className="hover:text-white transition-colors"
              >
                Instagram
              </a>
              <span aria-hidden="true" className="text-slate-700">·</span>
              <a
                href={BEAVER_LINKEDIN_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`LinkedIn oficial da ${BEAVER_ORG_NAME}`}
                className="hover:text-white transition-colors"
              >
                LinkedIn
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Modal Real de Cadastro e Provisionamento do Teste Gratuito de 10 Dias */}
      {isRegisterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-5 my-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  Criar Conta com 10 Dias de Teste Grátis
                </h3>
                <p className="text-xs text-slate-600">
                  Provisionamos automaticamente sua organização, unidade matriz, sala inicial e usuário administrador no servidor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRegisterModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {signupSuccessNotice ? (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Ambiente da Clínica Provisionado</span>
                  </div>
                  <p className="leading-relaxed">{signupSuccessNotice.message}</p>
                  {signupSuccessNotice.trialEndsAt && (
                    <p className="font-mono text-[11px] text-emerald-800">
                      Teste válido até{' '}
                      {new Date(signupSuccessNotice.trialEndsAt).toLocaleDateString('pt-BR')}
                    </p>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsRegisterModalOpen(false);
                      onAccessClinic();
                    }}
                    className="px-4 py-2 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-xl"
                  >
                    Ir para Login da Clínica
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRegisterClinic} className="space-y-3.5 text-xs">
                {signupError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{signupError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nome da Clínica
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      placeholder="Ex: Clínica Saúde Integrada"
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nome do Responsável
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      placeholder="Ex: Dr. Carlos Almeida"
                      value={responsibleName}
                      onChange={(e) => setResponsibleName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      E-mail Comercial
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="gestao@suaclinica.com.br"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      WhatsApp / Telefone
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="(11) 98765-4321"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      CNPJ ou CPF (Opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="00.000.000/0001-00"
                      value={documentNumber}
                      onChange={(e) => setDocumentNumber(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Plano de Interesse
                    </label>
                    <select
                      value={selectedPlanCode}
                      onChange={(e) => setSelectedPlanCode(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-slate-50 font-semibold text-slate-900"
                    >
                      {plans.length > 0 ? (
                        plans.map((p) => (
                          <option key={p.id} value={p.code}>
                            {p.name}{' '}
                            {p.priceMonthly > 0
                              ? `(R$ ${formatBrl(p.priceMonthly)}/mês após teste)`
                              : `(${p.trialDays || 10} dias grátis)`}
                          </option>
                        ))
                      ) : (
                        <option value="trial">Teste Grátis (10 dias)</option>
                      )}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Senha de Acesso
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="Mínimo 8 caracteres"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Confirmar Senha
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="Repita a senha"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
                  <span>
                    Prazo de 10 dias calculado no servidor. Apenas um teste gratuito por e-mail ou CNPJ/CPF.
                  </span>
                </div>

                <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsRegisterModalOpen(false)}
                    disabled={isSubmittingSignup}
                    className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingSignup}
                    className="px-5 py-2 font-bold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-xl inline-flex items-center gap-2"
                  >
                    {isSubmittingSignup ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Provisionando clínica...</span>
                      </>
                    ) : (
                      <span>Iniciar Teste Grátis de 10 Dias</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Interno de Solicitação de Demonstração e Suporte */}
      {isContactModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nexclin-contact-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-5 my-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <h3
                  id="nexclin-contact-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  {contactModalReason === 'support'
                    ? 'Fale com o suporte do NexClin'
                    : contactModalReason === 'training'
                    ? 'Consultar treinamento presencial e implantação'
                    : 'Solicite uma demonstração do NexClin'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {contactModalReason === 'training'
                    ? 'Conte sobre o porte e a localização da sua clínica. O atendimento presencial é realizado mediante consulta de disponibilidade e orçamento.'
                    : 'Conheça como o NexClin pode ajudar sua clínica a organizar atendimentos, profissionais, pacientes e processos de gestão em uma plataforma integrada.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsContactModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 shrink-0"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <InstitutionalContactForm
              idPrefix="modal-contact"
              initialReason={contactModalReason}
              showCancelButton
              onCancel={() => setIsContactModalOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
