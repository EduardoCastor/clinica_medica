import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Lock } from 'lucide-react';
import {
  Prescription,
  MedicalCertificate,
  LabOrder,
  MedicalRecordEntry,
  ExamResult,
  FinancialTransaction,
  Branch,
  Clinic,
  Organization,
  Patient,
  PatientAnamnesisEntry,
  AnthropometricMeasurement,
} from '../../types';
import { StorageService } from '../../services/storage';
import { useTenant } from '../../contexts/TenantContext';
import {
  MedicalDocumentHeader,
  MedicalDocumentFooter,
  CLINIC_OFFICIAL_DATA,
  isNewtonMurebTenant,
} from '../ClinicBrandLogo';
import {
  PAYMENT_METHOD_LABELS,
  formatDatePtBr,
} from '../../services/financialDateUtils';
import { formatMetricDisplay } from '../../services/pepClinicalUtils';
import { calculateAge } from '../../services/brazilianFormatters';
import { formatPatientNameUppercase } from '../../services/patientFormatting';

export type PrintableDocumentType =
  | { type: 'prescription'; data: Prescription }
  | { type: 'certificate'; data: MedicalCertificate }
  | { type: 'lab_order'; data: LabOrder }
  | { type: 'medical_record'; data: MedicalRecordEntry; patientName?: string; patientCpf?: string }
  | { type: 'exam_result'; data: ExamResult; patientName?: string; patientCpf?: string }
  | { type: 'financial_receipt'; data: FinancialTransaction; patientName?: string; patientCpf?: string }
  | { type: 'anamnesis'; data: PatientAnamnesisEntry; patient: Patient }
  | {
      type: 'anthropometry_history';
      data: {
        branchId: string;
        patient: Patient;
        measurements: AnthropometricMeasurement[];
      };
    }
  | {
      type: 'medical_records_history';
      data: {
        branchId: string;
        patient: Patient;
        records: MedicalRecordEntry[];
      };
    };

interface DocumentPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: PrintableDocumentType | null;
}

export const DocumentPrintModal: React.FC<DocumentPrintModalProps> = ({
  isOpen,
  onClose,
  document,
}) => {
  const { organization, clinic, branches, activeBranch } = useTenant();
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const [isPreparingPrint, setIsPreparingPrint] = useState(false);

  useEffect(() => {
    if (!isOpen || !document || typeof window === 'undefined') {
      return;
    }

    const docBody = window.document.body;
    const container = window.document.createElement('div');
    container.id = 'medsync-print-portal';
    container.className = 'bg-white text-slate-900';
    docBody.appendChild(container);
    docBody.classList.add('medsync-printing-doc');
    setPortalContainer(container);

    return () => {
      docBody.classList.remove('medsync-printing-doc');
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
      setPortalContainer(null);
    };
  }, [isOpen, document]);

  if (!isOpen || !document) return null;

  const docBranchId = document.data.branchId;
  const resolvedBranch: Branch | undefined =
    (docBranchId ? branches.find((b) => b.id === docBranchId) : undefined) ||
    activeBranch ||
    branches.find((b) => b.isHeadquarters) ||
    branches[0];

  const handlePrint = async () => {
    if (isPreparingPrint) return;
    setIsPreparingPrint(true);
    try {
      const targetRoot = portalContainer || window.document;
      const images = Array.from(targetRoot.querySelectorAll('img'));
      if (images.length > 0) {
        await Promise.race([
          Promise.all(
            images.map((img) => {
              if (img.complete) return Promise.resolve();
              return new Promise<void>((resolve) => {
                const done = () => {
                  img.removeEventListener('load', done);
                  img.removeEventListener('error', done);
                  resolve();
                };
                img.addEventListener('load', done);
                img.addEventListener('error', done);
              });
            })
          ),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      window.print();
    } finally {
      setIsPreparingPrint(false);
    }
  };

  const renderPrintableBody = () => (
    <>
      {document.type === 'prescription' && (
        <PrescriptionCanvas
          prescription={document.data}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'certificate' && (
        <CertificateCanvas
          certificate={document.data}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'lab_order' && (
        <LabOrderCanvas
          order={document.data}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'medical_record' && (
        <MedicalRecordCanvas
          record={document.data}
          patientName={document.patientName}
          patientCpf={document.patientCpf}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'exam_result' && (
        <ExamResultCanvas
          result={document.data}
          patientName={document.patientName}
          patientCpf={document.patientCpf}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'financial_receipt' && (
        <FinancialReceiptCanvas
          transaction={document.data}
          patientName={document.patientName}
          patientCpf={document.patientCpf}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'anamnesis' && (
        <AnamnesisCanvas
          entry={document.data}
          patient={document.patient}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'anthropometry_history' && (
        <AnthropometryHistoryCanvas
          patient={document.data.patient}
          measurements={document.data.measurements}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}

      {document.type === 'medical_records_history' && (
        <MedicalRecordsHistoryCanvas
          patient={document.data.patient}
          records={document.data.records}
          organization={organization}
          clinic={clinic}
          branch={resolvedBranch}
        />
      )}
    </>
  );

  const isMureb = isNewtonMurebTenant(organization, clinic);
  const headerLegalName =
    clinic?.legalName || clinic?.tradeName || (isMureb ? CLINIC_OFFICIAL_DATA.legalName : 'Clínica Médica');
  const headerCnpj =
    resolvedBranch?.documentNumber ||
    clinic?.documentNumber ||
    (isMureb ? CLINIC_OFFICIAL_DATA.cnpj : 'Não informado');

  return (
    <>
      {/* Modal de Pré-Visualização na Tela (Oculto durante window.print via print:hidden e body.medsync-printing-doc) */}
      <div className="print:hidden fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4 overflow-y-auto">
        <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-6 max-h-[90vh]">
          {/* Modal Toolbar */}
          <div
            className={`px-6 py-4 flex items-center justify-between border-b shrink-0 text-white ${
              isMureb
                ? 'bg-[#1E2024] border-[#D4AF37]/30'
                : 'bg-slate-900 border-slate-700'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`p-2 rounded-lg border shrink-0 ${
                  isMureb
                    ? 'bg-[#D4AF37]/15 text-[#E5C158] border-[#D4AF37]/30'
                    : 'bg-sky-500/15 text-sky-300 border-sky-400/30'
                }`}
              >
                <Printer className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
                  <span>Visualização de Impressão Oficial</span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                      isMureb
                        ? 'bg-[#D4AF37]/20 text-[#E5C158] border-[#D4AF37]/40'
                        : 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                    }`}
                  >
                    Padrão CFM & ANVISA
                  </span>
                </h3>
                <p className="text-xs text-slate-400 truncate">
                  {headerLegalName} · CNPJ {headerCnpj}
                  {resolvedBranch ? ` · ${resolvedBranch.name}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isPreparingPrint}
                onClick={() => void handlePrint()}
                className={`px-4 py-2 text-xs font-semibold rounded-xl shadow-xs transition flex items-center gap-1.5 disabled:opacity-60 ${
                  isMureb
                    ? 'text-[#1E2024] bg-[#E5C158] hover:bg-[#D4AF37]'
                    : 'text-white bg-sky-600 hover:bg-sky-700'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>{isPreparingPrint ? 'Preparando...' : 'Imprimir / Gerar PDF'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-white rounded-lg transition"
                title="Fechar visualização"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Printable Preview Sheet (Screen Only) */}
          <div className="flex-1 overflow-y-auto p-6 sm:p-10 bg-slate-100 flex justify-center">
            <div className="w-full max-w-[210mm] min-h-[260mm] bg-white text-slate-900 p-8 sm:p-12 shadow-md flex flex-col justify-between border border-slate-200">
              {renderPrintableBody()}
            </div>
          </div>
        </div>
      </div>

      {/* Portal Exclusivo de Impressão diretamente no document.body */}
      {portalContainer &&
        createPortal(
          <div className="w-full max-w-[186mm] mx-auto bg-white text-slate-900 text-sm medsync-print-flow">
            {renderPrintableBody()}
          </div>,
          portalContainer
        )}
    </>
  );
};

interface CanvasProps {
  organization?: Organization;
  clinic?: Clinic;
  branch?: Branch;
}

/* =========================================================================
   SUB-CANVAS 1: RECEITUÁRIO (SIMPLES OU CONTROLE ESPECIAL ANVISA 344/98)
   ========================================================================= */
const PrescriptionCanvas: React.FC<{ prescription: Prescription } & CanvasProps> = ({
  prescription,
  organization,
  clinic,
  branch,
}) => {
  const isSpecialControl = prescription.type === 'controle_especial';

  const renderSingleVia = (viaLabel: string, isRetencao: boolean, isSecondVia = false) => (
    <div
      className={`space-y-5 ${
        isSpecialControl && !isSecondVia
          ? 'border-b-2 border-dashed border-slate-300 pb-8 mb-8 print:border-b-0 print:pb-0 print:mb-0'
          : ''
      } ${isSecondVia ? 'print:break-before-page print:pt-2' : ''}`}
    >
      <MedicalDocumentHeader
        badgeTitle={isSpecialControl ? 'Controle Especial' : 'Receituário Médico'}
        badgeSubtitle={isSpecialControl ? viaLabel : 'Portaria ANVISA / CFM'}
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      {/* Patient Strip */}
      <div className="medsync-break-avoid bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block">Paciente:</span>
            <span className="font-bold text-slate-900 text-sm">{formatPatientNameUppercase(prescription.patientName)}</span>
          </div>
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block">CPF do Paciente:</span>
            <span className="font-mono text-slate-800">{prescription.patientCpf}</span>
          </div>
        </div>
        {prescription.patientAddress && (
          <div className="mt-1 pt-1 border-t border-slate-200/60 text-[11px] text-slate-600">
            <span className="font-semibold">Endereço:</span> {prescription.patientAddress}
          </div>
        )}
      </div>

      {/* Items List */}
      <div className="space-y-4 py-2">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
          Uso / Prescrição Medicamentosa:
        </h3>

        <div className="space-y-4 text-xs">
          {prescription.items.map((item, index) => (
            <div
              key={item.id}
              className={`medsync-break-avoid pl-3 border-l-2 space-y-1 ${
                isNewtonMurebTenant(organization, clinic) ? 'border-[#9A7B2C]' : 'border-slate-400'
              }`}
            >
              <div className="flex items-baseline justify-between font-bold text-slate-900 text-sm">
                <span>
                  {index + 1}. {item.medicineName} {item.concentration}
                </span>
                <span className="text-xs font-semibold text-slate-600 font-mono">
                  Qtd: {item.quantity}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 font-medium">
                Via: <span className="font-semibold text-slate-800">{item.administrationRoute}</span> · Forma:{' '}
                {item.pharmaceuticalForm}
              </div>
              <p className="text-xs text-slate-800 leading-relaxed font-sans bg-slate-50/70 p-2 rounded">
                <strong>Posologia:</strong> {item.dosageInstruction}
              </p>
              {item.treatmentDuration && (
                <div className="text-[11px] text-slate-500 italic">
                  Duração estimada: {item.treatmentDuration}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* General Instructions */}
      {prescription.generalInstructions && (
        <div className="medsync-break-avoid p-3 bg-amber-50/60 rounded-lg border border-amber-200 text-xs text-amber-900">
          <strong className="block font-bold mb-0.5">Orientações Gerais ao Paciente / Farmácia:</strong>
          <p className="text-[11px] text-slate-700 leading-relaxed whitespace-pre-line">
            {prescription.generalInstructions}
          </p>
        </div>
      )}

      {/* Quadros de Identificação ANVISA (Portaria 344/98) para Controle Especial */}
      {isSpecialControl && isRetencao && (
        <div className="medsync-break-avoid grid grid-cols-2 gap-4 text-[10px] border border-slate-300 p-3 rounded-lg bg-slate-50/50">
          <div className="space-y-1 border-r border-slate-300 pr-3">
            <span className="font-bold text-slate-900 uppercase block border-b border-slate-200 pb-0.5">
              Identificação do Comprador (Preenchimento na Farmácia)
            </span>
            <div className="space-y-1 text-slate-600 pt-1">
              <p>Nome: __________________________________________________</p>
              <p>Identidade / RG: __________________ Órgão Emissor: _______</p>
              <p>Endereço: _______________________________________________</p>
              <p>Cidade: __________________________ UF: _____ Fone: ______</p>
              <div className="pt-4 text-center">
                <p>_______________________________________________________</p>
                <span className="text-[9px]">Assinatura do Comprador</span>
              </div>
            </div>
          </div>

          <div className="space-y-1 pl-1">
            <span className="font-bold text-slate-900 uppercase block border-b border-slate-200 pb-0.5">
              Identificação do Fornecedor / Drogaria
            </span>
            <div className="space-y-1 text-slate-600 pt-1">
              <p>Farmácia / Drogaria: _____________________________________</p>
              <p>Data de Atendimento: _____ / _____ / 2026</p>
              <p>Farmacêutico Responsável: ________________________________</p>
              <p>CRF: __________________ Assinatura: _____________________</p>
              <div className="pt-3 text-[9px] text-slate-400 italic">
                * Conforme Portaria SVS/MS nº 344/98 e RDC ANVISA nº 58/2014. Válido por 30 dias.
              </div>
            </div>
          </div>
        </div>
      )}

      <MedicalDocumentFooter
        dateLabel="Data de Emissão"
        dateValue={new Date(prescription.prescriptionDate + 'T00:00:00').toLocaleDateString('pt-BR')}
        extraLeftText={`Validade da Receita: ${prescription.validityDays} dias a contar da emissão`}
        signatureHash={prescription.signatureHash}
        roleSubtitle="Médico Responsável"
        professionalName={prescription.professionalName}
        professionalCouncil={prescription.professionalCouncil}
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={clinic?.legalName || clinic?.tradeName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );

  return (
    <div className="space-y-6 print:space-y-0">
      {renderSingleVia(
        isSpecialControl ? '1ª Via - Retenção da Farmácia / Drogaria' : 'Via Única do Paciente',
        true,
        false
      )}

      {isSpecialControl && renderSingleVia('2ª Via - Orientação do Paciente', false, true)}
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 2: ATESTADO MÉDICO COM CONTROLE ESTATUTÁRIO DE CID-10 (CFM)
   ========================================================================= */
const CertificateCanvas: React.FC<{ certificate: MedicalCertificate } & CanvasProps> = ({
  certificate,
  organization,
  clinic,
  branch,
}) => {
  const getCertificateTitle = () => {
    switch (certificate.type) {
      case 'afastamento':
        return 'Atestado Médico de Afastamento';
      case 'aptidao_fisica':
        return 'Atestado de Aptidão Física';
      case 'comparecimento':
        return 'Declaração de Comparecimento';
      case 'acompanhante':
        return 'Atestado de Acompanhante';
      default:
        return 'Atestado Médico';
    }
  };

  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-6 print:space-y-4">
      <MedicalDocumentHeader
        badgeTitle="Documento Médico Oficial"
        badgeSubtitle="Resoluções CFM nº 1.658/2002 e 1.819/2007"
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      {/* Title */}
      <div className="text-center py-4">
        <h2
          className={`text-2xl font-black text-slate-900 uppercase tracking-wide border-b-2 inline-block pb-1 ${
            isNewtonMurebTenant(organization, clinic) ? 'border-[#D4AF37]/60' : 'border-slate-300'
          }`}
        >
          {getCertificateTitle()}
        </h2>
      </div>

      {/* Formal Text Body */}
      <div className="space-y-6 text-sm text-slate-800 leading-relaxed font-serif px-2 sm:px-6 print:px-2">
        {certificate.type === 'afastamento' && (
          <p className="indent-8 text-justify">
            Atesto, para os devidos fins legais, periciais ou trabalhistas, que o(a) Sr.(a){' '}
            <strong>{formatPatientNameUppercase(certificate.patientName)}</strong>, portador(a) do CPF nº{' '}
            <strong>{certificate.patientCpf}</strong>, esteve sob meus cuidados profissionais nesta data, necessitando de{' '}
            <strong>
              {certificate.daysOff || 1} ({certificate.daysOff === 1 ? 'um' : certificate.daysOff}) dia(s)
            </strong>{' '}
            de afastamento de suas atividades rotineiras e laborais a contar de{' '}
            <strong>
              {certificate.startDate
                ? new Date(certificate.startDate + 'T00:00:00').toLocaleDateString('pt-BR')
                : new Date().toLocaleDateString('pt-BR')}
            </strong>
            , para recuperação clínica.
          </p>
        )}

        {certificate.type === 'comparecimento' && (
          <p className="indent-8 text-justify">
            Declaro, para os devidos fins de comprovação, que o(a) Sr.(a){' '}
            <strong>{formatPatientNameUppercase(certificate.patientName)}</strong>, inscrito(a) no CPF nº{' '}
            <strong>{certificate.patientCpf}</strong>, compareceu a esta clínica médica nesta data para realização de
            consulta médica e avaliação diagnóstica, no período compreendido entre{' '}
            <strong>{certificate.hoursOff || '08:30 e 11:30'}</strong>.
          </p>
        )}

        {certificate.type === 'aptidao_fisica' && (
          <p className="indent-8 text-justify">
            Atesto que o(a) paciente <strong>{formatPatientNameUppercase(certificate.patientName)}</strong>, portador(a) do CPF nº{' '}
            <strong>{certificate.patientCpf}</strong>, foi submetido(a) a avaliação clínica e metabólica nesta data,
            encontrando-se apto(a) para a realização de:{' '}
            <strong>
              {certificate.activityPermitted ||
                'atividades físicas supervisionadas, musculação e exercícios resistidos funcionais'}
            </strong>
            .
          </p>
        )}

        {certificate.type === 'acompanhante' && (
          <p className="indent-8 text-justify">
            Atesto que o(a) Sr.(a) <strong>{certificate.companionName || 'Acompanhante Legal'}</strong> esteve nesta
            unidade de saúde acompanhando o(a) paciente <strong>{formatPatientNameUppercase(certificate.patientName)}</strong> (CPF:{' '}
            {certificate.patientCpf}) durante atendimento médico realizado nesta data.
          </p>
        )}

        {certificate.periodDescription && (
          <p className="indent-8 text-justify text-slate-700">{certificate.periodDescription}</p>
        )}

        {/* Regra Legal do CID-10 (Resolução CFM nº 1.658/2002) */}
        {certificate.showCidOnPrint && certificate.cid10Code ? (
          <div className="medsync-break-avoid p-4 bg-slate-50 border border-slate-300 rounded-lg text-xs space-y-2 font-sans">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">
                Classificação Estatística Internacional de Doenças (CID-10):
              </span>
              <span className="px-2.5 py-0.5 bg-slate-900 text-white font-mono font-bold rounded text-xs">
                {certificate.cid10Code}
              </span>
            </div>
            {certificate.cid10Description && (
              <p className="text-slate-600 italic">Descrição: {certificate.cid10Description}</p>
            )}

            <div className="mt-3 pt-3 border-t border-slate-200 text-[11px] text-slate-700 space-y-3">
              <p className="text-justify font-sans">
                <strong>
                  Termo de Autorização Expressa do Paciente (Resolução CFM nº 1.658/2002 e CFM nº 1.819/2007):
                </strong>
                <br />
                Declaro que solicitei formalmente e autorizo de forma expressa a inclusão do código da CID-10 no
                presente atestado médico, ciente de que tal informação goza de sigilo médico profissional garantido
                pelo Código de Ética Médica e pela legislação brasileira.
              </p>

              <div className="pt-4 flex justify-end">
                <div className="text-center w-72">
                  <div className="border-b border-slate-700 pb-1 mb-1"></div>
                  <span className="text-[10px] uppercase font-bold text-slate-600 block">
                    Assinatura / Concordância do Paciente: {formatPatientNameUppercase(certificate.patientName)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="medsync-break-avoid p-3 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-500 font-sans italic">
            * O código de diagnóstico (CID-10) foi omitido deste atestado em estrito cumprimento ao sigilo médico
            profissional (Resolução CFM nº 1.658/2002), permanecendo devidamente assentado no Prontuário Eletrônico do
            Paciente.
          </div>
        )}
      </div>

      <div className="px-2 sm:px-6 print:px-2">
        <MedicalDocumentFooter
          dateLabel="Emissão"
          dateValue={new Date(certificate.issueDate + 'T00:00:00').toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: 'long',
            year: 'numeric',
          })}
          signatureHash={certificate.signatureHash}
          useLockIcon
          roleSubtitle="Carimbo e Assinatura Médica"
          professionalName={certificate.professionalName}
          professionalCouncil={certificate.professionalCouncil}
          cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
          clinicLegalName={clinic?.legalName || clinic?.tradeName}
          organization={organization}
          clinic={clinic}
        />
      </div>
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 3: PEDIDO DE EXAMES (COM JUSTIFICATIVA CLÍNICA PARA CONVÊNIOS)
   ========================================================================= */
const LabOrderCanvas: React.FC<{ order: LabOrder } & CanvasProps> = ({
  order,
  organization,
  clinic,
  branch,
}) => {
  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-6 print:space-y-4">
      <MedicalDocumentHeader
        badgeTitle="Solicitação de Exames"
        badgeSubtitle="Laboratoriais & Diagnósticos por Imagem"
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      {/* Patient Strip */}
      <div className="medsync-break-avoid bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs grid grid-cols-2 gap-2">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Paciente:</span>
          <span className="font-bold text-slate-900 text-sm">{formatPatientNameUppercase(order.patientName)}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">CPF:</span>
          <span className="font-mono text-slate-800">{order.patientCpf}</span>
        </div>
      </div>

      {/* Justificativa Clínica */}
      <div className="medsync-break-avoid p-3 bg-sky-50/60 rounded-lg border border-sky-200 text-xs space-y-1">
        <span className="font-bold text-sky-900 block uppercase text-[10px] tracking-wider">
          Indicação / Justificativa Clínica (Exigência CFM & ANS):
        </span>
        <p className="text-slate-800 font-medium leading-relaxed">{order.clinicalIndication}</p>
      </div>

      {/* List of Exams */}
      <div className="space-y-3 py-2 flex-1 print:flex-none">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1">
          Exames Solicitados ({order.items.length}):
        </h3>

        <div className={order.items.length > 8 ? 'space-y-1.5 text-xs' : 'space-y-3 text-xs'}>
          {order.items.map((item, index) => (
            <div
              key={item.id}
              className={`medsync-break-avoid rounded-lg border border-slate-200 bg-white flex items-start justify-between gap-3 ${
                order.items.length > 8 ? 'px-3 py-2' : 'p-3'
              }`}
            >
              <div className="space-y-0.5">
                <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <span>
                    {index + 1}. {item.examName}
                  </span>
                  {item.urgency === 'urgente' && (
                    <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 uppercase">
                      Urgente
                    </span>
                  )}
                </div>
                {item.observations && (
                  <p className="text-[11px] text-slate-600 italic">
                    Instrução de preparo: {item.observations}
                  </p>
                )}
              </div>
              <span className="text-[10px] uppercase font-semibold text-slate-500 bg-slate-100 px-2 py-1 rounded shrink-0">
                {item.examType}
              </span>
            </div>
          ))}
        </div>
      </div>

      {order.notes && (
        <div className="medsync-break-avoid p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-600">
          <strong>Observações Adicionais:</strong> {order.notes}
        </div>
      )}

      <MedicalDocumentFooter
        dateLabel="Data de Solicitação"
        dateValue={new Date(order.orderDate + 'T00:00:00').toLocaleDateString('pt-BR')}
        signatureHash={order.signatureHash}
        roleSubtitle="Médico Solicitante"
        professionalName={order.professionalName}
        professionalCouncil={order.professionalCouncil}
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={clinic?.legalName || clinic?.tradeName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 4: EVOLUÇÃO CLÍNICA / RELATÓRIO DE PRONTUÁRIO (PEP CFM)
   ========================================================================= */
const MedicalRecordCanvas: React.FC<{
  record: MedicalRecordEntry;
  patientName?: string;
  patientCpf?: string;
} & CanvasProps> = ({ record, patientName, patientCpf, organization, clinic, branch }) => {
  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-6 print:space-y-3.5">
      <MedicalDocumentHeader
        badgeTitle="Evolução Clínica (PEP)"
        badgeSubtitle="Resoluções CFM nº 1.638/2002 e 1.821/2007"
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      {/* Patient & Attendance Strip */}
      <div className="medsync-break-avoid bg-slate-50 p-3.5 rounded-lg border border-slate-200 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Paciente:</span>
          <span className="font-bold text-slate-900 text-sm">
            {patientName ? formatPatientNameUppercase(patientName) : 'PACIENTE REGISTRADO NO PEP'}
          </span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">CPF:</span>
          <span className="font-mono text-slate-800">{patientCpf || 'Conforme Prontuário'}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Data/Hora Atendimento:</span>
          <span className="font-semibold text-slate-800">
            {new Date(record.recordDate).toLocaleString('pt-BR')}
          </span>
        </div>
      </div>

      {/* Vital Signs */}
      {record.vitalSigns && (
        <div className="medsync-break-avoid p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs flex flex-wrap gap-4">
          <span className="font-bold text-slate-800 uppercase text-[10px] tracking-wider w-full border-b border-slate-200 pb-1">
            Sinais Vitais & Antropometria
          </span>
          {record.vitalSigns.bloodPressureSystolic && (
            <span>
              <strong>PA:</strong> {record.vitalSigns.bloodPressureSystolic}/
              {record.vitalSigns.bloodPressureDiastolic} mmHg
            </span>
          )}
          {record.vitalSigns.heartRateBpm && (
            <span>
              <strong>FC:</strong> {record.vitalSigns.heartRateBpm} bpm
            </span>
          )}
          {record.vitalSigns.temperatureCelsius && (
            <span>
              <strong>Temp:</strong> {record.vitalSigns.temperatureCelsius} °C
            </span>
          )}
          {record.vitalSigns.oxygenSaturationPercent && (
            <span>
              <strong>SpO2:</strong> {record.vitalSigns.oxygenSaturationPercent}%
            </span>
          )}
          {record.vitalSigns.weightKg && (
            <span>
              <strong>Peso:</strong> {record.vitalSigns.weightKg} kg
            </span>
          )}
          {record.vitalSigns.heightCm && (
            <span>
              <strong>Altura:</strong> {record.vitalSigns.heightCm} cm
            </span>
          )}
          {record.vitalSigns.bmi && (
            <span>
              <strong>IMC:</strong> {record.vitalSigns.bmi} kg/m²
            </span>
          )}
        </div>
      )}

      {/* Evolution Body: SOAP vs Evolução Livre */}
      <div className="space-y-4 flex-1 print:flex-none text-xs">
        {record.consultationType === 'free_text' ? (
          <>
            <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1.5">
              <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
                Evolução Clínica Livre
              </span>
              <p className="text-slate-800 whitespace-pre-line leading-relaxed">
                {record.evolutionNotes || record.chiefComplaint || record.therapeuticPlan || 'Evolução registrada.'}
              </p>
              {record.fieldAttachments &&
                record.fieldAttachments.filter((a) => !a.addendumId).length > 0 && (
                  <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                    <strong>Anexos vinculados à evolução:</strong>{' '}
                    {record.fieldAttachments
                      .filter((a) => !a.addendumId)
                      .map((a) => a.fileName)
                      .join(', ')}
                  </div>
                )}
            </div>

            {record.cid10Codes && record.cid10Codes.length > 0 && (
              <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1.5">
                <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
                  Codificação CID-10 Vinculada
                </span>
                <div className="flex flex-wrap gap-2 pt-1">
                  {record.cid10Codes.map((cid) => (
                    <span
                      key={cid.code}
                      className="px-2 py-0.5 bg-slate-100 border border-slate-300 rounded text-[11px] font-mono"
                    >
                      <strong>{cid.code}</strong> · {cid.description}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1">
              <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
                S — Subjetivo / Queixa Principal e Anamnese
              </span>
              <p className="text-slate-800 whitespace-pre-line leading-relaxed">{record.chiefComplaint}</p>
              {record.clinicalHistory && (
                <p className="text-slate-600 whitespace-pre-line leading-relaxed pt-1 border-t border-slate-100">
                  {record.clinicalHistory}
                </p>
              )}
              {record.fieldAttachments &&
                record.fieldAttachments.filter((a) => !a.addendumId && a.fieldKey === 'subjective')
                  .length > 0 && (
                  <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                    <strong>Anexos (S):</strong>{' '}
                    {record.fieldAttachments
                      .filter((a) => !a.addendumId && a.fieldKey === 'subjective')
                      .map((a) => a.fileName)
                      .join(', ')}
                  </p>
                )}
            </div>

            {(record.physicalExam ||
              (record.fieldAttachments &&
                record.fieldAttachments.some((a) => !a.addendumId && a.fieldKey === 'objective'))) && (
              <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1">
                <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
                  O — Exame Físico e Achados Objetivos
                </span>
                {record.physicalExam && (
                  <p className="text-slate-700 whitespace-pre-line leading-relaxed">{record.physicalExam}</p>
                )}
                {record.fieldAttachments &&
                  record.fieldAttachments.filter((a) => !a.addendumId && a.fieldKey === 'objective')
                    .length > 0 && (
                    <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                      <strong>Anexos (O):</strong>{' '}
                      {record.fieldAttachments
                        .filter((a) => !a.addendumId && a.fieldKey === 'objective')
                        .map((a) => a.fileName)
                        .join(', ')}
                    </p>
                  )}
              </div>
            )}

            <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1.5">
              <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
                A — Avaliação Clínica e Hipóteses Diagnósticas
              </span>
              <p className="text-slate-800 leading-relaxed">
                {record.diagnosticHypothesis || 'Avaliação médica ambulatorial.'}
              </p>
              {record.cid10Codes && record.cid10Codes.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {record.cid10Codes.map((cid) => (
                    <span
                      key={cid.code}
                      className="px-2 py-0.5 bg-slate-100 border border-slate-300 rounded text-[11px] font-mono"
                    >
                      <strong>{cid.code}</strong> · {cid.description}
                    </span>
                  ))}
                </div>
              )}
              {record.fieldAttachments &&
                record.fieldAttachments.filter((a) => !a.addendumId && a.fieldKey === 'assessment')
                  .length > 0 && (
                  <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                    <strong>Anexos (A):</strong>{' '}
                    {record.fieldAttachments
                      .filter((a) => !a.addendumId && a.fieldKey === 'assessment')
                      .map((a) => a.fileName)
                      .join(', ')}
                  </p>
                )}
            </div>

            <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1.5">
              <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
                P — Plano Terapêutico e Condutas
              </span>
              <p className="text-slate-800 whitespace-pre-line leading-relaxed">{record.therapeuticPlan}</p>
              {record.evolutionNotes && (
                <p className="text-slate-600 italic pt-1 border-t border-slate-100">{record.evolutionNotes}</p>
              )}
              {record.fieldAttachments &&
                record.fieldAttachments.filter((a) => !a.addendumId && a.fieldKey === 'plan')
                  .length > 0 && (
                  <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                    <strong>Anexos (P):</strong>{' '}
                    {record.fieldAttachments
                      .filter((a) => !a.addendumId && a.fieldKey === 'plan')
                      .map((a) => a.fileName)
                      .join(', ')}
                  </p>
                )}
            </div>
          </>
        )}

        {record.addendums && record.addendums.length > 0 && (
          <div className="medsync-break-avoid p-3.5 rounded-lg border border-amber-300 bg-amber-50/40 space-y-2">
            <span className="font-bold text-amber-900 uppercase text-[10px] tracking-wider flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Adendos / Erratas (CFM nº 1.821/2007)
            </span>
            {record.addendums.map((ad) => (
              <div key={ad.id} className="text-[11px] text-slate-800 border-t border-amber-200 pt-1.5">
                <p className="font-semibold">
                  {ad.authorName}
                  {ad.authorCouncilNumber
                    ? ` (${ad.authorCouncilNumber})`
                    : isNewtonMurebTenant(organization, clinic)
                      ? ` (${CLINIC_OFFICIAL_DATA.crm})`
                      : ''}{' '}
                  · {new Date(ad.createdAt).toLocaleString('pt-BR')}
                </p>
                <p className="italic mt-0.5">{ad.note}</p>
                {ad.attachments && ad.attachments.length > 0 && (
                  <p className="text-[10px] text-slate-600 mt-0.5">
                    <strong>Anexos do adendo:</strong>{' '}
                    {ad.attachments.map((a) => a.fileName).join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <MedicalDocumentFooter
        dateLabel="Data/Hora do Registro"
        dateValue={new Date(record.signedAt || record.recordDate).toLocaleString('pt-BR')}
        extraLeftText={
          record.isSigned
            ? 'Prontuário Eletrônico Selado (Imutável CFM nº 1.821/2007)'
            : 'Registro em Elaboração'
        }
        signatureHash={record.signatureHash}
        useLockIcon
        roleSubtitle="Médico Assistente"
        professionalName={record.professionalName}
        professionalCouncil={record.professionalCouncilNumber}
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={clinic?.legalName || clinic?.tradeName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 5: RESULTADO / LAUDO DE EXAME CLÍNICO
   ========================================================================= */
const ExamResultCanvas: React.FC<{
  result: ExamResult;
  patientName?: string;
  patientCpf?: string;
} & CanvasProps> = ({ result, patientName, patientCpf, organization, clinic, branch }) => {
  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-6 print:space-y-3.5">
      <MedicalDocumentHeader
        badgeTitle="Laudo / Resultado de Exame"
        badgeSubtitle="Registro Integrado ao Prontuário (PEP)"
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      <div className="medsync-break-avoid bg-slate-50 p-3.5 rounded-lg border border-slate-200 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Paciente:</span>
          <span className="font-bold text-slate-900 text-sm">
            {patientName ? formatPatientNameUppercase(patientName) : 'PACIENTE REGISTRADO NO PEP'}
          </span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">CPF:</span>
          <span className="font-mono text-slate-800">{patientCpf || 'Conforme Prontuário'}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Data de Realização:</span>
          <span className="font-semibold text-slate-800">
            {new Date(result.performedDate + 'T00:00:00').toLocaleDateString('pt-BR')}
          </span>
        </div>
      </div>

      <div className="space-y-4 flex-1 print:flex-none text-xs">
        <div className="medsync-break-avoid p-4 rounded-lg border border-slate-200 bg-white space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Exame Avaliado</span>
              <h3 className="text-base font-extrabold text-slate-900">{result.examName}</h3>
            </div>
            <span
              className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase ${
                result.status === 'critical'
                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                  : 'bg-teal-100 text-teal-800 border border-teal-200'
              }`}
            >
              {result.status === 'critical'
                ? 'Alterado / Crítico'
                : result.status === 'evaluated'
                  ? 'Avaliado pelo Médico'
                  : 'Realizado'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] text-slate-600">
            <div>
              <strong>Categoria:</strong> <span className="uppercase">{result.examCategory}</span>
            </div>
            <div>
              <strong>Laboratório / Executante:</strong> {result.laboratoryName || 'Não informado'}
            </div>
          </div>
        </div>

        <div className="medsync-break-avoid p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
          <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
            Conclusão do Laudo / Valores Encontrados
          </span>
          <p className="text-slate-800 whitespace-pre-line leading-relaxed">{result.reportSummary}</p>
        </div>

        {result.referenceValues && (
          <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1">
            <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
              Valores de Referência / Notas Técnicas
            </span>
            <p className="text-slate-700 leading-relaxed">{result.referenceValues}</p>
          </div>
        )}

        {result.notes && (
          <div className="medsync-break-avoid p-3.5 rounded-lg border border-slate-200 space-y-1">
            <span className="font-bold text-slate-900 uppercase text-[10px] tracking-wider block">
              Observações Clínicas
            </span>
            <p className="text-slate-700 italic leading-relaxed">{result.notes}</p>
          </div>
        )}
      </div>

      <MedicalDocumentFooter
        dateLabel="Data da Avaliação"
        dateValue={new Date(result.evaluatedAt || result.createdAt).toLocaleDateString('pt-BR')}
        extraLeftText={
          result.attachmentFilename
            ? `Arquivo vinculado no PEP: ${result.attachmentFilename}`
            : 'Documento impresso a partir do Prontuário Eletrônico do Paciente'
        }
        roleSubtitle="Médico Responsável pela Análise"
        professionalName={
          result.evaluatedByProfessionalName ||
          StorageService.getProfessionals()[0]?.fullName ||
          (isNewtonMurebTenant(organization, clinic) ? CLINIC_OFFICIAL_DATA.physicianName : 'Profissional Responsável')
        }
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={clinic?.legalName || clinic?.tradeName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 6: RECIBO FINANCEIRO DE HONORÁRIOS MÉDICOS
   ========================================================================= */
const FinancialReceiptCanvas: React.FC<{
  transaction: FinancialTransaction;
  patientName?: string;
  patientCpf?: string;
} & CanvasProps> = ({ transaction, patientName, patientCpf, organization, clinic, branch }) => {
  const isMureb = isNewtonMurebTenant(organization, clinic);
  const defaultProf = StorageService.getProfessionals()[0];
  const displayPatient = formatPatientNameUppercase(patientName || transaction.patientName || 'Cliente / Paciente');
  const displayLegalName =
    clinic?.legalName || clinic?.tradeName || (isMureb ? CLINIC_OFFICIAL_DATA.legalName : 'Clínica Médica');
  const displayCnpj =
    branch?.documentNumber || clinic?.documentNumber || (isMureb ? CLINIC_OFFICIAL_DATA.cnpj : 'Não informado');
  const displayPhone =
    branch?.phone || clinic?.phone || (isMureb ? CLINIC_OFFICIAL_DATA.phone : '');
  const displayPhysician =
    transaction.professionalName ||
    defaultProf?.fullName ||
    (isMureb ? CLINIC_OFFICIAL_DATA.physicianName : 'Profissional Responsável');
  const receiptDate = transaction.paymentDate || transaction.paidAt || transaction.issueDate || transaction.createdAt;
  const formattedReceiptDate = formatDatePtBr(receiptDate);

  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-6 print:space-y-3.5">
      <MedicalDocumentHeader
        badgeTitle="Recibo de Honorários Médicos"
        badgeSubtitle={`Nº ${transaction.receiptNumber || transaction.id.slice(0, 8).toUpperCase()}`}
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      <div className="space-y-5 flex-1 print:flex-none text-xs">
        <div className="medsync-break-avoid p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
          <p className="text-slate-800 leading-relaxed text-sm">
            Recebemos de <strong className="text-slate-900">{displayPatient}</strong>
            {patientCpf ? (
              <>
                {' '}(CPF: <span className="font-mono">{patientCpf}</span>)
              </>
            ) : null}{' '}
            a importância de{' '}
            <strong className="text-emerald-800 text-base tabular-nums">
              R$ {transaction.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </strong>{' '}
            referente aos serviços médicos prestados por{' '}
            <strong className="text-slate-900">{displayPhysician}</strong> junto à pessoa jurídica{' '}
            <strong className="text-slate-900">{displayLegalName}</strong> (CNPJ:{' '}
            <span className="font-mono">{displayCnpj}</span>).
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-slate-200">
            <div>
              <span className="text-slate-500 block text-[11px]">Número do Recibo</span>
              <span className="font-mono font-bold text-slate-900">
                {transaction.receiptNumber || transaction.id}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Data do Pagamento / Emissão</span>
              <span className="font-semibold text-slate-900">
                {formattedReceiptDate}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Serviço / Procedimento</span>
              <span className="font-semibold text-slate-900">{transaction.description}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Forma de Pagamento</span>
              <span className="font-semibold text-slate-900">
                {PAYMENT_METHOD_LABELS[transaction.paymentMethod] || transaction.paymentMethod}
                {transaction.installments && transaction.installments > 1
                  ? ` (${transaction.installments}x)`
                  : ' (À vista)'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Unidade de Atendimento</span>
              <span className="font-medium text-slate-800">
                {branch?.name || transaction.branchName || 'Unidade'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Situação</span>
              <span className="font-extrabold text-emerald-700">
                {transaction.status === 'paid'
                  ? `QUITADO · R$ ${transaction.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                  : transaction.status === 'pending'
                    ? 'PENDENTE DE QUITAÇÃO'
                    : 'CANCELADO'}
              </span>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 text-center italic">
          Recibo válido para fins de comprovação de despesas médicas (IRPF) e solicitação de reembolso junto a operadoras de saúde.
        </p>
      </div>

      <MedicalDocumentFooter
        dateLabel="Emissão"
        dateValue={formattedReceiptDate}
        extraLeftText={`CNPJ ${displayCnpj}${displayPhone ? ` · ${displayPhone}` : ''}`}
        roleSubtitle="Médico Responsável Técnico"
        professionalName={displayPhysician}
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={displayLegalName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 7: FICHA DE ANAMNESE CLÍNICA ESTRUTURADA (PÁGINAS 1-2)
   ========================================================================= */
const AnamnesisCanvas: React.FC<{
  entry: PatientAnamnesisEntry;
  patient: Patient;
} & CanvasProps> = ({ entry, patient, organization, clinic, branch }) => {
  const s = entry.structuredData || {};
  const age = calculateAge(patient.birthDate);
  const fullAddress = [
    patient.address,
    patient.addressNumber,
    patient.complement,
    patient.neighborhood,
    patient.city && patient.state ? `${patient.city}/${patient.state}` : patient.city || patient.state,
  ]
    .filter(Boolean)
    .join(', ');

  const tri = (val?: string, detail?: string) => {
    const base = val === 'sim' ? 'Sim' : val === 'nao' ? 'Não' : 'Não informado';
    return detail ? `${base} — ${detail}` : base;
  };

  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-4 print:space-y-3">
      <MedicalDocumentHeader
        badgeTitle="Prontuário Médico · Anamnese"
        badgeSubtitle="Ficha Clínica Estruturada"
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      {/* Identificação do Paciente */}
      <div className="medsync-break-avoid bg-slate-50 p-3 rounded-lg border border-slate-200 text-[11px] grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div>
          <span className="text-[9px] uppercase font-bold text-slate-400 block">Paciente</span>
          <strong className="text-slate-900">{formatPatientNameUppercase(patient.fullName)}</strong>
        </div>
        <div>
          <span className="text-[9px] uppercase font-bold text-slate-400 block">Nascimento / Idade</span>
          <span>
            {patient.birthDate
              ? new Date(patient.birthDate + 'T00:00:00').toLocaleDateString('pt-BR')
              : '—'}{' '}
            {age !== null ? `(${age} anos)` : ''}
          </span>
        </div>
        <div>
          <span className="text-[9px] uppercase font-bold text-slate-400 block">Sexo / CPF / RG</span>
          <span>
            {patient.gender || '—'} · CPF {patient.documentCpf || '—'}
            {patient.documentRg ? ` · RG ${patient.documentRg}` : ''}
          </span>
        </div>
        <div className="col-span-2">
          <span className="text-[9px] uppercase font-bold text-slate-400 block">Endereço</span>
          <span>{fullAddress || '—'} {patient.postalCode ? `· CEP ${patient.postalCode}` : ''}</span>
        </div>
        <div>
          <span className="text-[9px] uppercase font-bold text-slate-400 block">Contato / Recado</span>
          <span>
            {patient.whatsapp || patient.phone || '—'}
            {patient.phone && patient.whatsapp && patient.phone !== patient.whatsapp
              ? ` · Tel: ${patient.phone}`
              : ''}
            {patient.emergencyContactPhone ? ` · Recado: ${patient.emergencyContactPhone}` : ''}
          </span>
        </div>
      </div>

      <div className="space-y-3 text-[11px] flex-1 print:flex-none">
        <div className="medsync-break-avoid p-3 rounded-lg border border-slate-200 space-y-1.5">
          <h4 className="font-bold uppercase text-[10px] text-slate-800 border-b border-slate-100 pb-1">
            1. Histórico Patológico & Antecedentes Pessoais
          </h4>
          <p><strong>Internações:</strong> {s.internacoes || '—'}</p>
          <p><strong>HPP:</strong> {s.historiaPatologicaPregressa || '—'}</p>
          <p><strong>Pressão Arterial:</strong> {s.pressaoArterial || '—'}</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1">
            <p><strong>Diabetes:</strong> {tri(s.diabetes, s.diabetesDetalhes)}</p>
            <p><strong>Tireoide:</strong> {tri(s.doencasTireoide, s.doencasTireoideDetalhes)}</p>
            <p><strong>Tireoide na família:</strong> {tri(s.doencasTireoideFamilia, s.doencasTireoideFamiliaDetalhes)}</p>
            <p><strong>Fumante:</strong> {tri(s.fumante, s.fumanteDetalhes)}</p>
            <p><strong>Etilismo:</strong> {tri(s.etilismo, s.etilismoDetalhes)}</p>
            <p><strong>Câncer:</strong> {tri(s.cancer, s.cancerDetalhes)}</p>
          </div>
          {s.outrosAntecedentes && <p><strong>Outros Antecedentes:</strong> {s.outrosAntecedentes}</p>}
        </div>

        <div className="medsync-break-avoid p-3 rounded-lg border border-slate-200 space-y-1">
          <h4 className="font-bold uppercase text-[10px] text-slate-800 border-b border-slate-100 pb-1">
            2. Histórico Cirúrgico, Alergias & Condições Clínicas
          </h4>
          <p>
            <strong>Cirurgias Prévias:</strong>{' '}
            {s.cirurgiasPrevias === 'sim'
              ? `Sim (${s.cirurgiaQual || 'Não especificada'}${s.cirurgiaQuando ? ` — ${s.cirurgiaQuando}` : ''})`
              : tri(s.cirurgiasPrevias)}
          </p>
          <p>
            <strong>Indicação de Cirurgia:</strong>{' '}
            {tri(s.indicacaoCirurgia, s.indicacaoCirurgiaDetalhes)}
          </p>
          <p><strong>Transfusão Sanguínea:</strong> {tri(s.transfusaoSanguinea)}</p>
          <p><strong>Dor:</strong> {tri(s.dor, s.dorDescricao)}</p>
          <p>
            <strong>Alergias Medicamentosas:</strong>{' '}
            {patient.allergies && patient.allergies.length > 0 ? patient.allergies.join(', ') : 'Nenhuma registrada'}
          </p>
          <p><strong>Alergias Alimentares:</strong> {s.alergiasAlimentares || '—'}</p>
          <p><strong>Antecedentes Alérgicos:</strong> {s.antecedentesAlergicos || '—'}</p>
        </div>

        <div className="medsync-break-avoid p-3 rounded-lg border border-slate-200 space-y-1">
          <h4 className="font-bold uppercase text-[10px] text-slate-800 border-b border-slate-100 pb-1">
            3. Hábitos, Hormonal & Reprodutivo
          </h4>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            <p><strong>Atividade Física:</strong> {s.atividadeFisica || '—'}</p>
            <p><strong>Sono:</strong> {s.sono || '—'}</p>
            <p><strong>Estresse:</strong> {s.estresse || '—'}</p>
            <p><strong>Ansiedade:</strong> {s.ansiedade || '—'}</p>
            <p><strong>Função Intestinal:</strong> {s.funcaoIntestinal || '—'}</p>
            <p><strong>Consumo Hídrico / Água:</strong> {s.ingestaoHidrica || '—'}</p>
            <p><strong>Diurese:</strong> {s.diurese || '—'}</p>
            <p><strong>Reposição Hormonal:</strong> {tri(s.reposicaoHormonal, s.reposicaoHormonalDetalhes)}</p>
            <p><strong>Ciclo Menstrual:</strong> {s.cicloMenstrual || '—'}</p>
            <p>
              <strong>Histórico Reprodutivo:</strong> G{s.gestacoes ?? '—'} P{s.nascidos ?? '—'} A{s.abortos ?? '—'} N{s.natimortos ?? '—'}
            </p>
          </div>
        </div>

        <div className="medsync-break-avoid p-3 rounded-lg border border-slate-200 space-y-1">
          <h4 className="font-bold uppercase text-[10px] text-slate-800 border-b border-slate-100 pb-1">
            4. Objetivo da Consulta & Antecedentes Familiares
          </h4>
          <p><strong>Objetivo da Consulta:</strong> {s.objetivoConsulta || '—'}</p>
          <p><strong>Antecedentes Patológicos Familiares:</strong> {s.antecedentesPatologicosFamiliares || '—'}</p>
          <p><strong>Antecedentes Patológicos do Paciente:</strong> {s.antecedentesPatologicosPaciente || '—'}</p>
        </div>
      </div>

      <MedicalDocumentFooter
        dateLabel="Data da Avaliação"
        dateValue={new Date(entry.evaluationDate).toLocaleString('pt-BR')}
        extraLeftText={
          entry.isSigned ? 'Anamnese Assinada no PEP' : 'Avaliação em Elaboração (Pré-visualização)'
        }
        signatureHash={entry.signatureHash}
        useLockIcon={entry.isSigned}
        roleSubtitle="Médico Assistente"
        professionalName={entry.professionalName}
        professionalCouncil={entry.professionalCouncil}
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={clinic?.legalName || clinic?.tradeName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 8: RELATÓRIO CRONOLÓGICO DE ANTROPOMETRIA E BIOIMPEDÂNCIA (PÁGINAS 3 & 9)
   ========================================================================= */
const AnthropometryHistoryCanvas: React.FC<{
  patient: Patient;
  measurements: AnthropometricMeasurement[];
} & CanvasProps> = ({ patient, measurements, organization, clinic, branch }) => {
  const isMureb = isNewtonMurebTenant(organization, clinic);
  const defaultProf = StorageService.getProfessionals()[0];
  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-5 print:space-y-3">
      <MedicalDocumentHeader
        badgeTitle="Antropometria & Bioimpedância"
        badgeSubtitle="Evolução Ponderal e Perimetria (PEP)"
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      <div className="medsync-break-avoid bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Paciente:</span>
          <span className="font-bold text-slate-900">{formatPatientNameUppercase(patient.fullName)}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">CPF:</span>
          <span className="font-mono text-slate-800">{patient.documentCpf || '—'}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Total de Aferições:</span>
          <span className="font-semibold text-slate-800">{measurements.length} registro(s)</span>
        </div>
      </div>

      <div className="flex-1 print:flex-none">
        <table className="w-full text-left border-collapse text-[10px] border border-slate-300">
          <thead>
            <tr className="bg-slate-100 border-b border-slate-300 font-bold text-slate-700">
              <th className="py-2 px-2 border-r border-slate-200">Data</th>
              <th className="py-2 px-1.5 text-right border-r border-slate-200">Peso (kg)</th>
              <th className="py-2 px-1.5 text-right border-r border-slate-200">Abd. (cm)</th>
              <th className="py-2 px-1.5 text-right border-r border-slate-200">Braço D</th>
              <th className="py-2 px-1.5 text-right border-r border-slate-200">Braço E</th>
              <th className="py-2 px-1.5 text-right border-r border-slate-200">Perna D</th>
              <th className="py-2 px-1.5 text-right border-r border-slate-200">Perna E</th>
              <th className="py-2 px-1.5 text-right border-r border-slate-200">Tórax</th>
              <th className="py-2 px-1.5 text-right">Quadril</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {measurements.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-6 text-center text-slate-400">
                  Nenhuma aferição registrada até o momento.
                </td>
              </tr>
            ) : (
              measurements.map((m) => (
                <tr key={m.id} className="medsync-break-avoid">
                  <td className="py-1.5 px-2 border-r border-slate-200 font-semibold">
                    {new Date(m.measuredAt).toLocaleDateString('pt-BR')}
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-slate-200 font-bold tabular-nums">
                    {formatMetricDisplay(m.weightKg, 1)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-slate-200 tabular-nums">
                    {formatMetricDisplay(m.abdominalCircumferenceCm, 1)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-slate-200 tabular-nums">
                    {formatMetricDisplay(m.rightArmCircumferenceCm, 1)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-slate-200 tabular-nums">
                    {formatMetricDisplay(m.leftArmCircumferenceCm, 1)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-slate-200 tabular-nums">
                    {formatMetricDisplay(m.rightLegCircumferenceCm, 1)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-slate-200 tabular-nums">
                    {formatMetricDisplay(m.leftLegCircumferenceCm, 1)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-slate-200 tabular-nums">
                    {formatMetricDisplay(m.thoracicCircumferenceCm, 1)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right tabular-nums">
                    {formatMetricDisplay(m.hipCircumferenceCm, 1)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <MedicalDocumentFooter
        dateLabel="Data da Emissão"
        dateValue={new Date().toLocaleDateString('pt-BR')}
        extraLeftText="Relatório cronológico oficial de antropometria e perimetria (PEP)"
        roleSubtitle="Médico Responsável"
        professionalName={
          defaultProf?.fullName ||
          (isMureb ? CLINIC_OFFICIAL_DATA.physicianName : 'Profissional Responsável')
        }
        professionalCouncil={
          defaultProf?.councilNumber ||
          (isMureb ? CLINIC_OFFICIAL_DATA.crm : 'Registro profissional')
        }
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={clinic?.legalName || clinic?.tradeName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );
};

/* =========================================================================
   SUB-CANVAS 9: HISTÓRICO CRONOLÓGICO COMPLETO DE EVOLUÇÕES MÉDICAS (PÁGINAS 4–8)
   ========================================================================= */
const MedicalRecordsHistoryCanvas: React.FC<{
  patient: Patient;
  records: MedicalRecordEntry[];
} & CanvasProps> = ({ patient, records, organization, clinic, branch }) => {
  const isMureb = isNewtonMurebTenant(organization, clinic);
  const defaultProf = StorageService.getProfessionals()[0];
  const chronological = [...records].sort(
    (a, b) => new Date(a.recordDate).getTime() - new Date(b.recordDate).getTime()
  );

  return (
    <div className="medsync-print-flow flex flex-col justify-between h-full min-h-[235mm] print:block print:h-auto print:min-h-0 space-y-5 print:space-y-3">
      <MedicalDocumentHeader
        badgeTitle="Prontuário Médico · Evoluções"
        badgeSubtitle="Histórico Cronológico Completo (CFM nº 1.821/2007)"
        badgeTone="gold"
        organization={organization}
        clinic={clinic}
        branch={branch}
      />

      <div className="medsync-break-avoid bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Paciente:</span>
          <span className="font-bold text-slate-900">{formatPatientNameUppercase(patient.fullName)}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">CPF:</span>
          <span className="font-mono text-slate-800">{patient.documentCpf || '—'}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Total de Evoluções:</span>
          <span className="font-semibold text-slate-800">{chronological.length} atendimento(s)</span>
        </div>
      </div>

      <div className="space-y-4 flex-1 print:flex-none text-[11px]">
        {chronological.length === 0 ? (
          <div className="p-6 text-center text-slate-400 border border-slate-200 rounded-lg">
            Nenhuma evolução médica registrada até o momento.
          </div>
        ) : (
          chronological.map((rec, idx) => (
            <div
              key={rec.id}
              className="medsync-break-avoid p-3.5 rounded-lg border border-slate-300 bg-white space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
                <div className="font-bold text-slate-900">
                  #{idx + 1} · {new Date(rec.recordDate).toLocaleString('pt-BR')} ·{' '}
                  {rec.professionalName}
                  {rec.professionalCouncilNumber
                    ? ` (${rec.professionalCouncilNumber})`
                    : isMureb
                      ? ` (${CLINIC_OFFICIAL_DATA.crm})`
                      : ''}
                </div>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                  {rec.isSigned
                    ? `Assinado${rec.signatureHash ? ` (${rec.signatureHash.slice(0, 12)}...)` : ''}`
                    : 'Rascunho'}
                </span>
              </div>

              {rec.vitalSigns && (
                <div className="text-[10px] text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200 flex flex-wrap gap-3">
                  {rec.vitalSigns.bloodPressureSystolic && (
                    <span>
                      <strong>PA:</strong> {rec.vitalSigns.bloodPressureSystolic}/
                      {rec.vitalSigns.bloodPressureDiastolic} mmHg
                    </span>
                  )}
                  {rec.vitalSigns.heartRateBpm && (
                    <span><strong>FC:</strong> {rec.vitalSigns.heartRateBpm} bpm</span>
                  )}
                  {rec.vitalSigns.weightKg && (
                    <span><strong>Peso:</strong> {rec.vitalSigns.weightKg} kg</span>
                  )}
                  {rec.vitalSigns.heightCm && (
                    <span><strong>Alt:</strong> {rec.vitalSigns.heightCm} cm</span>
                  )}
                  {rec.vitalSigns.bmi && (
                    <span><strong>IMC:</strong> {rec.vitalSigns.bmi} kg/m²</span>
                  )}
                </div>
              )}

              <div className="space-y-1">
                {rec.consultationType === 'free_text' ? (
                  <>
                    <p className="whitespace-pre-line">
                      <strong>Evolução Clínica Livre:</strong>{' '}
                      {rec.evolutionNotes || rec.chiefComplaint || rec.therapeuticPlan}
                    </p>
                    {rec.cid10Codes && rec.cid10Codes.length > 0 && (
                      <p>
                        <strong>CID-10:</strong>{' '}
                        {rec.cid10Codes.map((c) => `${c.code} - ${c.description}`).join('; ')}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p className="whitespace-pre-line">
                      <strong>S (Queixa / Subjetivo):</strong> {rec.chiefComplaint}
                    </p>
                    {rec.clinicalHistory && (
                      <p className="whitespace-pre-line text-slate-700">
                        <strong>Histórico:</strong> {rec.clinicalHistory}
                      </p>
                    )}
                    {rec.physicalExam && (
                      <p className="whitespace-pre-line text-slate-700">
                        <strong>O (Exame Físico):</strong> {rec.physicalExam}
                      </p>
                    )}
                    <p>
                      <strong>A (Avaliação / Diagnóstico):</strong>{' '}
                      {rec.diagnosticHypothesis || 'Avaliação ambulatorial.'}
                      {rec.cid10Codes && rec.cid10Codes.length > 0
                        ? ` [${rec.cid10Codes.map((c) => `${c.code} - ${c.description}`).join('; ')}]`
                        : ''}
                    </p>
                    <p className="whitespace-pre-line">
                      <strong>P (Plano Terapêutico):</strong> {rec.therapeuticPlan}
                    </p>
                    {rec.evolutionNotes && (
                      <p className="italic text-slate-600">
                        <strong>Notas de Evolução:</strong> {rec.evolutionNotes}
                      </p>
                    )}
                  </>
                )}
                {rec.fieldAttachments && rec.fieldAttachments.filter((a) => !a.addendumId).length > 0 && (
                  <p className="text-[10px] text-slate-600">
                    <strong>Anexos vinculados:</strong>{' '}
                    {rec.fieldAttachments
                      .filter((a) => !a.addendumId)
                      .map((a) => a.fileName)
                      .join(', ')}
                  </p>
                )}
              </div>

              {rec.addendums && rec.addendums.length > 0 && (
                <div className="pt-1.5 border-t border-amber-200 space-y-1 text-[10px]">
                  <strong className="text-amber-900 uppercase">Adendos / Erratas:</strong>
                  {rec.addendums.map((ad) => (
                    <p key={ad.id} className="text-slate-700">
                      • {new Date(ad.createdAt).toLocaleString('pt-BR')} — {ad.authorName}:{' '}
                      <span className="italic">{ad.note}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <MedicalDocumentFooter
        dateLabel="Data da Emissão"
        dateValue={new Date().toLocaleDateString('pt-BR')}
        extraLeftText="Histórico integral de evoluções clínicas (Resolução CFM nº 1.821/2007)"
        roleSubtitle="Médico Responsável"
        professionalName={
          chronological[chronological.length - 1]?.professionalName ||
          defaultProf?.fullName ||
          (isMureb ? CLINIC_OFFICIAL_DATA.physicianName : 'Profissional Responsável')
        }
        professionalCouncil={
          chronological[chronological.length - 1]?.professionalCouncilNumber ||
          defaultProf?.councilNumber ||
          (isMureb ? CLINIC_OFFICIAL_DATA.crm : 'Registro profissional')
        }
        cityState={branch ? `${branch.city} - ${branch.state}` : undefined}
        clinicLegalName={clinic?.legalName || clinic?.tradeName}
        organization={organization}
        clinic={clinic}
      />
    </div>
  );
};
