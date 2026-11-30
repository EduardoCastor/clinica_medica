import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { NexClinBrandLogo } from './NexClinBrandLogo';
import { APP_BRAND } from '../config/appConfig';
import { DomainResolver } from '../services/domainResolver';
import {
  EXPIRED_RECOVERY_LINK_MESSAGE,
  PASSWORD_UPDATE_SUCCESS_MESSAGE,
  validatePasswordPolicy,
} from '../services/passwordRecoveryUtils';

interface ResetPasswordScreenProps {
  onComplete?: () => void;
}

export const ResetPasswordScreen: React.FC<ResetPasswordScreenProps> = ({ onComplete }) => {
  const {
    updatePassword,
    clearPasswordRecovery,
    verifyRecoverySession,
    recoverySessionStatus,
    isAuthLoading,
  } = useAuth();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const submittingLockRef = useRef(false);

  useEffect(() => {
    if (recoverySessionStatus === 'idle' && !isSuccess) {
      void verifyRecoverySession();
    }
  }, [recoverySessionStatus, isSuccess, verifyRecoverySession]);

  const policy = useMemo(
    () => validatePasswordPolicy(newPassword, confirmPassword),
    [newPassword, confirmPassword]
  );

  const showInlineMismatch =
    confirmPassword.length > 0 && newPassword.length > 0 && newPassword !== confirmPassword;

  const isValidatingLink =
    !isSuccess &&
    (recoverySessionStatus === 'validating' ||
      (recoverySessionStatus === 'idle' && isAuthLoading));

  const isInvalidOrExpired = !isSuccess && !isValidatingLink && recoverySessionStatus !== 'ready';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingLockRef.current || isSubmitting || isSuccess) return;

    setErrorMessage(null);

    if (!policy.isValid) {
      setErrorMessage(
        policy.errorMessage || 'Verifique os requisitos de segurança antes de salvar sua nova senha.'
      );
      return;
    }

    submittingLockRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await updatePassword(newPassword, confirmPassword);
      if (!res.success) {
        setErrorMessage(res.error || 'Não foi possível atualizar sua senha.');
        return;
      }

      setNewPassword('');
      setConfirmPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setIsSuccess(true);
    } finally {
      submittingLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleBackToLogin = () => {
    clearPasswordRecovery();
    DomainResolver.navigateToClinicApp();
    if (onComplete) onComplete();
  };

  const handleRequestNewLink = () => {
    clearPasswordRecovery();
    DomainResolver.navigateToClinicApp({ openResetMode: true });
    if (onComplete) onComplete();
  };

  const requirements = [
    {
      label: 'Pelo menos 8 caracteres',
      met: policy.hasMinLength,
    },
    {
      label: 'Pelo menos uma letra',
      met: policy.hasLetter,
    },
    {
      label: 'Pelo menos um número',
      met: policy.hasNumber,
    },
    {
      label: 'Confirmar que os dois campos são iguais',
      met: policy.passwordsMatch,
    },
  ];

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-8 sm:py-12 bg-gradient-to-br from-slate-50 via-sky-50/40 to-slate-100">
      <div className="w-full max-w-md space-y-5">
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl overflow-hidden">
          <div className="p-6 sm:p-8 pb-6 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950 border-b border-slate-800 text-center space-y-4 text-white">
            <div className="flex justify-center">
              <NexClinBrandLogo
                variant="dark"
                size="lg"
                showSubtitle
                subtitle={APP_BRAND.slogan}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-sky-300">
                {APP_BRAND.name} · Recuperação de Acesso
              </p>
              <h1 className="text-lg font-bold text-white tracking-tight">
                Redefinir sua senha
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed max-w-xs mx-auto">
                Informe sua nova senha para recuperar o acesso à sua conta.
              </p>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-5">
            {isValidatingLink ? (
              <div
                role="status"
                aria-live="polite"
                className="py-8 flex flex-col items-center justify-center gap-3 text-center"
              >
                <Loader2 className="w-6 h-6 animate-spin text-sky-600" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-800">
                    Validando link de recuperação...
                  </p>
                  <p className="text-xs text-slate-500">
                    Verificando a autenticidade da sua sessão com segurança.
                  </p>
                </div>
              </div>
            ) : isSuccess ? (
              <div className="space-y-5 text-xs">
                <div
                  role="status"
                  className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-3"
                >
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-emerald-950">Senha atualizada</p>
                    <p className="text-xs leading-relaxed text-emerald-900">
                      {PASSWORD_UPDATE_SUCCESS_MESSAGE}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleBackToLogin}
                  className="w-full min-h-[44px] py-3 px-4 bg-sky-600 hover:bg-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 text-white text-sm font-bold rounded-xl shadow-md transition whitespace-nowrap"
                >
                  Voltar ao login
                </button>
              </div>
            ) : isInvalidOrExpired ? (
              <div className="space-y-5 text-xs">
                <div
                  role="alert"
                  className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3"
                >
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-rose-950">Link inválido ou expirado</p>
                    <p className="text-xs leading-relaxed text-rose-900">
                      {EXPIRED_RECOVERY_LINK_MESSAGE}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleRequestNewLink}
                    className="w-full min-h-[44px] py-3 px-4 bg-sky-600 hover:bg-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 text-white text-sm font-bold rounded-xl shadow-md transition whitespace-nowrap"
                  >
                    Solicitar novo link
                  </button>

                  <button
                    type="button"
                    onClick={handleBackToLogin}
                    className="w-full min-h-[40px] py-2.5 px-4 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Voltar ao login</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-4 text-xs">
                {errorMessage && (
                  <div
                    role="alert"
                    className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-start gap-2.5"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{errorMessage}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="nexclin-new-password"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    Nova senha
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="nexclin-new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Digite sua nova senha"
                      value={newPassword}
                      disabled={isSubmitting}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm sm:text-xs border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 disabled:bg-slate-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Ocultar nova senha' : 'Mostrar nova senha'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    >
                      {showNewPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="nexclin-confirm-password"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    Confirmar nova senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="nexclin-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Repita a nova senha"
                      value={confirmPassword}
                      disabled={isSubmitting}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      aria-invalid={showInlineMismatch}
                      className={`w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm sm:text-xs border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:bg-slate-50 ${
                        showInlineMismatch
                          ? 'border-rose-400 focus:ring-rose-500 focus:border-rose-500'
                          : 'border-slate-300 focus:ring-sky-500 focus:border-sky-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={
                        showConfirmPassword
                          ? 'Ocultar confirmação de senha'
                          : 'Mostrar confirmação de senha'
                      }
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {showInlineMismatch && (
                    <p className="mt-1.5 text-[11px] font-medium text-rose-700">
                      As senhas informadas não coincidem.
                    </p>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                  <p className="text-[11px] font-bold text-slate-700">Requisitos da nova senha</p>
                  <ul className="space-y-1.5">
                    {requirements.map((item) => (
                      <li
                        key={item.label}
                        className={`flex items-center gap-2 text-[11px] transition-colors ${
                          item.met ? 'text-emerald-700 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 border ${
                            item.met
                              ? 'bg-emerald-100 border-emerald-300 text-emerald-700'
                              : 'bg-white border-slate-300 text-slate-400'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </span>
                        <span>{item.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-3 px-4 bg-sky-600 hover:bg-sky-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 text-white text-sm font-bold rounded-xl shadow-md transition flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Salvando nova senha...</span>
                    </>
                  ) : (
                    <span>Salvar nova senha</span>
                  )}
                </button>

                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={handleBackToLogin}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-lg transition whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Voltar ao login</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-100 text-center text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-slate-400" />
            <span>{APP_BRAND.name} · Segurança Multi-Tenant & LGPD</span>
          </div>
        </div>
      </div>
    </div>
  );
};
