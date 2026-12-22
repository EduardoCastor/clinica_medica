import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { Patient } from '../../types';
import { formatPatientNameUppercase } from '../../services/patientFormatting';
import { ClinicalCloudService } from '../../services/clinicalCloudService';

interface PatientStatusModalProps {
  isOpen: boolean;
  mode: 'inactivate' | 'reactivate';
  patient: Patient | null;
  onClose: () => void;
  onSuccess: (updatedPatient: Patient, action: 'inactivated' | 'reactivated') => void;
}

export const PatientStatusModal: React.FC<PatientStatusModalProps> = ({
  isOpen,
  mode,
  patient,
  onClose,
  onSuccess,
}) => {
  const [reason, setReason] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setErrorMessage('');
      setIsSubmitting(false);
    }
  }, [isOpen, mode, patient?.id]);

  if (!isOpen || !patient) return null;

  const isInactivate = mode === 'inactivate';

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage('');

    const cleanReason = reason.trim();
    if (isInactivate && cleanReason.length < 5) {
      setErrorMessage(
        'Informe uma justificativa obrigatória com pelo menos 5 caracteres para concluir a inativação.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await ClinicalCloudService.setPatientActiveStatusInCloud({
        patientId: patient.id,
        isActive: !isInactivate,
        reason: cleanReason || undefined,
      });

      if (!res.success) {
        setErrorMessage(
          res.error ||
            (isInactivate
              ? 'Não foi possível inativar o paciente.'
              : 'Não foi possível reativar o paciente.')
        );
        return;
      }

      const updatedPatient: Patient = res.patient || {
        ...patient,
        isActive: !isInactivate,
        ...(isInactivate
          ? {
              deactivatedAt: new Date().toISOString(),
              deactivationReason: cleanReason,
            }
          : {
              reactivatedAt: new Date().toISOString(),
            }),
      };

      onSuccess(updatedPatient, isInactivate ? 'inactivated' : 'reactivated');
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Erro inesperado ao atualizar status cadastral do paciente.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-status-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-6">
        {/* Header */}
        <div
          className={`p-5 text-white flex items-start justify-between gap-3 ${
            isInactivate ? 'bg-slate-900' : 'bg-emerald-900'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`p-2.5 rounded-xl ${
                isInactivate
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-emerald-500/25 text-emerald-200'
              }`}
            >
              {isInactivate ? <UserX className="w-5 h-5" /> : <UserCheck className="w-5 h-5" />}
            </div>
            <div>
              <h3 id="patient-status-modal-title" className="text-base font-bold text-white">
                {isInactivate ? 'Inativar Paciente' : 'Reativar Paciente'}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                {isInactivate
                  ? 'Inativação lógica segura com preservação integral de dados'
                  : 'Restauração do cadastro para uso operacional completo'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Fechar confirmação"
            className="p-1 text-slate-300 hover:text-white rounded-lg disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4 text-xs">
          {/* Patient Summary Card */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Paciente Selecionado
            </span>
            <p className="text-sm font-bold text-slate-900">{formatPatientNameUppercase(patient.fullName)}</p>
            <p className="text-[11px] text-slate-600 font-mono">
              CPF: {patient.documentCpf} · Tel: {patient.phone || 'N/D'}
            </p>
          </div>

          {/* Preservation / Impact Notice */}
          {isInactivate ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 space-y-1.5">
              <div className="flex items-center gap-2 font-bold">
                <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Dados e histórico clínico serão 100% preservados</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-900">
                Nenhum registro será excluído. Consultas, prontuários, anamneses, prescrições,
                atestados, exames, documentos e financeiro permanecem intactos no banco de dados.
                O paciente apenas deixará de aparecer nas listagens padrão e nas opções de novos
                agendamentos, atendimentos e lançamentos, podendo ser reativado a qualquer momento.
              </p>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1.5">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>O paciente voltará às listagens e seleções operacionais</span>
              </div>
              <p className="text-[11px] leading-relaxed text-emerald-900">
                Ao confirmar a reativação, o cadastro retornará imediatamente às listagens padrão e
                voltará a ficar disponível para agendamentos, atendimentos, documentos clínicos e
                cobranças, mantendo preservado todo o histórico de auditoria.
              </p>
              {patient.deactivationReason && (
                <div className="mt-2 pt-2 border-t border-emerald-200/80 text-[11px] text-emerald-900">
                  <span className="font-semibold">Motivo da inativação anterior:</span>{' '}
                  {patient.deactivationReason}
                  {patient.deactivatedAt && (
                    <span className="text-emerald-800 block mt-0.5">
                      Inativado em{' '}
                      {new Date(patient.deactivatedAt).toLocaleString('pt-BR')}
                      {patient.deactivatedByName ? ` por ${patient.deactivatedByName}` : ''}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Justification / Notes Input */}
          <div>
            <label
              htmlFor="patient-status-reason"
              className="block text-xs font-bold text-slate-800 mb-1.5"
            >
              {isInactivate
                ? 'Justificativa da Inativação *'
                : 'Observação da Reativação (Opcional)'}
            </label>
            <textarea
              id="patient-status-reason"
              rows={3}
              required={isInactivate}
              disabled={isSubmitting}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder={
                isInactivate
                  ? 'Ex: Paciente solicitou encerramento do acompanhamento, mudança de cidade, cadastro duplicado corrigido...'
                  : 'Ex: Paciente retornou para acompanhamento ambulatorial...'
              }
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:bg-slate-50"
            />
            {isInactivate && (
              <span className="text-[10px] text-slate-500 mt-1 block">
                Obrigatório (mínimo 5 caracteres). Esta justificativa ficará registrada no histórico de auditoria.
              </span>
            )}
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition disabled:opacity-50"
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className={`px-4 py-2 text-xs font-bold text-white rounded-xl shadow-xs transition inline-flex items-center gap-1.5 disabled:opacity-60 ${
                isInactivate
                  ? 'bg-slate-800 hover:bg-slate-900'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isInactivate ? (
                <UserX className="w-4 h-4" />
              ) : (
                <RotateCcw className="w-4 h-4" />
              )}
              <span>
                {isSubmitting
                  ? isInactivate
                    ? 'Inativando...'
                    : 'Reativando...'
                  : isInactivate
                    ? 'Confirmar Inativação'
                    : 'Confirmar Reativação'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
