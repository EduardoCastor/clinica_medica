import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  X,
  User,
  AlertTriangle,
  Search,
  Loader2,
  ClipboardCheck,
  Scale,
  CheckCircle2,
  Lock,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  AnthropometricMeasurement,
  Patient,
  PatientAnamnesisEntry,
  PatientSharingMode,
} from '../../types';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import { StorageService } from '../../services/storage';
import { useTenant } from '../../contexts/TenantContext';
import { useAuth } from '../../contexts/AuthContext';
import {
  validateCpf,
  formatCpf,
  formatCep,
  formatPhone,
  formatCns,
  calculateBmi,
  calculateAge,
  fetchAddressByCep,
} from '../../services/brazilianFormatters';
import {
  resolvePatientClinicalTabsPermissions,
  resolvePatientModalCloseGuard,
  serializePatientRegistrationSnapshot,
} from '../../services/clinicalAccess';
import { StructuredAnamnesisTab } from '../medical-records/StructuredAnamnesisTab';
import { AnthropometryBioimpedanceTab } from '../medical-records/AnthropometryBioimpedanceTab';
import {
  DocumentPrintModal,
  PrintableDocumentType,
} from '../../components/medical-documents/DocumentPrintModal';

interface PatientFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingPatient?: Patient | null;
  onSaveSuccess: (savedPatient?: Patient) => void;
  onClinicalDataChanged?: (patient: Patient) => void;
}

type PrimaryArea = 'dados' | 'anamnesis' | 'anthropometry';
type RegistrationSubTab = 'civil' | 'address' | 'clinical' | 'insurance' | 'guardian' | 'sharing';

export const PatientFormModal: React.FC<PatientFormModalProps> = ({
  isOpen,
  onClose,
  existingPatient,
  onSaveSuccess,
  onClinicalDataChanged,
}) => {
  const { organization, branches, activeBranchId } = useTenant();
  const {
    currentUser,
    canViewMenu,
    canConsultMenu,
    canCreateInMenu,
    canEditInMenu,
    canEditMedicalRecords,
  } = useAuth();
  const defaultBranch = activeBranchId !== 'all' ? activeBranchId : branches[0]?.id || '';

  // Top-level functional area
  const [mainArea, setMainArea] = useState<PrimaryArea>('dados');

  // Persisted patient reference (null until initial registration is saved in Supabase)
  const [persistedPatient, setPersistedPatient] = useState<Patient | null>(null);

  // Registration Sub-Tabs
  const [activeTab, setActiveTab] = useState<RegistrationSubTab>('civil');

  // 1. Dados Civis e Demográficos
  const [fullName, setFullName] = useState('');
  const [socialName, setSocialName] = useState('');
  const [documentCpf, setDocumentCpf] = useState('');
  const [documentRg, setDocumentRg] = useState('');
  const [documentRgIssuer, setDocumentRgIssuer] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState('');
  const [biologicalSex, setBiologicalSex] = useState<'' | 'M' | 'F' | 'outro'>('');
  const [genderIdentity, setGenderIdentity] = useState('');
  const [maritalStatus, setMaritalStatus] = useState<
    '' | 'solteiro' | 'casado' | 'uniao_estavel' | 'divorciado' | 'viuvo' | 'outro'
  >('');
  const [profession, setProfession] = useState('');
  const [nationality, setNationality] = useState('Brasileira');
  const [naturalness, setNaturalness] = useState('');

  // 2. Contato e Endereço
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [addressNumber, setAddressNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [isLoadingCep, setIsLoadingCep] = useState(false);

  // 3. Dados Clínicos e Triagem
  const [bloodType, setBloodType] = useState<
    'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | 'desconhecido'
  >('desconhecido');
  const [weightKg, setWeightKg] = useState<string>('');
  const [heightCm, setHeightCm] = useState<string>('');
  const [allergiesText, setAllergiesText] = useState('');
  const [chronicDiseasesText, setChronicDiseasesText] = useState('');
  const [continuousMedicationsText, setContinuousMedicationsText] = useState('');

  // 4. Convênio e CNS
  const [healthPlanType, setHealthPlanType] = useState<'particular' | 'convenio'>('particular');
  const [healthPlanOperator, setHealthPlanOperator] = useState('');
  const [healthPlanNumber, setHealthPlanNumber] = useState('');
  const [healthPlanValidity, setHealthPlanValidity] = useState('');
  const [healthPlanCategory, setHealthPlanCategory] = useState('');
  const [cnsNumber, setCnsNumber] = useState('');

  // 5. Responsável Legal e Contato de Emergência
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [emergencyContactKinship, setEmergencyContactKinship] = useState('');
  const [legalGuardianName, setLegalGuardianName] = useState('');
  const [legalGuardianCpf, setLegalGuardianCpf] = useState('');
  const [legalGuardianKinship, setLegalGuardianKinship] = useState('');
  const [legalGuardianPhone, setLegalGuardianPhone] = useState('');

  // 6. Filial, Compartilhamento e LGPD
  const [originBranchId, setOriginBranchId] = useState(defaultBranch);
  const [sharingMode, setSharingMode] = useState<PatientSharingMode>('model_b_shared');
  const [authorizedBranchIds, setAuthorizedBranchIds] = useState<string[]>(branches.map((b) => b.id));
  const [lgpdConsent, setLgpdConsent] = useState(true);
  const [administrativeNotes, setAdministrativeNotes] = useState('');

  // Feedback, Loading & Unsaved Guard
  const [errorMessage, setErrorMessage] = useState('');
  const [saveSuccessMessage, setSaveSuccessMessage] = useState('');
  const [justCreatedInSession, setJustCreatedInSession] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingFreshPatient, setIsLoadingFreshPatient] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [hasUnsavedAnamnesis, setHasUnsavedAnamnesis] = useState(false);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  // Clinical Tabs State (reused directly from PEP)
  const [anamnesisRecords, setAnamnesisRecords] = useState<PatientAnamnesisEntry[]>([]);
  const [anthropometryMeasurements, setAnthropometryMeasurements] = useState<
    AnthropometricMeasurement[]
  >([]);
  const [isLoadingClinical, setIsLoadingClinical] = useState(false);
  const [clinicalLoadError, setClinicalLoadError] = useState('');
  const [printableDoc, setPrintableDoc] = useState<PrintableDocumentType | null>(null);

  const lastInitKeyRef = useRef<string>('');
  const isRegistrationDirtyRef = useRef<boolean>(false);

  const canCreatePatient = canCreateInMenu('patients');
  const canEditPatient = canEditInMenu('patients');
  const isPatientActive = persistedPatient ? persistedPatient.isActive !== false : true;

  const clinicalPerms = resolvePatientClinicalTabsPermissions({
    isPatientActive,
    canViewPatients: canViewMenu('patients'),
    canConsultPatients: canConsultMenu('patients'),
    canCreatePatients: canCreatePatient,
    canEditPatients: canEditPatient,
    canViewMedicalRecords: canViewMenu('medical_records'),
    canConsultMedicalRecords: canConsultMenu('medical_records'),
    canCreateMedicalRecords: canCreateInMenu('medical_records') && canEditMedicalRecords,
    canEditMedicalRecords: canEditInMenu('medical_records') && canEditMedicalRecords,
  });

  const canSubmitRegistration = persistedPatient ? canEditPatient : canCreatePatient;

  const buildSnapshotFromPatient = useCallback(
    (pat: Patient | null): string => {
      if (!pat) {
        return serializePatientRegistrationSnapshot({
          fullName: '',
          socialName: '',
          documentCpf: '',
          documentRg: '',
          documentRgIssuer: '',
          birthDate: '',
          gender: '',
          biologicalSex: '',
          genderIdentity: '',
          maritalStatus: '',
          profession: '',
          nationality: 'Brasileira',
          naturalness: '',
          phone: '',
          whatsapp: '',
          email: '',
          postalCode: '',
          address: '',
          addressNumber: '',
          complement: '',
          neighborhood: '',
          city: '',
          state: '',
          bloodType: 'desconhecido',
          weightKg: '',
          heightCm: '',
          allergiesText: '',
          chronicDiseasesText: '',
          continuousMedicationsText: '',
          healthPlanType: 'particular',
          healthPlanOperator: '',
          healthPlanNumber: '',
          healthPlanValidity: '',
          healthPlanCategory: '',
          cnsNumber: '',
          emergencyContactName: '',
          emergencyContactPhone: '',
          emergencyContactKinship: '',
          legalGuardianName: '',
          legalGuardianCpf: '',
          legalGuardianKinship: '',
          legalGuardianPhone: '',
          originBranchId: defaultBranch,
          sharingMode: 'model_b_shared',
          authorizedBranchIds: branches.map((b) => b.id),
          lgpdConsent: true,
          administrativeNotes: '',
        });
      }

      return serializePatientRegistrationSnapshot({
        fullName: pat.fullName || '',
        socialName: pat.socialName || '',
        documentCpf: pat.documentCpf || '',
        documentRg: pat.documentRg || '',
        documentRgIssuer: pat.documentRgIssuer || '',
        birthDate: pat.birthDate || '',
        gender: pat.gender || '',
        biologicalSex: pat.biologicalSex || '',
        genderIdentity: pat.genderIdentity || '',
        maritalStatus: pat.maritalStatus || '',
        profession: pat.profession || '',
        nationality: pat.nationality || 'Brasileira',
        naturalness: pat.naturalness || '',
        phone: pat.phone || '',
        whatsapp: pat.whatsapp || '',
        email: pat.email || '',
        postalCode: pat.postalCode || '',
        address: pat.address || '',
        addressNumber: pat.addressNumber || '',
        complement: pat.complement || '',
        neighborhood: pat.neighborhood || '',
        city: pat.city || '',
        state: pat.state || '',
        bloodType: pat.bloodType || 'desconhecido',
        weightKg: pat.weightKg ? pat.weightKg.toString() : '',
        heightCm: pat.heightCm ? pat.heightCm.toString() : '',
        allergiesText: pat.allergies ? pat.allergies.join(', ') : '',
        chronicDiseasesText: pat.chronicDiseases ? pat.chronicDiseases.join(', ') : '',
        continuousMedicationsText: pat.continuousMedications
          ? pat.continuousMedications.join(', ')
          : '',
        healthPlanType: pat.healthPlanType || 'particular',
        healthPlanOperator: pat.healthPlanOperator || '',
        healthPlanNumber: pat.healthPlanNumber || '',
        healthPlanValidity: pat.healthPlanValidity || '',
        healthPlanCategory: pat.healthPlanCategory || '',
        cnsNumber: pat.cnsNumber || '',
        emergencyContactName: pat.emergencyContactName || '',
        emergencyContactPhone: pat.emergencyContactPhone || '',
        emergencyContactKinship: pat.emergencyContactKinship || '',
        legalGuardianName: pat.legalGuardianName || '',
        legalGuardianCpf: pat.legalGuardianCpf || '',
        legalGuardianKinship: pat.legalGuardianKinship || '',
        legalGuardianPhone: pat.legalGuardianPhone || '',
        originBranchId: pat.originBranchId || defaultBranch,
        sharingMode: pat.sharingMode || 'model_b_shared',
        authorizedBranchIds:
          pat.authorizedBranchIds && pat.authorizedBranchIds.length > 0
            ? pat.authorizedBranchIds
            : branches.map((b) => b.id),
        lgpdConsent: pat.lgpdConsent ?? true,
        administrativeNotes: pat.administrativeNotes || '',
      });
    },
    [branches, defaultBranch]
  );

  const applyPatientToForm = useCallback(
    (pat: Patient) => {
      setFullName(pat.fullName || '');
      setSocialName(pat.socialName || '');
      setDocumentCpf(pat.documentCpf || '');
      setDocumentRg(pat.documentRg || '');
      setDocumentRgIssuer(pat.documentRgIssuer || '');
      setBirthDate(pat.birthDate || '');
      setGender(pat.gender || '');
      setBiologicalSex(pat.biologicalSex || '');
      setGenderIdentity(pat.genderIdentity || '');
      setMaritalStatus(pat.maritalStatus || '');
      setProfession(pat.profession || '');
      setNationality(pat.nationality || 'Brasileira');
      setNaturalness(pat.naturalness || '');

      setPhone(pat.phone || '');
      setWhatsapp(pat.whatsapp || '');
      setEmail(pat.email || '');
      setPostalCode(pat.postalCode || '');
      setAddress(pat.address || '');
      setAddressNumber(pat.addressNumber || '');
      setComplement(pat.complement || '');
      setNeighborhood(pat.neighborhood || '');
      setCity(pat.city || '');
      setState(pat.state || '');

      setBloodType(pat.bloodType || 'desconhecido');
      setWeightKg(pat.weightKg ? pat.weightKg.toString() : '');
      setHeightCm(pat.heightCm ? pat.heightCm.toString() : '');
      setAllergiesText(pat.allergies ? pat.allergies.join(', ') : '');
      setChronicDiseasesText(pat.chronicDiseases ? pat.chronicDiseases.join(', ') : '');
      setContinuousMedicationsText(
        pat.continuousMedications ? pat.continuousMedications.join(', ') : ''
      );

      setHealthPlanType(pat.healthPlanType || 'particular');
      setHealthPlanOperator(pat.healthPlanOperator || '');
      setHealthPlanNumber(pat.healthPlanNumber || '');
      setHealthPlanValidity(pat.healthPlanValidity || '');
      setHealthPlanCategory(pat.healthPlanCategory || '');
      setCnsNumber(pat.cnsNumber || '');

      setEmergencyContactName(pat.emergencyContactName || '');
      setEmergencyContactPhone(pat.emergencyContactPhone || '');
      setEmergencyContactKinship(pat.emergencyContactKinship || '');
      setLegalGuardianName(pat.legalGuardianName || '');
      setLegalGuardianCpf(pat.legalGuardianCpf || '');
      setLegalGuardianKinship(pat.legalGuardianKinship || '');
      setLegalGuardianPhone(pat.legalGuardianPhone || '');

      setOriginBranchId(pat.originBranchId || defaultBranch);
      setSharingMode(pat.sharingMode || 'model_b_shared');
      setAuthorizedBranchIds(
        pat.authorizedBranchIds && pat.authorizedBranchIds.length > 0
          ? pat.authorizedBranchIds
          : branches.map((b) => b.id)
      );
      setLgpdConsent(pat.lgpdConsent ?? true);
      setAdministrativeNotes(pat.administrativeNotes || '');
    },
    [branches, defaultBranch]
  );

  const loadClinicalTabsData = useCallback(
    async (targetPatient: Patient, notifyParentAfterSync = false) => {
      if (!clinicalPerms.canView) {
        setAnamnesisRecords([]);
        setAnthropometryMeasurements([]);
        setClinicalLoadError('');
        setIsLoadingClinical(false);
        return;
      }

      setIsLoadingClinical(true);
      setClinicalLoadError('');
      try {
        const res = await ClinicalCloudService.fetchPatientAnamnesisAndAnthropometryFromCloud(
          targetPatient
        );
        setAnamnesisRecords(res.anamnesisRecords);
        setAnthropometryMeasurements(res.anthropometryMeasurements);
        if (res.error) {
          setClinicalLoadError(res.error);
        }
        if (notifyParentAfterSync) {
          onClinicalDataChanged?.(targetPatient);
        }
      } catch (err) {
        setClinicalLoadError(
          err instanceof Error
            ? err.message
            : 'Erro ao sincronizar histórico de anamnese e antropometria.'
        );
      } finally {
        setIsLoadingClinical(false);
      }
    },
    [clinicalPerms.canView, onClinicalDataChanged]
  );

  // Initialize form & clinical histories cleanly when modal opens for a new or existing patient
  useEffect(() => {
    if (!isOpen) {
      lastInitKeyRef.current = '';
      setShowUnsavedConfirm(false);
      setHasUnsavedAnamnesis(false);
      setPrintableDoc(null);
      return;
    }

    const initKey = `${existingPatient?.id || 'new'}`;
    if (lastInitKeyRef.current === initKey) {
      return;
    }
    lastInitKeyRef.current = initKey;

    let cancelled = false;
    setMainArea('dados');
    setActiveTab('civil');
    setErrorMessage('');
    setSaveSuccessMessage('');
    setJustCreatedInSession(false);
    setClinicalLoadError('');
    setIsSaving(false);
    setHasUnsavedAnamnesis(false);
    setShowUnsavedConfirm(false);

    if (existingPatient) {
      setPersistedPatient(existingPatient);
      applyPatientToForm(existingPatient);
      setSavedSnapshot(buildSnapshotFromPatient(existingPatient));

      if (clinicalPerms.canView) {
        setAnamnesisRecords(StorageService.getAnamnesisRecords(existingPatient.id));
        setAnthropometryMeasurements(
          StorageService.getAnthropometryMeasurements(existingPatient.id)
        );
        void loadClinicalTabsData(existingPatient, false);
      } else {
        setAnamnesisRecords([]);
        setAnthropometryMeasurements([]);
      }

      setIsLoadingFreshPatient(true);
      ClinicalCloudService.fetchPatientByIdFromCloud(existingPatient.id)
        .then((res) => {
          if (cancelled || isRegistrationDirtyRef.current) return;
          if (res.patient) {
            setPersistedPatient(res.patient);
            applyPatientToForm(res.patient);
            setSavedSnapshot(buildSnapshotFromPatient(res.patient));
          }
        })
        .finally(() => {
          if (!cancelled) setIsLoadingFreshPatient(false);
        });
    } else {
      setPersistedPatient(null);
      setIsLoadingFreshPatient(false);
      setAnamnesisRecords([]);
      setAnthropometryMeasurements([]);
      setFullName('');
      setSocialName('');
      setDocumentCpf('');
      setDocumentRg('');
      setDocumentRgIssuer('');
      setBirthDate('');
      setGender('');
      setBiologicalSex('');
      setGenderIdentity('');
      setMaritalStatus('');
      setProfession('');
      setNationality('Brasileira');
      setNaturalness('');
      setPhone('');
      setWhatsapp('');
      setEmail('');
      setPostalCode('');
      setAddress('');
      setAddressNumber('');
      setComplement('');
      setNeighborhood('');
      setCity('');
      setState('');
      setBloodType('desconhecido');
      setWeightKg('');
      setHeightCm('');
      setAllergiesText('');
      setChronicDiseasesText('');
      setContinuousMedicationsText('');
      setHealthPlanType('particular');
      setHealthPlanOperator('');
      setHealthPlanNumber('');
      setHealthPlanValidity('');
      setHealthPlanCategory('');
      setCnsNumber('');
      setEmergencyContactName('');
      setEmergencyContactPhone('');
      setEmergencyContactKinship('');
      setLegalGuardianName('');
      setLegalGuardianCpf('');
      setLegalGuardianKinship('');
      setLegalGuardianPhone('');
      setOriginBranchId(defaultBranch);
      setSharingMode('model_b_shared');
      setAuthorizedBranchIds(branches.map((b) => b.id));
      setLgpdConsent(true);
      setAdministrativeNotes('');
      setSavedSnapshot(buildSnapshotFromPatient(null));
    }

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    existingPatient,
    defaultBranch,
    branches,
    clinicalPerms.canView,
    applyPatientToForm,
    buildSnapshotFromPatient,
    loadClinicalTabsData,
  ]);

  const currentSnapshot = useMemo(
    () =>
      serializePatientRegistrationSnapshot({
        fullName,
        socialName,
        documentCpf,
        documentRg,
        documentRgIssuer,
        birthDate,
        gender,
        biologicalSex,
        genderIdentity,
        maritalStatus,
        profession,
        nationality,
        naturalness,
        phone,
        whatsapp,
        email,
        postalCode,
        address,
        addressNumber,
        complement,
        neighborhood,
        city,
        state,
        bloodType,
        weightKg,
        heightCm,
        allergiesText,
        chronicDiseasesText,
        continuousMedicationsText,
        healthPlanType,
        healthPlanOperator,
        healthPlanNumber,
        healthPlanValidity,
        healthPlanCategory,
        cnsNumber,
        emergencyContactName,
        emergencyContactPhone,
        emergencyContactKinship,
        legalGuardianName,
        legalGuardianCpf,
        legalGuardianKinship,
        legalGuardianPhone,
        originBranchId,
        sharingMode,
        authorizedBranchIds,
        lgpdConsent,
        administrativeNotes,
      }),
    [
      fullName,
      socialName,
      documentCpf,
      documentRg,
      documentRgIssuer,
      birthDate,
      gender,
      biologicalSex,
      genderIdentity,
      maritalStatus,
      profession,
      nationality,
      naturalness,
      phone,
      whatsapp,
      email,
      postalCode,
      address,
      addressNumber,
      complement,
      neighborhood,
      city,
      state,
      bloodType,
      weightKg,
      heightCm,
      allergiesText,
      chronicDiseasesText,
      continuousMedicationsText,
      healthPlanType,
      healthPlanOperator,
      healthPlanNumber,
      healthPlanValidity,
      healthPlanCategory,
      cnsNumber,
      emergencyContactName,
      emergencyContactPhone,
      emergencyContactKinship,
      legalGuardianName,
      legalGuardianCpf,
      legalGuardianKinship,
      legalGuardianPhone,
      originBranchId,
      sharingMode,
      authorizedBranchIds,
      lgpdConsent,
      administrativeNotes,
    ]
  );

  const isRegistrationDirty = Boolean(savedSnapshot) && currentSnapshot !== savedSnapshot;
  isRegistrationDirtyRef.current = isRegistrationDirty;
  const closeGuard = resolvePatientModalCloseGuard({
    isRegistrationDirty,
    hasUnsavedAnamnesis,
  });

  if (!isOpen) return null;

  // Realtime calculated values
  const age = calculateAge(birthDate);
  const isMinor = age !== null && age < 18;
  const bmiInfo = calculateBmi(Number(weightKg), Number(heightCm));

  const cachedProfessionals = StorageService.getProfessionals();
  const activeProf =
    cachedProfessionals.find((p) => p.userProfileId === currentUser?.id) ||
    cachedProfessionals.find((p) => p.fullName === currentUser?.fullName) ||
    cachedProfessionals[0];
  const resolvedOrgId = persistedPatient?.organizationId || organization?.id || '';
  const resolvedBranchId =
    activeBranchId !== 'all'
      ? activeBranchId
      : persistedPatient?.originBranchId || originBranchId || branches[0]?.id || '';
  const resolvedProfId = activeProf?.id || currentUser?.id || '';
  const resolvedProfName =
    activeProf?.fullName || currentUser?.fullName || 'Profissional Responsável';
  const resolvedCouncil = activeProf?.councilNumber || '';

  const requestClose = () => {
    if (isSaving) return;
    if (closeGuard.requiresConfirmation) {
      setShowUnsavedConfirm(true);
      return;
    }
    onClose();
  };

  // Auto-fetch ViaCEP
  const handleCepSearch = async () => {
    setErrorMessage('');
    const clean = postalCode.replace(/\D/g, '');
    if (clean.length !== 8) {
      setErrorMessage('Informe um CEP válido com 8 dígitos para buscar o endereço.');
      return;
    }

    setIsLoadingCep(true);
    const data = await fetchAddressByCep(clean);
    setIsLoadingCep(false);

    if (data) {
      setAddress(data.logradouro || address);
      setNeighborhood(data.bairro || neighborhood);
      setCity(data.localidade || city);
      setState(data.uf || state);
    } else {
      setErrorMessage('CEP não localizado no serviço ViaCEP. Preencha o endereço manualmente.');
    }
  };

  const toggleBranchAuth = (id: string) => {
    if (authorizedBranchIds.includes(id)) {
      setAuthorizedBranchIds(authorizedBranchIds.filter((b) => b !== id));
    } else {
      setAuthorizedBranchIds([...authorizedBranchIds, id]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !canSubmitRegistration) return;
    setErrorMessage('');
    setSaveSuccessMessage('');

    if (!fullName.trim()) {
      setErrorMessage('O Nome Completo do paciente é obrigatório.');
      setMainArea('dados');
      setActiveTab('civil');
      return;
    }

    if (!documentCpf.trim()) {
      setErrorMessage('O CPF do paciente é obrigatório.');
      setMainArea('dados');
      setActiveTab('civil');
      return;
    }

    if (!validateCpf(documentCpf)) {
      setErrorMessage('O CPF informado é inválido de acordo com a validação da Receita Federal.');
      setMainArea('dados');
      setActiveTab('civil');
      return;
    }

    if (!phone.trim()) {
      setErrorMessage('O telefone do paciente é obrigatório.');
      setMainArea('dados');
      setActiveTab('address');
      return;
    }

    if (isMinor && (!legalGuardianName.trim() || !legalGuardianCpf.trim())) {
      setErrorMessage(
        'Paciente menor de 18 anos exige o cadastro do Nome e CPF do Responsável Legal.'
      );
      setMainArea('dados');
      setActiveTab('guardian');
      return;
    }

    const allergies = allergiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const chronicDiseases = chronicDiseasesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const continuousMedications = continuousMedicationsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const resolvedGender =
      biologicalSex === 'M'
        ? 'Masculino'
        : biologicalSex === 'F'
          ? 'Feminino'
          : biologicalSex === 'outro'
            ? 'Outro'
            : gender || 'N';

    const targetBase = persistedPatient || existingPatient || null;
    const wasAlreadyPersisted = Boolean(persistedPatient);

    const payload: Patient = {
      id: targetBase?.id || `pat_${Date.now()}`,
      organizationId: targetBase?.organizationId || organization.id || '',
      originBranchId: originBranchId || targetBase?.originBranchId || defaultBranch,
      fullName: fullName.trim(),
      socialName: socialName.trim() || undefined,
      documentCpf: formatCpf(documentCpf),
      documentRg: documentRg.trim() || undefined,
      documentRgIssuer: documentRgIssuer.trim() || undefined,
      birthDate: birthDate.trim(),
      gender: resolvedGender,
      biologicalSex: biologicalSex || undefined,
      genderIdentity: genderIdentity || undefined,
      maritalStatus: maritalStatus || undefined,
      profession: profession.trim() || undefined,
      nationality: nationality.trim() || undefined,
      naturalness: naturalness.trim() || undefined,
      phone: formatPhone(phone),
      whatsapp: whatsapp.trim() ? formatPhone(whatsapp) : formatPhone(phone),
      email: email.trim(),
      postalCode: postalCode.trim() ? formatCep(postalCode) : undefined,
      address: address.trim(),
      addressNumber: addressNumber.trim(),
      complement: complement.trim() || undefined,
      neighborhood: neighborhood.trim(),
      city: city.trim(),
      state: state.trim(),
      bloodType,
      weightKg: weightKg ? Number(weightKg) : undefined,
      heightCm: heightCm ? Number(heightCm) : undefined,
      calculatedBmi: bmiInfo?.bmi,
      allergies,
      chronicDiseases,
      continuousMedications,
      healthPlanType,
      healthPlanOperator: healthPlanType === 'convenio' ? healthPlanOperator.trim() : undefined,
      healthPlanNumber: healthPlanType === 'convenio' ? healthPlanNumber.trim() : undefined,
      healthPlanValidity: healthPlanType === 'convenio' ? healthPlanValidity : undefined,
      healthPlanCategory: healthPlanType === 'convenio' ? healthPlanCategory.trim() : undefined,
      cnsNumber: cnsNumber.trim() ? formatCns(cnsNumber) : undefined,
      emergencyContactName: emergencyContactName.trim() || undefined,
      emergencyContactPhone: emergencyContactPhone.trim()
        ? formatPhone(emergencyContactPhone)
        : undefined,
      emergencyContactKinship: emergencyContactKinship.trim() || undefined,
      legalGuardianName: legalGuardianName.trim() || undefined,
      legalGuardianCpf: legalGuardianCpf.trim() ? formatCpf(legalGuardianCpf) : undefined,
      legalGuardianKinship: legalGuardianKinship.trim() || undefined,
      legalGuardianPhone: legalGuardianPhone.trim() ? formatPhone(legalGuardianPhone) : undefined,
      lgpdConsent,
      lgpdConsentDate:
        targetBase?.lgpdConsentDate || (lgpdConsent ? new Date().toISOString() : undefined),
      administrativeNotes: administrativeNotes.trim() || undefined,
      sharingMode,
      authorizedBranchIds: sharingMode === 'model_b_shared' ? authorizedBranchIds : [originBranchId],
      createdAt: targetBase?.createdAt || new Date().toISOString(),
      isActive: targetBase ? targetBase.isActive : true,
    };

    setIsSaving(true);
    try {
      const res = await ClinicalCloudService.savePatientToCloud(payload);
      if (!res.success) {
        setErrorMessage(res.message || 'Erro ao gravar cadastro do paciente no banco de dados.');
        return;
      }

      const saved = res.patient || payload;
      setPersistedPatient(saved);
      applyPatientToForm(saved);
      setSavedSnapshot(buildSnapshotFromPatient(saved));
      onSaveSuccess(saved);

      if (!wasAlreadyPersisted) {
        setJustCreatedInSession(true);
        setSaveSuccessMessage(
          'Cadastro inicial do paciente salvo no Supabase! As abas Anamnese e Antropometria & Bioimpedância já estão liberadas para preenchimento.'
        );
        if (clinicalPerms.canView) {
          void loadClinicalTabsData(saved, false);
        }
      } else {
        setSaveSuccessMessage('Dados cadastrais do paciente atualizados com sucesso no banco de dados.');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Falha inesperada ao salvar cadastro do paciente.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const renderPrerequisiteBanner = (areaTitle: string) => (
    <div className="p-8 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-4 my-2">
      <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
        <Lock className="w-6 h-6" />
      </div>
      <div className="max-w-lg mx-auto space-y-1.5">
        <h4 className="text-sm font-bold text-slate-900">
          Salve os dados básicos do paciente para liberar {areaTitle}
        </h4>
        <p className="text-xs text-slate-600 leading-relaxed">
          Para vincular os registros clínicos com segurança ao prontuário no Supabase (ID único do
          paciente, isolamento entre clínicas e histórico íntegro), finalize primeiro o salvamento da
          aba <strong>Dados do Paciente</strong>. Todos os campos que você já preencheu permanecem
          preservados.
        </p>
      </div>
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => setMainArea('dados')}
          className="px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition inline-flex items-center gap-1.5"
        >
          <span>Ir para Dados do Paciente</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
      <div className="w-[96vw] max-w-6xl xl:max-w-[1340px] rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-4 sm:my-6 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-slate-900 text-white p-5 flex items-center justify-between shrink-0 gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-sky-500/20 text-sky-400 rounded-lg shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-white flex items-center gap-2 flex-wrap">
                <span className="truncate">
                  {persistedPatient
                    ? `${existingPatient ? 'Editar Cadastro' : 'Cadastro'} de ${persistedPatient.fullName}`
                    : 'Novo Paciente • Cadastro Completo & Avaliações Iniciais'}
                </span>
                {isLoadingFreshPatient && <Loader2 className="w-4 h-4 animate-spin text-sky-400" />}
                {isRegistrationDirty && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-400/40">
                    Alterações pendentes
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-400">
                Dados cadastrais, Anamnese Estruturada e Antropometria &amp; Bioimpedância sincronizados com o Prontuário Eletrônico
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Fechar janela de cadastro do paciente"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top-Level Functional Area Switcher (3 Areas) */}
        <div className="px-5 pt-3 border-b border-slate-200 bg-slate-100/80 flex items-center gap-2 text-xs font-bold overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setMainArea('dados')}
            className={`px-3.5 py-2 rounded-t-xl border-b-2 transition inline-flex items-center gap-2 whitespace-nowrap ${
              mainArea === 'dados'
                ? 'bg-white border-sky-600 text-sky-800 shadow-2xs'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Dados do Paciente</span>
            {isRegistrationDirty && (
              <span
                className="w-2 h-2 rounded-full bg-amber-500"
                title="Existem alterações cadastrais não salvas"
              />
            )}
          </button>

          {clinicalPerms.canView && (
            <>
              <button
                type="button"
                onClick={() => setMainArea('anamnesis')}
                className={`px-3.5 py-2 rounded-t-xl border-b-2 transition inline-flex items-center gap-2 whitespace-nowrap ${
                  mainArea === 'anamnesis'
                    ? 'bg-white border-sky-600 text-sky-800 shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>Anamnese</span>
                {persistedPatient ? (
                  <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full text-[10px]">
                    {anamnesisRecords.length}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-semibold">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Após salvar</span>
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setMainArea('anthropometry')}
                className={`px-3.5 py-2 rounded-t-xl border-b-2 transition inline-flex items-center gap-2 whitespace-nowrap ${
                  mainArea === 'anthropometry'
                    ? 'bg-white border-sky-600 text-sky-800 shadow-2xs'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Scale className="w-4 h-4" />
                <span>Antropometria &amp; Bioimpedância</span>
                {persistedPatient ? (
                  <span className="px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded-full text-[10px]">
                    {anthropometryMeasurements.length}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-semibold">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Após salvar</span>
                  </span>
                )}
              </button>
            </>
          )}
        </div>

        {/* Inactive Patient Status Notice */}
        {persistedPatient && persistedPatient.isActive === false && (
          <div className="p-3 bg-slate-100 border-b border-slate-300 text-xs text-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-700 text-white text-[10px] font-extrabold uppercase tracking-wider">
                INATIVO
              </span>
              <span>
                Paciente inativo: a edição cadastral preserva os dados, mas novas avaliações clínicas permanecem bloqueadas até reativação autorizada.
              </span>
            </div>
          </div>
        )}

        {/* Success Feedback Banner */}
        {saveSuccessMessage && (
          <div className="p-3 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-medium">{saveSuccessMessage}</span>
            </div>
            {persistedPatient && clinicalPerms.canView && mainArea === 'dados' && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setMainArea('anamnesis')}
                  className="px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg transition"
                >
                  {justCreatedInSession ? 'Preencher Anamnese' : 'Ir para Anamnese'}
                </button>
                <button
                  type="button"
                  onClick={() => setMainArea('anthropometry')}
                  className="px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg transition"
                >
                  {justCreatedInSession
                    ? 'Preencher Antropometria / Bioimpedância'
                    : 'Ir para Antropometria'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Error Banner */}
        {errorMessage && (
          <div className="p-3 bg-rose-50 border-b border-rose-200 text-xs text-rose-700 flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* =========================================================================
            AREA 1: DADOS DO PACIENTE (6 SUB-ABAS PRESERVADAS)
            ========================================================================= */}
        {mainArea === 'dados' && (
          <>
            {/* Section Sub-Tabs */}
            <div className="px-5 pt-3 border-b border-slate-200 bg-slate-50 flex gap-2 text-xs font-semibold overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('civil')}
                className={`pb-2.5 px-2 border-b-2 transition whitespace-nowrap ${
                  activeTab === 'civil'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                1. Identificação Civil
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('address')}
                className={`pb-2.5 px-2 border-b-2 transition whitespace-nowrap ${
                  activeTab === 'address'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                2. Contato &amp; Endereço
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('clinical')}
                className={`pb-2.5 px-2 border-b-2 transition whitespace-nowrap ${
                  activeTab === 'clinical'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                3. Triagem &amp; Alergias
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('insurance')}
                className={`pb-2.5 px-2 border-b-2 transition whitespace-nowrap ${
                  activeTab === 'insurance'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                4. Convênio / CNS
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('guardian')}
                className={`pb-2.5 px-2 border-b-2 transition whitespace-nowrap ${
                  activeTab === 'guardian'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                5. Responsável &amp; Emergência{' '}
                {isMinor && <span className="text-rose-600 font-bold">*</span>}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sharing')}
                className={`pb-2.5 px-2 border-b-2 transition whitespace-nowrap ${
                  activeTab === 'sharing'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                6. LGPD &amp; Filiais
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* TAB 1: IDENTIFICAÇÃO CIVIL */}
              {activeTab === 'civil' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nome Completo (Certidão / RG) *
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ex: Camila Albuquerque"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nome Social (Resolução CFM nº 2.299/2021 &amp; SUS)
                      </label>
                      <input
                        type="text"
                        value={socialName}
                        onChange={(e) => setSocialName(e.target.value)}
                        placeholder="Nome pelo qual o paciente prefere ser chamado"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        CPF (Validação da Receita Federal) *
                      </label>
                      <input
                        type="text"
                        required
                        value={documentCpf}
                        onChange={(e) => setDocumentCpf(formatCpf(e.target.value))}
                        placeholder="000.000.000-00"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Número do RG
                      </label>
                      <input
                        type="text"
                        value={documentRg}
                        onChange={(e) => setDocumentRg(e.target.value)}
                        placeholder="Ex: 28.910.450-8"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Órgão Emissor / UF
                      </label>
                      <input
                        type="text"
                        value={documentRgIssuer}
                        onChange={(e) => setDocumentRgIssuer(e.target.value)}
                        placeholder="Ex: SSP/SP, DETRAN/RJ"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Data de Nascimento {!persistedPatient && '*'}{' '}
                        {age !== null && <span className="text-sky-700">({age} anos)</span>}
                      </label>
                      <input
                        type="date"
                        required={!persistedPatient}
                        value={birthDate}
                        onChange={(e) => setBirthDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Sexo Biológico (Prontuário)
                      </label>
                      <select
                        value={biologicalSex}
                        onChange={(e) => setBiologicalSex(e.target.value as '' | 'M' | 'F' | 'outro')}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      >
                        <option value="">Não informado</option>
                        <option value="F">Feminino</option>
                        <option value="M">Masculino</option>
                        <option value="outro">Intersexo / Outro</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Identidade de Gênero
                      </label>
                      <select
                        value={genderIdentity}
                        onChange={(e) => setGenderIdentity(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      >
                        <option value="">Não informado</option>
                        <option value="Mulher cis">Mulher cis</option>
                        <option value="Homem cis">Homem cis</option>
                        <option value="Mulher trans">Mulher trans</option>
                        <option value="Homem trans">Homem trans</option>
                        <option value="Não-binário">Não-binário</option>
                        <option value="Outro">Outro</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Estado Civil
                      </label>
                      <select
                        value={maritalStatus}
                        onChange={(e) =>
                          setMaritalStatus(
                            e.target.value as
                              | ''
                              | 'solteiro'
                              | 'casado'
                              | 'uniao_estavel'
                              | 'divorciado'
                              | 'viuvo'
                              | 'outro'
                          )
                        }
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      >
                        <option value="">Não informado</option>
                        <option value="solteiro">Solteiro(a)</option>
                        <option value="casado">Casado(a)</option>
                        <option value="uniao_estavel">União Estável</option>
                        <option value="divorciado">Divorciado(a)</option>
                        <option value="viuvo">Viúvo(a)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Profissão / Ocupação
                      </label>
                      <input
                        type="text"
                        value={profession}
                        onChange={(e) => setProfession(e.target.value)}
                        placeholder="Ex: Arquiteta, Engenheiro"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Naturalidade (Cidade/UF)
                      </label>
                      <input
                        type="text"
                        value={naturalness}
                        onChange={(e) => setNaturalness(e.target.value)}
                        placeholder="Ex: Rio de Janeiro/RJ"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: CONTATO E ENDEREÇO (COM VIACEP) */}
              {activeTab === 'address' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Telefone Celular / Chamadas *
                      </label>
                      <input
                        type="text"
                        required
                        value={phone}
                        onChange={(e) => setPhone(formatPhone(e.target.value))}
                        placeholder="(11) 98765-4321"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        WhatsApp (Para Lembretes)
                      </label>
                      <input
                        type="text"
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(formatPhone(e.target.value))}
                        placeholder="(11) 98765-4321"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        E-mail do Paciente
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="paciente@email.com"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>

                  {/* Endereço com Busca Automática ViaCEP */}
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <div className="flex items-end gap-3">
                      <div className="flex-1 max-w-xs">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          CEP (Busca Automática)
                        </label>
                        <input
                          type="text"
                          value={postalCode}
                          onChange={(e) => setPostalCode(formatCep(e.target.value))}
                          placeholder="00000-000"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleCepSearch}
                        disabled={isLoadingCep}
                        className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                      >
                        {isLoadingCep ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5" />
                        )}
                        <span>Buscar ViaCEP</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Logradouro / Rua
                        </label>
                        <input
                          type="text"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Ex: Rua Pedroso Alvarenga"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Número</label>
                        <input
                          type="text"
                          value={addressNumber}
                          onChange={(e) => setAddressNumber(e.target.value)}
                          placeholder="1120"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Complemento
                        </label>
                        <input
                          type="text"
                          value={complement}
                          onChange={(e) => setComplement(e.target.value)}
                          placeholder="Apto 142, Bloco B"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Bairro</label>
                        <input
                          type="text"
                          value={neighborhood}
                          onChange={(e) => setNeighborhood(e.target.value)}
                          placeholder="Itaim Bibi"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1">
                        <div className="col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Cidade
                          </label>
                          <input
                            type="text"
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">UF</label>
                          <input
                            type="text"
                            value={state}
                            onChange={(e) => setState(e.target.value.toUpperCase())}
                            maxLength={2}
                            className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white text-center font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: CLÍNICO, TRIAGEM & ALERGIAS */}
              {activeTab === 'clinical' && (
                <div className="space-y-4">
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <span className="text-xs font-bold text-slate-900 block">
                      Antropometria de Triagem &amp; Biometria
                    </span>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tipo Sanguíneo
                        </label>
                        <select
                          value={bloodType}
                          onChange={(e) =>
                            setBloodType(
                              e.target.value as
                                | 'A+'
                                | 'A-'
                                | 'B+'
                                | 'B-'
                                | 'AB+'
                                | 'AB-'
                                | 'O+'
                                | 'O-'
                                | 'desconhecido'
                            )
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-bold"
                        >
                          <option value="desconhecido">Não Informado</option>
                          <option value="A+">A+</option>
                          <option value="A-">A-</option>
                          <option value="B+">B+</option>
                          <option value="B-">B-</option>
                          <option value="AB+">AB+</option>
                          <option value="AB-">AB-</option>
                          <option value="O+">O+</option>
                          <option value="O-">O-</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Peso (kg)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={weightKg}
                          onChange={(e) => setWeightKg(e.target.value)}
                          placeholder="Ex: 68.5"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-bold"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Altura (cm)
                        </label>
                        <input
                          type="number"
                          value={heightCm}
                          onChange={(e) => setHeightCm(e.target.value)}
                          placeholder="Ex: 165"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-bold"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          IMC Calculado
                        </label>
                        <div className="px-3 py-2 text-xs border border-sky-300 rounded-lg bg-sky-50 text-sky-900 font-bold">
                          {bmiInfo ? `${bmiInfo.bmi} (${bmiInfo.classification})` : 'Aguardando peso/altura'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ALERGIAS (ALERTA VERMELHO) */}
                  <div className="p-4 bg-rose-50 rounded-xl border border-rose-300 space-y-2">
                    <label className="block text-xs font-black text-rose-900 uppercase tracking-wide flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      <span>
                        Alergias Medicamentosas &amp; Alimentares (Destaque em Alerta Vermelho no Prontuário)
                      </span>
                    </label>
                    <input
                      type="text"
                      value={allergiesText}
                      onChange={(e) => setAllergiesText(e.target.value)}
                      placeholder="Ex: Dipirona (Edema Labial), Sulfa, Frutos do Mar, Penicilina (separe por vírgula)"
                      className="w-full px-3 py-2 text-xs border border-rose-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-rose-500 font-semibold text-rose-900"
                    />
                    <span className="text-[11px] text-rose-700 block">
                      * Todo medicamento ou alérgeno listado aqui gerará um alerta visual destacado no topo de qualquer evolução médica.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Comorbidades &amp; Doenças Crônicas Conhecidas
                    </label>
                    <textarea
                      rows={2}
                      value={chronicDiseasesText}
                      onChange={(e) => setChronicDiseasesText(e.target.value)}
                      placeholder="Ex: Lipedema Estágio II, Hipertensão Arterial, Diabetes Tipo 2, Hipotireoidismo de Hashimoto"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Medicamentos de Uso Contínuo &amp; Suplementação Atual
                    </label>
                    <textarea
                      rows={2}
                      value={continuousMedicationsText}
                      onChange={(e) => setContinuousMedicationsText(e.target.value)}
                      placeholder="Ex: Coenzima Q10 200mg, Losartana 50mg, Levotiroxina 50mcg, Magnésio Dimalato"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
              )}

              {/* TAB 4: CONVÊNIO & CARTÃO NACIONAL DE SAÚDE (CNS) */}
              {activeTab === 'insurance' && (
                <div className="space-y-4">
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <span className="text-xs font-bold text-slate-900 block">
                      Modalidade de Pagamento / Atendimento
                    </span>

                    <div className="grid grid-cols-2 gap-3">
                      <label
                        className={`p-3 rounded-lg border text-xs cursor-pointer transition ${
                          healthPlanType === 'particular'
                            ? 'bg-white border-sky-500 shadow-xs'
                            : 'bg-white/60 border-slate-200'
                        }`}
                      >
                        <input
                          type="radio"
                          name="healthPlanType"
                          checked={healthPlanType === 'particular'}
                          onChange={() => setHealthPlanType('particular')}
                          className="text-sky-600 mr-2"
                        />
                        <strong className="text-slate-800">
                          Particular (Desembolso Direto / Reembolso)
                        </strong>
                      </label>

                      <label
                        className={`p-3 rounded-lg border text-xs cursor-pointer transition ${
                          healthPlanType === 'convenio'
                            ? 'bg-white border-sky-500 shadow-xs'
                            : 'bg-white/60 border-slate-200'
                        }`}
                      >
                        <input
                          type="radio"
                          name="healthPlanType"
                          checked={healthPlanType === 'convenio'}
                          onChange={() => setHealthPlanType('convenio')}
                          className="text-sky-600 mr-2"
                        />
                        <strong className="text-slate-800">Plano de Saúde / Convênio Médico</strong>
                      </label>
                    </div>
                  </div>

                  {healthPlanType === 'convenio' && (
                    <div className="p-4 bg-sky-50/50 rounded-xl border border-sky-200 space-y-3">
                      <span className="text-xs font-bold text-sky-950 block">Dados do Plano de Saúde</span>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Operadora do Convênio *
                          </label>
                          <input
                            type="text"
                            value={healthPlanOperator}
                            onChange={(e) => setHealthPlanOperator(e.target.value)}
                            placeholder="Ex: Bradesco Saúde, Unimed, Amil, SulAmérica"
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Número da Carteirinha *
                          </label>
                          <input
                            type="text"
                            value={healthPlanNumber}
                            onChange={(e) => setHealthPlanNumber(e.target.value)}
                            placeholder="0000 0000 0000 0000"
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Validade da Carteira
                          </label>
                          <input
                            type="date"
                            value={healthPlanValidity}
                            onChange={(e) => setHealthPlanValidity(e.target.value)}
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Categoria do Plano
                          </label>
                          <input
                            type="text"
                            value={healthPlanCategory}
                            onChange={(e) => setHealthPlanCategory(e.target.value)}
                            placeholder="Ex: Top Nacional, Especial, Apartamento"
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      CNS - Cartão Nacional de Saúde (Padrão SUS / ConecteSUS)
                    </label>
                    <input
                      type="text"
                      value={cnsNumber}
                      onChange={(e) => setCnsNumber(formatCns(e.target.value))}
                      placeholder="7000 0000 0000 0000 (15 dígitos)"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                    />
                  </div>
                </div>
              )}

              {/* TAB 5: RESPONSÁVEL LEGAL & CONTATO DE EMERGÊNCIA */}
              {activeTab === 'guardian' && (
                <div className="space-y-4">
                  {isMinor && (
                    <div className="p-3 bg-amber-50 rounded-xl border border-amber-300 text-xs text-amber-900 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Atenção (Menor de 18 Anos):</strong> O paciente possui {age} anos.
                        Segundo a legislação civil e as normas éticas do CFM, o cadastro dos dados do
                        responsável legal é obrigatório.
                      </div>
                    </div>
                  )}

                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <span className="text-xs font-bold text-slate-900 block">
                      Responsável Legal (Obrigatório para Menores ou Incapazes)
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nome do Responsável Legal{' '}
                          {isMinor && <span className="text-rose-600">*</span>}
                        </label>
                        <input
                          type="text"
                          value={legalGuardianName}
                          onChange={(e) => setLegalGuardianName(e.target.value)}
                          placeholder="Nome do pai, mãe ou tutor legal"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          CPF do Responsável Legal{' '}
                          {isMinor && <span className="text-rose-600">*</span>}
                        </label>
                        <input
                          type="text"
                          value={legalGuardianCpf}
                          onChange={(e) => setLegalGuardianCpf(formatCpf(e.target.value))}
                          placeholder="000.000.000-00"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Parentesco / Vínculo
                        </label>
                        <input
                          type="text"
                          value={legalGuardianKinship}
                          onChange={(e) => setLegalGuardianKinship(e.target.value)}
                          placeholder="Mãe, Pai, Curador(a), Tutor(a)"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Telefone do Responsável
                        </label>
                        <input
                          type="text"
                          value={legalGuardianPhone}
                          onChange={(e) => setLegalGuardianPhone(formatPhone(e.target.value))}
                          placeholder="(11) 98765-4321"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <span className="text-xs font-bold text-slate-900 block">
                      Contato de Emergência (Em caso de intercorrências clínicas)
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nome do Contato
                        </label>
                        <input
                          type="text"
                          value={emergencyContactName}
                          onChange={(e) => setEmergencyContactName(e.target.value)}
                          placeholder="Ex: Felipe Albuquerque"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Parentesco / Relação
                        </label>
                        <input
                          type="text"
                          value={emergencyContactKinship}
                          onChange={(e) => setEmergencyContactKinship(e.target.value)}
                          placeholder="Esposo(a), Irmão(ã)"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Telefone para Recado / Emergência
                        </label>
                        <input
                          type="text"
                          value={emergencyContactPhone}
                          onChange={(e) => setEmergencyContactPhone(formatPhone(e.target.value))}
                          placeholder="(11) 98144-5577"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: LGPD & COMPARTILHAMENTO MULTIUNIDADE */}
              {activeTab === 'sharing' && (
                <div className="space-y-4">
                  <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-300 space-y-2">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lgpdConsent}
                        onChange={(e) => setLgpdConsent(e.target.checked)}
                        className="w-4 h-4 text-emerald-600 rounded mt-0.5"
                      />
                      <div className="text-xs text-emerald-950">
                        <span className="font-bold block">
                          Consentimento de Tratamento de Dados Pessoais Sensíveis de Saúde (LGPD Art. 11, II)
                        </span>
                        <span className="text-[11px] text-emerald-800 block mt-0.5">
                          O paciente autoriza expressamente a clínica a armazenar e processar seus dados clínicos para fins de tutela de saúde, diagnóstico, prescrição médica e histórico de prontuário eletrônico.
                        </span>
                      </div>
                    </label>

                    {persistedPatient?.lgpdConsentDate && (
                      <span className="text-[10px] text-emerald-700 block pt-1">
                        Aceite registrado em:{' '}
                        {new Date(persistedPatient.lgpdConsentDate).toLocaleString('pt-BR')}
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Filial de Referência / Origem do Paciente *
                    </label>
                    <select
                      value={originBranchId}
                      onChange={(e) => setOriginBranchId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 font-semibold"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.city}/{b.state})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <span className="text-xs font-bold text-slate-900 block">
                      Política de Compartilhamento entre Unidades da Clínica
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label
                        className={`p-3 rounded-xl border text-xs cursor-pointer transition ${
                          sharingMode === 'model_b_shared'
                            ? 'bg-white border-sky-500 shadow-xs'
                            : 'bg-white/60 border-slate-200'
                        }`}
                      >
                        <input
                          type="radio"
                          name="sharingPolicy"
                          checked={sharingMode === 'model_b_shared'}
                          onChange={() => setSharingMode('model_b_shared')}
                          className="text-sky-600 mr-2"
                        />
                        <strong className="text-slate-800">Modelo B: Compartilhado</strong>
                        <p className="mt-1 text-[11px] text-slate-500 pl-5">
                          Permite atendimento e visualização do prontuário em filiais autorizadas.
                        </p>
                      </label>

                      <label
                        className={`p-3 rounded-xl border text-xs cursor-pointer transition ${
                          sharingMode === 'model_a_exclusive'
                            ? 'bg-white border-sky-500 shadow-xs'
                            : 'bg-white/60 border-slate-200'
                        }`}
                      >
                        <input
                          type="radio"
                          name="sharingPolicy"
                          checked={sharingMode === 'model_a_exclusive'}
                          onChange={() => setSharingMode('model_a_exclusive')}
                          className="text-sky-600 mr-2"
                        />
                        <strong className="text-slate-800">Modelo A: Exclusivo</strong>
                        <p className="mt-1 text-[11px] text-slate-500 pl-5">
                          Isolamento estrito dos dados na filial de referência.
                        </p>
                      </label>
                    </div>

                    {sharingMode === 'model_b_shared' && (
                      <div className="pt-2">
                        <span className="text-[11px] font-semibold text-slate-700 block mb-1">
                          Filiais com Acesso Autorizado ao Prontuário:
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {branches.map((b) => (
                            <label
                              key={b.id}
                              className="flex items-center gap-1.5 text-xs text-slate-700 bg-white px-2.5 py-1 rounded-md border border-slate-200 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={authorizedBranchIds.includes(b.id)}
                                onChange={() => toggleBranchAuth(b.id)}
                                className="text-sky-600 rounded"
                              />
                              <span>{b.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Observações Administrativas / Alertas de Recepção
                    </label>
                    <textarea
                      rows={2}
                      value={administrativeNotes}
                      onChange={(e) => setAdministrativeNotes(e.target.value)}
                      placeholder="Ex: Encaminhada por médico parceiro, exige recibo discriminado para reembolso."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200">
                <span className="text-[11px] text-slate-400">
                  {persistedPatient && !canSubmitRegistration
                    ? 'Cadastro inicial salvo. Você já pode registrar Anamnese e Antropometria & Bioimpedância nas abas acima.'
                    : '* Campos com asterisco são obrigatórios perante a legislação de saúde.'}
                </span>

                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={requestClose}
                    className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition disabled:opacity-50"
                  >
                    {persistedPatient && !isRegistrationDirty ? 'Fechar' : 'Cancelar'}
                  </button>
                  {canSubmitRegistration && (
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="px-5 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {isSaving
                          ? 'Salvando no Banco...'
                          : persistedPatient
                            ? 'Salvar Dados do Paciente'
                            : 'Salvar Cadastro do Paciente'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          </>
        )}

        {/* =========================================================================
            AREA 2: ANAMNESE ESTRUTURADA (REUSO INTEGRAL DO PEP)
            ========================================================================= */}
        {mainArea === 'anamnesis' && clinicalPerms.canView && (
          <div className="p-6 overflow-y-auto flex-1 space-y-4">
            {!persistedPatient ? (
              renderPrerequisiteBanner('a Anamnese Estruturada')
            ) : (
              <>
                {isLoadingClinical && (
                  <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-800 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
                    <span>Sincronizando histórico de anamnese do paciente...</span>
                  </div>
                )}
                {clinicalLoadError && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>{clinicalLoadError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadClinicalTabsData(persistedPatient, false)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-amber-300 rounded-lg hover:bg-amber-100 inline-flex items-center gap-1 shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Tentar novamente</span>
                    </button>
                  </div>
                )}
                <StructuredAnamnesisTab
                  patient={persistedPatient}
                  organizationId={resolvedOrgId}
                  branchId={resolvedBranchId}
                  professionalId={resolvedProfId}
                  professionalName={resolvedProfName}
                  professionalCouncil={resolvedCouncil}
                  anamnesisRecords={anamnesisRecords}
                  canCreate={clinicalPerms.canCreate}
                  canEdit={clinicalPerms.canEdit}
                  canSign={clinicalPerms.canSignOnCreate}
                  canSignExisting={clinicalPerms.canSignOnEdit}
                  onDirtyChange={setHasUnsavedAnamnesis}
                  onRefreshBundle={() => loadClinicalTabsData(persistedPatient, true)}
                  onEditPatientRegistration={
                    canEditPatient
                      ? () => {
                          setMainArea('dados');
                          setActiveTab('clinical');
                        }
                      : undefined
                  }
                  onPrintAnamnesis={(entry) =>
                    setPrintableDoc({
                      type: 'anamnesis',
                      data: entry,
                      patient: persistedPatient,
                    })
                  }
                />
              </>
            )}
          </div>
        )}

        {/* =========================================================================
            AREA 3: ANTROPOMETRIA & BIOIMPEDÂNCIA (REUSO INTEGRAL DO PEP)
            ========================================================================= */}
        {mainArea === 'anthropometry' && clinicalPerms.canView && (
          <div className="p-6 overflow-y-auto flex-1 space-y-4">
            {!persistedPatient ? (
              renderPrerequisiteBanner('Antropometria & Bioimpedância')
            ) : (
              <>
                {isLoadingClinical && (
                  <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-800 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 shrink-0" />
                    <span>Sincronizando histórico de antropometria e bioimpedância...</span>
                  </div>
                )}
                {clinicalLoadError && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>{clinicalLoadError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadClinicalTabsData(persistedPatient, false)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-amber-300 rounded-lg hover:bg-amber-100 inline-flex items-center gap-1 shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Tentar novamente</span>
                    </button>
                  </div>
                )}
                <AnthropometryBioimpedanceTab
                  patient={persistedPatient}
                  organizationId={resolvedOrgId}
                  branchId={resolvedBranchId}
                  professionalId={resolvedProfId}
                  professionalName={resolvedProfName}
                  measurements={anthropometryMeasurements}
                  canCreate={clinicalPerms.canCreate}
                  canEdit={clinicalPerms.canEdit}
                  onRefreshBundle={() => loadClinicalTabsData(persistedPatient, true)}
                  onPrintHistory={(orderedMeasurements) =>
                    setPrintableDoc({
                      type: 'anthropometry_history',
                      data: {
                        branchId: resolvedBranchId,
                        patient: persistedPatient,
                        measurements: orderedMeasurements,
                      },
                    })
                  }
                />
              </>
            )}
          </div>
        )}

        {/* Footer Bar when viewing clinical tabs */}
        {mainArea !== 'dados' && (
          <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] text-slate-500">
              Os registros de Anamnese, Antropometria e Bioimpedância são compartilhados em tempo real com o Prontuário Eletrônico (PEP).
            </span>
            <button
              type="button"
              onClick={requestClose}
              className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl transition"
            >
              Fechar
            </button>
          </div>
        )}
      </div>

      {/* Unsaved Changes Confirmation Modal (In-App, zero browser dialogs) */}
      {showUnsavedConfirm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 space-y-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Descartar alterações não salvas?
                  </h4>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Existem alterações pendentes em{' '}
                    <strong>
                      {closeGuard.dirtyAreas
                        .map((a) => (a === 'dados' ? 'Dados do Paciente' : 'Anamnese'))
                        .join(' e ')}
                    </strong>
                    . Se você fechar agora, essas alterações não salvas serão perdidas.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUnsavedConfirm(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
                >
                  Continuar editando
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowUnsavedConfirm(false);
                    onClose();
                  }}
                  className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition"
                >
                  Descartar e fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Print Modal for Anamnesis & Anthropometry History */}
      <DocumentPrintModal
        isOpen={Boolean(printableDoc)}
        onClose={() => setPrintableDoc(null)}
        document={printableDoc}
      />
    </div>
  );
};
