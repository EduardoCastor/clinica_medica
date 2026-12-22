import React, { useState, useEffect, useCallback } from 'react';
import { 
  X, 
  User, 
  MapPin, 
  ShieldCheck, 
  AlertTriangle, 
  Printer, 
  Stethoscope,
  Pencil,
  Loader2,
  Eye,
  Paperclip,
  ExternalLink,
  UserX,
  UserCheck,
  History,
  Phone,
  ClipboardCheck,
  Scale,
  Activity,
  FolderOpen
} from 'lucide-react';
import { 
  Patient, 
  PatientStatusHistoryEntry,
  PatientAnamnesisEntry,
  AnthropometricMeasurement,
  MedicalRecordEntry, 
  FinancialTransaction,
  Prescription,
  MedicalCertificate,
  LabOrder,
  ExamResult,
  MedicalDocument
} from '../../types';
import { PatientStatusModal } from './PatientStatusModal';
import { StructuredAnamnesisTab } from '../medical-records/StructuredAnamnesisTab';
import { AnthropometryBioimpedanceTab } from '../medical-records/AnthropometryBioimpedanceTab';
import { StorageService } from '../../services/storage';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import { useTenant } from '../../contexts/TenantContext';
import { useAuth } from '../../contexts/AuthContext';
import { calculateBmi, calculateAge } from '../../services/brazilianFormatters';
import { formatPatientNameUppercase } from '../../services/patientFormatting';
import { DocumentPrintModal, PrintableDocumentType } from '../../components/medical-documents/DocumentPrintModal';
import { FinancialCloudService } from '../../services/financialCloudService';
import { resolvePatientClinicalTabsPermissions } from '../../services/clinicalAccess';
import {
  PAYMENT_METHOD_LABELS,
  computeFinancialEffectiveStatus,
  formatCurrencyPtBr,
  formatDatePtBr,
  getFinancialStatusLabel,
} from '../../services/financialDateUtils';

interface PatientDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient | null;
  onNewAppointment?: (patient: Patient) => void;
  onOpenRecord?: (patient: Patient) => void;
  onEdit?: (patient: Patient) => void;
  onStatusChanged?: (updatedPatient: Patient, action: 'inactivated' | 'reactivated') => void;
}

export const PatientDetailsModal: React.FC<PatientDetailsModalProps> = ({
  isOpen,
  onClose,
  patient,
  onNewAppointment,
  onOpenRecord,
  onEdit,
  onStatusChanged,
}) => {
  const { organization, branches, activeBranchId } = useTenant();
  const {
    currentUser,
    canViewMenu,
    canConsultMenu,
    canCreateInMenu,
    canEditInMenu,
    canAdminMenu,
    canEditMedicalRecords,
  } = useAuth();
  const isPatientActive = patient ? patient.isActive !== false : true;
  const clinicalTabsPerms = resolvePatientClinicalTabsPermissions({
    isPatientActive,
    canViewPatients: canViewMenu('patients'),
    canConsultPatients: canConsultMenu('patients'),
    canCreatePatients: canCreateInMenu('patients'),
    canEditPatients: canEditInMenu('patients'),
    canViewMedicalRecords: canViewMenu('medical_records'),
    canConsultMedicalRecords: canConsultMenu('medical_records'),
    canCreateMedicalRecords: canCreateInMenu('medical_records') && canEditMedicalRecords,
    canEditMedicalRecords: canEditInMenu('medical_records') && canEditMedicalRecords,
  });
  const hasPatientsAccess = canViewMenu('patients') || canConsultMenu('patients');
  const canViewClinicalTabs = canViewMenu('medical_records') || canConsultMenu('medical_records');
  const canViewAnamnesisAnthropometry = clinicalTabsPerms.canView;
  const canViewFinancialTab = canViewMenu('financial');
  const canManagePatientStatus = canAdminMenu('patients');

  const canCreateAnamnesisAnthropometry = clinicalTabsPerms.canCreate;
  const canEditAnamnesisAnthropometry = clinicalTabsPerms.canEdit;

  const [activeTab, setActiveTab] = useState<
    | 'personal'
    | 'contact_address'
    | 'anamnesis'
    | 'anthropometry'
    | 'bioimpedance'
    | 'triage'
    | 'history_docs'
    | 'financial'
  >('personal');
  const [historySubTab, setHistorySubTab] = useState<
    'timeline' | 'records' | 'prescriptions' | 'certificates' | 'exams'
  >('timeline');
  const [printableDoc, setPrintableDoc] = useState<PrintableDocumentType | null>(null);
  const [anamnesisRecords, setAnamnesisRecords] = useState<PatientAnamnesisEntry[]>([]);
  const [anthropometryMeasurements, setAnthropometryMeasurements] = useState<
    AnthropometricMeasurement[]
  >([]);
  const [medicalRecords, setMedicalRecords] = useState<MedicalRecordEntry[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [certificates, setCertificates] = useState<MedicalCertificate[]>([]);
  const [labOrders, setLabOrders] = useState<LabOrder[]>([]);
  const [examResults, setExamResults] = useState<ExamResult[]>([]);
  const [medicalDocuments, setMedicalDocuments] = useState<MedicalDocument[]>([]);
  const [patientFinancial, setPatientFinancial] = useState<FinancialTransaction[]>([]);
  const [statusHistory, setStatusHistory] = useState<PatientStatusHistoryEntry[]>([]);
  const [statusModalMode, setStatusModalMode] = useState<'inactivate' | 'reactivate' | null>(null);
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [signedError, setSignedError] = useState('');
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string; mimeType?: string } | null>(null);

  const loadClinicalAndAnamnesis = useCallback(
    async (targetPatient: Patient) => {
      if (!canViewAnamnesisAnthropometry) {
        setAnamnesisRecords([]);
        setAnthropometryMeasurements([]);
        setMedicalRecords([]);
        setPrescriptions([]);
        setCertificates([]);
        setLabOrders([]);
        setExamResults([]);
        setMedicalDocuments([]);
        setIsLoadingCloud(false);
        return;
      }

      setIsLoadingCloud(true);
      try {
        if (canViewClinicalTabs) {
          const bundle = await ClinicalCloudService.fetchPatientClinicalBundleFromCloud(
            targetPatient
          );
          setMedicalRecords(bundle.records);
          setPrescriptions(bundle.prescriptions);
          setCertificates(bundle.certificates);
          setLabOrders(bundle.labOrders);
          setExamResults(bundle.examResults);
          setMedicalDocuments(bundle.documents);
          setAnamnesisRecords(bundle.anamnesisRecords);
          setAnthropometryMeasurements(bundle.anthropometryMeasurements);
        } else {
          const res = await ClinicalCloudService.fetchPatientAnamnesisAndAnthropometryFromCloud(
            targetPatient
          );
          setAnamnesisRecords(res.anamnesisRecords);
          setAnthropometryMeasurements(res.anthropometryMeasurements);
          setMedicalRecords([]);
          setPrescriptions([]);
          setCertificates([]);
          setLabOrders([]);
          setExamResults([]);
          setMedicalDocuments([]);
        }
      } finally {
        setIsLoadingCloud(false);
      }
    },
    [canViewAnamnesisAnthropometry, canViewClinicalTabs]
  );

  useEffect(() => {
    if (!isOpen || !patient) return;
    let cancelled = false;
    setSignedError('');
    setActiveTab('personal');
    setHistorySubTab('timeline');

    ClinicalCloudService.fetchPatientStatusHistoryFromCloud(patient.id).then((res) => {
      if (!cancelled) setStatusHistory(res.history);
    });

    if (canViewFinancialTab) {
      FinancialCloudService.fetchFinancialFromCloud('all', patient.organizationId).then((res) => {
        if (cancelled) return;
        setPatientFinancial(res.transactions.filter((f) => f.patientId === patient.id));
      });
    } else {
      setPatientFinancial([]);
    }

    if (!canViewAnamnesisAnthropometry) {
      setAnamnesisRecords([]);
      setAnthropometryMeasurements([]);
      setMedicalRecords([]);
      setPrescriptions([]);
      setCertificates([]);
      setLabOrders([]);
      setExamResults([]);
      setMedicalDocuments([]);
      setIsLoadingCloud(false);
      return () => {
        cancelled = true;
      };
    }

    setAnamnesisRecords(StorageService.getAnamnesisRecords(patient.id));
    setAnthropometryMeasurements(StorageService.getAnthropometryMeasurements(patient.id));

    if (canViewClinicalTabs) {
      setMedicalRecords(StorageService.getMedicalRecords(patient.id));
      setPrescriptions(StorageService.getPrescriptions(patient.id));
      setCertificates(StorageService.getCertificates(patient.id));
      setLabOrders(StorageService.getLabOrders(patient.id));
      setExamResults(StorageService.getExamResults(patient.id));
      setMedicalDocuments(StorageService.getMedicalDocuments(patient.id));
    } else {
      setMedicalRecords([]);
      setPrescriptions([]);
      setCertificates([]);
      setLabOrders([]);
      setExamResults([]);
      setMedicalDocuments([]);
    }

    setIsLoadingCloud(true);
    if (canViewClinicalTabs) {
      ClinicalCloudService.fetchPatientClinicalBundleFromCloud(patient)
        .then((bundle) => {
          if (cancelled) return;
          setMedicalRecords(bundle.records);
          setPrescriptions(bundle.prescriptions);
          setCertificates(bundle.certificates);
          setLabOrders(bundle.labOrders);
          setExamResults(bundle.examResults);
          setMedicalDocuments(bundle.documents);
          setAnamnesisRecords(bundle.anamnesisRecords);
          setAnthropometryMeasurements(bundle.anthropometryMeasurements);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingCloud(false);
        });
    } else {
      ClinicalCloudService.fetchPatientAnamnesisAndAnthropometryFromCloud(patient)
        .then((res) => {
          if (cancelled) return;
          setAnamnesisRecords(res.anamnesisRecords);
          setAnthropometryMeasurements(res.anthropometryMeasurements);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingCloud(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, patient, canViewAnamnesisAnthropometry, canViewClinicalTabs, canViewFinancialTab]);

  if (!isOpen || !patient) return null;

  const financial: FinancialTransaction[] = canViewFinancialTab ? patientFinancial : [];

  const originBranch = branches.find(b => b.id === patient.originBranchId);
  const age = calculateAge(patient.birthDate);
  const bmiInfo = patient.weightKg && patient.heightCm ? calculateBmi(patient.weightKg, patient.heightCm) : null;

  const cachedProfessionals = StorageService.getProfessionals();
  const activeProf =
    cachedProfessionals.find((p) => p.userProfileId === currentUser?.id) ||
    cachedProfessionals.find((p) => p.fullName === currentUser?.fullName) ||
    cachedProfessionals[0];
  const resolvedOrgId = patient.organizationId || organization?.id || '';
  const resolvedBranchId =
    activeBranchId !== 'all'
      ? activeBranchId
      : patient.originBranchId || branches[0]?.id || '';
  const resolvedProfId = activeProf?.id || currentUser?.id || '';
  const resolvedProfName =
    activeProf?.fullName || currentUser?.fullName || 'Profissional Responsável';
  const resolvedCouncil = activeProf?.councilNumber || '';
  const bioimpedanceCount = anthropometryMeasurements.filter(
    (m) => m.sourceType === 'bioimpedance'
  ).length;
  const totalHistoryDocsCount =
    medicalRecords.length +
    prescriptions.length +
    certificates.length +
    labOrders.length +
    examResults.length +
    medicalDocuments.length;

  const handleViewSigned = async (
    title: string,
    bucket: string | undefined,
    path: string | undefined,
    mimeType?: string,
    fallbackUrl?: string
  ) => {
    setSignedError('');
    if (path && !path.startsWith('local/')) {
      const res = await ClinicalCloudService.getSignedDocumentUrl(
        bucket || 'medical-documents',
        path,
        300
      );
      if (res.error || !res.url) {
        setSignedError(res.error || 'Não foi possível gerar link assinado.');
        return;
      }
      setPreviewDoc({ title, url: res.url, mimeType });
      return;
    }
    if (fallbackUrl) {
      setPreviewDoc({ title, url: fallbackUrl, mimeType });
      return;
    }
    setSignedError('Arquivo disponível apenas após envio ao Storage em nuvem.');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
      <div className="w-[96vw] max-w-6xl xl:max-w-[1340px] rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-4 sm:my-6 max-h-[92vh] flex flex-col">
        
        {/* Header */}
        <div className="bg-slate-900 text-white p-6 flex items-start justify-between shrink-0 gap-4">
          <div className="flex items-center gap-4">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-lg text-white shadow-md ${
                patient.isActive === false
                  ? 'bg-slate-600'
                  : 'bg-gradient-to-tr from-sky-600 to-teal-500'
              }`}
            >
              {patient.fullName.split(' ').map(n => n[0]).slice(0, 2).join('')}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-white">
                  {formatPatientNameUppercase(patient.fullName)} {patient.socialName ? `(${formatPatientNameUppercase(patient.socialName)})` : ''}
                </h2>
                {patient.isActive === false && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-700 text-amber-200 border border-slate-500 text-[11px] font-extrabold uppercase tracking-wider">
                    <UserX className="w-3.5 h-3.5" />
                    <span>INATIVO</span>
                  </span>
                )}
                <span className="text-[11px] font-mono text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
                  CPF: {patient.documentCpf}
                </span>
                {patient.bloodType && (
                  <span className="text-[11px] font-bold text-rose-300 bg-rose-950/80 px-2 py-0.5 rounded border border-rose-800">
                    {patient.bloodType}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-3 flex-wrap">
                <span>{originBranch?.name || 'Filial Principal'}</span>
                <span aria-hidden="true">&bull;</span>
                <span>{patient.phone}</span>
                <span aria-hidden="true">&bull;</span>
                <span>{age !== null ? `${age} anos` : 'Idade N/D'}</span>
                <span aria-hidden="true">&bull;</span>
                <span className="text-emerald-400 font-medium">
                  {patient.sharingMode === 'model_b_shared' ? 'Compartilhado entre Filiais' : 'Exclusivo da Filial'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(patient);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-amber-300 hover:bg-amber-200 rounded-lg shadow-xs transition flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Editar Cadastro</span>
              </button>
            )}
            {onOpenRecord && canViewClinicalTabs && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRecord(patient);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg shadow-xs transition flex items-center gap-1.5"
              >
                <Stethoscope className="w-4 h-4" />
                <span>Abrir no PEP</span>
              </button>
            )}
            {onNewAppointment && patient.isActive !== false && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNewAppointment(patient);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 rounded-lg shadow-xs transition"
              >
                Novo Agendamento
              </button>
            )}
            {canManagePatientStatus && (
              patient.isActive === false ? (
                <button
                  type="button"
                  onClick={() => setStatusModalMode('reactivate')}
                  className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition flex items-center gap-1.5"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Reativar Paciente</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStatusModalMode('inactivate')}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-700 hover:bg-slate-600 border border-slate-600 rounded-lg transition flex items-center gap-1.5"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>Inativar Paciente</span>
                </button>
              )
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar detalhes do paciente"
              className="p-1 text-slate-400 hover:text-white rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* BANNER DE PACIENTE INATIVO */}
        {patient.isActive === false && (
          <div className="p-3.5 bg-slate-100 border-b border-slate-300 text-xs text-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
            <div className="flex items-start gap-2.5">
              <UserX className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-slate-900 block">
                  Paciente INATIVO — Todo o histórico permanece preservado para consulta
                </span>
                <span className="text-[11px] text-slate-600">
                  {patient.deactivatedAt
                    ? `Inativado em ${new Date(patient.deactivatedAt).toLocaleString('pt-BR')}`
                    : 'Cadastro inativo'}
                  {patient.deactivatedByName ? ` por ${patient.deactivatedByName}` : ''}
                  {patient.deactivationReason ? ` · Motivo: ${patient.deactivationReason}` : ''}
                </span>
              </div>
            </div>
            <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-slate-700 text-white self-start sm:self-center shrink-0">
              Bloqueado para novos agendamentos
            </span>
          </div>
        )}

        {/* ALERTA DE ALERGIAS EM DESTAQUE VERMELHO NO TOPO */}
        {patient.allergies && patient.allergies.length > 0 && (
          <div className="p-3 bg-rose-600 text-white text-xs flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="w-4 h-4 text-white" />
              <span>ALERGIAS REGISTRADAS: {patient.allergies.join(' &bull; ')}</span>
            </div>
            <span className="text-[10px] bg-white text-rose-700 font-bold px-2 py-0.5 rounded-full uppercase">
              Atenção Médica
            </span>
          </div>
        )}

        {/* Tab Controls */}
        <div className="px-6 pt-3 border-b border-slate-200 bg-slate-50/70 flex gap-3.5 text-xs font-semibold overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('personal')}
            className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'personal'
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Dados Pessoais</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('contact_address')}
            className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'contact_address'
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Contatos e Endereço</span>
          </button>

          {canViewAnamnesisAnthropometry && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('anamnesis')}
                className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'anamnesis'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Anamnese</span>
                <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full text-[10px]">
                  {anamnesisRecords.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('anthropometry')}
                className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'anthropometry'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span>Antropometria</span>
                <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full text-[10px]">
                  {anthropometryMeasurements.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('bioimpedance')}
                className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'bioimpedance'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Bioimpedância</span>
                <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full text-[10px]">
                  {bioimpedanceCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('triage')}
                className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'triage'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Triagem &amp; Alergias</span>
              </button>
            </>
          )}

          {canViewClinicalTabs && (
            <button
              type="button"
              onClick={() => setActiveTab('history_docs')}
              className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'history_docs'
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Histórico &amp; Documentos</span>
              <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full text-[10px]">
                {totalHistoryDocsCount}
              </span>
            </button>
          )}

          {canViewFinancialTab && (
            <button
              type="button"
              onClick={() => setActiveTab('financial')}
              className={`pb-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'financial'
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <span>Financeiro</span>
              <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full text-[10px]">
                {financial.length}
              </span>
            </button>
          )}
        </div>

        {/* Tab Contents */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {isLoadingCloud &&
            (activeTab === 'anamnesis' ||
              activeTab === 'anthropometry' ||
              activeTab === 'bioimpedance' ||
              activeTab === 'history_docs') && (
              <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-800 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
                <span>Sincronizando dados clínicos atualizados do paciente...</span>
              </div>
            )}

          {/* TAB 1: DADOS PESSOAIS, LGPD E AUDITORIA */}
          {activeTab === 'personal' && (
            <div className="space-y-4 text-xs text-slate-700">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                    <User className="w-4 h-4 text-sky-600" />
                    <span>Identificação Civil &amp; Documentos</span>
                  </h4>
                  <p><strong>Nome Completo:</strong> {formatPatientNameUppercase(patient.fullName)}</p>
                  <p><strong>Nome Social:</strong> {patient.socialName ? formatPatientNameUppercase(patient.socialName) : 'Não utiliza nome social'}</p>
                  <p><strong>CPF:</strong> {patient.documentCpf}</p>
                  <p>
                    <strong>RG:</strong> {patient.documentRg || 'Não informado'}{' '}
                    {patient.documentRgIssuer ? `(${patient.documentRgIssuer})` : ''}
                  </p>
                  <p>
                    <strong>Nascimento:</strong>{' '}
                    {patient.birthDate
                      ? new Date(patient.birthDate + 'T00:00:00').toLocaleDateString('pt-BR')
                      : 'N/D'}{' '}
                    ({age !== null ? `${age} anos` : 'N/D'})
                  </p>
                  <p>
                    <strong>Sexo Biológico:</strong>{' '}
                    {patient.biologicalSex === 'F'
                      ? 'Feminino'
                      : patient.biologicalSex === 'M'
                        ? 'Masculino'
                        : 'Outro'}
                  </p>
                  <p><strong>Identidade de Gênero:</strong> {patient.genderIdentity || patient.gender}</p>
                  <p><strong>Estado Civil:</strong> {patient.maritalStatus || 'Não informado'}</p>
                  <p><strong>Profissão:</strong> {patient.profession || 'Não informado'}</p>
                  <p><strong>Naturalidade:</strong> {patient.naturalness || 'Não informado'}</p>
                </div>

                <div className="space-y-4">
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                    <span className="font-bold text-slate-900 block">
                      Responsável Legal &amp; Filial de Origem
                    </span>
                    <div>
                      <span className="text-slate-500 block">Responsável Legal:</span>
                      <span className="font-semibold text-slate-800">
                        {patient.legalGuardianName
                          ? `${patient.legalGuardianName} (CPF: ${patient.legalGuardianCpf || 'N/D'}) - ${patient.legalGuardianKinship || ''}`
                          : 'Não aplicável (Paciente maior e capaz)'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Filial &amp; Compartilhamento:</span>
                      <span className="font-semibold text-slate-800">
                        {originBranch?.name || 'Filial Principal'} ·{' '}
                        {patient.sharingMode === 'model_b_shared'
                          ? 'Compartilhado entre Filiais'
                          : 'Exclusivo da Filial'}
                      </span>
                    </div>
                  </div>

                  <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        <span>Consentimento LGPD Ativo (Art. 11, II da Lei 13.709/2018)</span>
                      </span>
                      <span className="text-[11px] text-emerald-800">
                        Consentimento de tratamento de dados sensíveis de saúde registrado formalmente.
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-800 bg-white px-2 py-1 rounded border border-emerald-200 shrink-0">
                      {patient.lgpdConsentDate
                        ? new Date(patient.lgpdConsentDate).toLocaleDateString('pt-BR')
                        : 'Ativo'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Auditoria de Inativação e Reativação */}
              {(patient.isActive === false ||
                patient.deactivatedAt ||
                patient.reactivatedAt ||
                statusHistory.length > 0) && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                      <History className="w-4 h-4 text-slate-700" />
                      <span>Auditoria de Status Cadastral (Inativação / Reativação)</span>
                    </h4>
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded ${
                        patient.isActive === false
                          ? 'bg-slate-700 text-white'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {patient.isActive === false ? 'INATIVO' : 'ATIVO'}
                    </span>
                  </div>

                  {statusHistory.length > 0 ? (
                    <div className="space-y-2">
                      {statusHistory.map((item) => (
                        <div
                          key={item.id}
                          className="p-2.5 bg-white rounded-lg border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                                  item.action === 'inactivated'
                                    ? 'bg-slate-700 text-white'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {item.action === 'inactivated' ? 'Inativado' : 'Reativado'}
                              </span>
                              <span className="font-semibold text-slate-800">{item.actorName}</span>
                            </div>
                            {item.reason && (
                              <p className="text-[11px] text-slate-600 mt-1">
                                Justificativa: {item.reason}
                              </p>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 whitespace-nowrap">
                            {new Date(item.createdAt).toLocaleString('pt-BR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-600 space-y-1">
                      {patient.deactivatedAt && (
                        <p>
                          <strong>Última inativação:</strong>{' '}
                          {new Date(patient.deactivatedAt).toLocaleString('pt-BR')}
                          {patient.deactivatedByName ? ` por ${patient.deactivatedByName}` : ''}
                          {patient.deactivationReason ? ` — ${patient.deactivationReason}` : ''}
                        </p>
                      )}
                      {patient.reactivatedAt && (
                        <p>
                          <strong>Última reativação:</strong>{' '}
                          {new Date(patient.reactivatedAt).toLocaleString('pt-BR')}
                          {patient.reactivatedByName ? ` por ${patient.reactivatedByName}` : ''}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CONTATOS, ENDEREÇO & CONVÊNIO */}
          {activeTab === 'contact_address' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700">
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Phone className="w-4 h-4 text-sky-600" />
                  <span>Contatos &amp; Emergência</span>
                </h4>
                <p><strong>WhatsApp:</strong> {patient.whatsapp || 'Não informado'}</p>
                <p><strong>Telefone:</strong> {patient.phone || 'Não informado'}</p>
                <p><strong>E-mail:</strong> {patient.email || 'Sem e-mail cadastrado'}</p>
                <div className="pt-2 border-t border-slate-200/80">
                  <span className="text-slate-500 block">Contato de Emergência:</span>
                  <span className="font-semibold text-slate-800">
                    {patient.emergencyContactName
                      ? `${patient.emergencyContactName} (${patient.emergencyContactPhone || 'S/N'}) - ${patient.emergencyContactKinship || ''}`
                      : 'Nenhum contato de emergência registrado'}
                  </span>
                </div>
              </div>

              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <h4 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-sky-600" />
                  <span>Endereço &amp; Convênio Médico</span>
                </h4>
                <p>
                  <strong>Logradouro:</strong> {patient.address || 'Não informado'},{' '}
                  {patient.addressNumber || 'S/N'}{' '}
                  {patient.complement ? `- ${patient.complement}` : ''}
                </p>
                <p>
                  <strong>Bairro / Cidade:</strong> {patient.neighborhood || 'N/D'} —{' '}
                  {patient.city || 'N/D'}/{patient.state || 'N/D'}
                </p>
                <p><strong>CEP:</strong> {patient.postalCode || 'Não informado'}</p>
                <div className="pt-2 border-t border-slate-200/80 space-y-1">
                  <p>
                    <strong>Modalidade de Atendimento:</strong>{' '}
                    {patient.healthPlanType === 'convenio'
                      ? `${patient.healthPlanOperator} (Carteirinha: ${patient.healthPlanNumber || 'N/D'})`
                      : 'Particular'}
                  </p>
                  <p>
                    <strong>Cartão Nacional de Saúde (CNS):</strong>{' '}
                    {patient.cnsNumber || 'Não cadastrado'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ANAMNESE ESTRUTURADA INTEGRADA */}
          {activeTab === 'anamnesis' && canViewAnamnesisAnthropometry && (
            <StructuredAnamnesisTab
              patient={patient}
              organizationId={resolvedOrgId}
              branchId={resolvedBranchId}
              professionalId={resolvedProfId}
              professionalName={resolvedProfName}
              professionalCouncil={resolvedCouncil}
              anamnesisRecords={anamnesisRecords}
              canCreate={canCreateAnamnesisAnthropometry}
              canEdit={canEditAnamnesisAnthropometry}
              canSign={clinicalTabsPerms.canSignOnCreate}
              canSignExisting={clinicalTabsPerms.canSignOnEdit}
              onRefreshBundle={() => loadClinicalAndAnamnesis(patient)}
              onEditPatientRegistration={
                onEdit
                  ? () => {
                      onClose();
                      onEdit(patient);
                    }
                  : undefined
              }
              onPrintAnamnesis={(entry) =>
                setPrintableDoc({
                  type: 'anamnesis',
                  data: entry,
                  patient,
                })
              }
            />
          )}

          {/* TAB 4: ANTROPOMETRIA */}
          {activeTab === 'anthropometry' && canViewAnamnesisAnthropometry && (
            <AnthropometryBioimpedanceTab
              patient={patient}
              organizationId={resolvedOrgId}
              branchId={resolvedBranchId}
              professionalId={resolvedProfId}
              professionalName={resolvedProfName}
              measurements={anthropometryMeasurements}
              canCreate={canCreateAnamnesisAnthropometry}
              canEdit={canEditAnamnesisAnthropometry}
              defaultSourceType="manual"
              panelTitle="Antropometria & Perimetria Clínica"
              panelSubtitle="Peso (kg), IMC e 7 circunferências corporais (cm) compartilhados em tempo real com o Prontuário Eletrônico."
              onRefreshBundle={() => loadClinicalAndAnamnesis(patient)}
              onPrintHistory={(orderedMeasurements) =>
                setPrintableDoc({
                  type: 'anthropometry_history',
                  data: {
                    branchId: resolvedBranchId,
                    patient,
                    measurements: orderedMeasurements,
                  },
                })
              }
            />
          )}

          {/* TAB 5: BIOIMPEDÂNCIA */}
          {activeTab === 'bioimpedance' && canViewAnamnesisAnthropometry && (
            <AnthropometryBioimpedanceTab
              patient={patient}
              organizationId={resolvedOrgId}
              branchId={resolvedBranchId}
              professionalId={resolvedProfId}
              professionalName={resolvedProfName}
              measurements={anthropometryMeasurements}
              canCreate={canCreateAnamnesisAnthropometry}
              canEdit={canEditAnamnesisAnthropometry}
              defaultSourceType="bioimpedance"
              panelTitle="Bioimpedância & Análise Corporal"
              panelSubtitle="Registre novas avaliações de bioimpedância e acompanhe gráficos evolutivos comparando todas as métricas aferidas."
              onRefreshBundle={() => loadClinicalAndAnamnesis(patient)}
              onPrintHistory={(orderedMeasurements) =>
                setPrintableDoc({
                  type: 'anthropometry_history',
                  data: {
                    branchId: resolvedBranchId,
                    patient,
                    measurements: orderedMeasurements,
                  },
                })
              }
            />
          )}

          {/* TAB 6: TRIAGEM & ALERGIAS */}
          {activeTab === 'triage' && canViewAnamnesisAnthropometry && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 uppercase text-[10px] block">Tipo Sanguíneo</span>
                  <span className="font-bold text-rose-700 text-sm">{patient.bloodType || 'N/D'}</span>
                </div>
                <div>
                  <span className="text-slate-400 uppercase text-[10px] block">Peso Atual</span>
                  <span className="font-bold text-slate-900 text-sm">
                    {patient.weightKg ? `${patient.weightKg} kg` : 'N/D'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 uppercase text-[10px] block">Estatura</span>
                  <span className="font-bold text-slate-900 text-sm">
                    {patient.heightCm ? `${patient.heightCm} cm` : 'N/D'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 uppercase text-[10px] block">
                    Índice de Massa Corporal (IMC)
                  </span>
                  <span className="font-bold text-sky-800 text-sm">
                    {bmiInfo ? `${bmiInfo.bmi} (${bmiInfo.classification})` : 'N/D'}
                  </span>
                </div>
              </div>

              <div className="p-4 bg-rose-50 rounded-xl border border-rose-200 space-y-2">
                <span className="font-bold text-rose-900 uppercase block">
                  Alergias Medicamentosas &amp; Alimentares:
                </span>
                {patient.allergies && patient.allergies.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {patient.allergies.map((al, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 bg-white text-rose-800 font-bold rounded-lg border border-rose-300"
                      >
                        &bull; {al}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-500 italic">
                    Nenhuma alergia conhecida relatada pelo paciente.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-900 block">
                    Doenças Crônicas / Comorbidades:
                  </span>
                  {patient.chronicDiseases && patient.chronicDiseases.length > 0 ? (
                    <ul className="list-disc pl-4 text-slate-700 space-y-1">
                      {patient.chronicDiseases.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-500 italic">
                      Nenhum diagnóstico crônico prévio registrado.
                    </p>
                  )}
                </div>

                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-900 block">
                    Medicamentos de Uso Contínuo:
                  </span>
                  {patient.continuousMedications && patient.continuousMedications.length > 0 ? (
                    <ul className="list-disc pl-4 text-slate-700 space-y-1">
                      {patient.continuousMedications.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-500 italic">Não faz uso de medicação contínua.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: HISTÓRICO & DOCUMENTOS CLÍNICOS */}
          {activeTab === 'history_docs' && canViewClinicalTabs && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
                  {(
                    [
                      { id: 'timeline', label: 'Linha do Tempo' },
                      { id: 'records', label: `Evoluções PEP (${medicalRecords.length})` },
                      { id: 'prescriptions', label: `Receituários (${prescriptions.length})` },
                      { id: 'certificates', label: `Atestados (${certificates.length})` },
                      {
                        id: 'exams',
                        label: `Exames & Docs (${labOrders.length + examResults.length + medicalDocuments.length})`,
                      },
                    ] as const
                  ).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setHistorySubTab(sub.id)}
                      className={`px-3 py-1.5 rounded-lg transition ${
                        historySubTab === sub.id
                          ? 'bg-sky-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>

                {onOpenRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRecord(patient);
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition"
                  >
                    Abrir Prontuário Completo
                  </button>
                )}
              </div>

              {historySubTab === 'timeline' && (
                <div className="space-y-4">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                    Linha do Tempo Cronológica Unificada de Atendimentos
                  </span>

                  {medicalRecords.length === 0 &&
                  prescriptions.length === 0 &&
                  certificates.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-8">
                      Nenhum atendimento clínico registrado na linha do tempo.
                    </p>
                  ) : (
                    <div className="relative pl-6 border-l-2 border-slate-200 space-y-4 text-xs">
                      {medicalRecords.map((rec) => (
                        <div key={rec.id} className="relative">
                          <div className="absolute -left-[31px] top-1 w-4 h-4 rounded-full bg-sky-600 border-2 border-white ring-2 ring-sky-200" />
                          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                            <div className="flex items-center justify-between font-bold text-slate-900">
                              <span>
                                {rec.consultationType === 'free_text' ? 'Evolução Livre' : 'Consulta / Evolução SOAP'} &bull; {rec.professionalName}
                              </span>
                              <span className="text-slate-400 font-normal">
                                {new Date(rec.recordDate).toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                            <p className="text-slate-600 line-clamp-3">
                              {rec.consultationType === 'free_text'
                                ? rec.evolutionNotes || rec.chiefComplaint || rec.therapeuticPlan
                                : rec.chiefComplaint}
                            </p>
                          </div>
                        </div>
                      ))}

                      {prescriptions.map((rx) => (
                        <div key={rx.id} className="relative">
                          <div className="absolute -left-[31px] top-1 w-4 h-4 rounded-full bg-indigo-600 border-2 border-white ring-2 ring-indigo-200" />
                          <div className="p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-1">
                            <div className="flex items-center justify-between font-bold text-indigo-950">
                              <span>Receituário ({rx.type})</span>
                              <span className="text-slate-400 font-normal">
                                {new Date(rx.prescriptionDate + 'T00:00:00').toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                            <p className="text-slate-600">
                              {rx.items.map((i) => i.medicineName).join(', ')}
                            </p>
                          </div>
                        </div>
                      ))}

                      {certificates.map((cert) => (
                        <div key={cert.id} className="relative">
                          <div className="absolute -left-[31px] top-1 w-4 h-4 rounded-full bg-emerald-600 border-2 border-white ring-2 ring-emerald-200" />
                          <div className="p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-100 space-y-1">
                            <div className="flex items-center justify-between font-bold text-emerald-950">
                              <span>Atestado ({cert.type})</span>
                              <span className="text-slate-400 font-normal">
                                {new Date(cert.issueDate + 'T00:00:00').toLocaleDateString('pt-BR')}
                              </span>
                            </div>
                            <p className="text-slate-600">
                              {cert.periodDescription || 'Atestado emitido com sucesso'}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {historySubTab === 'records' && (
                <div className="space-y-4">
                  {medicalRecords.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-8">
                      Nenhuma evolução clínica registrada até o momento.
                    </p>
                  ) : (
                    medicalRecords.map((rec) => (
                      <div
                        key={rec.id}
                        className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                          <span className="font-bold text-slate-900">
                            Atendimento em {new Date(rec.recordDate).toLocaleDateString('pt-BR')} &bull;{' '}
                            {rec.professionalName}
                          </span>
                          <div className="flex items-center gap-2">
                            {rec.status === 'signed' ? (
                              <span className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-semibold border border-emerald-200">
                                Assinado Digitalmente (Imutável CFM 1.821/2007)
                              </span>
                            ) : (
                              <span className="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded font-semibold">
                                Rascunho
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPrintableDoc({
                                  type: 'medical_record',
                                  data: rec,
                                  patientName: patient.fullName,
                                  patientCpf: patient.documentCpf,
                                })
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition flex items-center gap-1"
                            >
                              <Printer className="w-3 h-3" />
                              <span>Imprimir / PDF</span>
                            </button>
                          </div>
                        </div>
                        {rec.consultationType === 'free_text' ? (
                          <p className="whitespace-pre-line">
                            <strong>Evolução Livre:</strong>{' '}
                            {rec.evolutionNotes || rec.chiefComplaint || rec.therapeuticPlan}
                          </p>
                        ) : (
                          <>
                            <p>
                              <strong>Queixa Principal:</strong> {rec.chiefComplaint}
                            </p>
                            <p>
                              <strong>Plano Terapêutico:</strong> {rec.therapeuticPlan}
                            </p>
                          </>
                        )}
                        {rec.fieldAttachments && rec.fieldAttachments.length > 0 && (
                          <p className="text-[11px] text-slate-500">
                            <strong>Anexos:</strong> {rec.fieldAttachments.length} arquivo(s) vinculado(s) no PEP
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {historySubTab === 'prescriptions' && (
                <div className="space-y-3">
                  {prescriptions.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-8">
                      Nenhum receituário emitido.
                    </p>
                  ) : (
                    prescriptions.map((rx) => (
                      <div
                        key={rx.id}
                        className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs flex items-center justify-between"
                      >
                        <div>
                          <span className="font-bold text-slate-900 block">
                            {rx.type === 'controle_especial'
                              ? 'Receita de Controle Especial (ANVISA 344/98)'
                              : 'Receituário Simples'}{' '}
                            &bull; {new Date(rx.prescriptionDate + 'T00:00:00').toLocaleDateString('pt-BR')}
                          </span>
                          <p className="text-slate-600 mt-1">
                            Medicamentos:{' '}
                            {rx.items.map((i) => `${i.medicineName} ${i.concentration}`).join(', ')}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setPrintableDoc({ type: 'prescription', data: rx })}
                          className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-white hover:bg-sky-50 border border-sky-200 rounded-lg transition flex items-center gap-1.5"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Imprimir / PDF</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {historySubTab === 'certificates' && (
                <div className="space-y-3">
                  {certificates.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-8">
                      Nenhum atestado emitido.
                    </p>
                  ) : (
                    certificates.map((cert) => (
                      <div
                        key={cert.id}
                        className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs flex items-center justify-between"
                      >
                        <div>
                          <span className="font-bold text-slate-900 uppercase block">
                            {cert.type === 'afastamento'
                              ? `Atestado de Afastamento (${cert.daysOff} dias)`
                              : cert.type}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Emitido em {new Date(cert.issueDate + 'T00:00:00').toLocaleDateString('pt-BR')} &bull; CID:{' '}
                            {cert.showCidOnPrint ? cert.cid10Code : 'Oculto (Sigilo CFM)'}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => setPrintableDoc({ type: 'certificate', data: cert })}
                          className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-white hover:bg-emerald-50 border border-emerald-200 rounded-lg transition flex items-center gap-1.5"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Imprimir</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {historySubTab === 'exams' && (
                <div className="space-y-4 text-xs">
                  {signedError && (
                    <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-700">
                      {signedError}
                    </div>
                  )}

                  <div>
                    <span className="font-bold text-slate-800 uppercase block mb-2">
                      Solicitações de Exames
                    </span>
                    {labOrders.length === 0 ? (
                      <p className="text-slate-400 italic">Nenhuma solicitação emitida.</p>
                    ) : (
                      labOrders.map((order) => (
                        <div
                          key={order.id}
                          className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between mb-2"
                        >
                          <div>
                            <span className="font-bold text-slate-900 block">
                              Pedido em {new Date(order.orderDate + 'T00:00:00').toLocaleDateString('pt-BR')}{' '}
                              ({order.items.length} exames)
                            </span>
                            <span className="text-slate-500 text-[11px]">
                              Justificativa: {order.clinicalIndication}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPrintableDoc({ type: 'lab_order', data: order })}
                            className="px-2.5 py-1 text-xs font-semibold text-sky-700 bg-white border border-sky-200 rounded-lg"
                          >
                            Imprimir
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div>
                    <span className="font-bold text-slate-800 uppercase block mb-2">
                      Resultados Recebidos
                    </span>
                    {examResults.length === 0 ? (
                      <p className="text-slate-400 italic">Nenhum resultado registrado.</p>
                    ) : (
                      examResults.map((res) => (
                        <div
                          key={res.id}
                          className="p-3 bg-slate-50 rounded-xl border border-slate-200 mb-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">
                              {res.examName} ({res.laboratoryName})
                            </span>
                            <span className="text-[10px] font-semibold text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200 uppercase">
                              {res.status}
                            </span>
                          </div>
                          <p className="text-slate-600 mt-1">{res.reportSummary}</p>
                          {(res.storagePath || res.attachmentUrl) && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleViewSigned(
                                  res.examName,
                                  res.storageBucket,
                                  res.storagePath,
                                  res.attachmentMimeType,
                                  res.attachmentUrl
                                )
                              }
                              className="mt-2 px-2.5 py-1 text-[11px] font-semibold text-sky-700 bg-white border border-sky-200 rounded-lg inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Visualizar Anexo</span>
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <div>
                    <span className="font-bold text-slate-800 uppercase flex items-center gap-1.5 mb-2">
                      <Paperclip className="w-3.5 h-3.5 text-sky-600" />
                      <span>Documentos Médicos Anexados ({medicalDocuments.length})</span>
                    </span>
                    {medicalDocuments.length === 0 ? (
                      <p className="text-slate-400 italic">
                        Nenhum documento anexado ao prontuário.
                      </p>
                    ) : (
                      medicalDocuments.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between mb-2"
                        >
                          <div>
                            <span className="font-bold text-slate-900 block">{doc.title}</span>
                            <span className="text-[11px] text-slate-500">
                              {doc.fileName} ·{' '}
                              {new Date(doc.documentDate + 'T00:00:00').toLocaleDateString('pt-BR')}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void handleViewSigned(
                                doc.title,
                                doc.storageBucket,
                                doc.storagePath,
                                doc.mimeType
                              )
                            }
                            className="px-2.5 py-1 text-xs font-semibold text-sky-700 bg-white border border-sky-200 rounded-lg inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Visualizar</span>
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 8: FINANCIAL */}
          {activeTab === 'financial' && (
            <div className="space-y-3">
              {financial.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">Nenhum lançamento financeiro para este paciente.</p>
              ) : (
                financial.map(f => {
                  const effStatus = computeFinancialEffectiveStatus(f);
                  return (
                    <div key={f.id} className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-slate-900 block">{f.description}</span>
                        <span className="text-slate-500 text-[11px]">
                          Venc.: {formatDatePtBr(f.dueDate)}
                          {f.paymentDate ? ` • Receb.: ${formatDatePtBr(f.paymentDate)}` : ''}
                          {f.categoryName ? ` • ${f.categoryName}` : ''}
                          {' • '}Forma: {PAYMENT_METHOD_LABELS[f.paymentMethod] || f.paymentMethod}
                          {f.receiptNumber ? ` • ${f.receiptNumber}` : ''}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold text-slate-900 block tabular-nums">
                          {formatCurrencyPtBr(f.amount)}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded uppercase ${
                            effStatus === 'paid'
                              ? 'text-emerald-700 bg-emerald-50'
                              : effStatus === 'overdue'
                                ? 'text-rose-700 bg-rose-50'
                                : effStatus === 'pending'
                                  ? 'text-amber-700 bg-amber-50'
                                  : 'text-slate-500 bg-slate-200/70'
                          }`}
                        >
                          {getFinancialStatusLabel(effStatus, f.type)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

        </div>

      </div>

      {/* Secure Signed Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/75 backdrop-blur-xs p-4">
          <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-slate-900 text-white px-5 py-3 flex items-center justify-between">
              <span className="text-sm font-bold truncate">{previewDoc.title}</span>
              <div className="flex items-center gap-2">
                <a
                  href={previewDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-amber-300 hover:bg-amber-200 rounded-lg inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir / Baixar</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1 text-slate-400 hover:text-white rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 overflow-auto p-4 flex items-center justify-center min-h-[60vh]">
              {previewDoc.mimeType?.startsWith('image/') ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  className="max-w-full max-h-[75vh] object-contain rounded-lg"
                />
              ) : (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.title}
                  className="w-full h-[75vh] bg-white rounded-lg border border-slate-200"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Document Print Modal */}
      <DocumentPrintModal
        isOpen={Boolean(printableDoc)}
        onClose={() => setPrintableDoc(null)}
        document={printableDoc}
      />

      {/* Inactivation / Reactivation Modal inside Details */}
      <PatientStatusModal
        isOpen={Boolean(statusModalMode)}
        mode={statusModalMode || 'inactivate'}
        patient={patient}
        onClose={() => setStatusModalMode(null)}
        onSuccess={(updatedPatient, action) => {
          onStatusChanged?.(updatedPatient, action);
          ClinicalCloudService.fetchPatientStatusHistoryFromCloud(updatedPatient.id).then((res) => {
            setStatusHistory(res.history);
          });
        }}
      />

    </div>
  );
};
