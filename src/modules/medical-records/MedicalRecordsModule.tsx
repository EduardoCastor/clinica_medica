import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { 
  FileText, 
  User, 
  Stethoscope, 
  Plus, 
  Lock, 
  Clock, 
  ShieldCheck, 
  Pill, 
  ClipboardList, 
  AlertCircle,
  AlertTriangle,
  Printer,
  Activity,
  FileCheck,
  Loader2,
  Upload,
  Eye,
  Trash2,
  Paperclip,
  X,
  ExternalLink,
  RefreshCw,
  Scale,
  Edit3,
  Phone,
  MapPin,
  Mail,
  ClipboardCheck,
  UserX
} from 'lucide-react';
import { 
  EvolutionFieldKey,
  MedicalRecordEntry, 
  MedicalRecordFieldAttachment,
  Patient, 
  Prescription, 
  MedicalCertificate, 
  LabOrder, 
  ExamResult, 
  MedicalDocument,
  MedicalDocumentType,
  VitalSigns,
  PatientAnamnesisEntry,
  AnthropometricMeasurement
} from '../../types';
import { StorageService } from '../../services/storage';
import {
  formatPatientNameUppercase,
  sortPatientsAlphabetically,
} from '../../services/patientFormatting';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import { PatientAutocomplete } from '../../components/PatientAutocomplete';
import { PatientSearchOption } from '../../services/patientSearch';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { calculateBmi, calculateAge } from '../../services/brazilianFormatters';
import { searchCid10, Cid10Item } from '../../services/cid10Data';
import { formatMetricDisplay } from '../../services/pepClinicalUtils';
import {
  EVOLUTION_FIELD_LABELS,
  groupAttachmentsByField,
  isMethodFieldCompatible,
  resolveEvolutionSummaryText,
  validateEvolutionDraftBeforeSave,
} from '../../services/pepAttachmentUtils';

// Modals & Sub-tabs
import { AddendumModal } from './AddendumModal';
import { PrescriptionFormModal } from './PrescriptionFormModal';
import { CertificateFormModal } from './CertificateFormModal';
import { LabOrderFormModal } from './LabOrderFormModal';
import { ExamResultModal } from './ExamResultModal';
import { StructuredAnamnesisTab } from './StructuredAnamnesisTab';
import { AnthropometryBioimpedanceTab } from './AnthropometryBioimpedanceTab';
import {
  AttachmentPreviewModal,
  EvolutionFieldAttachments,
  PendingEvolutionAttachment,
  PreviewAttachmentState,
} from './EvolutionFieldAttachments';
import { PatientFormModal } from '../patients/PatientFormModal';
import { DocumentPrintModal, PrintableDocumentType } from '../../components/medical-documents/DocumentPrintModal';
import { resolvePatientClinicalTabsPermissions } from '../../services/clinicalAccess';

interface MedicalRecordsModuleProps {
  initialPatient?: Patient | null;
}

const DOC_TYPE_LABELS: Record<MedicalDocumentType, string> = {
  laudo_externo: 'Laudo Externo',
  exame_pdf: 'Exame (PDF / Imagem)',
  receita_externa: 'Receita Externa / Digital',
  termo_consentimento: 'Termo de Consentimento',
  relatorio_clinico: 'Relatório Clínico / Encaminhamento',
  outros: 'Outro Documento',
};

export const MedicalRecordsModule: React.FC<MedicalRecordsModuleProps> = ({ initialPatient }) => {
  const {
    currentUser,
    canEditMedicalRecords,
    canViewMenu,
    canConsultMenu,
    canCreateInMenu,
    canEditInMenu,
    canDeleteInMenu,
  } = useAuth();
  const canCreateClinicalDoc = canCreateInMenu('medical_records');
  const canEditClinicalDoc = canEditInMenu('medical_records');
  const canDeleteClinicalDoc = canDeleteInMenu('medical_records') || canEditInMenu('medical_records');
  const canCreatePatientRecord = canCreateInMenu('patients');
  const canEditPatientRecord = canEditInMenu('patients');
  const { organization, activeBranchId, branches } = useTenant();

  const [patients, setPatients] = useState<Patient[]>(() => {
    const cached = StorageService.getPatients(activeBranchId);
    if (initialPatient && !cached.some((p) => p.id === initialPatient.id)) {
      return sortPatientsAlphabetically([initialPatient, ...cached]);
    }
    return sortPatientsAlphabetically(cached);
  });
  const [selectedPatientId, setSelectedPatientId] = useState<string>(
    initialPatient?.id || patients[0]?.id || ''
  );
  
  const selectedPatient = patients.find(p => p.id === selectedPatientId) || patients[0] || null;
  const isSelectedPatientInactive = selectedPatient?.isActive === false;
  const canWriteClinicalForSelected = !isSelectedPatientInactive;
  const patientClinicalTabPerms = resolvePatientClinicalTabsPermissions({
    isPatientActive: canWriteClinicalForSelected,
    canViewPatients: canViewMenu('patients'),
    canConsultPatients: canConsultMenu('patients'),
    canCreatePatients: canCreatePatientRecord,
    canEditPatients: canEditPatientRecord,
    canViewMedicalRecords: canViewMenu('medical_records'),
    canConsultMedicalRecords: canConsultMenu('medical_records'),
    canCreateMedicalRecords: canCreateClinicalDoc && canEditMedicalRecords,
    canEditMedicalRecords: canEditClinicalDoc && canEditMedicalRecords,
  });

  // Active Tab within Medical Records
  const [activeTab, setActiveTab] = useState<
    'anamnesis' | 'evolutions' | 'anthropometry' | 'prescriptions' | 'certificates' | 'exams' | 'timeline'
  >('evolutions');

  // Data Collections for selected patient
  const [records, setRecords] = useState<MedicalRecordEntry[]>(
    selectedPatient ? StorageService.getMedicalRecords(selectedPatient.id) : []
  );
  const [anamnesisRecords, setAnamnesisRecords] = useState<PatientAnamnesisEntry[]>(
    selectedPatient ? StorageService.getAnamnesisRecords(selectedPatient.id) : []
  );
  const [anthropometryMeasurements, setAnthropometryMeasurements] = useState<AnthropometricMeasurement[]>(
    selectedPatient ? StorageService.getAnthropometryMeasurements(selectedPatient.id) : []
  );
  const [prescriptions, setPrescriptions] = useState<Prescription[]>(
    selectedPatient ? StorageService.getPrescriptions(selectedPatient.id) : []
  );
  const [certificates, setCertificates] = useState<MedicalCertificate[]>(
    selectedPatient ? StorageService.getCertificates(selectedPatient.id) : []
  );
  const [labOrders, setLabOrders] = useState<LabOrder[]>(
    selectedPatient ? StorageService.getLabOrders(selectedPatient.id) : []
  );
  const [examResults, setExamResults] = useState<ExamResult[]>(
    selectedPatient ? StorageService.getExamResults(selectedPatient.id) : []
  );
  const [medicalDocuments, setMedicalDocuments] = useState<MedicalDocument[]>(
    selectedPatient ? StorageService.getMedicalDocuments(selectedPatient.id) : []
  );

  const [isLoadingPatients, setIsLoadingPatients] = useState(true);
  const [patientsLoadError, setPatientsLoadError] = useState('');
  const [isLoadingBundle, setIsLoadingBundle] = useState(false);
  const [clinicalSyncError, setClinicalSyncError] = useState('');
  const [formError, setFormError] = useState('');
  const [isSavingRecord, setIsSavingRecord] = useState(false);

  // Attached document upload states
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<MedicalDocumentType>('laudo_externo');
  const [docDate, setDocDate] = useState(new Date().toISOString().split('T')[0]);
  const [docDescription, setDocDescription] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [docActionError, setDocActionError] = useState('');
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string; mimeType?: string } | null>(null);
  const [loadingSignedId, setLoadingSignedId] = useState<string | null>(null);
  const docFileInputRef = useRef<HTMLInputElement | null>(null);

  // New Record Form State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [consultationType, setConsultationType] = useState<'soap' | 'free_text'>('soap');
  const [showVitalsInFreeText, setShowVitalsInFreeText] = useState(false);

  // SOAP & Evolução Livre Inputs
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [clinicalHistory, setClinicalHistory] = useState('');
  const [physicalExam, setPhysicalExam] = useState('');
  const [diagnosticHypothesis, setDiagnosticHypothesis] = useState('');
  const [therapeuticPlan, setTherapeuticPlan] = useState('');
  const [prescriptionsText, setPrescriptionsText] = useState('');
  const [examRequestsText, setExamRequestsText] = useState('');
  const [evolutionNotes, setEvolutionNotes] = useState('');

  // Per-field Attachments (Draft Queue + Saved Draft Attachments + Zoom Preview)
  const [pendingFieldAttachments, setPendingFieldAttachments] = useState<PendingEvolutionAttachment[]>([]);
  const [savedDraftAttachments, setSavedDraftAttachments] = useState<MedicalRecordFieldAttachment[]>([]);
  const [removedDraftAttachmentIds, setRemovedDraftAttachmentIds] = useState<string[]>([]);
  const [attachmentPreview, setAttachmentPreview] = useState<PreviewAttachmentState | null>(null);

  // Vital Signs
  const [bloodPressureSystolic, setBloodPressureSystolic] = useState<string>('120');
  const [bloodPressureDiastolic, setBloodPressureDiastolic] = useState<string>('80');
  const [heartRateBpm, setHeartRateBpm] = useState<string>('72');
  const [respiratoryRateRpm, setRespiratoryRateRpm] = useState<string>('16');
  const [temperatureCelsius, setTemperatureCelsius] = useState<string>('36.5');
  const [oxygenSaturationPercent, setOxygenSaturationPercent] = useState<string>('98');
  const [capillaryBloodGlucoseMgDl, setCapillaryBloodGlucoseMgDl] = useState<string>('');
  const [vitalWeightKg, setVitalWeightKg] = useState<string>(selectedPatient?.weightKg?.toString() || '70');
  const [vitalHeightCm, setVitalHeightCm] = useState<string>(selectedPatient?.heightCm?.toString() || '170');

  // CID-10 selector inside SOAP / Free Text
  const [cidInput, setCidInput] = useState('');
  const [selectedCids, setSelectedCids] = useState<Array<{ code: string; description: string }>>([]);
  const [isCidSearchOpen, setIsCidSearchOpen] = useState(false);

  // Modals state
  const [isAddendumOpen, setIsAddendumOpen] = useState(false);
  const [selectedRecordForAddendum, setSelectedRecordForAddendum] = useState<MedicalRecordEntry | null>(null);

  const [isRxModalOpen, setIsRxModalOpen] = useState(false);
  const [isCertModalOpen, setIsCertModalOpen] = useState(false);
  const [isLabOrderModalOpen, setIsLabOrderModalOpen] = useState(false);
  const [isExamResultModalOpen, setIsExamResultModalOpen] = useState(false);
  const [isPatientEditModalOpen, setIsPatientEditModalOpen] = useState(false);

  // Print Document Modal State
  const [printableDoc, setPrintableDoc] = useState<PrintableDocumentType | null>(null);

  const professionals = StorageService.getProfessionals();
  const activeProf =
    professionals.find((p) => p.userProfileId === currentUser.id) ||
    professionals.find((p) => p.fullName === currentUser.fullName) ||
    professionals[0];
  const councilNumber = activeProf?.councilNumber || '';

  const loadPatientBundle = useCallback(
    async (patientObj: Patient | null | undefined) => {
      if (!patientObj) return;
      // Clear current collections before cloud fetch so stale records from another patient never flash
      setRecords([]);
      setAnamnesisRecords([]);
      setAnthropometryMeasurements([]);
      setPrescriptions([]);
      setCertificates([]);
      setLabOrders([]);
      setExamResults([]);
      setMedicalDocuments([]);
      setIsLoadingBundle(true);
      setClinicalSyncError('');
      try {
        const bundle = await ClinicalCloudService.fetchPatientClinicalBundleFromCloud(patientObj);
        setRecords(bundle.records);
        setAnamnesisRecords(bundle.anamnesisRecords);
        setAnthropometryMeasurements(bundle.anthropometryMeasurements);
        setPrescriptions(bundle.prescriptions);
        setCertificates(bundle.certificates);
        setLabOrders(bundle.labOrders);
        setExamResults(bundle.examResults);
        setMedicalDocuments(bundle.documents);
        if (bundle.error) {
          setClinicalSyncError(bundle.error);
        } else if (bundle.warning) {
          setClinicalSyncError(bundle.warning);
        }
      } catch (err) {
        setClinicalSyncError(
          err instanceof Error ? err.message : 'Erro ao sincronizar documentos do paciente.'
        );
      } finally {
        setIsLoadingBundle(false);
      }
    },
    []
  );

  const loadPatientsList = useCallback(async () => {
    setIsLoadingPatients(true);
    setPatientsLoadError('');
    const res = await ClinicalCloudService.fetchPatientsFromCloud(activeBranchId, {
      includeInactive: false,
    });
    let list = res.patients.filter((p) => p.isActive !== false);
    if (initialPatient && !list.some((p) => p.id === initialPatient.id)) {
      list = [initialPatient, ...list];
    }
    list = sortPatientsAlphabetically(list);
    setPatients(list);
    if (res.error) {
      setPatientsLoadError(res.error);
    }
    setSelectedPatientId((prev) => {
      if (initialPatient?.id) return initialPatient.id;
      if (prev && list.some((p) => p.id === prev)) return prev;
      return list[0]?.id || '';
    });
    setIsLoadingPatients(false);
  }, [activeBranchId, initialPatient]);

  // Hydrate patient selector list from Supabase
  useEffect(() => {
    void loadPatientsList();
  }, [loadPatientsList]);

  useEffect(() => {
    if (initialPatient?.id) {
      setSelectedPatientId(initialPatient.id);
    }
  }, [initialPatient]);

  useEffect(() => {
    if (selectedPatient) {
      setVitalWeightKg(selectedPatient.weightKg?.toString() || '');
      setVitalHeightCm(selectedPatient.heightCm?.toString() || '');
      if (selectedPatient.isActive === false) {
        setIsFormOpen(false);
        setEditingRecordId(null);
        setIsRxModalOpen(false);
        setIsCertModalOpen(false);
        setIsLabOrderModalOpen(false);
        setIsExamResultModalOpen(false);
        setIsAddendumOpen(false);
      }
      void loadPatientBundle(selectedPatient);
    } else {
      setRecords([]);
      setAnamnesisRecords([]);
      setAnthropometryMeasurements([]);
      setPrescriptions([]);
      setCertificates([]);
      setLabOrders([]);
      setExamResults([]);
      setMedicalDocuments([]);
    }
  }, [selectedPatient?.id, loadPatientBundle]);

  const handlePatientChange = (id: string) => {
    setSelectedPatientId(id);
    setIsFormOpen(false);
    resetEvolutionFormState();
    setDocActionError('');
  };

  // Calculated BMI in realtime for vitals
  const vitalsBmi = calculateBmi(Number(vitalWeightKg), Number(vitalHeightCm));

  // Add CID to SOAP
  const handleAddCid = (cid: Cid10Item) => {
    if (!selectedCids.some(c => c.code === cid.code)) {
      setSelectedCids([...selectedCids, { code: cid.code, description: cid.description }]);
    }
    setCidInput('');
    setIsCidSearchOpen(false);
  };

  const handleRemoveCid = (code: string) => {
    setSelectedCids(selectedCids.filter(c => c.code !== code));
  };

  const resetEvolutionFormState = useCallback(() => {
    setPendingFieldAttachments((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.objectUrl));
      return [];
    });
    setSavedDraftAttachments([]);
    setRemovedDraftAttachmentIds([]);
    setEditingRecordId(null);
    setFormError('');
    setChiefComplaint('');
    setClinicalHistory('');
    setPhysicalExam('');
    setDiagnosticHypothesis('');
    setSelectedCids([]);
    setTherapeuticPlan('');
    setPrescriptionsText('');
    setExamRequestsText('');
    setEvolutionNotes('');
    setShowVitalsInFreeText(false);
  }, []);

  const handleAddPendingFieldAttachments = useCallback((items: PendingEvolutionAttachment[]) => {
    setPendingFieldAttachments((prev) => [...prev, ...items]);
  }, []);

  const handleRemovePendingFieldAttachment = useCallback((localId: string) => {
    setPendingFieldAttachments((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target) {
        URL.revokeObjectURL(target.objectUrl);
      }
      return prev.filter((item) => item.localId !== localId);
    });
  }, []);

  const handleMarkSavedAttachmentRemoved = useCallback((attachment: MedicalRecordFieldAttachment) => {
    setRemovedDraftAttachmentIds((prev) =>
      prev.includes(attachment.id) ? prev : [...prev, attachment.id]
    );
  }, []);

  // Open Edit Draft
  const handleEditDraft = (rec: MedicalRecordEntry) => {
    if (selectedPatient?.isActive === false) {
      setFormError('Paciente inativo: o prontuário está em modo de consulta histórica (somente leitura).');
      return;
    }
    setPendingFieldAttachments((prev) => {
      prev.forEach((item) => URL.revokeObjectURL(item.objectUrl));
      return [];
    });
    setRemovedDraftAttachmentIds([]);
    setSavedDraftAttachments((rec.fieldAttachments || []).filter((a) => !a.addendumId));
    setFormError('');
    setEditingRecordId(rec.id);
    const recMethod = rec.consultationType === 'free_text' ? 'free_text' : 'soap';
    setConsultationType(recMethod);
    setChiefComplaint(rec.chiefComplaint || '');
    setClinicalHistory(rec.clinicalHistory || '');
    setPhysicalExam(rec.physicalExam || '');
    setDiagnosticHypothesis(rec.diagnosticHypothesis || '');
    setTherapeuticPlan(rec.therapeuticPlan || '');
    setPrescriptionsText(rec.prescriptions || '');
    setExamRequestsText(rec.examRequests || '');
    setEvolutionNotes(rec.evolutionNotes || '');
    setSelectedCids(rec.cid10Codes || []);
    setShowVitalsInFreeText(Boolean(recMethod === 'free_text' && rec.vitalSigns));

    if (rec.vitalSigns) {
      setBloodPressureSystolic(rec.vitalSigns.bloodPressureSystolic?.toString() || '120');
      setBloodPressureDiastolic(rec.vitalSigns.bloodPressureDiastolic?.toString() || '80');
      setHeartRateBpm(rec.vitalSigns.heartRateBpm?.toString() || '72');
      setRespiratoryRateRpm(rec.vitalSigns.respiratoryRateRpm?.toString() || '16');
      setTemperatureCelsius(rec.vitalSigns.temperatureCelsius?.toString() || '36.5');
      setOxygenSaturationPercent(rec.vitalSigns.oxygenSaturationPercent?.toString() || '98');
      setCapillaryBloodGlucoseMgDl(rec.vitalSigns.capillaryBloodGlucoseMgDl?.toString() || '');
      setVitalWeightKg(rec.vitalSigns.weightKg?.toString() || '');
      setVitalHeightCm(rec.vitalSigns.heightCm?.toString() || '');
    }
    setIsFormOpen(true);
  };

  const handleSaveEntry = async (statusToSave: 'draft' | 'signed') => {
    if (!selectedPatient || isSavingRecord) return;
    if (selectedPatient.isActive === false) {
      setFormError('Paciente inativo não permite novos registros clínicos. Reative o cadastro na Gestão de Pacientes.');
      return;
    }
    setFormError('');

    const draftCheck = validateEvolutionDraftBeforeSave({
      consultationType,
      chiefComplaint,
      therapeuticPlan,
      evolutionNotes,
    });
    if (!draftCheck.valid) {
      setFormError(draftCheck.message);
      return;
    }

    const includeVitals = consultationType === 'soap' || showVitalsInFreeText;
    const vitalsData: VitalSigns | undefined = includeVitals
      ? {
          bloodPressureSystolic: bloodPressureSystolic ? Number(bloodPressureSystolic) : undefined,
          bloodPressureDiastolic: bloodPressureDiastolic ? Number(bloodPressureDiastolic) : undefined,
          heartRateBpm: heartRateBpm ? Number(heartRateBpm) : undefined,
          respiratoryRateRpm: respiratoryRateRpm ? Number(respiratoryRateRpm) : undefined,
          temperatureCelsius: temperatureCelsius ? Number(temperatureCelsius) : undefined,
          oxygenSaturationPercent: oxygenSaturationPercent ? Number(oxygenSaturationPercent) : undefined,
          capillaryBloodGlucoseMgDl: capillaryBloodGlucoseMgDl ? Number(capillaryBloodGlucoseMgDl) : undefined,
          weightKg: vitalWeightKg ? Number(vitalWeightKg) : undefined,
          heightCm: vitalHeightCm ? Number(vitalHeightCm) : undefined,
          bmi: vitalsBmi?.bmi,
        }
      : undefined;

    const isSigned = statusToSave === 'signed';
    const resolvedBranchId =
      activeBranchId !== 'all'
        ? activeBranchId
        : selectedPatient.originBranchId || branches[0]?.id || '';

    const entryToSave: MedicalRecordEntry = {
      id: editingRecordId || `rec_${Date.now()}`,
      organizationId: selectedPatient.organizationId || organization.id || '',
      patientId: selectedPatient.id,
      branchId: resolvedBranchId,
      professionalId: activeProf?.id || currentUser.id,
      professionalName: currentUser.fullName,
      professionalCouncilNumber: councilNumber,
      recordDate: new Date().toISOString(),
      status: statusToSave,
      consultationType,
      chiefComplaint: consultationType === 'soap' ? chiefComplaint.trim() : '',
      clinicalHistory: consultationType === 'soap' ? clinicalHistory.trim() : '',
      vitalSigns: vitalsData,
      physicalExam: consultationType === 'soap' ? physicalExam.trim() : '',
      diagnosticHypothesis: consultationType === 'soap' ? diagnosticHypothesis.trim() : '',
      cid10Codes: selectedCids,
      therapeuticPlan: consultationType === 'soap' ? therapeuticPlan.trim() : '',
      prescriptions: prescriptionsText.trim(),
      examRequests: examRequestsText.trim(),
      evolutionNotes: evolutionNotes.trim(),
      isSigned,
      signedAt: isSigned ? new Date().toISOString() : undefined,
      signatureHash: isSigned ? `sha256_rec_${Math.random().toString(36).substring(2, 12)}` : undefined,
      fieldAttachments: savedDraftAttachments,
      createdAt: new Date().toISOString(),
    };

    const compatiblePendingUploads = pendingFieldAttachments
      .filter((item) => isMethodFieldCompatible(consultationType, item.fieldKey))
      .map((item) => ({
        file: item.file,
        fieldKey: item.fieldKey,
        description: item.description,
      }));

    const attachmentsToDelete = savedDraftAttachments.filter(
      (att) =>
        removedDraftAttachmentIds.includes(att.id) ||
        !isMethodFieldCompatible(consultationType, att.fieldKey)
    );

    setIsSavingRecord(true);
    try {
      const res = await ClinicalCloudService.saveEvolutionWithAttachmentsToCloud({
        record: entryToSave,
        patient: selectedPatient,
        pendingUploads: compatiblePendingUploads,
        attachmentsToDelete,
        uploadedByName: currentUser.fullName,
      });

      if (!res.success) {
        if (res.partialDraftSaved && res.record) {
          setEditingRecordId(res.record.id);
          await loadPatientBundle(selectedPatient);
        }
        setFormError(res.message || 'Erro ao gravar evolução clínica no banco de dados.');
        return;
      }

      await loadPatientBundle(selectedPatient);
      setIsFormOpen(false);
      resetEvolutionFormState();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Erro inesperado ao salvar evolução clínica.'
      );
    } finally {
      setIsSavingRecord(false);
    }
  };

  const handleUploadMedicalDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient || isUploadingDoc) return;
    if (selectedPatient.isActive === false) {
      setDocActionError('Paciente inativo não permite anexar novos documentos. Reative o cadastro para alterar o prontuário.');
      return;
    }
    setDocActionError('');

    if (!docTitle.trim() || !docFile) {
      setDocActionError('Informe o título do documento e selecione um arquivo PDF ou imagem.');
      return;
    }

    const resolvedBranchId =
      activeBranchId !== 'all'
        ? activeBranchId
        : selectedPatient.originBranchId || branches[0]?.id || '';

    setIsUploadingDoc(true);
    try {
      const res = await ClinicalCloudService.uploadMedicalDocumentToCloud({
        patient: selectedPatient,
        file: docFile,
        title: docTitle.trim(),
        documentType: docType,
        documentDate: docDate,
        description: docDescription.trim() || undefined,
        branchId: resolvedBranchId,
        medicalRecordId: records[0]?.id,
        professionalId: activeProf?.id || currentUser.id,
        professionalName: currentUser.fullName,
      });

      if (!res.success) {
        setDocActionError(res.message || 'Erro ao enviar documento para o Storage privado.');
        return;
      }

      setDocTitle('');
      setDocDescription('');
      setDocFile(null);
      if (docFileInputRef.current) docFileInputRef.current.value = '';
      await loadPatientBundle(selectedPatient);
    } catch (err) {
      setDocActionError(err instanceof Error ? err.message : 'Erro ao anexar documento.');
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleOpenSignedAttachment = async (
    id: string,
    title: string,
    bucket: string | undefined,
    storagePath: string | undefined,
    mimeType?: string,
    fallbackUrl?: string
  ) => {
    setDocActionError('');
    if (storagePath && !storagePath.startsWith('local/')) {
      setLoadingSignedId(id);
      const res = await ClinicalCloudService.getSignedDocumentUrl(
        bucket || 'medical-documents',
        storagePath,
        300
      );
      setLoadingSignedId(null);
      if (res.error || !res.url) {
        setDocActionError(res.error || 'Não foi possível gerar link temporário seguro.');
        return;
      }
      setPreviewDoc({ title, url: res.url, mimeType });
      return;
    }

    if (fallbackUrl) {
      setPreviewDoc({ title, url: fallbackUrl, mimeType });
      return;
    }

    setDocActionError(
      'Arquivo registrado em cache local sem sincronização na nuvem. Conecte o banco para armazenar no Storage privado.'
    );
  };

  const handleDeleteDocument = async (doc: MedicalDocument) => {
    if (selectedPatient?.isActive === false) {
      setDocActionError('Paciente inativo: documentos históricos estão protegidos em modo somente leitura.');
      return;
    }
    setDocActionError('');
    const res = await ClinicalCloudService.deleteMedicalDocumentFromCloud(doc);
    if (!res.success) {
      setDocActionError(res.error || 'Erro ao excluir documento médico.');
      return;
    }
    if (selectedPatient) {
      await loadPatientBundle(selectedPatient);
    }
  };

  const patientAge = selectedPatient ? calculateAge(selectedPatient.birthDate) : null;
  const patientBmi = selectedPatient && selectedPatient.weightKg && selectedPatient.heightCm 
    ? calculateBmi(selectedPatient.weightKg, selectedPatient.heightCm) 
    : null;
  const resolvedBranchIdForPatient =
    activeBranchId !== 'all'
      ? activeBranchId
      : selectedPatient?.originBranchId || branches[0]?.id || '';
  const resolvedOrgIdForPatient = selectedPatient?.organizationId || organization.id || '';

  const formattedPatientAddress = selectedPatient
    ? [
        [selectedPatient.address, selectedPatient.addressNumber].filter(Boolean).join(', '),
        selectedPatient.complement,
        selectedPatient.neighborhood,
        [selectedPatient.city, selectedPatient.state].filter(Boolean).join('/'),
        selectedPatient.postalCode ? `CEP ${selectedPatient.postalCode}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const formattedEmergencyRecado = selectedPatient
    ? selectedPatient.emergencyContactPhone || selectedPatient.emergencyContactName
      ? [
          selectedPatient.emergencyContactName || 'Contato de Recado',
          selectedPatient.emergencyContactKinship ? `(${selectedPatient.emergencyContactKinship})` : '',
          selectedPatient.emergencyContactPhone || '',
        ]
          .filter(Boolean)
          .join(' ')
      : selectedPatient.administrativeNotes || 'Não informado'
    : 'Não informado';

  const patientBiologicalSexLabel = selectedPatient
    ? selectedPatient.biologicalSex === 'M'
      ? 'Masculino'
      : selectedPatient.biologicalSex === 'F'
        ? 'Feminino'
        : selectedPatient.biologicalSex === 'outro'
          ? 'Outro'
          : selectedPatient.gender || 'N/I'
    : 'N/I';

  return (
    <div className="space-y-4">
      
      {/* Header (Densidade otimizada para 1440x900) */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl xl:text-2xl font-extrabold tracking-tight text-slate-900">
              Prontuário Eletrônico do Paciente (PEP)
            </h1>
            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Conforme CFM 1.638/2002 & LGPD</span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Identificação clínica, anamnese estruturada, evoluções SOAP imutáveis, antropometria, receituários ANVISA e atestados.
          </p>
        </div>

        {canCreateClinicalDoc && canWriteClinicalForSelected ? (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                if (isFormOpen) {
                  resetEvolutionFormState();
                  setIsFormOpen(false);
                } else {
                  resetEvolutionFormState();
                  setActiveTab('evolutions');
                  setIsFormOpen(true);
                }
              }}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>{isFormOpen ? 'Fechar Evolução' : 'Nova Evolução'}</span>
            </button>
            
            <button
              onClick={() => setIsRxModalOpen(true)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition flex items-center gap-1.5 shadow-xs"
            >
              <Pill className="w-4 h-4 text-sky-600" />
              <span>Nova Receita</span>
            </button>

            <button
              onClick={() => setIsCertModalOpen(true)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition flex items-center gap-1.5 shadow-xs"
            >
              <FileText className="w-4 h-4 text-emerald-600" />
              <span>Novo Atestado</span>
            </button>

            <button
              onClick={() => setIsLabOrderModalOpen(true)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition flex items-center gap-1.5 shadow-xs"
            >
              <ClipboardList className="w-4 h-4 text-amber-600" />
              <span>Pedir Exames</span>
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-xl">
            {isSelectedPatientInactive ? (
              <>
                <UserX className="w-3.5 h-3.5 text-slate-600" />
                <span>Paciente INATIVO · Consulta Histórica (Somente Leitura)</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-slate-500" />
                <span>Modo Consulta Clínica (Somente Leitura)</span>
              </>
            )}
          </span>
        )}
      </div>

      {/* Patient Selector & Complete Page 1 Clinical Identification Header */}
      <div className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-2.5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center font-bold text-sm shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Paciente em Atendimento no PEP:
              </label>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <PatientAutocomplete
                  options={patients.map((p) => ({
                    id: p.id,
                    fullName: p.fullName,
                    socialName: p.socialName,
                    documentCpf: p.documentCpf,
                    phone: p.phone,
                    whatsapp: p.whatsapp,
                    isActive: p.isActive,
                    organizationId: p.organizationId || organization.id,
                  }))}
                  value={selectedPatientId}
                  disabled={isLoadingPatients || patients.length === 0}
                  loading={isLoadingPatients}
                  organizationId={organization.id}
                  preserveSelectionOnEmptyClear
                  size="sm"
                  subtitleMode="full"
                  placeholder="Digite o nome ou CPF do paciente..."
                  emptyListMessage="Nenhum paciente cadastrado"
                  ariaLabel="Selecionar paciente em atendimento no PEP"
                  onChange={(nextId, opt) => {
                    if (nextId && nextId !== selectedPatientId) {
                      handlePatientChange(nextId);
                      if (opt && !patients.some((p) => p.id === nextId)) {
                        void ClinicalCloudService.fetchPatientByIdFromCloud(nextId).then((res) => {
                          if (res.patient) {
                            setPatients((prev) =>
                              prev.some((p) => p.id === res.patient!.id) ? prev : [...prev, res.patient!]
                            );
                          }
                        });
                      }
                    }
                  }}
                  onRemoteSearch={async (query): Promise<PatientSearchOption[]> => {
                    const res = await ClinicalCloudService.searchPatientsFromCloud({
                      query,
                      branchId: activeBranchId,
                      organizationId: organization.id,
                      includeInactive: true,
                      limit: 30,
                    });
                    return res.patients.map((p) => ({
                      id: p.id,
                      fullName: p.fullName,
                      socialName: p.socialName,
                      documentCpf: p.documentCpf,
                      phone: p.phone,
                      whatsapp: p.whatsapp,
                      isActive: p.isActive,
                      organizationId: p.organizationId || organization.id,
                    }));
                  }}
                  className="w-[260px] sm:w-[320px] max-w-full"
                  inputClassName="font-bold border-slate-200 bg-slate-50 rounded-xl"
                />
                {selectedPatient && canEditPatientRecord && (
                  <button
                    type="button"
                    onClick={() => setIsPatientEditModalOpen(true)}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition inline-flex items-center gap-1"
                    title="Editar ficha cadastral completa do paciente sem duplicar registro"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Editar Cadastro</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {selectedPatient && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 shrink-0">
              <div>
                <span className="block text-[10px] text-slate-400 uppercase">Nascimento / Idade / Sexo</span>
                <span className="font-semibold text-slate-900">
                  {selectedPatient.birthDate
                    ? new Date(`${selectedPatient.birthDate}T00:00:00`).toLocaleDateString('pt-BR')
                    : 'N/I'}{' '}
                  ({patientAge !== null ? `${patientAge}a` : 'N/A'}) &bull; {patientBiologicalSexLabel}
                </span>
              </div>

              <div className="h-6 w-px bg-slate-200 hidden sm:block" />

              <div>
                <span className="block text-[10px] text-slate-400 uppercase">Tipo Sanguíneo</span>
                <span className="font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                  {selectedPatient.bloodType || 'N/I'}
                </span>
              </div>

              <div className="h-6 w-px bg-slate-200 hidden sm:block" />

              <div>
                <span className="block text-[10px] text-slate-400 uppercase">Peso / Altura / IMC</span>
                <span className="font-semibold text-slate-900">
                  {selectedPatient.weightKg ? `${selectedPatient.weightKg} kg` : '—'} &bull;{' '}
                  {selectedPatient.heightCm ? `${selectedPatient.heightCm} cm` : '—'}
                  {patientBmi && (
                    <span className="ml-1 text-[11px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded">
                      IMC {patientBmi.bmi}
                    </span>
                  )}
                </span>
              </div>

              <div className="h-6 w-px bg-slate-200 hidden sm:block" />

              <div>
                <span className="block text-[10px] text-slate-400 uppercase">Convênio</span>
                <span className="font-medium text-slate-800">
                  {selectedPatient.healthPlanType === 'convenio' 
                    ? `${selectedPatient.healthPlanOperator || 'Convênio'} (${selectedPatient.healthPlanNumber || ''})` 
                    : 'Particular'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Page 1 Complete Identification Strip */}
        {selectedPatient && (
          <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-1.5 text-[11px] text-slate-700">
            <div className="min-w-0 truncate">
              <span className="font-semibold text-slate-500">CPF / RG: </span>
              <span className="font-mono text-slate-900">{selectedPatient.documentCpf || '—'}</span>
              {selectedPatient.documentRg && (
                <span className="text-slate-700">
                  {' '}
                  · RG {selectedPatient.documentRg}
                  {selectedPatient.documentRgIssuer ? ` (${selectedPatient.documentRgIssuer})` : ''}
                </span>
              )}
            </div>
            <div className="min-w-0 truncate flex items-center gap-1">
              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="font-semibold text-slate-500">Tel/WhatsApp: </span>
              <span className="font-mono text-slate-900 truncate">
                {selectedPatient.whatsapp || selectedPatient.phone || '—'}
                {selectedPatient.phone &&
                selectedPatient.whatsapp &&
                selectedPatient.phone !== selectedPatient.whatsapp
                  ? ` · ${selectedPatient.phone}`
                  : ''}
              </span>
            </div>
            <div className="min-w-0 truncate flex items-center gap-1">
              <Mail className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="font-semibold text-slate-500">E-mail: </span>
              <span className="text-slate-900 truncate">{selectedPatient.email || '—'}</span>
            </div>
            <div className="min-w-0 truncate">
              <span className="font-semibold text-slate-500">Recado: </span>
              <span className="text-slate-900">{formattedEmergencyRecado}</span>
            </div>
            <div className="sm:col-span-2 lg:col-span-4 min-w-0 truncate flex items-center gap-1 text-slate-600">
              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="font-semibold text-slate-500">Endereço: </span>
              <span className="text-slate-800 truncate">{formattedPatientAddress || 'Não informado'}</span>
            </div>
          </div>
        )}
      </div>

      {isSelectedPatientInactive && selectedPatient && (
        <div className="p-3.5 bg-slate-100 border-2 border-slate-300 rounded-2xl flex items-start gap-3 text-xs text-slate-800">
          <div className="w-8 h-8 rounded-xl bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center shrink-0">
            <UserX className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-700 text-white text-[10px] font-extrabold uppercase tracking-wider">
                INATIVO
              </span>
              <strong className="font-bold text-slate-900">
                Prontuário em Modo Consulta Histórica (Somente Leitura)
              </strong>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Este paciente encontra-se inativo. Todo o histórico clínico (evoluções, anamnese, receitas, atestados, exames e anexos) permanece preservado e disponível para consulta e impressão. Para registrar novos atendimentos ou documentos, reative o paciente na Gestão de Pacientes.
            </p>
            {(selectedPatient.deactivatedAt || selectedPatient.deactivationReason) && (
              <p className="text-[11px] text-slate-500">
                {selectedPatient.deactivatedAt
                  ? `Inativado em ${new Date(selectedPatient.deactivatedAt).toLocaleString('pt-BR')}`
                  : 'Cadastro inativado'}
                {selectedPatient.deactivatedByName ? ` por ${selectedPatient.deactivatedByName}` : ''}
                {selectedPatient.deactivationReason
                  ? ` · Motivo: ${selectedPatient.deactivationReason}`
                  : ''}
              </p>
            )}
          </div>
        </div>
      )}

      {/* BANNER DE ALERTA DE ALERGIAS EM DESTAQUE VERMELHO NO TOPO (Segurança do Paciente ANVISA/CFM) */}
      {selectedPatient?.allergies && selectedPatient.allergies.length > 0 && (
        <div className="p-3 bg-rose-600 text-white rounded-xl shadow-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-white shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-black uppercase tracking-wider">
                ALERTA DE SEGURANÇA &bull; ALERGIAS:
              </h4>
              <span className="px-2 py-0.5 bg-white text-rose-700 font-bold rounded-full text-[10px]">
                {selectedPatient.allergies.length} ALERTA(S)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {selectedPatient.allergies.map((allergy, i) => (
                  <span key={i} className="px-2 py-0.5 bg-white/20 text-white font-bold rounded-md text-xs border border-white/30">
                    &bull; {allergy}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navegação entre Abas do Prontuário (wrap limpo em 1440px sem overflow horizontal) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2 text-xs font-semibold">
        <button
          onClick={() => setActiveTab('anamnesis')}
          className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'anamnesis' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          <span>Anamnese ({anamnesisRecords.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('evolutions')}
          className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'evolutions' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Stethoscope className="w-3.5 h-3.5" />
          <span>Evoluções & SOAP ({records.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('anthropometry')}
          className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'anthropometry' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Scale className="w-3.5 h-3.5" />
          <span>Antropometria & Bioimpedância ({anthropometryMeasurements.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('prescriptions')}
          className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'prescriptions' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Pill className="w-3.5 h-3.5" />
          <span>Receituários ({prescriptions.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('certificates')}
          className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'certificates' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Atestados ({certificates.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('exams')}
          className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'exams' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" />
          <span>Exames & Documentos ({labOrders.length + examResults.length + medicalDocuments.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('timeline')}
          className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'timeline' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Linha do Tempo</span>
        </button>
      </div>

      {patientsLoadError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Erro ao carregar lista de pacientes: {patientsLoadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPatientsList()}
            className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-rose-200 rounded-lg hover:bg-rose-100 inline-flex items-center gap-1 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Tentar novamente</span>
          </button>
        </div>
      )}

      {!isLoadingPatients && !patientsLoadError && patients.length === 0 && (
        <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
          Nenhum paciente encontrado no Supabase para esta unidade. Cadastre um paciente no módulo <strong>Pacientes</strong> para iniciar o prontuário eletrônico.
        </div>
      )}

      {clinicalSyncError && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Erro ao carregar prontuário do banco de dados: {clinicalSyncError}</span>
          </div>
          {selectedPatient && (
            <button
              type="button"
              onClick={() => void loadPatientBundle(selectedPatient)}
              className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-amber-300 rounded-lg hover:bg-amber-100 inline-flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Tentar novamente</span>
            </button>
          )}
        </div>
      )}

      {isLoadingBundle && (
        <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-800 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
          <span>Sincronizando histórico e documentos clínicos do paciente...</span>
        </div>
      )}

      {/* New Evolution Form (Collapsible SOAP & Free Text) */}
      {isFormOpen && (
        <div className="p-6 bg-white rounded-2xl border border-sky-300 shadow-md space-y-5">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
          
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Stethoscope className="w-5 h-5 text-sky-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editingRecordId ? 'Editando Rascunho de Atendimento' : 'Nova Evolução Clínica'} &bull; {selectedPatient?.fullName}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {consultationType === 'soap'
                    ? 'Estrutura clínica em Subjetivo, Objetivo, Avaliação e Plano com anexos por bloco.'
                    : 'Texto clínico contínuo com liberdade redacional e anexos diretamente na evolução.'}
                </p>
              </div>
            </div>
            
            <div className="flex items-center gap-2" role="group" aria-label="Método da evolução clínica">
              <span className="text-xs font-semibold text-slate-500 mr-1">Método:</span>
              <button
                type="button"
                aria-pressed={consultationType === 'soap'}
                onClick={() => {
                  setFormError('');
                  setConsultationType('soap');
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition ${
                  consultationType === 'soap'
                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                SOAP Estruturado
              </button>
              <button
                type="button"
                aria-pressed={consultationType === 'free_text'}
                onClick={() => {
                  setFormError('');
                  setConsultationType('free_text');
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition ${
                  consultationType === 'free_text'
                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Evolução Livre
              </button>
            </div>
          </div>

          {(() => {
            const visibleSavedDraft = savedDraftAttachments.filter(
              (a) => !removedDraftAttachmentIds.includes(a.id)
            );
            const savedByField = (fk: EvolutionFieldKey) =>
              visibleSavedDraft.filter((a) => a.fieldKey === fk);
            const pendingByField = (fk: EvolutionFieldKey) =>
              pendingFieldAttachments.filter((a) => a.fieldKey === fk);

            const vitalsBlock = (
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Activity className="w-4 h-4 text-sky-600" />
                    <span>Registro de Sinais Vitais da Consulta</span>
                  </div>
                  {vitalsBmi && (
                    <span className="text-xs font-bold text-sky-800 bg-sky-100 px-2.5 py-0.5 rounded-md border border-sky-200 tabular-nums">
                      IMC Calculado: {vitalsBmi.bmi} kg/m² ({vitalsBmi.classification})
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">PA Sistólica</label>
                    <input
                      type="number"
                      placeholder="120"
                      value={bloodPressureSystolic}
                      onChange={(e) => setBloodPressureSystolic(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center font-bold tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">PA Diastólica</label>
                    <input
                      type="number"
                      placeholder="80"
                      value={bloodPressureDiastolic}
                      onChange={(e) => setBloodPressureDiastolic(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center font-bold tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">FC (bpm)</label>
                    <input
                      type="number"
                      placeholder="72"
                      value={heartRateBpm}
                      onChange={(e) => setHeartRateBpm(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Temp (°C)</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="36.5"
                      value={temperatureCelsius}
                      onChange={(e) => setTemperatureCelsius(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">SpO2 (%)</label>
                    <input
                      type="number"
                      placeholder="98"
                      value={oxygenSaturationPercent}
                      onChange={(e) => setOxygenSaturationPercent(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Glicemia (mg/dL)</label>
                    <input
                      type="number"
                      placeholder="95"
                      value={capillaryBloodGlucoseMgDl}
                      onChange={(e) => setCapillaryBloodGlucoseMgDl(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Peso (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="70"
                      value={vitalWeightKg}
                      onChange={(e) => setVitalWeightKg(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center font-bold tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Altura (cm)</label>
                    <input
                      type="number"
                      placeholder="170"
                      value={vitalHeightCm}
                      onChange={(e) => setVitalHeightCm(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-center font-bold tabular-nums"
                    />
                  </div>
                </div>
              </div>
            );

            const cidSelectorBlock = (
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-slate-700 block">
                  Vincular Códigos CID-10 a esta Consulta:
                </span>

                <div className="flex flex-wrap gap-2">
                  {selectedCids.map((cid) => (
                    <span
                      key={cid.code}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 text-indigo-900 border border-indigo-200 rounded-lg text-xs font-medium"
                    >
                      <strong className="font-mono">{cid.code}</strong> &bull; {cid.description}
                      <button
                        type="button"
                        onClick={() => handleRemoveCid(cid.code)}
                        className="text-indigo-400 hover:text-indigo-700 font-bold ml-1"
                      >
                        &times;
                      </button>
                    </span>
                  ))}
                </div>

                <div className="relative">
                  <input
                    type="text"
                    placeholder="Pesquisar CID-10 para adicionar (ex: E88.2, E11, I10)..."
                    value={cidInput}
                    onChange={(e) => {
                      setCidInput(e.target.value);
                      setIsCidSearchOpen(true);
                    }}
                    onFocus={() => setIsCidSearchOpen(true)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />

                  {isCidSearchOpen && (
                    <div className="absolute left-0 right-0 top-9 bg-white rounded-xl shadow-xl border border-slate-200 z-30 max-h-40 overflow-y-auto p-1">
                      {searchCid10(cidInput, 6).map((item) => (
                        <button
                          key={item.code}
                          type="button"
                          onClick={() => handleAddCid(item)}
                          className="w-full text-left p-2 hover:bg-indigo-50 rounded-lg text-xs flex items-center justify-between"
                        >
                          <div>
                            <strong className="font-mono text-indigo-900 mr-2">{item.code}</strong>
                            <span className="text-slate-700">{item.description}</span>
                          </div>
                          <span className="text-[10px] text-slate-400">{item.category}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );

            if (consultationType === 'free_text') {
              return (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-sky-50/70 border border-sky-200 rounded-xl text-xs">
                    <span className="text-sky-950 font-medium">
                      Modo <strong>Evolução Livre</strong> ativo: descreva o atendimento em texto contínuo e anexe imagens ou PDFs diretamente à evolução.
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowVitalsInFreeText((v) => !v)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-sky-800 bg-white hover:bg-sky-100 border border-sky-200 rounded-lg transition shrink-0"
                    >
                      {showVitalsInFreeText ? 'Ocultar Sinais Vitais' : '+ Sinais Vitais (Opcional)'}
                    </button>
                  </div>

                  {showVitalsInFreeText && vitalsBlock}

                  <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
                    <label className="block text-xs font-bold text-slate-900">
                      Evolução Clínica Livre *
                    </label>
                    <textarea
                      required
                      rows={10}
                      value={evolutionNotes}
                      onChange={(e) => setEvolutionNotes(e.target.value)}
                      placeholder="Descreva livremente a anamnese, achados clínicos, raciocínio diagnóstico, condutas terapêuticas, orientações ao paciente e plano de seguimento..."
                      className="w-full px-3.5 py-2.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 leading-relaxed"
                    />
                    <EvolutionFieldAttachments
                      fieldKey="free_evolution"
                      fieldLabel={EVOLUTION_FIELD_LABELS.free_evolution}
                      savedAttachments={savedByField('free_evolution')}
                      pendingAttachments={pendingByField('free_evolution')}
                      onAddPendingFiles={handleAddPendingFieldAttachments}
                      onRemovePendingFile={handleRemovePendingFieldAttachment}
                      onRemoveSavedAttachment={handleMarkSavedAttachmentRemoved}
                      onPreviewAttachment={setAttachmentPreview}
                    />
                  </div>

                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                    {cidSelectorBlock}
                  </div>
                </div>
              );
            }

            return (
              <div className="space-y-4">
                {/* S - SUBJETIVO */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-sky-950 mb-1">
                        S - Subjetivo: Queixa Principal &amp; HDA *
                      </label>
                      <textarea
                        required
                        rows={3}
                        value={chiefComplaint}
                        onChange={(e) => setChiefComplaint(e.target.value)}
                        placeholder="Motivo da consulta, sintomas referidos pelo paciente, início e evolução da queixa..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-sky-950 mb-1">
                        S - Histórico Clínico &amp; Hábitos de Vida
                      </label>
                      <textarea
                        rows={3}
                        value={clinicalHistory}
                        onChange={(e) => setClinicalHistory(e.target.value)}
                        placeholder="Histórico familiar, antecedentes patológicos, sono, digestão, rotina nutricional..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                  <EvolutionFieldAttachments
                    fieldKey="subjective"
                    fieldLabel={EVOLUTION_FIELD_LABELS.subjective}
                    savedAttachments={savedByField('subjective')}
                    pendingAttachments={pendingByField('subjective')}
                    onAddPendingFiles={handleAddPendingFieldAttachments}
                    onRemovePendingFile={handleRemovePendingFieldAttachment}
                    onRemoveSavedAttachment={handleMarkSavedAttachmentRemoved}
                    onPreviewAttachment={setAttachmentPreview}
                  />
                </div>

                {/* O - OBJETIVO (Sinais Vitais + Exame Físico) */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
                  {vitalsBlock}
                  <div>
                    <label className="block text-xs font-bold text-teal-950 mb-1">
                      O - Objetivo: Exame Físico &amp; Avaliação Funcional
                    </label>
                    <textarea
                      rows={2}
                      value={physicalExam}
                      onChange={(e) => setPhysicalExam(e.target.value)}
                      placeholder="Inspeção, palpação, edema com sinal de cacifo, sinal do manguito, perimetria, amplitude de movimento..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <EvolutionFieldAttachments
                    fieldKey="objective"
                    fieldLabel={EVOLUTION_FIELD_LABELS.objective}
                    savedAttachments={savedByField('objective')}
                    pendingAttachments={pendingByField('objective')}
                    onAddPendingFiles={handleAddPendingFieldAttachments}
                    onRemovePendingFile={handleRemovePendingFieldAttachment}
                    onRemoveSavedAttachment={handleMarkSavedAttachmentRemoved}
                    onPreviewAttachment={setAttachmentPreview}
                  />
                </div>

                {/* A - AVALIAÇÃO & CID-10 */}
                <div className="space-y-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
                  <label className="block text-xs font-bold text-indigo-950">
                    A - Avaliação: Hipótese Diagnóstica &amp; Codificação CID-10
                  </label>

                  <textarea
                    rows={2}
                    value={diagnosticHypothesis}
                    onChange={(e) => setDiagnosticHypothesis(e.target.value)}
                    placeholder="Raciocínio clínico, diagnósticos diferenciais, estado metabólico e funcional..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />

                  {cidSelectorBlock}

                  <EvolutionFieldAttachments
                    fieldKey="assessment"
                    fieldLabel={EVOLUTION_FIELD_LABELS.assessment}
                    savedAttachments={savedByField('assessment')}
                    pendingAttachments={pendingByField('assessment')}
                    onAddPendingFiles={handleAddPendingFieldAttachments}
                    onRemovePendingFile={handleRemovePendingFieldAttachment}
                    onRemoveSavedAttachment={handleMarkSavedAttachmentRemoved}
                    onPreviewAttachment={setAttachmentPreview}
                  />
                </div>

                {/* P - PLANO & CONDUTAS */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-amber-950 mb-1">
                      P - Plano: Condutas Terapêuticas, Prescrições e Orientações *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={therapeuticPlan}
                      onChange={(e) => setTherapeuticPlan(e.target.value)}
                      placeholder="1. Prescrição medicamentosa e suplementação. 2. Orientações nutricionais. 3. Encaminhamentos interdisciplinares. 4. Previsão de retorno."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <EvolutionFieldAttachments
                    fieldKey="plan"
                    fieldLabel={EVOLUTION_FIELD_LABELS.plan}
                    savedAttachments={savedByField('plan')}
                    pendingAttachments={pendingByField('plan')}
                    onAddPendingFiles={handleAddPendingFieldAttachments}
                    onRemovePendingFile={handleRemovePendingFieldAttachment}
                    onRemoveSavedAttachment={handleMarkSavedAttachmentRemoved}
                    onPreviewAttachment={setAttachmentPreview}
                  />
                </div>
              </div>
            );
          })()}

          {/* Digital Signature & CFM Gold Rule Compliance Notice */}
          <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-emerald-950">
              <span className="font-bold flex items-center gap-1.5 text-sm">
                <Lock className="w-4 h-4 text-emerald-700" />
                <span>Assinatura Digital &amp; Imutabilidade (CFM nº 1.821/2007)</span>
              </span>
              <p className="text-[11px] text-emerald-800 mt-0.5">
                Ao clicar em <strong>&quot;Finalizar e Assinar&quot;</strong>, a evolução e seus anexos serão selados irreversivelmente com seu CRM ({currentUser.fullName}). Para retificações ou novos anexos posteriores, será obrigatório o uso de Adendo / Errata.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isSavingRecord}
                onClick={() => {
                  resetEvolutionFormState();
                  setIsFormOpen(false);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition disabled:opacity-50"
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={isSavingRecord}
                onClick={() => void handleSaveEntry('draft')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl shadow-xs transition disabled:opacity-50"
              >
                Salvar Rascunho
              </button>

              <button
                type="button"
                disabled={isSavingRecord}
                onClick={() => void handleSaveEntry('signed')}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition flex items-center gap-1.5 disabled:opacity-60"
              >
                {isSavingRecord ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>{isSavingRecord ? 'Gravando...' : 'Finalizar e Assinar'}</span>
              </button>
            </div>
          </div>

        </div>
      )}

      {/* =========================================================================
          TAB ANAMNESE ESTRUTURADA (PÁGINAS 1 & 2)
          ========================================================================= */}
      {activeTab === 'anamnesis' && selectedPatient && (
        <StructuredAnamnesisTab
          patient={selectedPatient}
          organizationId={resolvedOrgIdForPatient}
          branchId={resolvedBranchIdForPatient}
          professionalId={activeProf?.id || currentUser.id}
          professionalName={currentUser.fullName}
          professionalCouncil={councilNumber}
          anamnesisRecords={anamnesisRecords}
          canCreate={patientClinicalTabPerms.canCreate}
          canEdit={patientClinicalTabPerms.canEdit}
          canSign={patientClinicalTabPerms.canSignOnCreate}
          canSignExisting={patientClinicalTabPerms.canSignOnEdit}
          onRefreshBundle={() => loadPatientBundle(selectedPatient)}
          onEditPatientRegistration={
            canEditPatientRecord ? () => setIsPatientEditModalOpen(true) : undefined
          }
          onPrintAnamnesis={(entry) =>
            setPrintableDoc({
              type: 'anamnesis',
              data: entry,
              patient: selectedPatient,
            })
          }
        />
      )}

      {/* =========================================================================
          TAB ANTROPOMETRIA E BIOIMPEDÂNCIA (PÁGINAS 3 & 9)
          ========================================================================= */}
      {activeTab === 'anthropometry' && selectedPatient && (
        <AnthropometryBioimpedanceTab
          patient={selectedPatient}
          organizationId={resolvedOrgIdForPatient}
          branchId={resolvedBranchIdForPatient}
          professionalId={activeProf?.id || currentUser.id}
          professionalName={currentUser.fullName}
          measurements={anthropometryMeasurements}
          canCreate={patientClinicalTabPerms.canCreate}
          canEdit={patientClinicalTabPerms.canEdit}
          onRefreshBundle={() => loadPatientBundle(selectedPatient)}
          onPrintHistory={(orderedMeasurements) =>
            setPrintableDoc({
              type: 'anthropometry_history',
              data: {
                branchId: resolvedBranchIdForPatient,
                patient: selectedPatient,
                measurements: orderedMeasurements,
              },
            })
          }
        />
      )}

      {/* =========================================================================
          TAB 1: EVOLUÇÕES CLÍNICAS (SOAP & CFM IMMUTABILITY)
          ========================================================================= */}
      {activeTab === 'evolutions' && selectedPatient && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Histórico de Evoluções Clínicas do Paciente ({records.length})
            </h3>
            {records.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setPrintableDoc({
                    type: 'medical_records_history',
                    data: {
                      branchId: resolvedBranchIdForPatient,
                      patient: selectedPatient,
                      records,
                    },
                  })
                }
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Histórico Completo</span>
              </button>
            )}
          </div>

          {records.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-400">
              Nenhuma evolução médica registrada para este paciente até o momento.
            </div>
          ) : (
            records.map((rec) => {
              const isFreeText = rec.consultationType === 'free_text';
              const isSignedRec = rec.status === 'signed';
              const groupedAtts = groupAttachmentsByField(rec.fieldAttachments || []);
              const totalAttCount = (rec.fieldAttachments || []).filter((a) => !a.addendumId).length;

              return (
              <div key={rec.id} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
                
                {/* Record Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center font-bold text-xs shrink-0">
                      <Stethoscope className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">
                          {rec.professionalName} &bull; {rec.professionalCouncilNumber || 'CRM'}
                        </h4>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">
                          {isFreeText ? 'Evolução Livre' : 'SOAP Estruturado'}
                        </span>
                        {totalAttCount > 0 && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded border border-sky-200 bg-sky-50 text-sky-800 inline-flex items-center gap-1 tabular-nums">
                            <Paperclip className="w-3 h-3" />
                            {totalAttCount} anexo{totalAttCount > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Atendimento em {new Date(rec.recordDate).toLocaleDateString('pt-BR')} às {new Date(rec.recordDate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isSignedRec ? (
                      <div className="flex items-center gap-1 text-[11px] text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 font-semibold">
                        <Lock className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Assinado &amp; Imutável ({rec.signatureHash?.substring(0, 14)}...)</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200 font-semibold">
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                        <span>Rascunho (Em Elaboração)</span>
                      </div>
                    )}

                    {rec.status === 'draft' && canEditClinicalDoc && canWriteClinicalForSelected && (
                      <button
                        onClick={() => handleEditDraft(rec)}
                        className="px-2.5 py-1 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg border border-sky-200 transition"
                      >
                        Continuar Rascunho
                      </button>
                    )}

                    {isSignedRec && (canEditClinicalDoc || canCreateClinicalDoc) && canWriteClinicalForSelected && (
                      <button
                        onClick={() => {
                          setSelectedRecordForAddendum(rec);
                          setIsAddendumOpen(true);
                        }}
                        className="px-3 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition flex items-center gap-1"
                        title="Adicionar adendo ou errata com anexos sem alterar o texto original (CFM 1.821/2007)"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Adicionar Adendo / Errata</span>
                      </button>
                    )}

                    <button
                      onClick={() =>
                        setPrintableDoc({
                          type: 'medical_record',
                          data: rec,
                          patientName: selectedPatient.fullName,
                          patientCpf: selectedPatient.documentCpf,
                        })
                      }
                      className="px-3 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-200 transition flex items-center gap-1.5"
                      title="Imprimir Evolução Clínica em papel timbrado oficial"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Imprimir / PDF</span>
                    </button>
                  </div>
                </div>

                {/* SINAIS VITAIS DO ATENDIMENTO */}
                {rec.vitalSigns && (
                  <div className="p-3 bg-slate-50/80 rounded-xl border border-slate-200 flex flex-wrap items-center gap-4 text-xs">
                    <span className="font-bold text-slate-700 flex items-center gap-1">
                      <Activity className="w-3.5 h-3.5 text-sky-600" />
                      <span>Sinais Vitais:</span>
                    </span>
                    {rec.vitalSigns.bloodPressureSystolic && (
                      <span><strong>PA:</strong> {rec.vitalSigns.bloodPressureSystolic}/{rec.vitalSigns.bloodPressureDiastolic} mmHg</span>
                    )}
                    {rec.vitalSigns.heartRateBpm && (
                      <span><strong>FC:</strong> {rec.vitalSigns.heartRateBpm} bpm</span>
                    )}
                    {rec.vitalSigns.temperatureCelsius && (
                      <span><strong>Temp:</strong> {rec.vitalSigns.temperatureCelsius} °C</span>
                    )}
                    {rec.vitalSigns.oxygenSaturationPercent && (
                      <span><strong>SpO2:</strong> {rec.vitalSigns.oxygenSaturationPercent}%</span>
                    )}
                    {rec.vitalSigns.capillaryBloodGlucoseMgDl && (
                      <span><strong>Glicemia:</strong> {rec.vitalSigns.capillaryBloodGlucoseMgDl} mg/dL</span>
                    )}
                    {rec.vitalSigns.weightKg && (
                      <span><strong>Peso:</strong> {rec.vitalSigns.weightKg} kg</span>
                    )}
                    {rec.vitalSigns.bmi && (
                      <span className="text-sky-800 font-bold bg-sky-100 px-2 py-0.5 rounded">
                        IMC: {rec.vitalSigns.bmi}
                      </span>
                    )}
                  </div>
                )}

                {isFreeText ? (
                  <div className="space-y-3">
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-3">
                      <span className="font-bold text-slate-900 block">
                        Evolução Clínica Livre:
                      </span>
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                        {rec.evolutionNotes || rec.chiefComplaint || rec.therapeuticPlan || 'Sem texto registrado.'}
                      </p>
                      <EvolutionFieldAttachments
                        fieldKey="free_evolution"
                        fieldLabel={EVOLUTION_FIELD_LABELS.free_evolution}
                        readOnly
                        isSignedRecord={isSignedRec}
                        savedAttachments={groupedAtts.byField.free_evolution}
                        onPreviewAttachment={setAttachmentPreview}
                        compact
                      />
                    </div>

                    {rec.cid10Codes && rec.cid10Codes.length > 0 && (
                      <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-100 text-xs flex flex-wrap items-center gap-2">
                        <span className="font-bold text-indigo-950">CID-10:</span>
                        {rec.cid10Codes.map((cid) => (
                          <span
                            key={cid.code}
                            className="px-2.5 py-0.5 bg-white text-indigo-900 font-semibold rounded-md border border-indigo-200 text-[11px]"
                          >
                            <strong>{cid.code}</strong> &bull; {cid.description}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* SOAP DETAILS */}
                    <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 space-y-3 text-xs text-slate-700">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <span className="font-bold text-slate-900 block">S - Queixa Principal &amp; Subjetivo:</span>
                          <p className="text-slate-600 leading-relaxed whitespace-pre-line">{rec.chiefComplaint}</p>
                        </div>

                        {rec.clinicalHistory && (
                          <div className="space-y-1">
                            <span className="font-bold text-slate-900 block">S - Histórico Clínico &amp; Anamnese:</span>
                            <p className="text-slate-600 leading-relaxed whitespace-pre-line">{rec.clinicalHistory}</p>
                          </div>
                        )}
                      </div>

                      <EvolutionFieldAttachments
                        fieldKey="subjective"
                        fieldLabel={EVOLUTION_FIELD_LABELS.subjective}
                        readOnly
                        isSignedRecord={isSignedRec}
                        savedAttachments={groupedAtts.byField.subjective}
                        onPreviewAttachment={setAttachmentPreview}
                        compact
                      />
                    </div>

                    {(rec.physicalExam || groupedAtts.byField.objective.length > 0) && (
                      <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 text-xs space-y-2.5">
                        <span className="font-bold text-slate-900 block">O - Exame Físico &amp; Avaliação Funcional:</span>
                        {rec.physicalExam && (
                          <p className="text-slate-700 leading-relaxed whitespace-pre-line">{rec.physicalExam}</p>
                        )}
                        <EvolutionFieldAttachments
                          fieldKey="objective"
                          fieldLabel={EVOLUTION_FIELD_LABELS.objective}
                          readOnly
                          isSignedRecord={isSignedRec}
                          savedAttachments={groupedAtts.byField.objective}
                          onPreviewAttachment={setAttachmentPreview}
                          compact
                        />
                      </div>
                    )}

                    {/* Diagnóstico e CIDs */}
                    <div className="p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-100 text-xs space-y-2.5">
                      <span className="font-bold text-indigo-950 block">A - Hipóteses Diagnósticas &amp; Avaliação:</span>
                      <p className="text-slate-800 leading-relaxed">{rec.diagnosticHypothesis || 'Avaliação clínica ambulatorial.'}</p>
                      
                      {rec.cid10Codes && rec.cid10Codes.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {rec.cid10Codes.map((cid) => (
                            <span key={cid.code} className="px-2.5 py-0.5 bg-white text-indigo-900 font-semibold rounded-md border border-indigo-200 text-[11px]">
                              <strong>{cid.code}</strong> &bull; {cid.description}
                            </span>
                          ))}
                        </div>
                      )}

                      <EvolutionFieldAttachments
                        fieldKey="assessment"
                        fieldLabel={EVOLUTION_FIELD_LABELS.assessment}
                        readOnly
                        isSignedRecord={isSignedRec}
                        savedAttachments={groupedAtts.byField.assessment}
                        onPreviewAttachment={setAttachmentPreview}
                        compact
                      />
                    </div>

                    <div className="p-3.5 bg-amber-50/50 rounded-xl border border-amber-100 text-xs space-y-2.5">
                      <span className="font-bold text-amber-950 block">P - Plano Terapêutico &amp; Condutas Adotadas:</span>
                      <p className="text-slate-800 leading-relaxed whitespace-pre-line">{rec.therapeuticPlan}</p>

                      <EvolutionFieldAttachments
                        fieldKey="plan"
                        fieldLabel={EVOLUTION_FIELD_LABELS.plan}
                        readOnly
                        isSignedRecord={isSignedRec}
                        savedAttachments={groupedAtts.byField.plan}
                        onPreviewAttachment={setAttachmentPreview}
                        compact
                      />
                    </div>
                  </>
                )}

                {/* ADENDOS E ERRATAS (CFM 1.821/2007) */}
                {rec.addendums && rec.addendums.length > 0 && (
                  <div className="mt-4 pt-4 border-t-2 border-dashed border-amber-200 space-y-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                      <span>Adendos / Erratas Registrados ({rec.addendums.length}) - CFM nº 1.821/2007</span>
                    </span>

                    <div className="space-y-2 pl-4 border-l-2 border-amber-400">
                      {rec.addendums.map((ad) => {
                        const adAttachments =
                          ad.attachments && ad.attachments.length > 0
                            ? ad.attachments
                            : groupedAtts.byAddendum.get(ad.id) || [];
                        return (
                        <div key={ad.id} className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-amber-950">
                              Adendo por {ad.authorName} ({ad.authorCouncilNumber})
                            </span>
                            <span className="text-amber-800">
                              {new Date(ad.createdAt).toLocaleString('pt-BR')}
                            </span>
                          </div>
                          <p className="text-slate-800 italic leading-relaxed whitespace-pre-line">{ad.note}</p>
                          {adAttachments.length > 0 && (
                            <EvolutionFieldAttachments
                              fieldKey={adAttachments[0].fieldKey}
                              fieldLabel={`Anexo de Adendo · ${EVOLUTION_FIELD_LABELS[adAttachments[0].fieldKey]}`}
                              readOnly
                              isSignedRecord
                              savedAttachments={adAttachments}
                              onPreviewAttachment={setAttachmentPreview}
                              compact
                            />
                          )}
                          <span className="text-[10px] font-mono text-amber-700 block mt-1">
                            Carimbo ICP-Brasil: {ad.signatureHash}
                          </span>
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              </div>
              );
            })
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 2: RECEITUÁRIOS & PRESCRIÇÕES (ANVISA 344/98)
          ========================================================================= */}
      {activeTab === 'prescriptions' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Histórico de Receituários Emitidos ({prescriptions.length})
            </h3>
            {canCreateClinicalDoc && canWriteClinicalForSelected && (
              <button
                onClick={() => setIsRxModalOpen(true)}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Emitir Nova Receita</span>
              </button>
            )}
          </div>

          {prescriptions.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-400">
              Nenhuma prescrição registrada para este paciente.
            </div>
          ) : (
            prescriptions.map((rx) => (
              <div key={rx.id} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center font-bold">
                      <Pill className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <span>{rx.type === 'controle_especial' ? 'Receita de Controle Especial (ANVISA 344/98)' : 'Receituário Simples'}</span>
                        {rx.specialControlNotificationType && (
                          <span className="text-[10px] bg-amber-100 text-amber-900 font-bold px-2 py-0.5 rounded">
                            {rx.specialControlNotificationType}
                          </span>
                        )}
                      </h4>
                      <span className="text-xs text-slate-400">
                        Emitido em {new Date(rx.prescriptionDate + 'T00:00:00').toLocaleDateString('pt-BR')} por {rx.professionalName}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => setPrintableDoc({ type: 'prescription', data: rx })}
                    className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Imprimir / PDF</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {rx.items.map((it, idx) => (
                    <div key={it.id || idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                      <div className="flex items-baseline justify-between font-bold text-slate-900">
                        <span>{idx + 1}. {it.medicineName} {it.concentration}</span>
                        <span className="text-slate-500 font-mono text-[11px]">{it.quantity}</span>
                      </div>
                      <p className="text-slate-600"><strong>Posologia:</strong> {it.dosageInstruction}</p>
                      <div className="text-[11px] text-slate-400">
                        Via: {it.administrationRoute} &bull; Forma: {it.pharmaceuticalForm} &bull; Duração: {it.treatmentDuration}
                      </div>
                    </div>
                  ))}
                </div>

                {rx.generalInstructions && (
                  <p className="text-xs text-slate-500 italic bg-amber-50/50 p-2.5 rounded-lg border border-amber-200/50">
                    "{rx.generalInstructions}"
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 3: ATESTADOS MÉDICOS COM REGRA DE SIGILO CFM 1.658/2002
          ========================================================================= */}
      {activeTab === 'certificates' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Histórico de Atestados e Declarações ({certificates.length})
            </h3>
            {canCreateClinicalDoc && canWriteClinicalForSelected && (
              <button
                onClick={() => setIsCertModalOpen(true)}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Emitir Novo Atestado</span>
              </button>
            )}
          </div>

          {certificates.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-400">
              Nenhum atestado emitido para este paciente.
            </div>
          ) : (
            certificates.map((cert) => (
              <div key={cert.id} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 uppercase">
                        {cert.type === 'afastamento' && `Atestado de Afastamento (${cert.daysOff} dias)`}
                        {cert.type === 'aptidao_fisica' && 'Atestado de Aptidão Física'}
                        {cert.type === 'comparecimento' && `Declaração de Comparecimento (${cert.hoursOff || ''})`}
                        {cert.type === 'acompanhante' && 'Atestado de Acompanhante'}
                      </h4>
                      <span className="text-xs text-slate-400">
                        Emitido em {new Date(cert.issueDate + 'T00:00:00').toLocaleDateString('pt-BR')} por {cert.professionalName}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => setPrintableDoc({ type: 'certificate', data: cert })}
                    className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Imprimir / PDF</span>
                  </button>
                </div>

                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 space-y-2">
                  {cert.periodDescription && <p>{cert.periodDescription}</p>}
                  {cert.activityPermitted && <p><strong>Atividade Permitida:</strong> {cert.activityPermitted}</p>}
                  {cert.companionName && <p><strong>Acompanhante:</strong> {cert.companionName} ({cert.companionKinship})</p>}
                  
                  {/* Informação sobre o CID-10 e sigilo médico */}
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-slate-800">CID-10 no Prontuário: </span>
                      <span className="font-mono font-bold text-sky-800 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                        {cert.cid10Code || 'Não informado'}
                      </span>
                    </div>

                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      cert.showCidOnPrint ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {cert.showCidOnPrint ? '✓ CID impresso sob autorização expressa do paciente' : 'Sigilo mantido (CID oculto na impressão)'}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 4: GESTÃO DE EXAMES E LAUDOS
          ========================================================================= */}
      {activeTab === 'exams' && (
        <div className="space-y-6">
          
          {/* Sub-Header Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Solicitações e Resultados de Exames Laboratoriais e Imagem
            </h3>
            {(canCreateClinicalDoc || canEditClinicalDoc) && canWriteClinicalForSelected && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsLabOrderModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nova Solicitação de Exames</span>
                </button>
                <button
                  onClick={() => setIsExamResultModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl transition flex items-center gap-1.5"
                >
                  <FileCheck className="w-4 h-4" />
                  <span>Registrar Laudo / Resultado</span>
                </button>
              </div>
            )}
          </div>

          {/* Pedidos de Exames Emitidos */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Pedidos de Exames Emitidos ({labOrders.length})
            </h4>

            {labOrders.length === 0 ? (
              <div className="p-6 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-400">
                Nenhuma solicitação de exames emitida.
              </div>
            ) : (
              labOrders.map(order => (
                <div key={order.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div>
                      <span className="font-bold text-slate-900 text-xs block">
                        Pedido emitido em {new Date(order.orderDate + 'T00:00:00').toLocaleDateString('pt-BR')} &bull; {order.professionalName}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Justificativa: <strong>{order.clinicalIndication}</strong>
                      </span>
                    </div>

                    <button
                      onClick={() => setPrintableDoc({ type: 'lab_order', data: order })}
                      className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition flex items-center gap-1.5"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Imprimir Pedido</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {order.items.map((it, idx) => (
                      <span
                        key={it.id}
                        className={`px-2.5 py-1 border rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                          it.isCustom
                            ? 'bg-amber-50 border-amber-200 text-amber-950'
                            : 'bg-slate-50 border-slate-200 text-slate-800'
                        }`}
                      >
                        <span>
                          {idx + 1}. {it.examName} ({it.examType})
                        </span>
                        {it.isCustom && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            Personalizado
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Resultados e Laudos Registrados */}
          <div className="space-y-3 pt-4">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Laudos e Resultados Recebidos ({examResults.length})
            </h4>

            {examResults.length === 0 ? (
              <div className="p-6 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-400">
                Nenhum resultado de exame arquivado.
              </div>
            ) : (
              examResults.map(res => (
                <div key={res.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{res.examName}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                          res.status === 'critical' ? 'bg-rose-100 text-rose-800' : 'bg-teal-100 text-teal-800'
                        }`}>
                          {res.status === 'critical' ? 'Alterado / Crítico' : 'Avaliado pelo Médico'}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Realizado em {new Date(res.performedDate + 'T00:00:00').toLocaleDateString('pt-BR')} &bull; Laboratório: {res.laboratoryName}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {res.evaluatedByProfessionalName && (
                        <span className="text-xs text-slate-500 font-medium">
                          Parecer por: <strong className="text-slate-800">{res.evaluatedByProfessionalName}</strong>
                        </span>
                      )}
                      {selectedPatient && (
                        <button
                          type="button"
                          onClick={() =>
                            setPrintableDoc({
                              type: 'exam_result',
                              data: res,
                              patientName: selectedPatient.fullName,
                              patientCpf: selectedPatient.documentCpf,
                            })
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl transition flex items-center gap-1.5"
                          title="Imprimir laudo / resultado de exame em A4"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Imprimir / PDF</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl text-xs space-y-1">
                    <span className="font-bold text-slate-900 block">Laudo / Valores:</span>
                    <p className="text-slate-700 whitespace-pre-line leading-relaxed">{res.reportSummary}</p>
                    {res.referenceValues && (
                      <p className="text-[11px] text-slate-500 italic mt-1">Ref: {res.referenceValues}</p>
                    )}
                    {(res.storagePath || res.attachmentUrl) && (
                      <div className="pt-2 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingSignedId === res.id}
                          onClick={() =>
                            void handleOpenSignedAttachment(
                              res.id,
                              `${res.examName} (${res.laboratoryName})`,
                              res.storageBucket,
                              res.storagePath,
                              res.attachmentMimeType,
                              res.attachmentUrl
                            )
                          }
                          className="px-2.5 py-1 text-[11px] font-semibold text-sky-700 bg-white hover:bg-sky-50 border border-sky-200 rounded-lg inline-flex items-center gap-1.5 transition"
                        >
                          {loadingSignedId === res.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Eye className="w-3 h-3" />
                          )}
                          <span>Visualizar Anexo ({res.attachmentFilename || 'Laudo'})</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Documentos Médicos Anexados (PDFs, Laudos Externos, Imagens no Storage Privado) */}
          <div className="space-y-4 pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Paperclip className="w-4 h-4 text-sky-600" />
                  <span>Documentos Médicos & Anexos do Paciente ({medicalDocuments.length})</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Armazenamento privado vinculado individualmente ao prontuário de {selectedPatient?.fullName}.
                </p>
              </div>
            </div>

            {docActionError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{docActionError}</span>
              </div>
            )}

            {canEditMedicalRecords && canWriteClinicalForSelected && (
              <form
                onSubmit={handleUploadMedicalDocument}
                className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3"
              >
                <span className="text-xs font-bold text-slate-800 block">
                  Anexar Novo Documento Médico ao Prontuário
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Título do Documento *
                    </label>
                    <input
                      type="text"
                      required
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="Ex: Doppler Venoso MMII, TCLE Cirúrgico"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Categoria
                    </label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as MedicalDocumentType)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {Object.entries(DOC_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Data do Documento
                    </label>
                    <input
                      type="date"
                      value={docDate}
                      onChange={(e) => setDocDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Arquivo (PDF, JPG, PNG ou WEBP - máx. 15 MB) *
                    </label>
                    <input
                      ref={docFileInputRef}
                      type="file"
                      required
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-white file:text-slate-700 hover:file:bg-slate-100 cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={docDescription}
                      onChange={(e) => setDocDescription(e.target.value)}
                      placeholder="Observação clínica breve (opcional)"
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                    <button
                      type="submit"
                      disabled={isUploadingDoc}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                    >
                      {isUploadingDoc ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{isUploadingDoc ? 'Enviando...' : 'Anexar'}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {medicalDocuments.length === 0 ? (
              <div className="p-6 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-400">
                Nenhum documento externo anexado ao prontuário deste paciente.
              </div>
            ) : (
              <div className="space-y-2.5">
                {medicalDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-xs">{doc.title}</span>
                        <span className="text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 rounded">
                          {DOC_TYPE_LABELS[doc.documentType] || doc.documentType}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {doc.fileName} · {new Date(doc.documentDate + 'T00:00:00').toLocaleDateString('pt-BR')}
                        {doc.fileSizeBytes ? ` · ${(doc.fileSizeBytes / 1024).toFixed(0)} KB` : ''}
                      </p>
                      {doc.description && (
                        <p className="text-[11px] text-slate-600 italic mt-0.5">{doc.description}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={loadingSignedId === doc.id}
                        onClick={() =>
                          void handleOpenSignedAttachment(
                            doc.id,
                            doc.title,
                            doc.storageBucket,
                            doc.storagePath,
                            doc.mimeType
                          )
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition flex items-center gap-1.5"
                      >
                        {loadingSignedId === doc.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>Visualizar</span>
                      </button>
                      {canDeleteClinicalDoc && canEditMedicalRecords && canWriteClinicalForSelected && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteDocument(doc)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                          title="Excluir documento"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      )}

      {/* =========================================================================
          TAB 5: LINHA DO TEMPO CLÍNICA COMPLETA (TIMELINE CRONOLÓGICA UNIFICADA)
          ========================================================================= */}
      {activeTab === 'timeline' && (
        <div className="space-y-4">
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Linha do Tempo Cronológica Unificada de Saúde
          </h3>

          {(() => {
            type TimelineItem = {
              id: string;
              timestamp: number;
              dateLabel: string;
              dotClass: string;
              title: string;
              body: string;
              badge?: string;
            };

            const items: TimelineItem[] = [
              ...anamnesisRecords.map((anam) => ({
                id: `anam-${anam.id}`,
                timestamp: new Date(anam.evaluationDate).getTime() || 0,
                dateLabel: new Date(anam.evaluationDate).toLocaleDateString('pt-BR'),
                dotClass: 'bg-teal-600 ring-teal-200',
                title: `Anamnese Estruturada • ${anam.professionalName}`,
                body:
                  anam.structuredData?.objetivoConsulta ||
                  anam.structuredData?.historiaPatologicaPregressa ||
                  anam.structuredData?.outrosAntecedentes ||
                  'Avaliação clínica estruturada registrada no PEP.',
                badge: anam.status === 'signed' ? 'Assinada' : 'Rascunho',
              })),
              ...anthropometryMeasurements.map((m) => {
                const metricsSummary = [
                  m.weightKg !== null && m.weightKg !== undefined
                    ? `Peso: ${formatMetricDisplay(m.weightKg, 1, 'kg')}`
                    : null,
                  m.abdominalCircumferenceCm !== null && m.abdominalCircumferenceCm !== undefined
                    ? `Abd: ${formatMetricDisplay(m.abdominalCircumferenceCm, 1, 'cm')}`
                    : null,
                  m.hipCircumferenceCm !== null && m.hipCircumferenceCm !== undefined
                    ? `Quadril: ${formatMetricDisplay(m.hipCircumferenceCm, 1, 'cm')}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                return {
                  id: `anth-${m.id}`,
                  timestamp: new Date(m.measuredAt).getTime() || 0,
                  dateLabel: new Date(m.measuredAt).toLocaleString('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  }),
                  dotClass: 'bg-cyan-600 ring-cyan-200',
                  title: `Antropometria (${
                    m.sourceType === 'soap_evolution'
                      ? 'Evolução SOAP'
                      : m.sourceType === 'bioimpedance'
                        ? 'Bioimpedância'
                        : 'Manual'
                  }) • ${m.professionalName || 'Equipe Clínica'}`,
                  body: metricsSummary || 'Medidas corporais registradas.',
                };
              }),
              ...records.map((rec) => {
                const attCount = (rec.fieldAttachments || []).length;
                return {
                  id: `rec-${rec.id}`,
                  timestamp: new Date(rec.recordDate).getTime() || 0,
                  dateLabel: new Date(rec.recordDate).toLocaleDateString('pt-BR'),
                  dotClass: 'bg-sky-600 ring-sky-200',
                  title: `${rec.consultationType === 'free_text' ? 'Evolução Livre' : 'Evolução SOAP'} • ${rec.professionalName}${attCount > 0 ? ` (${attCount} anexo${attCount > 1 ? 's' : ''})` : ''}`,
                  body: resolveEvolutionSummaryText(rec),
                  badge: rec.diagnosticHypothesis ? `Hipótese: ${rec.diagnosticHypothesis}` : undefined,
                };
              }),
              ...prescriptions.map((rx) => ({
                id: `rx-${rx.id}`,
                timestamp: new Date(`${rx.prescriptionDate}T00:00:00`).getTime() || 0,
                dateLabel: new Date(`${rx.prescriptionDate}T00:00:00`).toLocaleDateString('pt-BR'),
                dotClass: 'bg-indigo-600 ring-indigo-200',
                title: `Prescrição Médica (${rx.items.length} itens)`,
                body: rx.items.map((it) => it.medicineName).join(', '),
              })),
              ...certificates.map((cert) => ({
                id: `cert-${cert.id}`,
                timestamp: new Date(`${cert.issueDate}T00:00:00`).getTime() || 0,
                dateLabel: new Date(`${cert.issueDate}T00:00:00`).toLocaleDateString('pt-BR'),
                dotClass: 'bg-emerald-600 ring-emerald-200',
                title: `Atestado Médico (${cert.type})`,
                body: cert.daysOff
                  ? `Afastamento concedido de ${cert.daysOff} dias.`
                  : 'Declaração de comparecimento / aptidão.',
              })),
              ...labOrders.map((order) => ({
                id: `lab-${order.id}`,
                timestamp: new Date(`${order.orderDate}T00:00:00`).getTime() || 0,
                dateLabel: new Date(`${order.orderDate}T00:00:00`).toLocaleDateString('pt-BR'),
                dotClass: 'bg-amber-600 ring-amber-200',
                title: `Solicitação de Exames (${order.items.length})`,
                body: `Indicação: ${order.clinicalIndication}`,
              })),
            ].sort((a, b) => b.timestamp - a.timestamp);

            if (items.length === 0) {
              return (
                <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-400">
                  Nenhum evento clínico registrado para este paciente até o momento.
                </div>
              );
            }

            return (
              <div className="relative pl-6 border-l-2 border-slate-200 space-y-4">
                {items.map((item) => (
                  <div key={item.id} className="relative">
                    <div
                      className={`absolute -left-[31px] top-1 w-4 h-4 rounded-full border-2 border-white ring-2 ${item.dotClass}`}
                    />
                    <div className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 text-sm">{item.title}</span>
                        <span className="text-[11px] text-slate-400 shrink-0">{item.dateLabel}</span>
                      </div>
                      <p className="text-slate-600">{item.body}</p>
                      {item.badge && (
                        <span className="inline-block mt-1 font-semibold text-sky-800 bg-sky-50 px-2 py-0.5 rounded text-[11px]">
                          {item.badge}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* =========================================================================
          MODALS INTEGRATION
          ========================================================================= */}
      
      {/* CFM Addendum Modal */}
      <AddendumModal
        isOpen={isAddendumOpen && canWriteClinicalForSelected}
        onClose={() => {
          setIsAddendumOpen(false);
          setSelectedRecordForAddendum(null);
        }}
        record={selectedRecordForAddendum}
        onSuccess={() => {
          if (selectedPatient) void loadPatientBundle(selectedPatient);
        }}
      />

      {/* Prescription Form Modal */}
      <PrescriptionFormModal
        isOpen={isRxModalOpen && canWriteClinicalForSelected}
        onClose={() => setIsRxModalOpen(false)}
        patient={selectedPatient}
        medicalRecordId={records[0]?.id}
        onSuccess={(rx) => {
          if (selectedPatient) void loadPatientBundle(selectedPatient);
          setPrintableDoc({ type: 'prescription', data: rx });
        }}
      />

      {/* Certificate Form Modal */}
      <CertificateFormModal
        isOpen={isCertModalOpen && canWriteClinicalForSelected}
        onClose={() => setIsCertModalOpen(false)}
        patient={selectedPatient}
        medicalRecordId={records[0]?.id}
        onSuccess={(cert) => {
          if (selectedPatient) void loadPatientBundle(selectedPatient);
          setPrintableDoc({ type: 'certificate', data: cert });
        }}
      />

      {/* Lab Order Form Modal */}
      <LabOrderFormModal
        isOpen={isLabOrderModalOpen && canWriteClinicalForSelected}
        onClose={() => setIsLabOrderModalOpen(false)}
        patient={selectedPatient}
        medicalRecordId={records[0]?.id}
        onSuccess={(order) => {
          if (selectedPatient) void loadPatientBundle(selectedPatient);
          setPrintableDoc({ type: 'lab_order', data: order });
        }}
      />

      {/* Exam Result Form Modal */}
      <ExamResultModal
        isOpen={isExamResultModalOpen && canWriteClinicalForSelected}
        onClose={() => setIsExamResultModalOpen(false)}
        patient={selectedPatient}
        medicalRecordId={records[0]?.id}
        onSuccess={() => {
          if (selectedPatient) void loadPatientBundle(selectedPatient);
        }}
      />

      {/* Secure Signed Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="min-w-0">
                <h4 className="text-sm font-bold truncate">{previewDoc.title}</h4>
                <span className="text-[11px] text-slate-400">
                  Acesso temporário protegido (URL assinada)
                </span>
              </div>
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
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg"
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
                  className="max-w-full max-h-[75vh] object-contain rounded-lg shadow-sm"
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

      {/* Patient Inline Edit Modal (reuses source-of-truth Patient record) */}
      <PatientFormModal
        isOpen={isPatientEditModalOpen}
        onClose={() => setIsPatientEditModalOpen(false)}
        existingPatient={selectedPatient}
        onClinicalDataChanged={(updatedPat) => {
          void loadPatientBundle(updatedPat);
        }}
        onSaveSuccess={(savedPatient) => {
          if (savedPatient) {
            setPatients((prev) =>
              prev.map((p) => (p.id === savedPatient.id ? savedPatient : p))
            );
            setSelectedPatientId(savedPatient.id);
            if (savedPatient.weightKg !== undefined) {
              setVitalWeightKg(savedPatient.weightKg.toString());
            }
            if (savedPatient.heightCm !== undefined) {
              setVitalHeightCm(savedPatient.heightCm.toString());
            }
          }
          void loadPatientsList();
        }}
      />

      {/* Document Print Modal */}
      <DocumentPrintModal
        isOpen={Boolean(printableDoc)}
        onClose={() => setPrintableDoc(null)}
        document={printableDoc}
      />

      {/* Field Attachment Zoom / PDF Preview Modal */}
      <AttachmentPreviewModal
        preview={attachmentPreview}
        onClose={() => setAttachmentPreview(null)}
      />

    </div>
  );
};
