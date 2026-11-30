import React, { useEffect, useState } from 'react';
import {
  Building2,
  Stethoscope,
  Users,
  DollarSign,
  ShieldCheck,
  ArrowRight,
  Lock,
  Mail,
  KeyRound,
  Sparkles,
  Loader2,
  CheckCircle2,
  UserPlus,
  ArrowLeft,
  AlertTriangle,
  LogOut,
  Check,
} from 'lucide-react';
import { NO_CLINIC_LINKED_MESSAGE, useAuth } from '../../contexts/AuthContext';
import { NexClinBrandLogo } from '../../components/NexClinBrandLogo';
import { APP_BRAND } from '../../config/appConfig';
import { FirstAccessBootstrapPanel } from './FirstAccessBootstrapPanel';
import { getSupabaseConfigError } from '../../services/supabaseClient';
import { DomainResolver } from '../../services/domainResolver';
import { AuthorizedOrganizationSummary } from '../../services/teamCloudService';

interface ClinicLoginScreenProps {
  onSuccess?: () => void;
}

const LICENSE_BADGE_MAP: Record<string, { label: string; className: string }> = {
  TESTE_ATIVO: { label: 'Teste Ativo', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  ATIVA: { label: 'Licença Ativa', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  TESTE_EXPIRADO: { label: 'Teste Expirado', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  PAGAMENTO_PENDENTE: { label: 'Pagamento Pendente', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  INADIMPLENTE: { label: 'Inadimplente', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  SUSPENSA: { label: 'Suspensa', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  CANCELADA: { label: 'Cancelada', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const ROLE_LABEL_MAP: Record<string, string> = {
  clinic_admin: 'Administrador da Clínica',
  branch_admin: 'Administrador de Filial',
  doctor: 'Médico(a)',
  physiotherapist: 'Especialista Clínico',
  receptionist: 'Recepção / Secretaria',
  financial: 'Financeiro',
  super_admin: 'Administrador',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export const ClinicLoginScreen: React.FC<ClinicLoginScreenProps> = ({ onSuccess }) => {
  const {
    usersList,
    login,
    logout,
    signInWithEmail,
    sendPasswordReset,
    isAuthenticated,
    isSupabaseAuthMode,
    isDevSimulationMode,
    bootstrapStatus,
    authError,
    clearAuthError,
    authorizedOrganizations,
    requiresOrganizationSelection,
    noClinicLinked,
    organizationAccessError,
    selectOrganization,
  } = useAuth();

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);
  const [isResetMode, setIsResetMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('reset') === '1';
  });
  const [isFirstAccessView, setIsFirstAccessView] = useState(false);

  useEffect(() => {
    const syncResetModeFromUrl = () => {
      if (typeof window === 'undefined') return;
      if (new URLSearchParams(window.location.search).get('reset') === '1') {
        setIsResetMode(true);
        setErrorMessage(null);
        setResetSuccessMessage(null);
      }
    };
    window.addEventListener('medsync_domain_simulation_changed', syncResetModeFromUrl);
    return () => {
      window.removeEventListener('medsync_domain_simulation_changed', syncResetModeFromUrl);
    };
  }, []);

  const clearResetQueryParam = () => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('reset')) {
        url.searchParams.delete('reset');
        window.history.replaceState({}, '', `${url.pathname}${url.search}`);
      }
    } catch {
      // ignore history errors
    }
  };
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectingOrgId, setSelectingOrgId] = useState<string | null>(null);

  // Bootstrap legado nunca deve ser exibido automaticamente na entrada central /login
  const isExplicitBootstrapRequest =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('first_access') === 'newton-mureb';

  const canShowFirstAccess = Boolean(
    isExplicitBootstrapRequest &&
      isSupabaseAuthMode &&
      bootstrapStatus.checkedFromCloud &&
      bootstrapStatus.needsBootstrap &&
      !bootstrapStatus.alreadyInitialized
  );

  // Clinic staff users (rendered exclusively in local dev simulation without cloud auth)
  const staffUsers = usersList.filter(
    (u) => u.role !== 'super_admin' && u.role !== 'patient' && u.role !== 'physiotherapist' && u.isActive
  );

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setResetSuccessMessage(null);
    clearAuthError();
    setIsSubmitting(true);

    try {
      if (isResetMode) {
        const res = await sendPasswordReset(emailInput);
        if (!res.success) {
          setErrorMessage(res.error || 'Não foi possível enviar o link de recuperação.');
        } else {
          setResetSuccessMessage(
            `Instruções de redefinição enviadas para ${emailInput.trim().toLowerCase()}. Verifique sua caixa de entrada e clique no link para definir uma nova senha.`
          );
          setIsResetMode(false);
          clearResetQueryParam();
        }
        return;
      }

      const result = await signInWithEmail(emailInput, passwordInput, 'clinic');
      if (!result.success) {
        setErrorMessage(result.error || 'Falha na autenticação.');
        return;
      }
      if (onSuccess) onSuccess();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectClinic = async (org: AuthorizedOrganizationSummary) => {
    setErrorMessage(null);
    clearAuthError();
    setSelectingOrgId(org.organizationId);
    try {
      const res = await selectOrganization(org.organizationId);
      if (!res.success) {
        setErrorMessage(res.error || 'Não foi possível carregar a clínica selecionada.');
        return;
      }
      if (onSuccess) onSuccess();
    } finally {
      setSelectingOrgId(null);
    }
  };

  const handleQuickLogin = (userId: string) => {
    if (!isDevSimulationMode) return;
    login(userId);
    if (onSuccess) onSuccess();
  };

  const configError = getSupabaseConfigError();
  const displayedError = errorMessage || organizationAccessError || authError || configError;

  const isSelectingClinicView = Boolean(isAuthenticated && requiresOrganizationSelection);
  const isNoClinicBlockedView = Boolean(isAuthenticated && noClinicLinked);

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4 bg-gradient-to-br from-slate-50 via-sky-50/40 to-slate-100">
      <div className="w-full max-w-xl space-y-6">
        {/* Central Neutral NexClin Auth Card */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl overflow-hidden">
          <div className="p-8 pb-6 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950 border-b border-slate-800 text-center space-y-4 text-white">
            <div className="flex justify-center">
              <NexClinBrandLogo
                variant="dark"
                size="lg"
                showSubtitle
                subtitle={APP_BRAND.slogan}
              />
            </div>

            <div className="space-y-1">
              <h1 className="text-base font-bold text-white tracking-tight">
                {isSelectingClinicView
                  ? 'Selecione a clínica que deseja acessar'
                  : isNoClinicBlockedView
                  ? 'Acesso sem vínculo de clínica'
                  : 'Acesso ao Portal da Clínica'}
              </h1>
              <p className="text-xs text-slate-300">
                {isSelectingClinicView
                  ? 'Seu usuário possui vínculo ativo em mais de uma organização autorizada.'
                  : isNoClinicBlockedView
                  ? 'Nenhuma clínica ativa foi localizada para esta conta.'
                  : 'Entre com seu e-mail e senha para identificar automaticamente sua clínica.'}
              </p>
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-sky-200 text-[11px] font-semibold border border-sky-400/25">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-300" />
              <span>Ambiente Multi-Tenant Seguro · Identificação Automática</span>
            </div>
          </div>

          <div className="p-8 space-y-6">
            {isNoClinicBlockedView ? (
              <div className="space-y-5">
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-rose-950">Acesso bloqueado</p>
                    <p className="leading-relaxed">
                      {displayedError || NO_CLINIC_LINKED_MESSAGE}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void logout()}
                  className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-sm transition flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sair e entrar com outra conta</span>
                </button>
              </div>
            ) : isSelectingClinicView ? (
              <div className="space-y-4">
                {displayedError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{displayedError}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  {authorizedOrganizations.map((org) => {
                    const isSelecting = selectingOrgId === org.organizationId;
                    const badge =
                      LICENSE_BADGE_MAP[org.licenseStatus] ||
                      LICENSE_BADGE_MAP.ATIVA;
                    const roleLabel = ROLE_LABEL_MAP[org.roleCode] || org.roleCode;

                    return (
                      <button
                        key={org.organizationId}
                        type="button"
                        disabled={Boolean(selectingOrgId)}
                        onClick={() => void handleSelectClinic(org)}
                        className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-sky-400 hover:bg-sky-50/40 disabled:opacity-60 transition flex items-center justify-between gap-4 group"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          {org.clinicLogoUrl ? (
                            <img
                              src={org.clinicLogoUrl}
                              alt={org.clinicName}
                              className="w-11 h-11 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-sky-100 text-sky-800 border border-sky-200 flex items-center justify-center font-extrabold text-sm shrink-0">
                              {getInitials(org.clinicName)}
                            </div>
                          )}

                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-slate-900 group-hover:text-sky-800 truncate">
                                {org.clinicName}
                              </span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 text-[10px] font-bold rounded-full border ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                              <span className="font-medium text-slate-700">{roleLabel}</span>
                              {org.clinicLegalName && org.clinicLegalName !== org.clinicName && (
                                <span className="truncate">· {org.clinicLegalName}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {isSelecting ? (
                            <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                          ) : (
                            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 group-hover:bg-sky-600 group-hover:text-white text-slate-700 text-xs font-bold transition">
                              <span>Acessar</span>
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-100 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sair / Trocar conta</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {canShowFirstAccess && (
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setIsFirstAccessView(true);
                        setErrorMessage(null);
                        clearAuthError();
                      }}
                      className={`py-2 px-3 rounded-lg font-bold transition flex items-center justify-center gap-1.5 ${
                        isFirstAccessView
                          ? 'bg-white text-sky-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Primeiro acesso</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsFirstAccessView(false);
                        setErrorMessage(null);
                        clearAuthError();
                      }}
                      className={`py-2 px-3 rounded-lg font-bold transition ${
                        !isFirstAccessView
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Entrar
                    </button>
                  </div>
                )}

                {canShowFirstAccess && isFirstAccessView ? (
                  <FirstAccessBootstrapPanel
                    variant="light"
                    onSwitchToLogin={() => setIsFirstAccessView(false)}
                    onSuccess={onSuccess}
                  />
                ) : (
                  <form onSubmit={handleFormSubmit} className="space-y-4">
                    {displayedError && (
                      <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{displayedError}</span>
                      </div>
                    )}

                    {resetSuccessMessage && (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{resetSuccessMessage}</span>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        E-mail de Acesso
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          placeholder="nome@suaclinica.com.br"
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          className="w-full pl-10 pr-3 py-2.5 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                    </div>

                    {!isResetMode && (
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-xs font-bold text-slate-700">
                            Senha de Acesso
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setIsResetMode(true);
                              setErrorMessage(null);
                              setResetSuccessMessage(null);
                            }}
                            className="text-[11px] font-semibold text-sky-700 hover:text-sky-900"
                          >
                            Esqueci minha senha
                          </button>
                        </div>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            type="password"
                            required
                            autoComplete="current-password"
                            placeholder="••••••••••••"
                            value={passwordInput}
                            onChange={(e) => setPasswordInput(e.target.value)}
                            className="w-full pl-10 pr-3 py-2.5 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isResetMode ? 'Enviando link...' : 'Autenticando...'}</span>
                        </>
                      ) : (
                        <>
                          <span>{isResetMode ? 'Enviar link de redefinição' : 'Entrar na Clínica'}</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    {isResetMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsResetMode(false);
                          setErrorMessage(null);
                          clearResetQueryParam();
                        }}
                        className="w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-800"
                      >
                        Voltar para o login com senha
                      </button>
                    )}
                  </form>
                )}

                {/* Quick Demo Access ONLY in local dev without cloud auth */}
                {isDevSimulationMode && (
                  <div className="pt-4 border-t border-slate-100 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Simulação Local de Desenvolvimento (Sem Banco Conectado)
                      </span>
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {staffUsers.map((u) => {
                        const roleBadge =
                          u.role === 'clinic_admin'
                            ? { label: 'Admin Clínica', icon: <Building2 className="w-3 h-3 text-sky-600" /> }
                            : u.role === 'doctor'
                            ? { label: 'Médico', icon: <Stethoscope className="w-3 h-3 text-blue-600" /> }
                            : u.role === 'receptionist'
                            ? { label: 'Recepção', icon: <Users className="w-3 h-3 text-amber-600" /> }
                            : { label: 'Financeiro', icon: <DollarSign className="w-3 h-3 text-emerald-600" /> };

                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => handleQuickLogin(u.id)}
                            className="text-left p-2.5 rounded-xl border border-slate-200 hover:border-sky-300 hover:bg-sky-50/50 transition group flex items-center justify-between"
                          >
                            <div className="truncate pr-2">
                              <div className="flex items-center gap-1.5">
                                {roleBadge.icon}
                                <span className="text-xs font-bold text-slate-800 group-hover:text-sky-700 truncate">
                                  {u.fullName}
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-400 block mt-0.5 truncate">
                                {roleBadge.label} · {u.email}
                              </span>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-sky-600 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer Security Notice */}
          <div className="p-4 bg-slate-50 border-t border-slate-100 text-center text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-slate-400" />
            <span>Conformidade CFM nº 1.821/2007 · LGPD Dados Sensíveis · Acesso Autenticado</span>
          </div>
        </div>

        {(DomainResolver.isClinicLoginRoute() || DomainResolver.isSimulationAllowed()) && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => DomainResolver.navigateToLanding()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar para a página institucional do {APP_BRAND.name}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
