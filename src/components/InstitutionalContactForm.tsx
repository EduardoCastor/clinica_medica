import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Send } from 'lucide-react';
import {
  InstitutionalContactReason,
  submitInstitutionalContactEmail,
  validateInstitutionalContactPayload,
} from '../services/contactEmailService';

interface InstitutionalContactFormProps {
  initialReason?: InstitutionalContactReason;
  idPrefix: string;
  showCancelButton?: boolean;
  onCancel?: () => void;
}

export const InstitutionalContactForm: React.FC<InstitutionalContactFormProps> = ({
  initialReason = 'demo',
  idPrefix,
  showCancelButton = false,
  onCancel,
}) => {
  const [reason, setReason] = useState<InstitutionalContactReason>(initialReason);
  const [fullName, setFullName] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [professionalsCount, setProfessionalsCount] = useState('');
  const [cityState, setCityState] = useState('');
  const [message, setMessage] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [submittedReason, setSubmittedReason] = useState<InstitutionalContactReason | null>(null);

  useEffect(() => {
    setReason(initialReason);
  }, [initialReason]);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    if (errorMessage) setErrorMessage(null);
  };

  const resetForm = (nextReason: InstitutionalContactReason = reason) => {
    setReason(nextReason);
    setFullName('');
    setClinicName('');
    setEmail('');
    setPhone('');
    setProfessionalsCount('');
    setCityState('');
    setMessage('');
    setConsentAccepted(false);
    setWebsiteHoneypot('');
    setErrorMessage(null);
    setFieldErrors({});
    setSubmittedReason(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const payload = {
      reason,
      fullName,
      clinicName,
      email,
      phone,
      professionalsCount,
      cityState,
      message,
      consentAccepted,
      website: websiteHoneypot,
    };

    const validation = validateInstitutionalContactPayload(payload);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors as Record<string, string | undefined>);
      setErrorMessage(validation.firstError || 'Verifique os campos obrigatórios antes de enviar.');
      return;
    }

    setFieldErrors({});
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await submitInstitutionalContactEmail(payload);
      if (!result.success) {
        setErrorMessage(
          result.error ||
            'Verifique sua conexão e tente novamente. Se o problema persistir, tente novamente mais tarde.'
        );
        return;
      }
      setSubmittedReason(reason);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submittedReason) {
    const isSupport = submittedReason === 'support';
    return (
      <div className="space-y-4 text-xs">
        <div
          role="status"
          aria-live="polite"
          className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2"
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>Solicitação enviada com sucesso!</span>
          </div>
          <p className="leading-relaxed text-emerald-900/90">
            {isSupport
              ? 'Recebemos sua solicitação de suporte. Nossa equipe entrará em contato em breve.'
              : submittedReason === 'training'
              ? 'Recebemos sua solicitação de orçamento para treinamento presencial e implantação. Nossa equipe entrará em contato em breve.'
              : 'Recebemos sua solicitação de demonstração. Nossa equipe entrará em contato em breve.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => resetForm(submittedReason)}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
          >
            Enviar nova mensagem
          </button>
          {showCancelButton && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors"
            >
              Fechar
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4 text-xs">
      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-0.5"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">Não foi possível enviar sua solicitação.</p>
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          </div>
        </div>
      )}

      {/* Honeypot invisível anti-spam */}
      <div className="absolute -left-[9999px] w-px h-px overflow-hidden" aria-hidden="true">
        <label htmlFor={`${idPrefix}-website`}>Não preencha este campo</label>
        <input
          id={`${idPrefix}-website`}
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={websiteHoneypot}
          onChange={(e) => setWebsiteHoneypot(e.target.value)}
        />
      </div>

      {/* Motivo do contato */}
      <div>
        <span className="block font-semibold text-slate-700 mb-1.5">Motivo do contato</span>
        <div
          role="group"
          aria-label="Motivo do contato"
          className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200"
        >
          <button
            type="button"
            onClick={() => setReason('demo')}
            className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              reason === 'demo'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Demonstração
          </button>
          <button
            type="button"
            onClick={() => setReason('training')}
            className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              reason === 'training'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Treinamento presencial
          </button>
          <button
            type="button"
            onClick={() => setReason('support')}
            className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              reason === 'support'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Suporte
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label htmlFor={`${idPrefix}-full-name`} className="block font-semibold text-slate-700 mb-1">
            Nome completo *
          </label>
          <input
            id={`${idPrefix}-full-name`}
            type="text"
            required
            maxLength={120}
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              clearFieldError('fullName');
            }}
            placeholder="Seu nome completo"
            className={`w-full px-3 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 ${
              fieldErrors.fullName ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
            }`}
          />
          {fieldErrors.fullName && (
            <p className="mt-1 text-[11px] text-rose-700">{fieldErrors.fullName}</p>
          )}
        </div>

        <div>
          <label htmlFor={`${idPrefix}-clinic-name`} className="block font-semibold text-slate-700 mb-1">
            Nome da clínica ou empresa *
          </label>
          <input
            id={`${idPrefix}-clinic-name`}
            type="text"
            required
            maxLength={150}
            value={clinicName}
            onChange={(e) => {
              setClinicName(e.target.value);
              clearFieldError('clinicName');
            }}
            placeholder="Ex: Clínica Vida Saudável"
            className={`w-full px-3 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 ${
              fieldErrors.clinicName ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
            }`}
          />
          {fieldErrors.clinicName && (
            <p className="mt-1 text-[11px] text-rose-700">{fieldErrors.clinicName}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label htmlFor={`${idPrefix}-email`} className="block font-semibold text-slate-700 mb-1">
            E-mail corporativo ou de contato *
          </label>
          <input
            id={`${idPrefix}-email`}
            type="email"
            required
            maxLength={160}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearFieldError('email');
            }}
            placeholder="contato@suaclinica.com.br"
            className={`w-full px-3 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 ${
              fieldErrors.email ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
            }`}
          />
          {fieldErrors.email && (
            <p className="mt-1 text-[11px] text-rose-700">{fieldErrors.email}</p>
          )}
        </div>

        <div>
          <label htmlFor={`${idPrefix}-phone`} className="block font-semibold text-slate-700 mb-1">
            Telefone / WhatsApp *
          </label>
          <input
            id={`${idPrefix}-phone`}
            type="tel"
            required
            maxLength={30}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              clearFieldError('phone');
            }}
            placeholder="(11) 98765-4321"
            className={`w-full px-3 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 font-mono ${
              fieldErrors.phone ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
            }`}
          />
          {fieldErrors.phone && (
            <p className="mt-1 text-[11px] text-rose-700">{fieldErrors.phone}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label htmlFor={`${idPrefix}-professionals`} className="block font-semibold text-slate-700 mb-1">
            Quantidade de profissionais de saúde (opcional)
          </label>
          <input
            id={`${idPrefix}-professionals`}
            type="text"
            maxLength={60}
            value={professionalsCount}
            onChange={(e) => {
              setProfessionalsCount(e.target.value);
              clearFieldError('professionalsCount');
            }}
            placeholder="Ex: 5 profissionais"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
          />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-city-state`} className="block font-semibold text-slate-700 mb-1">
            Cidade e estado (opcional)
          </label>
          <input
            id={`${idPrefix}-city-state`}
            type="text"
            maxLength={120}
            value={cityState}
            onChange={(e) => {
              setCityState(e.target.value);
              clearFieldError('cityState');
            }}
            placeholder="Ex: São Paulo - SP"
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
          />
        </div>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-message`} className="block font-semibold text-slate-700 mb-1">
          Mensagem (opcional)
        </label>
        <textarea
          id={`${idPrefix}-message`}
          rows={3}
          maxLength={2000}
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            clearFieldError('message');
          }}
          placeholder={
            reason === 'support'
              ? 'Descreva brevemente como nossa equipe pode ajudar.'
              : reason === 'training'
              ? 'Informe sua cidade, porte da equipe e como deseja apoio na implantação presencial.'
              : 'Conte brevemente sobre sua operação (unidades, especialidades, agenda atual).'
          }
          className="w-full px-3 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
        />
      </div>

      <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
        <input
          id={`${idPrefix}-consent`}
          type="checkbox"
          required
          checked={consentAccepted}
          onChange={(e) => {
            setConsentAccepted(e.target.checked);
            clearFieldError('consentAccepted');
          }}
          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-700 focus:ring-sky-600 shrink-0"
        />
        <span className="text-[11px] text-slate-600 leading-relaxed">
          Autorizo o NexClin a utilizar os dados informados para entrar em contato sobre minha solicitação, conforme a Política de Privacidade.
        </span>
      </label>
      {fieldErrors.consentAccepted && (
        <p className="text-[11px] text-rose-700 -mt-2">{fieldErrors.consentAccepted}</p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        {showCancelButton && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
          >
            Cancelar
          </button>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="px-5 py-2.5 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-xl transition-colors inline-flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Enviando solicitação...</span>
            </>
          ) : (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>
                {reason === 'support'
                  ? 'Enviar solicitação de suporte'
                  : reason === 'training'
                  ? 'Consultar treinamento presencial'
                  : 'Solicitar demonstração'}
              </span>
            </>
          )}
        </button>
      </div>
    </form>
  );
};
