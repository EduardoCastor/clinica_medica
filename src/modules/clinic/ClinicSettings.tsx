import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  MapPin,
  Plus,
  Check,
  Save,
  DoorClosed,
  Trash2,
  Globe,
  Copy,
  Server,
  Calendar,
  Link2,
  MessageCircle,
  RefreshCw,
  Upload,
  AlertCircle,
  Edit3,
  Loader2,
  X,
  ShieldCheck,
  ExternalLink,
  Unlink,
  CheckCircle2,
} from 'lucide-react';
import { useTenant } from '../../contexts/TenantContext';
import {
  Branch,
  Room,
  ClinicDomain,
  GoogleCalendarIntegration,
  ProfessionalGoogleCalendar,
} from '../../types';
import { StorageService } from '../../services/storage';
import { hasCloudBackend } from '../../services/supabaseClient';
import {
  uploadClinicLogoToStorage,
  removeClinicLogo,
  validateClinicLogoFile,
  isValidExternalLogoUrl,
} from '../../services/clinicBrandingService';
import {
  DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE,
  DEFAULT_N8N_WEBHOOK_AGENDAMENTO,
} from '../../services/n8nService';
import {
  checkMegaapiConnectionStatus,
  MegaapiConnectionResult,
  normalizeMegaapiBaseUrl,
} from '../../services/megaApiService';
import {
  GoogleCalendarService,
  maskCalendarIdForDisplay,
} from '../../services/googleCalendarService';

export const ClinicSettings: React.FC = () => {
  const { clinic, organization, updateClinic, branches, refreshData, refreshClinicFromCloud } =
    useTenant();
  const [rooms, setRooms] = useState<Room[]>(StorageService.getRooms());
  const [domains, setDomains] = useState<ClinicDomain[]>(StorageService.getDomainsByClinic(clinic.id));
  const [copiedDomain, setCopiedDomain] = useState<string | null>(null);
  const [roomSaveError, setRoomSaveError] = useState<string | null>(null);

  const [legalName, setLegalName] = useState(clinic.legalName);
  const [tradeName, setTradeName] = useState(clinic.tradeName);
  const [documentNumber, setDocumentNumber] = useState(clinic.documentNumber);
  const [municipalRegistration, setMunicipalRegistration] = useState(clinic.municipalRegistration || '');
  const [email, setEmail] = useState(clinic.email);
  const [phone, setPhone] = useState(clinic.phone);
  const [whatsapp, setWhatsapp] = useState(clinic.whatsapp);
  const [institutionalBio, setInstitutionalBio] = useState(clinic.institutionalBio);
  const [logoUrl, setLogoUrl] = useState(clinic.logoUrl || '');
  const [n8nWebhookDisponibilidade, setN8nWebhookDisponibilidade] = useState(
    clinic.n8nWebhookDisponibilidade || DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE
  );
  const [n8nWebhookAgendamento, setN8nWebhookAgendamento] = useState(
    clinic.n8nWebhookAgendamento || DEFAULT_N8N_WEBHOOK_AGENDAMENTO
  );
  const [megaapiInstanceUrl, setMegaapiInstanceUrl] = useState(clinic.megaapiInstanceUrl || '');
  const [megaapiInstanceKey, setMegaapiInstanceKey] = useState(clinic.megaapiInstanceKey || '');
  const [megaapiToken, setMegaapiToken] = useState(clinic.megaapiToken || '');
  const [autoSelectProfessional, setAutoSelectProfessional] = useState<boolean>(
    Boolean(clinic.autoSelectProfessional)
  );
  const [megaapiStatus, setMegaapiStatus] = useState<MegaapiConnectionResult | null>(null);
  const [isTestingMegaapi, setIsTestingMegaapi] = useState(false);

  const [activeSection, setActiveSection] = useState<'geral' | 'integracoes'>(() => {
    if (typeof window === 'undefined') return 'geral';
    const params = new URLSearchParams(window.location.search);
    return params.get('gcal_tab') === 'settings' || params.has('gcal_oauth')
      ? 'integracoes'
      : 'geral';
  });
  const [isSaved, setIsSaved] = useState(false);
  const [isSavingClinic, setIsSavingClinic] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  // Google Agenda Multi-Tenant State
  const [googleIntegration, setGoogleIntegration] = useState<GoogleCalendarIntegration | null>(
    null
  );
  const [profGoogleCalendars, setProfGoogleCalendars] = useState<ProfessionalGoogleCalendar[]>([]);
  const [googleCentralEmailInput, setGoogleCentralEmailInput] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleBusyAction, setGoogleBusyAction] = useState<string | null>(null);
  const [googleFeedback, setGoogleFeedback] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [pendingGoogleAuthUrl, setPendingGoogleAuthUrl] = useState<string | null>(null);
  const [confirmDisconnectGoogle, setConfirmDisconnectGoogle] = useState(false);

  // Logo upload & preview states
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [logoPreviewObjectUrl, setLogoPreviewObjectUrl] = useState<string | null>(null);
  const [logoPreviewError, setLogoPreviewError] = useState(false);
  const [logoFeedback, setLogoFeedback] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  // Branch Create / Edit Modal State
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [branchDocumentNumber, setBranchDocumentNumber] = useState('');
  const [branchCity, setBranchCity] = useState('');
  const [branchState, setBranchState] = useState('RJ');
  const [branchPostalCode, setBranchPostalCode] = useState('');
  const [branchStreet, setBranchStreet] = useState('');
  const [branchNumber, setBranchNumber] = useState('');
  const [branchComplement, setBranchComplement] = useState('');
  const [branchNeighborhood, setBranchNeighborhood] = useState('');
  const [branchPhone, setBranchPhone] = useState('');
  const [branchWhatsapp, setBranchWhatsapp] = useState('');
  const [branchEmail, setBranchEmail] = useState('');
  const [branchWeekdayHours, setBranchWeekdayHours] = useState('08:00 às 18:00');
  const [branchSaturdayHours, setBranchSaturdayHours] = useState('');
  const [branchSharing, setBranchSharing] = useState<'model_a' | 'model_b'>('model_b');
  const [branchIsActive, setBranchIsActive] = useState(true);
  const [isSavingBranch, setIsSavingBranch] = useState(false);
  const [branchSaveError, setBranchSaveError] = useState<string | null>(null);
  const [branchSaveSuccess, setBranchSaveSuccess] = useState<string | null>(null);

  // New Room Modal State
  const [isNewRoomOpen, setIsNewRoomOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomBranchId, setRoomBranchId] = useState(branches[0]?.id || '');

  // Keep form fields synchronized whenever hydrated clinic/organization/branches update
  useEffect(() => {
    setLegalName(clinic.legalName || '');
    setTradeName(clinic.tradeName || '');
    setDocumentNumber(clinic.documentNumber || '');
    setMunicipalRegistration(clinic.municipalRegistration || '');
    setEmail(clinic.email || '');
    setPhone(clinic.phone || '');
    setWhatsapp(clinic.whatsapp || '');
    setInstitutionalBio(clinic.institutionalBio || '');
    setN8nWebhookDisponibilidade(
      clinic.n8nWebhookDisponibilidade || DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE
    );
    setN8nWebhookAgendamento(
      clinic.n8nWebhookAgendamento || DEFAULT_N8N_WEBHOOK_AGENDAMENTO
    );
    setMegaapiInstanceUrl(clinic.megaapiInstanceUrl || '');
    setMegaapiInstanceKey(clinic.megaapiInstanceKey || '');
    setMegaapiToken(clinic.megaapiToken || '');
    setAutoSelectProfessional(Boolean(clinic.autoSelectProfessional));

    if (!isUploadingLogo) {
      setLogoUrl(clinic.logoUrl || '');
      setLogoPreviewError(false);
    }
    setRooms(StorageService.getRooms());
    setDomains(StorageService.getDomainsByClinic(clinic.id));

    const loadGoogleStatus = async () => {
      if (!organization.id) return;
      setGoogleLoading(true);
      const res = await GoogleCalendarService.fetchStatus(organization.id);
      setGoogleIntegration(res.integration);
      setProfGoogleCalendars(res.professionalCalendars);
      if (res.integration?.googleAccountEmail) {
        setGoogleCentralEmailInput(res.integration.googleAccountEmail);
      } else if (!googleCentralEmailInput && clinic.email) {
        setGoogleCentralEmailInput(clinic.email);
      }
      setGoogleLoading(false);
    };
    void loadGoogleStatus();
  }, [clinic, organization.id, branches, isUploadingLogo]);

  useEffect(() => {
    if (typeof window === 'undefined' || !organization.id) return;
    const url = new URL(window.location.href);
    const oauthResultParam = url.searchParams.get('gcal_oauth');
    const oauthOrgParam = url.searchParams.get('gcal_org');
    if (!oauthResultParam && !url.searchParams.has('gcal_tab')) return;

    url.searchParams.delete('gcal_tab');
    url.searchParams.delete('gcal_oauth');
    url.searchParams.delete('gcal_org');
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    if (oauthOrgParam && oauthOrgParam !== organization.id) return;

    setActiveSection('integracoes');
    setPendingGoogleAuthUrl(null);
    void GoogleCalendarService.fetchStatus(organization.id).then((res) => {
      setGoogleIntegration(res.integration);
      setProfGoogleCalendars(res.professionalCalendars);
      if (res.integration?.googleAccountEmail) {
        setGoogleCentralEmailInput(res.integration.googleAccountEmail);
      }
      if (oauthResultParam === 'success' && res.integration?.connectionStatus === 'connected') {
        setGoogleError(null);
        setGoogleFeedback(
          `Conta Google (${res.integration.googleAccountEmail || 'clínica'}) conectada e agendas sincronizadas com sucesso.`
        );
      } else if (oauthResultParam === 'error') {
        setGoogleFeedback(null);
        setGoogleError(
          res.integration?.lastError || 'Não foi possível concluir a autorização Google.'
        );
      }
    });
  }, [organization.id]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event?.data || typeof event.data !== 'object') return;
      const payload = event.data as Record<string, unknown>;
      if (payload.type !== 'nexclin:google-oauth-result') return;
      if (payload.organizationId && payload.organizationId !== organization.id) return;

      setPendingGoogleAuthUrl(null);
      if (payload.success) {
        setGoogleError(null);
        setGoogleFeedback(
          String(
            payload.message ||
              `Conta Google (${String(payload.googleAccountEmail || '')}) conectada com sucesso.`
          )
        );
      } else {
        setGoogleFeedback(null);
        setGoogleError(String(payload.message || 'Não foi possível concluir a autorização Google.'));
      }
      void GoogleCalendarService.fetchStatus(organization.id).then((res) => {
        setGoogleIntegration(res.integration);
        setProfGoogleCalendars(res.professionalCalendars);
        if (res.integration?.googleAccountEmail) {
          setGoogleCentralEmailInput(res.integration.googleAccountEmail);
        }
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [organization.id]);

  useEffect(() => {
    if (!pendingGoogleAuthUrl || !organization.id) return;
    const syncWhenReturned = () => {
      if (document.visibilityState === 'hidden') return;
      void GoogleCalendarService.fetchStatus(organization.id).then((res) => {
        setGoogleIntegration(res.integration);
        setProfGoogleCalendars(res.professionalCalendars);
        if (res.integration?.googleAccountEmail) {
          setGoogleCentralEmailInput(res.integration.googleAccountEmail);
        }
        if (res.integration?.connectionStatus === 'connected') {
          setPendingGoogleAuthUrl(null);
          setGoogleError(null);
          setGoogleFeedback(
            `Conta Google (${res.integration.googleAccountEmail || ''}) conectada com sucesso.`
          );
        } else if (
          res.integration?.connectionStatus === 'error' ||
          res.integration?.connectionStatus === 'revoked'
        ) {
          setPendingGoogleAuthUrl(null);
          setGoogleFeedback(null);
          setGoogleError(
            res.integration.lastError || 'Não foi possível concluir a autorização Google.'
          );
        }
      });
    };
    window.addEventListener('focus', syncWhenReturned);
    document.addEventListener('visibilitychange', syncWhenReturned);
    return () => {
      window.removeEventListener('focus', syncWhenReturned);
      document.removeEventListener('visibilitychange', syncWhenReturned);
    };
  }, [pendingGoogleAuthUrl, organization.id]);

  const refreshGoogleIntegration = async () => {
    if (!organization.id) return;
    setGoogleLoading(true);
    const res = await GoogleCalendarService.fetchStatus(organization.id);
    setGoogleIntegration(res.integration);
    setProfGoogleCalendars(res.professionalCalendars);
    if (res.integration?.googleAccountEmail) {
      setGoogleCentralEmailInput(res.integration.googleAccountEmail);
    }
    setGoogleLoading(false);
  };

  const handleConnectGoogleOAuth = async () => {
    setGoogleError(null);
    setGoogleFeedback(null);
    setGoogleBusyAction('oauth');
    const res = await GoogleCalendarService.startOAuthAuthorization(
      organization.id,
      googleCentralEmailInput.trim() || undefined
    );
    setGoogleBusyAction(null);
    if (!res.success || !res.authUrl) {
      setGoogleError(res.error || 'Falha ao iniciar fluxo OAuth com o Google.');
      return;
    }

    setPendingGoogleAuthUrl(res.authUrl);
    // Dispara link externo seguro sem usar window.open; mantém botão explícito caso popup seja bloqueado
    const anchor = document.createElement('a');
    anchor.href = res.authUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleTestGoogleConnection = async () => {
    setGoogleError(null);
    setGoogleFeedback(null);
    setGoogleBusyAction('test');
    const res = await GoogleCalendarService.testConnection(organization.id);
    setGoogleBusyAction(null);
    if (!res.success) {
      setGoogleError(res.error || 'Falha ao testar conexão com Google Agenda.');
    } else {
      setGoogleFeedback(
        `Conexão validada com sucesso para ${res.googleAccountEmail || 'a conta Google'} (${res.calendarsCount ?? 0} agendas acessíveis).`
      );
    }
    await refreshGoogleIntegration();
  };

  const handleSyncProfessionalsGoogle = async () => {
    setGoogleError(null);
    setGoogleFeedback(null);
    setGoogleBusyAction('sync_profs');
    const res = await GoogleCalendarService.syncOrganizationCalendars(organization.id);
    setGoogleBusyAction(null);
    if (!res.success) {
      setGoogleError(res.error || 'Não foi possível sincronizar agendas dos profissionais.');
    } else {
      setGoogleFeedback(
        `Sincronização concluída: ${res.syncedCount ?? 0} profissional(is) vinculado(s) (${res.createdCount ?? 0} nova(s) agenda(s) criada(s)).`
      );
      if (res.professionalCalendars) {
        setProfGoogleCalendars(res.professionalCalendars);
      }
    }
    await refreshGoogleIntegration();
  };

  const handleDisconnectGoogle = async () => {
    setGoogleError(null);
    setGoogleFeedback(null);
    setGoogleBusyAction('disconnect');
    const res = await GoogleCalendarService.disconnect(organization.id);
    setGoogleBusyAction(null);
    setConfirmDisconnectGoogle(false);
    if (!res.success) {
      setGoogleError(res.error || 'Não foi possível desconectar a conta Google.');
    } else {
      setGoogleFeedback('Conta Google desconectada. Os agendamentos e históricos permanecem preservados.');
    }
    await refreshGoogleIntegration();
  };

  useEffect(() => {
    if (!roomBranchId && branches[0]?.id) {
      setRoomBranchId(branches[0].id);
    }
  }, [branches, roomBranchId]);

  useEffect(() => {
    return () => {
      if (logoPreviewObjectUrl) {
        URL.revokeObjectURL(logoPreviewObjectUrl);
      }
    };
  }, [logoPreviewObjectUrl]);

  const displayedLogoSrc = logoPreviewObjectUrl || logoUrl.trim();

  const handleSaveClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingClinic || isUploadingLogo) return;

    setSaveError(null);
    setSaveSuccessMessage(null);

    const trimmedLogoUrl = logoUrl.trim();
    if (!isValidExternalLogoUrl(trimmedLogoUrl)) {
      setSaveError(
        'URL do logotipo inválida. Utilize upload de arquivo (PNG/JPG/WEBP) ou informe uma URL HTTP/HTTPS pública.'
      );
      return;
    }

    setIsSavingClinic(true);
    const payload = {
      id: clinic.id,
      organizationId: organization.id || clinic.organizationId,
      legalName: legalName.trim(),
      tradeName: tradeName.trim(),
      documentNumber: documentNumber.trim(),
      municipalRegistration: municipalRegistration.trim(),
      email: email.trim(),
      phone: phone.trim(),
      whatsapp: whatsapp.trim(),
      institutionalBio: institutionalBio.trim(),
      logoUrl: trimmedLogoUrl,
      n8nWebhookDisponibilidade:
        n8nWebhookDisponibilidade.trim() || DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE,
      n8nWebhookAgendamento:
        n8nWebhookAgendamento.trim() || DEFAULT_N8N_WEBHOOK_AGENDAMENTO,
      megaapiInstanceUrl: normalizeMegaapiBaseUrl(megaapiInstanceUrl),
      megaapiInstanceKey: megaapiInstanceKey.trim(),
      megaapiToken: megaapiToken.trim(),
      autoSelectProfessional: Boolean(autoSelectProfessional),
    };

    const res = await StorageService.saveClinicToCloud(payload);
    setIsSavingClinic(false);

    if (!res.success || (hasCloudBackend() && !res.syncedCloud)) {
      setSaveError(
        res.error || 'Não foi possível salvar os dados da clínica no Supabase. Tente novamente.'
      );
      return;
    }

    updateClinic(res.clinic);
    await refreshClinicFromCloud();
    refreshData();
    setIsSaved(true);
    setSaveSuccessMessage('Dados da clínica salvos e sincronizados em todo o sistema.');
    setTimeout(() => setIsSaved(false), 2500);
  };

  const handleLogoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLogoError(null);
    setLogoFeedback(null);

    const validation = validateClinicLogoFile(file);
    if (!validation.valid) {
      setLogoError(validation.error || 'Arquivo de logotipo inválido.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setLogoPreviewObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return previewUrl;
    });
    setLogoPreviewError(false);
    setIsUploadingLogo(true);

    try {
      const res = await uploadClinicLogoToStorage({
        file,
        organizationId: organization.id || clinic.organizationId,
        clinicId: clinic.id,
        previousLogoUrl: clinic.logoUrl || logoUrl,
      });

      if (!res.success) {
        setLogoError(res.error || 'Falha ao enviar e salvar o logotipo da clínica.');
        setLogoUrl(clinic.logoUrl || '');
        return;
      }

      const persistedUrl = res.logoUrl || res.clinic?.logoUrl || '';
      setLogoUrl(persistedUrl);
      setLogoPreviewError(false);
      updateClinic({ logoUrl: persistedUrl });
      await refreshClinicFromCloud();
      refreshData();
      setLogoFeedback(
        res.warning || 'Logotipo enviado e atualizado globalmente em todos os módulos.'
      );
    } finally {
      setIsUploadingLogo(false);
      setLogoPreviewObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveLogo = async () => {
    if (isUploadingLogo) return;
    setLogoError(null);
    setLogoFeedback(null);
    setIsUploadingLogo(true);

    try {
      const res = await removeClinicLogo({
        organizationId: organization.id || clinic.organizationId,
        clinicId: clinic.id,
        previousLogoUrl: clinic.logoUrl || logoUrl,
      });

      if (!res.success) {
        setLogoError(res.error || 'Não foi possível remover o logotipo da clínica.');
        return;
      }

      setLogoUrl('');
      setLogoPreviewError(false);
      updateClinic({ logoUrl: '' });
      await refreshClinicFromCloud();
      refreshData();
      setLogoFeedback(
        res.warning || 'Logotipo removido. A interface voltou ao monograma institucional neutro.'
      );
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleTestMegaapi = async () => {
    setIsTestingMegaapi(true);
    const res = await checkMegaapiConnectionStatus({
      megaapiInstanceUrl,
      megaapiInstanceKey,
      megaapiToken,
    });
    setMegaapiStatus(res);
    setIsTestingMegaapi(false);
  };

  const openNewBranchModal = () => {
    setEditingBranchId(null);
    setBranchName('');
    setBranchDocumentNumber(clinic.documentNumber || '');
    setBranchCity('');
    setBranchState('RJ');
    setBranchPostalCode('');
    setBranchStreet('');
    setBranchNumber('');
    setBranchComplement('');
    setBranchNeighborhood('');
    setBranchPhone(clinic.phone || '');
    setBranchWhatsapp(clinic.whatsapp || '');
    setBranchEmail(clinic.email || '');
    setBranchWeekdayHours('08:00 às 18:00');
    setBranchSaturdayHours('');
    setBranchSharing('model_b');
    setBranchIsActive(true);
    setBranchSaveError(null);
    setIsBranchModalOpen(true);
  };

  const openEditBranchModal = (branch: Branch) => {
    setEditingBranchId(branch.id);
    setBranchName(branch.name || '');
    setBranchDocumentNumber(branch.documentNumber || clinic.documentNumber || '');
    setBranchCity(branch.city || '');
    setBranchState(branch.state || 'RJ');
    setBranchPostalCode(branch.postalCode || '');
    setBranchStreet(branch.street || '');
    setBranchNumber(branch.number || '');
    setBranchComplement(branch.complement || '');
    setBranchNeighborhood(branch.neighborhood || '');
    setBranchPhone(branch.phone || '');
    setBranchWhatsapp(branch.whatsapp || '');
    setBranchEmail(branch.email || '');
    setBranchWeekdayHours(branch.openingHours?.weekday || '08:00 às 18:00');
    setBranchSaturdayHours(branch.openingHours?.saturday || '');
    setBranchSharing(branch.patientSharingMode === 'model_a' ? 'model_a' : 'model_b');
    setBranchIsActive(branch.isActive !== false);
    setBranchSaveError(null);
    setIsBranchModalOpen(true);
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingBranch) return;
    if (!branchName.trim() || !branchCity.trim()) {
      setBranchSaveError('Informe o nome da unidade e a cidade.');
      return;
    }

    setBranchSaveError(null);
    setBranchSaveSuccess(null);
    setIsSavingBranch(true);

    const existingBranch = editingBranchId
      ? branches.find((b) => b.id === editingBranchId)
      : undefined;

    const targetBranch: Branch = {
      id: existingBranch ? existingBranch.id : `branch_${Date.now()}`,
      organizationId: existingBranch?.organizationId || organization.id || clinic.organizationId,
      clinicId: existingBranch?.clinicId || clinic.id,
      name: branchName.trim(),
      code:
        existingBranch?.code ||
        branchName
          .trim()
          .replace(/[^A-Za-z0-9]/g, '')
          .substring(0, 8)
          .toUpperCase() ||
        'FILIAL',
      isHeadquarters: existingBranch ? existingBranch.isHeadquarters : branches.length === 0,
      documentNumber: branchDocumentNumber.trim() || clinic.documentNumber || '',
      phone: branchPhone.trim() || clinic.phone || '',
      whatsapp: branchWhatsapp.trim() || clinic.whatsapp || '',
      email: branchEmail.trim() || clinic.email || '',
      postalCode: branchPostalCode.trim(),
      street: branchStreet.trim(),
      number: branchNumber.trim(),
      complement: branchComplement.trim() || undefined,
      neighborhood: branchNeighborhood.trim(),
      city: branchCity.trim(),
      state: branchState.trim().toUpperCase() || 'RJ',
      openingHours: {
        weekday: branchWeekdayHours.trim() || '08:00 às 18:00',
        ...(branchSaturdayHours.trim() ? { saturday: branchSaturdayHours.trim() } : {}),
      },
      patientSharingMode: branchSharing,
      isActive: existingBranch?.isHeadquarters ? true : branchIsActive,
    };

    const res = await StorageService.saveBranchToCloud(targetBranch);
    setIsSavingBranch(false);

    if (!res.success || (hasCloudBackend() && !res.syncedCloud)) {
      setBranchSaveError(
        res.error || 'Não foi possível salvar os dados da unidade no Supabase.'
      );
      return;
    }

    await refreshClinicFromCloud();
    refreshData();
    setIsBranchModalOpen(false);
    setEditingBranchId(null);
    setBranchSaveSuccess(
      existingBranch
        ? `Unidade "${res.branch.name}" atualizada com sucesso.`
        : `Unidade "${res.branch.name}" cadastrada e sincronizada.`
    );
    setTimeout(() => setBranchSaveSuccess(null), 3000);
  };

  const handleAddRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim()) return;
    setRoomSaveError(null);

    const targetBranchId = roomBranchId || branches[0]?.id || '';
    const newRoom: Room = {
      id: `room_${Date.now()}`,
      organizationId: organization.id || clinic.organizationId,
      branchId: targetBranchId,
      name: roomName.trim(),
      description: 'Consultório médico equipado para atendimento ambulatorial',
      color: '#0284c7',
      isActive: true,
    };

    const res = await StorageService.saveRoomToCloud(newRoom);
    setRooms(StorageService.getRooms());
    refreshData();
    if (!res.success && res.error) {
      setRoomSaveError(res.error);
    }
    setIsNewRoomOpen(false);
    setRoomName('');
  };

  return (
    <div className="space-y-8 max-w-5xl">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Configurações da Clínica & Rede de Filiais
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Identidade jurídica, informações de contato, unidades (matriz e filiais) e consultórios cadastrados.
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-semibold shrink-0">
          <button
            type="button"
            onClick={() => setActiveSection('geral')}
            className={`px-3 py-1.5 rounded-lg transition ${
              activeSection === 'geral'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Clínica & Unidades
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('integracoes')}
            className={`px-3 py-1.5 rounded-lg transition ${
              activeSection === 'integracoes'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Integrações Avançadas
          </button>
        </div>
      </div>

      {activeSection === 'integracoes' ? (
        <div className="space-y-6">
          {/* Card: Google Agenda Multi-Tenant (OAuth 2.0 por Clínica) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-start gap-2.5">
                <div className="p-2 bg-sky-50 text-sky-600 rounded-xl border border-sky-100">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      Google Agenda da Clínica (OAuth 2.0 Multi-Tenant)
                    </h2>
                    {googleIntegration?.connectionStatus === 'connected' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" />
                        Conectado
                      </span>
                    ) : googleIntegration?.connectionStatus === 'pending_oauth' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        OAuth pendente
                      </span>
                    ) : googleIntegration?.connectionStatus === 'revoked' ||
                      googleIntegration?.connectionStatus === 'error' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        {googleIntegration.connectionStatus === 'revoked'
                          ? 'Token revogado'
                          : 'Erro de conexão'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                        Desconectado
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cada clínica autentica sua conta Google central. O NexClin cria e vincula automaticamente uma agenda individual por profissional ativo.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void refreshGoogleIntegration()}
                disabled={googleLoading || googleBusyAction !== null}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${googleLoading ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </button>
            </div>

            {googleError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{googleError}</span>
              </div>
            )}

            {googleFeedback && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-2">
                <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{googleFeedback}</span>
              </div>
            )}

            {pendingGoogleAuthUrl && (
              <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-900 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <strong className="font-bold block">Autorização Google pronta</strong>
                  <span>
                    Se a nova aba de consentimento não abriu automaticamente, clique no botão ao lado para autorizar o Google Agenda desta clínica.
                  </span>
                </div>
                <a
                  href={pendingGoogleAuthUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Autorizar no Google</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Conta Google / Gmail Central da Clínica
                </label>
                <input
                  type="email"
                  value={googleCentralEmailInput}
                  onChange={(e) => setGoogleCentralEmailInput(e.target.value)}
                  placeholder="agenda@suaclinica.com.br"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Utilizado como sugestão no login OAuth 2.0. Tokens são armazenados criptografados exclusivamente no servidor.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Status OAuth
                  </span>
                  <span className="font-semibold text-slate-800">
                    {googleIntegration?.oauthStatus || 'pending'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Agendas vinculadas
                  </span>
                  <span className="font-semibold text-slate-800">
                    {profGoogleCalendars.length} profissional(is)
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Conectado em
                  </span>
                  <span className="text-slate-700">
                    {googleIntegration?.connectedAt
                      ? new Date(googleIntegration.connectedAt).toLocaleString('pt-BR')
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase font-bold text-slate-500">
                    Última sincronização
                  </span>
                  <span className="text-slate-700">
                    {googleIntegration?.lastSyncAt
                      ? new Date(googleIntegration.lastSyncAt).toLocaleString('pt-BR')
                      : '—'}
                  </span>
                </div>
                {googleIntegration?.connectedByEmail && (
                  <div className="col-span-2 pt-1 border-t border-slate-200 text-[11px] text-slate-600">
                    Autorizado por: <strong>{googleIntegration.connectedByEmail}</strong>
                  </div>
                )}
              </div>
            </div>

            {googleIntegration?.lastError && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                <strong>Último aviso registrado:</strong> {googleIntegration.lastError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleConnectGoogleOAuth()}
                disabled={googleBusyAction !== null}
                className="px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-xl shadow-xs transition inline-flex items-center gap-1.5"
              >
                {googleBusyAction === 'oauth' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>
                  {googleIntegration?.connectionStatus === 'connected'
                    ? 'Reconectar Conta Google'
                    : 'Conectar Google Agenda'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleTestGoogleConnection()}
                disabled={
                  googleBusyAction !== null ||
                  !googleIntegration ||
                  googleIntegration.connectionStatus === 'disconnected'
                }
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-xl transition inline-flex items-center gap-1.5"
              >
                {googleBusyAction === 'test' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Testar Conexão</span>
              </button>

              <button
                type="button"
                onClick={() => void handleSyncProfessionalsGoogle()}
                disabled={
                  googleBusyAction !== null ||
                  googleIntegration?.connectionStatus !== 'connected'
                }
                className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-50 rounded-xl transition inline-flex items-center gap-1.5"
              >
                {googleBusyAction === 'sync_profs' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Calendar className="w-3.5 h-3.5" />
                )}
                <span>Sincronizar Profissionais</span>
              </button>

              {googleIntegration &&
                googleIntegration.connectionStatus !== 'disconnected' &&
                (!confirmDisconnectGoogle ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnectGoogle(true)}
                    disabled={googleBusyAction !== null}
                    className="px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition inline-flex items-center gap-1.5 ml-auto"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>Desconectar</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 ml-auto bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl text-xs">
                    <span className="text-rose-900 font-medium">Confirmar desconexão?</span>
                    <button
                      type="button"
                      onClick={() => void handleDisconnectGoogle()}
                      disabled={googleBusyAction !== null}
                      className="px-2.5 py-1 bg-rose-600 text-white font-bold rounded-lg hover:bg-rose-700"
                    >
                      Sim, desconectar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnectGoogle(false)}
                      className="px-2 py-1 text-slate-600 hover:text-slate-900"
                    >
                      Cancelar
                    </button>
                  </div>
                ))}
            </div>

            {profGoogleCalendars.length > 0 && (
              <div className="pt-3 border-t border-slate-100">
                <h3 className="text-xs font-bold text-slate-800 mb-2">
                  Agendas Individuais Vinculadas por Profissional
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Nome da Agenda</th>
                        <th className="px-3 py-2">Conta Central</th>
                        <th className="px-3 py-2">ID da Agenda</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Último Sync</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {profGoogleCalendars.map((cal) => (
                        <tr key={cal.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            <div className="flex items-center gap-1.5">
                              <span>{cal.calendarName}</span>
                              {cal.isProtectedMapping && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 rounded">
                                  Protegida
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-slate-600">{cal.googleAccountEmail}</td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                            {maskCalendarIdForDisplay(cal.calendarId)}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                cal.syncStatus === 'synced'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : cal.syncStatus === 'inactive_professional'
                                    ? 'bg-slate-100 text-slate-600 border border-slate-200'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {cal.syncStatus === 'synced'
                                ? 'Sincronizada'
                                : cal.syncStatus === 'inactive_professional'
                                  ? 'Profissional inativo'
                                  : cal.syncStatus}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            {cal.lastSyncAt
                              ? new Date(cal.lastSyncAt).toLocaleString('pt-BR')
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={handleSaveClinic} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Link2 className="w-5 h-5 text-sky-600" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Integrações de Agendamento Online (Webhooks)
                </h2>
                <p className="text-xs text-slate-500">
                  Configuração técnica de endpoints externos de disponibilidade e confirmação automática.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSavingClinic || isUploadingLogo}
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-xl shadow-xs transition flex items-center gap-1.5"
            >
              {isSavingClinic ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isSaved ? (
                <Check className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {isSavingClinic ? 'Salvando...' : isSaved ? 'Salvo com Sucesso!' : 'Salvar Integrações'}
              </span>
            </button>
          </div>

          {saveError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{saveError}</span>
            </div>
          )}

          {saveSuccessMessage && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMessage}</span>
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                setN8nWebhookDisponibilidade(DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE);
                setN8nWebhookAgendamento(DEFAULT_N8N_WEBHOOK_AGENDAMENTO);
              }}
              className="text-xs font-semibold text-sky-700 hover:underline"
            >
              Restaurar Endpoints Padrão
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Endpoint de Disponibilidade (GET)
              </label>
              <input
                type="url"
                value={n8nWebhookDisponibilidade}
                onChange={(e) => setN8nWebhookDisponibilidade(e.target.value)}
                placeholder={DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Endpoint de Confirmação / Agendamento (POST)
              </label>
              <input
                type="url"
                value={n8nWebhookAgendamento}
                onChange={(e) => setN8nWebhookAgendamento(e.target.value)}
                placeholder={DEFAULT_N8N_WEBHOOK_AGENDAMENTO}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-600" />
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    WhatsApp Business (API Megaapi)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Credenciais usadas nos envios da Central de Comunicação e confirmações automáticas.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleTestMegaapi()}
                disabled={isTestingMegaapi}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isTestingMegaapi ? 'animate-spin' : ''}`} />
                <span>{isTestingMegaapi ? 'Verificando...' : 'Testar Conexão'}</span>
              </button>
            </div>

            {megaapiStatus && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                  megaapiStatus.connected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-extrabold tracking-wide ${
                      megaapiStatus.connected
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-200 text-amber-950'
                    }`}
                  >
                    {megaapiStatus.status}
                  </span>
                  <span>{megaapiStatus.message}</span>
                </div>
                {megaapiStatus.phoneNumber && (
                  <p className="text-[11px] font-mono font-bold text-emerald-800">
                    WhatsApp conectado: {megaapiStatus.phoneNumber}
                  </p>
                )}
                {megaapiStatus.testedEndpoint && (
                  <p className="text-[11px] font-mono opacity-80 break-all">
                    Endpoint verificado: {megaapiStatus.testedEndpoint}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Host / URL da API Megaapi
                </label>
                <input
                  type="url"
                  value={megaapiInstanceUrl}
                  onChange={(e) => setMegaapiInstanceUrl(e.target.value)}
                  placeholder="https://apibusiness1.megaapi.com.br"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Instance Key (megaapi_instance_key)
                </label>
                <input
                  type="text"
                  value={megaapiInstanceKey}
                  onChange={(e) => setMegaapiInstanceKey(e.target.value)}
                  placeholder="megabusiness-MH7CY257SQCAASLHMW73HB9GZ64"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Token de Acesso (Bearer Token)
                </label>
                <input
                  type="password"
                  value={megaapiToken}
                  onChange={(e) => setMegaapiToken(e.target.value)}
                  placeholder="Token da instância Megaapi"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          </div>
        </form>
        </div>
      ) : (
        <>

      {/* Clinic Institutional Info Form */}
      <form onSubmit={handleSaveClinic} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-sky-600" />
            <h2 className="text-sm font-bold text-slate-900">Dados da Clínica Cliente</h2>
          </div>
          <button
            type="submit"
            disabled={isSavingClinic || isUploadingLogo}
            className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-xl shadow-xs transition flex items-center gap-1.5"
          >
            {isSavingClinic ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isSaved ? (
              <Check className="w-4 h-4" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>
              {isSavingClinic ? 'Salvando...' : isSaved ? 'Salvo com Sucesso!' : 'Salvar Alterações'}
            </span>
          </button>
        </div>

        {saveError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}

        {saveSuccessMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveSuccessMessage}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Razão Social</label>
            <input
              type="text"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nome Fantasia</label>
            <input
              type="text"
              value={tradeName}
              onChange={(e) => setTradeName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">CNPJ</label>
            <input
              type="text"
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Inscrição Municipal</label>
            <input
              type="text"
              value={municipalRegistration}
              onChange={(e) => setMunicipalRegistration(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone Fixo</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Institucional</label>
            <input
              type="text"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail de Contato Principal</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Apresentação Institucional & Filosofia Clínica</label>
          <textarea
            rows={3}
            value={institutionalBio}
            onChange={(e) => setInstitutionalBio(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 leading-relaxed"
          />
        </div>

        {/* Regra de Agendamento: Seleção Automática de Profissional */}
        <div className="pt-4 border-t border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="space-y-1 max-w-2xl">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="auto-select-professional-toggle"
                  className="text-xs font-bold text-slate-900 cursor-pointer"
                >
                  Seleção automática de profissional pela especialidade
                </label>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                    autoSelectProfessional
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {autoSelectProfessional ? 'Habilitado' : 'Desabilitado (Padrão)'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                <strong>Desabilitado (padrão):</strong> a recepção e o portal exigem seleção manual do profissional antes de exibir horários.{' '}
                <strong>Habilitado:</strong> o sistema escolhe automaticamente um profissional elegível com horário realmente livre (expediente aberto + Google Agenda livre + sem conflito no NexClin), priorizando o horário mais cedo do dia e menos atendimentos agendados, permitindo troca manual.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 select-none">
              <input
                id="auto-select-professional-toggle"
                type="checkbox"
                checked={autoSelectProfessional}
                onChange={(e) => setAutoSelectProfessional(e.target.checked)}
                className="sr-only peer"
              />
              <span className="relative w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-sky-500 rounded-full peer peer-checked:bg-sky-600 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-5 after:w-5 after:shadow-xs after:transition-transform peer-checked:after:translate-x-5" />
            </label>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-3">
          <label className="block text-xs font-bold text-slate-900">
            Logotipo & Identidade Visual da Clínica
          </label>
          <p className="text-xs text-slate-500">
            Enviado com isolamento por organização para o Supabase Storage (PNG, JPG ou WEBP, até 5 MB) e sincronizado em tempo real no cabeçalho, sidebar, documentos, relatórios, site e portal.
          </p>

          {logoError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{logoError}</span>
            </div>
          )}

          {logoFeedback && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{logoFeedback}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-4 bg-slate-50 rounded-xl border border-slate-200">
            <div className="w-20 h-20 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0 shadow-xs relative">
              {displayedLogoSrc && !logoPreviewError ? (
                <img
                  src={displayedLogoSrc}
                  alt="Preview do logotipo da clínica"
                  className="w-full h-full object-contain p-1"
                  onError={() => setLogoPreviewError(true)}
                />
              ) : (
                <span className="text-[11px] font-bold text-slate-400">LOGO</span>
              )}
              {isUploadingLogo && (
                <div className="absolute inset-0 bg-white/80 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-sky-600 animate-spin" />
                </div>
              )}
            </div>

            <div className="flex-1 space-y-2.5 w-full">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer">
                  {isUploadingLogo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{isUploadingLogo ? 'Enviando logotipo...' : 'Enviar Logotipo (Storage)'}</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={isUploadingLogo}
                    onChange={(e) => void handleLogoFileSelected(e)}
                    className="sr-only"
                  />
                </label>

                {(logoUrl.trim() || clinic.logoUrl) && (
                  <button
                    type="button"
                    disabled={isUploadingLogo}
                    onClick={() => void handleRemoveLogo()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold transition disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remover Logotipo</span>
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Ou informe URL pública externa do logotipo (HTTP/HTTPS)
                </label>
                <input
                  type="url"
                  value={logoUrl}
                  onChange={(e) => {
                    setLogoUrl(e.target.value);
                    setLogoPreviewError(false);
                    setLogoError(null);
                  }}
                  placeholder="https://exemplo.com/logo-clinica.png"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                />
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Branches Section (Multiunidade) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Filiais e Unidades de Atendimento ({branches.length})</h2>
            <p className="text-xs text-slate-500">
              Cada unidade possui endereço, horários e regra de pacientes próprios. O logotipo da clínica matriz é herdado automaticamente em todas as unidades.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewBranchModal}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg shadow-xs transition flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar Filial</span>
          </button>
        </div>

        {branchSaveSuccess && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{branchSaveSuccess}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {branches.map(b => (
            <div key={b.id} className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 text-sm flex items-center gap-1.5 min-w-0">
                  <MapPin className="w-4 h-4 text-sky-600 shrink-0" />
                  <span className="truncate">{b.name}</span>
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {b.isHeadquarters ? (
                    <span className="text-[10px] font-bold text-sky-800 bg-sky-100 px-2 py-0.5 rounded">
                      Matriz Principal
                    </span>
                  ) : (
                    <span className="text-[10px] font-medium text-slate-600 bg-slate-200 px-2 py-0.5 rounded">
                      {b.isActive === false ? 'Inativa' : 'Filial'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditBranchModal(b)}
                    className="p-1.5 text-slate-500 hover:text-sky-700 hover:bg-sky-50 rounded-lg transition"
                    title="Editar unidade"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-slate-600">
                {[b.street, b.number].filter(Boolean).join(', ') || 'Endereço não informado'}{' '}
                {b.complement ? `(${b.complement})` : ''}{' '}
                {b.neighborhood ? `· ${b.neighborhood}` : ''}
                {b.city ? ` · ${b.city}` : ''}
                {b.state ? `/${b.state}` : ''}
              </p>

              <div className="pt-1 text-[11px] text-slate-500 space-y-1">
                <p>
                  <strong>Telefone:</strong> {b.phone || clinic.phone || '—'} · <strong>WhatsApp:</strong>{' '}
                  {b.whatsapp || clinic.whatsapp || '—'}
                </p>
                {b.documentNumber && (
                  <p className="font-mono">
                    <strong>CNPJ da Unidade:</strong> {b.documentNumber}
                  </p>
                )}
                <p>
                  <strong>Horários:</strong> {b.openingHours?.weekday || '08:00 às 18:00'}{' '}
                  {b.openingHours?.saturday ? `| Sáb: ${b.openingHours.saturday}` : ''}
                </p>
                <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="font-medium text-teal-800">
                    Regra: {b.patientSharingMode === 'model_b' ? 'Modelo B (Compartilhado)' : 'Modelo A (Exclusivo)'}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rooms & Offices Section */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Salas & Consultórios Cadastrados ({rooms.length})</h2>
            <p className="text-xs text-slate-500">Recursos físicos vinculados às filiais para agendamento e painel de chamada.</p>
          </div>
          <button
            onClick={() => {
              setRoomSaveError(null);
              if (!roomBranchId && branches[0]?.id) setRoomBranchId(branches[0].id);
              setIsNewRoomOpen(true);
            }}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Sala</span>
          </button>
        </div>

        {roomSaveError && (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
            Sala salva localmente, mas houve aviso na nuvem: {roomSaveError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {rooms.map(r => {
            const br = branches.find(b => b.id === r.branchId);
            return (
              <div key={r.id} className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                <div className="flex items-center justify-between font-bold text-slate-800">
                  <span className="truncate">{r.name}</span>
                  <DoorClosed className="w-4 h-4 text-sky-600 shrink-0" />
                </div>
                <p className="text-[11px] text-slate-500 truncate">{r.description}</p>
                <span className="inline-block text-[10px] text-slate-400 font-medium">
                  {br?.name}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Domínios & Endereços Contratados (Dual-Domain Architecture) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-sky-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Domínios & Endereços Exclusivos da Clínica
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Cada ambiente opera sob um endereço próprio com certificado SSL dedicado e separação total de segurança.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
            Multi-Tenant Ativo
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          {/* Painel do Sistema (app.*) */}
          {domains.find(d => d.domainType === 'app' || d.domainType === 'clinic_app') ? (
            (() => {
              const appDom = domains.find(d => d.domainType === 'app' || d.domainType === 'clinic_app')!;
              return (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-800">
                      <Server className="w-4 h-4 text-sky-600" />
                      1. Painel de Gestão da Clínica
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      {appDom.isVerified ? 'Verificado & Seguro' : 'Aguardando DNS'}
                    </span>
                  </div>

                  <div className="bg-white p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 truncate">
                      https://{appDom.domain}
                    </span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(`https://${appDom.domain}`);
                        setCopiedDomain(appDom.domain);
                        setTimeout(() => setCopiedDomain(null), 2000);
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition"
                      title="Copiar URL"
                    >
                      {copiedDomain === appDom.domain ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Endereço exclusivo para médicos, recepcionistas, equipe administrativa e gestores. 
                    Exige autenticação rigorosa e dá acesso ao prontuário eletrônico e faturamento.
                  </p>
                </div>
              );
            })()
          ) : (
            <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 flex items-center justify-center">
              Nenhum subdomínio "app" configurado pelo Super Admin.
            </div>
          )}

          {/* Site Institucional (www.*) */}
          {domains.find(d => d.domainType === 'website' || d.domainType === 'clinic_website') ? (
            (() => {
              const webDom = domains.find(d => d.domainType === 'website' || d.domainType === 'clinic_website')!;
              return (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800">
                      <Globe className="w-4 h-4 text-teal-600" />
                      2. Site Institucional Público
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      {webDom.isVerified ? 'Publicado' : 'Aguardando DNS'}
                    </span>
                  </div>

                  <div className="bg-white p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 truncate">
                      https://{webDom.domain}
                    </span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(`https://${webDom.domain}`);
                        setCopiedDomain(webDom.domain);
                        setTimeout(() => setCopiedDomain(null), 2000);
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition"
                      title="Copiar URL"
                    >
                      {copiedDomain === webDom.domain ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Endereço público acessado pelos pacientes. Exibe apresentação da clínica, especialidades e corpo clínico.
                  </p>
                </div>
              );
            })()
          ) : (
            <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 flex items-center justify-center">
              Nenhum domínio "www" configurado pelo Super Admin.
            </div>
          )}

          {/* Agenda Online (agenda.*) */}
          {domains.find(d => d.domainType === 'booking' || d.domainType === 'clinic_booking') ? (
            (() => {
              const bookDom = domains.find(d => d.domainType === 'booking' || d.domainType === 'clinic_booking')!;
              return (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800">
                      <Calendar className="w-4 h-4 text-amber-600" />
                      3. Agenda Online
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      {bookDom.isVerified ? 'Ativo' : 'Aguardando DNS'}
                    </span>
                  </div>

                  <div className="bg-white p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 truncate">
                      https://{bookDom.domain}
                    </span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(`https://${bookDom.domain}`);
                        setCopiedDomain(bookDom.domain);
                        setTimeout(() => setCopiedDomain(null), 2000);
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition"
                      title="Copiar URL"
                    >
                      {copiedDomain === bookDom.domain ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Portal dedicado para agendamento online direto com disponibilidade em tempo real e sincronização automática na Agenda da clínica.
                  </p>
                </div>
              );
            })()
          ) : (
            <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 flex items-center justify-center">
              Nenhum subdomínio "agenda" configurado pelo Super Admin.
            </div>
          )}

        </div>
      </div>
      </>
      )}

      {/* Branch Create / Edit Modal */}
      {isBranchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4 my-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingBranchId ? 'Editar Unidade / Filial' : 'Cadastrar Nova Filial'}
              </h3>
              <button
                type="button"
                onClick={() => setIsBranchModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {branchSaveError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{branchSaveError}</span>
              </div>
            )}

            <form onSubmit={handleSaveBranch} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nome da Filial / Unidade</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Unidade Centro"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">CNPJ da Unidade (opcional)</label>
                  <input
                    type="text"
                    placeholder="00.000.000/0001-00"
                    value={branchDocumentNumber}
                    onChange={(e) => setBranchDocumentNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Cidade</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Rio de Janeiro"
                    value={branchCity}
                    onChange={(e) => setBranchCity(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Estado (UF)</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={branchState}
                    onChange={(e) => setBranchState(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Rua / Avenida</label>
                  <input
                    type="text"
                    placeholder="Av. Brasil"
                    value={branchStreet}
                    onChange={(e) => setBranchStreet(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Número</label>
                  <input
                    type="text"
                    placeholder="100"
                    value={branchNumber}
                    onChange={(e) => setBranchNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Bairro</label>
                  <input
                    type="text"
                    placeholder="Centro"
                    value={branchNeighborhood}
                    onChange={(e) => setBranchNeighborhood(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Complemento</label>
                  <input
                    type="text"
                    placeholder="Sala 201"
                    value={branchComplement}
                    onChange={(e) => setBranchComplement(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">CEP</label>
                  <input
                    type="text"
                    placeholder="00000-000"
                    value={branchPostalCode}
                    onChange={(e) => setBranchPostalCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Telefone</label>
                  <input
                    type="text"
                    placeholder="(00) 0000-0000"
                    value={branchPhone}
                    onChange={(e) => setBranchPhone(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">WhatsApp</label>
                  <input
                    type="text"
                    placeholder="(00) 90000-0000"
                    value={branchWhatsapp}
                    onChange={(e) => setBranchWhatsapp(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">E-mail</label>
                  <input
                    type="email"
                    placeholder="unidade@clinica.com.br"
                    value={branchEmail}
                    onChange={(e) => setBranchEmail(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Horário (Seg a Sex)</label>
                  <input
                    type="text"
                    placeholder="08:00 às 18:00"
                    value={branchWeekdayHours}
                    onChange={(e) => setBranchWeekdayHours(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Horário Sábado (opcional)</label>
                  <input
                    type="text"
                    placeholder="08:00 às 12:00"
                    value={branchSaturdayHours}
                    onChange={(e) => setBranchSaturdayHours(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Regra Padrão de Pacientes</label>
                  <select
                    value={branchSharing}
                    onChange={(e) => setBranchSharing(e.target.value as 'model_a' | 'model_b')}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="model_b">Modelo B: Compartilhado com outras filiais</option>
                    <option value="model_a">Modelo A: Exclusivo da filial</option>
                  </select>
                </div>

                {editingBranchId && !branches.find((b) => b.id === editingBranchId)?.isHeadquarters && (
                  <label className="inline-flex items-center gap-2 py-2 px-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={branchIsActive}
                      onChange={(e) => setBranchIsActive(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <span className="font-semibold text-slate-700">Unidade Ativa</span>
                  </label>
                )}
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBranchModalOpen(false)}
                  className="px-3 py-1.5 text-slate-600 hover:text-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingBranch}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg inline-flex items-center gap-1.5"
                >
                  {isSavingBranch && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSavingBranch ? 'Salvando...' : editingBranchId ? 'Atualizar Unidade' : 'Salvar Filial'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Room Modal */}
      {isNewRoomOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Cadastrar Nova Sala / Consultório</h3>
            <form onSubmit={handleAddRoom} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nome da Sala</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Consultório 03 - Nutrição"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Filial de Alocação</label>
                <select
                  value={roomBranchId}
                  onChange={(e) => setRoomBranchId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsNewRoomOpen(false)}
                  className="px-3 py-1.5 text-slate-600 hover:text-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
                >
                  Salvar Sala
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
