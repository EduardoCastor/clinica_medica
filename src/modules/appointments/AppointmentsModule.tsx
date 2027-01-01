import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Calendar,
  Plus,
  Search,
  Stethoscope,
  AlertCircle,
  UserCheck,
  Play,
  Check,
  Edit,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Globe,
  Copy,
  MessageCircle,
  FileText,
  RotateCcw,
  ExternalLink,
  DollarSign,
  CheckCircle2,
  Building2,
  Clock,
} from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  FinancialCategory,
  Patient,
  Professional,
  Service,
  Specialty,
} from '../../types';
import {
  DEFAULT_IMMEDIATE_CONFIRMATION_TEMPLATE,
  StorageService,
  renderWhatsAppTemplateLocal,
} from '../../services/storage';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import { FinancialCloudService } from '../../services/financialCloudService';
import { ServicesCloudService } from '../../services/servicesCloudService';
import {
  SpecialtiesCloudService,
  getProfessionalSpecialtyIds,
  isSpecialtyVisibleToOrgAndBranch,
} from '../../services/specialtiesCloudService';
import { useTenant } from '../../contexts/TenantContext';
import { useAuth } from '../../contexts/AuthContext';
import { getSupabase } from '../../services/supabaseClient';
import { DomainResolver } from '../../services/domainResolver';
import { getClinicWebsitePublicUrl } from '../../services/websiteTemplateService';
import { sendWhatsAppMessage, resolveMegaapiCredentials } from '../../services/megaApiService';
import { GoogleCalendarService } from '../../services/googleCalendarService';
import { AppointmentFormModal } from './AppointmentFormModal';
import { WaitlistModal } from './WaitlistModal';
import { BillClinicalOriginModal } from '../financial/BillClinicalOriginModal';
import {
  formatPatientNameUppercase,
  getDateYmdInTimezone,
  getTodayInBusinessTimezone,
} from '../../services/patientFormatting';

interface AppointmentsModuleProps {
  onNavigateToRecord?: (patient: Patient) => void;
  onNavigateTab?: (tab: 'users' | 'services') => void;
}

type ViewPeriodMode = 'day' | 'week' | 'month' | 'all';

function getLocalYmd(date: Date = new Date()): string {
  return getDateYmdInTimezone(date);
}

function addDaysToYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return getLocalYmd(dt);
}

function formatLongDatePtBr(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function buildWhatsappConfirmationText(apt: Appointment, branchAddress?: string): string {
  const tz = StorageService.getOrganization().timezone || 'America/Sao_Paulo';
  const dt = new Date(apt.startTime);
  const dateStr = dt.toLocaleDateString('pt-BR', { timeZone: tz });
  const timeStr = dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: tz });
  const clinic = StorageService.getClinic();
  const targetOrgId = apt.organizationId || clinic.organizationId;
  const cachedTpl = StorageService.getTemplates().find(
    (t) =>
      t.category === 'immediate_confirmation' &&
      t.isActive !== false &&
      Boolean(t.content) &&
      (!targetOrgId || !t.organizationId || t.organizationId === targetOrgId)
  );
  return renderWhatsAppTemplateLocal(cachedTpl?.content || DEFAULT_IMMEDIATE_CONFIRMATION_TEMPLATE, {
    nome_paciente: apt.patientName,
    nome_clinica: (clinic.tradeName || StorageService.getOrganization().name || 'Nossa Clínica')
      .split('-')[0]
      .trim(),
    nome_filial: apt.branchName || branchAddress || 'nossa clínica',
    nome_profissional: apt.professionalName,
    data_consulta: dateStr,
    horario_consulta: timeStr,
    endereco_filial: branchAddress || apt.branchName || 'nossa clínica',
    telefone_clinica: clinic.phone || '',
    servico: apt.serviceName || 'Atendimento Médico',
  });
}

function buildWhatsappUrl(phone: string, apt: Appointment, branchAddress?: string): string {
  const digits = phone.replace(/\D/g, '');
  const fullDigits = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  const text = buildWhatsappConfirmationText(apt, branchAddress);
  return `https://wa.me/${fullDigits}?text=${encodeURIComponent(text)}`;
}

function isUuid(value?: string): boolean {
  return Boolean(
    value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

const PROFESSIONAL_BADGE_THEMES = [
  { border: 'border-l-4 border-l-sky-500', dot: 'bg-sky-500', badge: 'bg-sky-50 text-sky-800 border-sky-200' },
  { border: 'border-l-4 border-l-emerald-500', dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { border: 'border-l-4 border-l-violet-500', dot: 'bg-violet-500', badge: 'bg-violet-50 text-violet-800 border-violet-200' },
  { border: 'border-l-4 border-l-amber-500', dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  { border: 'border-l-4 border-l-rose-500', dot: 'bg-rose-500', badge: 'bg-rose-50 text-rose-800 border-rose-200' },
  { border: 'border-l-4 border-l-teal-500', dot: 'bg-teal-500', badge: 'bg-teal-50 text-teal-800 border-teal-200' },
  { border: 'border-l-4 border-l-indigo-500', dot: 'bg-indigo-500', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { border: 'border-l-4 border-l-fuchsia-500', dot: 'bg-fuchsia-500', badge: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200' },
];

function getProfessionalTheme(profId?: string, profColor?: string) {
  const normalizedColor = (profColor || '').trim().toLowerCase();
  if (normalizedColor.includes('059669') || normalizedColor.includes('10b981')) {
    return PROFESSIONAL_BADGE_THEMES[1];
  }
  if (normalizedColor.includes('7c3aed') || normalizedColor.includes('8b5cf6')) {
    return PROFESSIONAL_BADGE_THEMES[2];
  }
  if (normalizedColor.includes('d97706') || normalizedColor.includes('f59e0b')) {
    return PROFESSIONAL_BADGE_THEMES[3];
  }
  if (normalizedColor.includes('e11d48') || normalizedColor.includes('f43f5e')) {
    return PROFESSIONAL_BADGE_THEMES[4];
  }
  if (normalizedColor.includes('0d9488') || normalizedColor.includes('14b8a6')) {
    return PROFESSIONAL_BADGE_THEMES[5];
  }
  if (normalizedColor.includes('4f46e5') || normalizedColor.includes('6366f1')) {
    return PROFESSIONAL_BADGE_THEMES[6];
  }
  if (normalizedColor.includes('c026d3') || normalizedColor.includes('db2777')) {
    return PROFESSIONAL_BADGE_THEMES[7];
  }
  const key = profId || 'default';
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PROFESSIONAL_BADGE_THEMES[hash % PROFESSIONAL_BADGE_THEMES.length];
}

export const AppointmentsModule: React.FC<AppointmentsModuleProps> = ({
  onNavigateToRecord,
  onNavigateTab,
}) => {
  const { activeBranchId, setActiveBranchId, branches, clinic, organization } = useTenant();
  const {
    currentUser,
    currentRole,
    canCreateInMenu,
    canEditInMenu,
    canDeleteInMenu,
    canViewMenu,
    canConsultMenu,
  } = useAuth();
  const canCreateAppointment = canCreateInMenu('appointments');
  const canEditAppointment = canEditInMenu('appointments');
  const canDeleteAppointment = canDeleteInMenu('appointments');
  const canCreateCommunication = canCreateInMenu('communication');
  const canOpenMedicalRecords = canViewMenu('medical_records') || canConsultMenu('medical_records');
  const canSeeFinancialStatus = canViewMenu('financial') || canConsultMenu('financial');
  const canBillAppointment = canSeeFinancialStatus && canCreateInMenu('financial');
  const scheduleSettingsTarget: 'users' | 'services' | null =
    currentRole === 'super_admin' || currentRole === 'clinic_admin' || canEditInMenu('users')
      ? 'users'
      : canEditInMenu('services')
        ? 'services'
        : null;

  const authorizedBranches = useMemo(() => {
    const orgBranches = isUuid(organization.id)
      ? branches.filter((b) => b.organizationId === organization.id)
      : branches;
    if (
      currentRole !== 'super_admin' &&
      currentRole !== 'clinic_admin' &&
      currentUser.authorizedBranchIds &&
      currentUser.authorizedBranchIds.length > 0
    ) {
      return orgBranches.filter((b) => currentUser.authorizedBranchIds?.includes(b.id));
    }
    return orgBranches;
  }, [branches, organization.id, currentRole, currentUser.authorizedBranchIds]);

  const canSelectAllBranches = useMemo(
    () =>
      authorizedBranches.length > 1 &&
      (currentRole === 'super_admin' ||
        currentRole === 'clinic_admin' ||
        (currentUser.authorizedBranchIds?.length || 0) > 1),
    [authorizedBranches.length, currentRole, currentUser.authorizedBranchIds]
  );

  const effectiveBranchId = useMemo(() => {
    if (activeBranchId === 'all') {
      if (canSelectAllBranches || authorizedBranches.length === 0) return 'all';
      return authorizedBranches[0].id;
    }
    if (authorizedBranches.some((b) => b.id === activeBranchId)) {
      return activeBranchId;
    }
    if (canSelectAllBranches) return 'all';
    return authorizedBranches[0]?.id || 'all';
  }, [activeBranchId, authorizedBranches, canSelectAllBranches]);

  const shouldFilterByBranch = Boolean(
    effectiveBranchId && effectiveBranchId !== 'all' && isUuid(effectiveBranchId)
  );

  const [appointments, setAppointments] = useState<Appointment[]>(() =>
    isUuid(organization.id)
      ? StorageService.getAppointments(
          shouldFilterByBranch ? effectiveBranchId : undefined,
          organization.id
        )
      : []
  );
  const [professionals, setProfessionals] = useState<Professional[]>(() =>
    isUuid(organization.id) ? StorageService.getProfessionals(organization.id) : []
  );

  // Interactive Date & View Filters — abre sempre no dia atual (America/Sao_Paulo)
  const todayYmd = getTodayInBusinessTimezone();
  const [referenceDate, setReferenceDate] = useState<string>(todayYmd);
  const [viewMode, setViewMode] = useState<ViewPeriodMode>('day');
  const [selectedProfessional, setSelectedProfessional] = useState<string>('all');
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Sync & Feedback States
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [sendingWhatsappId, setSendingWhatsappId] = useState<string | null>(null);
  const [whatsappFeedback, setWhatsappFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [googleFeedback, setGoogleFeedback] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);
  const [retryingGoogleId, setRetryingGoogleId] = useState<string | null>(null);
  const [copiedAgendaLink, setCopiedAgendaLink] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [preselectedPatientId, setPreselectedPatientId] = useState<string | undefined>(undefined);
  const [preselectedProfessionalId, setPreselectedProfessionalId] = useState<string | undefined>(undefined);
  const [preselectedNotes, setPreselectedNotes] = useState<string | undefined>(undefined);
  const [defaultOverbook, setDefaultOverbook] = useState<boolean>(false);
  const [isWaitlistOpen, setIsWaitlistOpen] = useState(false);
  const [cancellationModalAppt, setCancellationModalAppt] = useState<Appointment | null>(null);
  const [cancellationReason, setCancellationReason] = useState(
    'Desistência do paciente comunicada por WhatsApp'
  );
  const [billingAppointment, setBillingAppointment] = useState<Appointment | null>(null);
  const [billedAppointmentIds, setBilledAppointmentIds] = useState<Set<string>>(new Set());
  const [financialCategories, setFinancialCategories] = useState<FinancialCategory[]>([]);
  const [clinicServices, setClinicServices] = useState<Service[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>(() =>
    isUuid(organization.id) ? StorageService.getSpecialties(organization.id) : []
  );
  const [clinicPatients, setClinicPatients] = useState<Patient[]>([]);
  const [inactivePatientIds, setInactivePatientIds] = useState<Set<string>>(new Set());

  const clinicDomains = StorageService.getDomainsByClinic(clinic.id);
  const bookingUrl =
    clinicDomains.find(
      (d) =>
        d.isVerified &&
        d.isActive &&
        (d.domainType === 'clinic_booking' || d.domainType === 'booking')
    )?.domain
      ? `https://${
          clinicDomains.find(
            (d) =>
              d.isVerified &&
              d.isActive &&
              (d.domainType === 'clinic_booking' || d.domainType === 'booking')
          )?.domain
        }`
      : getClinicWebsitePublicUrl(StorageService.getWebsite(), clinicDomains);
  const bookingDomain = bookingUrl.replace(/^https?:\/\//, '');

  const scopedProfessionals = useMemo(() => {
    const activeProfs = professionals.filter(
      (p) => p.isActive !== false && (!isUuid(organization.id) || p.organizationId === organization.id)
    );
    if (!shouldFilterByBranch) return activeProfs;
    return activeProfs.filter(
      (p) => !p.branchIds || p.branchIds.length === 0 || p.branchIds.includes(effectiveBranchId)
    );
  }, [professionals, organization.id, shouldFilterByBranch, effectiveBranchId]);

  const visibleSpecialties = useMemo(() => {
    if (!isUuid(organization.id)) return [];
    return specialties.filter(
      (s) =>
        s.isActive !== false &&
        isSpecialtyVisibleToOrgAndBranch(
          s,
          organization.id,
          shouldFilterByBranch ? effectiveBranchId : undefined
        )
    );
  }, [specialties, organization.id, shouldFilterByBranch, effectiveBranchId]);

  const specialtyScopedProfessionals = useMemo(() => {
    if (selectedSpecialty === 'all') return scopedProfessionals;
    return scopedProfessionals.filter((p) =>
      getProfessionalSpecialtyIds(p).includes(selectedSpecialty)
    );
  }, [scopedProfessionals, selectedSpecialty]);

  // Reset imediato de estado em memória quando a clínica ativa muda
  useEffect(() => {
    setAppointments([]);
    setClinicPatients([]);
    setClinicServices([]);
    setSpecialties(isUuid(organization.id) ? StorageService.getSpecialties(organization.id) : []);
    setInactivePatientIds(new Set());
    setBilledAppointmentIds(new Set());
    setFinancialCategories([]);
    setSyncError(null);
    setSelectedProfessional('all');
    setSelectedSpecialty('all');
    setSelectedStatus('all');
    setSearchQuery('');
    setProfessionals(isUuid(organization.id) ? StorageService.getProfessionals(organization.id) : []);
  }, [organization.id]);

  // Garante que os filtros de profissional e especialidade permaneçam válidos para a clínica/filial atual
  useEffect(() => {
    if (
      selectedSpecialty !== 'all' &&
      !visibleSpecialties.some((s) => s.id === selectedSpecialty)
    ) {
      setSelectedSpecialty('all');
    }
  }, [selectedSpecialty, visibleSpecialties]);

  useEffect(() => {
    if (
      selectedProfessional !== 'all' &&
      !specialtyScopedProfessionals.some((p) => p.id === selectedProfessional)
    ) {
      setSelectedProfessional('all');
    }
  }, [selectedProfessional, specialtyScopedProfessionals]);

  const loadBillingMetadata = useCallback(async () => {
    if (!canSeeFinancialStatus || !isUuid(organization.id)) return;
    const [finRes, catRes, srvRes] = await Promise.all([
      FinancialCloudService.fetchFinancialFromCloud(effectiveBranchId, organization.id),
      FinancialCloudService.fetchFinancialCategoriesFromCloud(organization.id),
      FinancialCloudService.fetchServicesFromCloud(organization.id),
    ]);
    const billedSet = new Set<string>();
    for (const tx of finRes.transactions) {
      if (tx.appointmentId && tx.status !== 'cancelled') {
        billedSet.add(tx.appointmentId);
      }
    }
    setBilledAppointmentIds(billedSet);
    setFinancialCategories(catRes.categories);
    setClinicServices(srvRes.services);
  }, [canSeeFinancialStatus, effectiveBranchId, organization.id]);

  const loadAppointments = useCallback(
    async (silent = false) => {
      if (!isUuid(organization.id)) {
        setAppointments([]);
        setIsSyncing(false);
        return;
      }

      if (!silent) setIsSyncing(true);
      const [res, patRes, specRes, profCloudRes] = await Promise.all([
        StorageService.fetchAppointmentsFromCloudDetailed(undefined, {
          organizationId: organization.id,
          branchId: shouldFilterByBranch ? effectiveBranchId : undefined,
        }),
        ClinicalCloudService.fetchPatientsFromCloud(effectiveBranchId, {
          includeInactive: true,
          organizationId: organization.id,
        }).catch(() => ({ patients: [] as Patient[] })),
        SpecialtiesCloudService.fetchSpecialtiesFromCloud({
          organizationId: organization.id,
          includeInactive: false,
        }).catch(() => ({ specialties: StorageService.getSpecialties(organization.id) })),
        ServicesCloudService.fetchActiveProfessionalsFromCloud({
          organizationId: organization.id,
        }).catch(() => ({ professionals: StorageService.getProfessionals(organization.id) })),
      ]);
      setSpecialties(specRes.specialties);
      setSyncError(res.error || null);

      const inactiveSet = new Set<string>();
      const activeList: Patient[] = [];
      for (const pat of patRes.patients) {
        if (pat.isActive === false) {
          inactiveSet.add(pat.id);
        } else {
          activeList.push(pat);
        }
      }
      setInactivePatientIds(inactiveSet);
      setClinicPatients(activeList);

      const orgFiltered = res.appointments.filter((a) => a.organizationId === organization.id);
      const filteredByBranch = shouldFilterByBranch
        ? orgFiltered.filter((a) => a.branchId === effectiveBranchId)
        : orgFiltered;

      setAppointments(filteredByBranch);
      if (profCloudRes.professionals.length > 0) {
        setProfessionals(profCloudRes.professionals);
      } else {
        setProfessionals(StorageService.getProfessionals(organization.id));
      }
      void loadBillingMetadata();
      setLastSyncedAt(
        new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      if (!silent) setIsSyncing(false);
    },
    [organization.id, effectiveBranchId, shouldFilterByBranch, loadBillingMetadata]
  );

  useEffect(() => {
    void loadAppointments(false);
  }, [loadAppointments]);

  // Supabase Realtime subscription (isolado por organization_id) + listener local + polling 30s
  useEffect(() => {
    const supabase = getSupabase();
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

    if (supabase && isUuid(organization.id)) {
      channel = supabase
        .channel(`appointments-realtime-${organization.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'appointments',
            filter: `organization_id=eq.${organization.id}`,
          },
          () => {
            void loadAppointments(true);
          }
        )
        .subscribe();
    }

    const handleStorageUpdate = () => {
      if (!isUuid(organization.id)) {
        setAppointments([]);
        setProfessionals([]);
        return;
      }
      setProfessionals(StorageService.getProfessionals(organization.id));
      setAppointments(
        StorageService.getAppointments(
          shouldFilterByBranch ? effectiveBranchId : undefined,
          organization.id
        )
      );
    };
    window.addEventListener('medsync_storage_update', handleStorageUpdate);

    const pollInterval = window.setInterval(() => {
      if (getSupabase() && isUuid(organization.id)) {
        void loadAppointments(true);
      }
    }, 30000);

    return () => {
      window.removeEventListener('medsync_storage_update', handleStorageUpdate);
      window.clearInterval(pollInterval);
      if (supabase && channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [organization.id, effectiveBranchId, shouldFilterByBranch, loadAppointments]);

  const handleUpdateStatus = async (
    id: string,
    status: AppointmentStatus,
    reasonOrNotes?: string
  ) => {
    setUpdatingId(id);
    setWhatsappFeedback(null);
    const res = await StorageService.updateAppointmentStatusInCloud(id, status, reasonOrNotes);
    if (!res.success && res.error) {
      setSyncError(`Não foi possível atualizar o status no servidor (${res.error}).`);
    } else {
      if (res.googleWarning) {
        setGoogleFeedback({ type: 'warning', text: res.googleWarning });
      }
      if (res.whatsappWarning) {
        setWhatsappFeedback({ type: 'warning', text: res.whatsappWarning });
      } else if (res.whatsappNotice) {
        setWhatsappFeedback({ type: 'success', text: res.whatsappNotice });
      }
    }
    setAppointments(
      StorageService.getAppointments(
        shouldFilterByBranch ? effectiveBranchId : undefined,
        organization.id
      )
    );
    setUpdatingId(null);
  };

  const handleRetryGoogleSync = async (apt: Appointment) => {
    const targetOrgId = apt.organizationId || organization.id;
    if (!targetOrgId) return;
    setRetryingGoogleId(apt.id);
    setGoogleFeedback(null);
    const res = await GoogleCalendarService.syncAppointmentEvent(targetOrgId, apt.id);
    setRetryingGoogleId(null);
    if (res.success) {
      setGoogleFeedback({
        type: 'success',
        text: `Agendamento de ${apt.patientName} sincronizado na agenda individual do profissional no Google Agenda.`,
      });
      void loadAppointments(true);
    } else {
      setGoogleFeedback({
        type: 'warning',
        text: res.error || 'Não foi possível sincronizar o agendamento com o Google Agenda.',
      });
    }
  };

  const handleSendAppointmentWhatsapp = async (apt: Appointment, branchAddr?: string) => {
    if (!apt.patientPhone) return;
    const text = buildWhatsappConfirmationText(apt, branchAddr);
    const megaCreds = resolveMegaapiCredentials(clinic);

    if (megaCreds.isConfigured && megaCreds.hasInstanceKey) {
      setSendingWhatsappId(apt.id);
      setWhatsappFeedback(null);
      const res = await sendWhatsAppMessage(apt.patientPhone, text, clinic, {
        organizationId: apt.organizationId || clinic.organizationId,
        branchId: apt.branchId,
        patientId: apt.patientId,
        patientName: apt.patientName,
        appointmentId: apt.id,
        recordAttemptOnFailure: true,
      });
      setSendingWhatsappId(null);
      if (res.success) {
        setWhatsappFeedback({
          type: 'success',
          text: `Confirmação enviada via WhatsApp para ${apt.patientName}!`,
        });
        setTimeout(() => setWhatsappFeedback(null), 4000);
      } else {
        setWhatsappFeedback({
          type: 'error',
          text: res.error || 'Erro ao enviar confirmação pelo WhatsApp.',
        });
      }
    } else {
      setWhatsappFeedback({
        type: 'warning',
        text: !megaCreds.isConfigured
          ? 'API de WhatsApp não configurada para esta clínica. Configure URL, Instance Key e Token na Central de WhatsApp.'
          : 'Instance Key da MegaAPI não informada nas configurações da clínica.',
      });
    }
  };

  const handleConfirmCancel = async () => {
    if (cancellationModalAppt) {
      const target = cancellationModalAppt;
      setCancellationModalAppt(null);
      await handleUpdateStatus(target.id, 'cancelled', cancellationReason);
    }
  };

  const handleOpenMedicalRecord = async (apt: Appointment) => {
    if (!onNavigateToRecord) return;
    setUpdatingId(apt.id);
    setSyncError(null);
    try {
      if (apt.patientId && isUuid(apt.patientId)) {
        const res = await ClinicalCloudService.fetchPatientByIdFromCloud(apt.patientId);
        if (res.patient) {
          onNavigateToRecord(res.patient);
          return;
        }
        if (res.error) {
          setSyncError(res.error);
          return;
        }
      }

      const cloudPatients = await ClinicalCloudService.fetchPatientsFromCloud(apt.branchId, {
        includeInactive: true,
        organizationId: organization.id,
      });
      if (cloudPatients.error) {
        setSyncError(cloudPatients.error);
        return;
      }

      const targetName = apt.patientName.trim().toLowerCase();
      const targetPhoneDigits = (apt.patientPhone || '').replace(/\D/g, '');
      const matched =
        cloudPatients.patients.find((p) => p.id === apt.patientId) ||
        cloudPatients.patients.find((p) => p.fullName.trim().toLowerCase() === targetName) ||
        (targetPhoneDigits.length >= 8
          ? cloudPatients.patients.find(
              (p) => (p.phone || p.whatsapp || '').replace(/\D/g, '') === targetPhoneDigits
            )
          : undefined);

      if (matched) {
        onNavigateToRecord(matched);
        return;
      }

      setSyncError(
        `Paciente "${apt.patientName}" ainda não possui cadastro vinculado no Supabase. Cadastre ou vincule o paciente antes de abrir o prontuário.`
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCopyBookingLink = () => {
    navigator.clipboard.writeText(bookingUrl);
    setCopiedAgendaLink(true);
    setTimeout(() => setCopiedAgendaLink(false), 2500);
  };

  // Organization + Branch + Period + Search + Status + Strict Professional ID Filtering
  const filteredAppointments = appointments
    .filter((apt) => {
      if (isUuid(organization.id) && apt.organizationId && apt.organizationId !== organization.id) {
        return false;
      }
      if (shouldFilterByBranch && apt.branchId !== effectiveBranchId) {
        return false;
      }
      if (
        currentRole !== 'super_admin' &&
        currentRole !== 'clinic_admin' &&
        currentUser.authorizedBranchIds &&
        currentUser.authorizedBranchIds.length > 0 &&
        apt.branchId &&
        !currentUser.authorizedBranchIds.includes(apt.branchId)
      ) {
        return false;
      }
      const aptLocalDate = getLocalYmd(new Date(apt.startTime));

      if (viewMode === 'day') {
        if (aptLocalDate !== referenceDate) return false;
      } else if (viewMode === 'week') {
        const [ry, rm, rd] = referenceDate.split('-').map(Number);
        const refDt = new Date(ry, (rm || 1) - 1, rd || 1);
        const dayOfWeek = refDt.getDay(); // 0 = Sun ... 6 = Sat
        const weekStart = new Date(refDt);
        weekStart.setDate(refDt.getDate() - dayOfWeek);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);
        const startYmd = getLocalYmd(weekStart);
        const endYmd = getLocalYmd(weekEnd);
        if (aptLocalDate < startYmd || aptLocalDate > endYmd) return false;
      } else if (viewMode === 'month') {
        if (aptLocalDate.slice(0, 7) !== referenceDate.slice(0, 7)) return false;
      }

      if (selectedSpecialty !== 'all') {
        const prof = professionals.find((p) => p.id === apt.professionalId);
        const srv =
          clinicServices.find((s) => s.id === apt.serviceId) ||
          StorageService.getServices(organization.id).find((s) => s.id === apt.serviceId);
        const matchesProfSpec = prof
          ? getProfessionalSpecialtyIds(prof).includes(selectedSpecialty)
          : false;
        const matchesSrvSpec = srv
          ? (srv.specialtyIds || (srv.specialtyId ? [srv.specialtyId] : [])).includes(
              selectedSpecialty
            )
          : false;
        if (!matchesProfSpec && !matchesSrvSpec) {
          return false;
        }
      }

      if (selectedProfessional !== 'all' && apt.professionalId !== selectedProfessional) {
        return false;
      }
      if (selectedStatus !== 'all' && apt.status !== selectedStatus) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchPatient = apt.patientName.toLowerCase().includes(q);
        const matchProf = apt.professionalName.toLowerCase().includes(q);
        const matchService = apt.serviceName?.toLowerCase().includes(q) || false;
        const matchPhone = apt.patientPhone?.toLowerCase().includes(q) || false;
        if (!matchPatient && !matchProf && !matchService && !matchPhone) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());

  const statusBadge = (st: AppointmentStatus) => {
    switch (st) {
      case 'in_consultation':
        return (
          <span className="inline-flex items-center text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-md border border-emerald-300">
            Em Atendimento
          </span>
        );
      case 'waiting_room':
        return (
          <span className="inline-flex items-center text-[11px] font-bold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-md border border-amber-300">
            Na Recepção
          </span>
        );
      case 'confirmed':
        return (
          <span className="inline-flex items-center text-[11px] font-bold text-cyan-800 bg-cyan-50 px-2.5 py-0.5 rounded-md border border-cyan-200">
            Confirmado
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center text-[11px] font-bold text-emerald-700 bg-slate-100 px-2.5 py-0.5 rounded-md border border-slate-300">
            Concluído
          </span>
        );
      case 'no_show':
        return (
          <span className="inline-flex items-center text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-md border border-rose-200">
            Faltou
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center text-[11px] font-semibold text-slate-400 bg-slate-50 px-2.5 py-0.5 rounded-md border border-slate-200 line-through">
            Cancelado
          </span>
        );
      case 'scheduled':
      default:
        return (
          <span className="inline-flex items-center text-[11px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md border border-blue-200">
            Agendado
          </span>
        );
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Agenda Visual de Consultas
            </h1>
            {organization.name && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-800 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-lg">
                <Building2 className="w-3 h-3 text-sky-600" />
                <span>{clinic.tradeName || organization.name}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Gestão isolada por clínica e profissional em tempo real integrada ao portal{' '}
            <code className="font-mono text-slate-700">{bookingDomain}</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Online Booking Portal Actions */}
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
            {DomainResolver.isSimulationAllowed() ? (
              <button
                type="button"
                onClick={() => DomainResolver.setSimulatedDomain(bookingDomain)}
                className="px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition inline-flex items-center gap-1.5"
                title={`Abrir simulador de ${bookingDomain}`}
              >
                <Globe className="w-3.5 h-3.5 text-amber-600" />
                <span>Agenda Online ({bookingDomain})</span>
              </button>
            ) : (
              <a
                href={bookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-amber-600" />
                <span>Agenda Online ({bookingDomain})</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            )}
            <button
              type="button"
              onClick={handleCopyBookingLink}
              className="px-2.5 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border-l border-slate-200 transition inline-flex items-center gap-1"
              title="Copiar link para enviar ao paciente no WhatsApp"
            >
              {copiedAgendaLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedAgendaLink ? 'Copiado!' : 'Copiar Link'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsWaitlistOpen(true)}
            className="px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl transition flex items-center gap-1.5"
          >
            <AlertCircle className="w-4 h-4 text-amber-600" />
            <span>Lista de Espera</span>
          </button>

          {canCreateAppointment && (
            <button
              type="button"
              onClick={() => {
                setEditingAppointment(null);
                setPreselectedPatientId(undefined);
                setPreselectedProfessionalId(undefined);
                setPreselectedNotes(undefined);
                setDefaultOverbook(false);
                setIsFormOpen(true);
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Agendamento</span>
            </button>
          )}
        </div>
      </div>

      {/* Sync retry banner if server communication fails */}
      {syncError && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Aviso na atualização da agenda:</p>
              <p className="text-amber-800 mt-0.5">{syncError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadAppointments(false)}
            className="px-3 py-1.5 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg font-semibold text-amber-900 shrink-0 transition"
          >
            Tentar Novamente
          </button>
        </div>
      )}

      {/* Filter & Period Controls */}
      <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Left: View Mode Segmented Control */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setViewMode('day')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
              viewMode === 'day' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Visão Diária
          </button>
          <button
            type="button"
            onClick={() => setViewMode('week')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
              viewMode === 'week' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Visão Semanal
          </button>
          <button
            type="button"
            onClick={() => setViewMode('month')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
              viewMode === 'month' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Visão Mensal
          </button>
          <button
            type="button"
            onClick={() => setViewMode('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
              viewMode === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Todas as Datas
          </button>
        </div>

        {/* Right: Search, Branch, Professional & Status Dropdowns */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Buscar paciente ou procedimento..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 w-52"
            />
          </div>

          {authorizedBranches.length > 0 && (
            <select
              aria-label="Filtrar por Filial"
              value={effectiveBranchId}
              onChange={(e) => setActiveBranchId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              {canSelectAllBranches && <option value="all">Todas as Filiais</option>}
              {authorizedBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          {visibleSpecialties.length > 0 && (
            <select
              aria-label="Filtrar por Especialidade"
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">Todas as Especialidades</option>
              {visibleSpecialties.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Filtrar por Profissional"
            value={selectedProfessional}
            onChange={(e) => setSelectedProfessional(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">
              {specialtyScopedProfessionals.length > 1
                ? `Todos os Profissionais (${specialtyScopedProfessionals.length})`
                : 'Todos os Profissionais'}
            </option>
            {specialtyScopedProfessionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por Status"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">Todos os Status</option>
            <option value="scheduled">Agendado</option>
            <option value="confirmed">Confirmado</option>
            <option value="waiting_room">Na Recepção</option>
            <option value="in_consultation">Em Atendimento</option>
            <option value="completed">Concluído</option>
            <option value="no_show">Faltou</option>
            <option value="cancelled">Cancelado</option>
          </select>
        </div>
      </div>

      {/* Interactive Date Navigation & Sync Bar */}
      <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setReferenceDate((prev) => addDaysToYmd(prev, -1));
              if (viewMode === 'all') setViewMode('day');
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1 transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Dia Anterior</span>
          </button>

          <input
            type="date"
            value={referenceDate}
            onChange={(e) => {
              if (e.target.value) {
                setReferenceDate(e.target.value);
                if (viewMode === 'all') setViewMode('day');
              }
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />

          <button
            type="button"
            onClick={() => {
              setReferenceDate(todayYmd);
              setViewMode('day');
            }}
            className="px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 font-bold transition"
          >
            Hoje
          </button>

          <button
            type="button"
            onClick={() => {
              setReferenceDate((prev) => addDaysToYmd(prev, 1));
              if (viewMode === 'all') setViewMode('day');
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1 transition"
          >
            <span>Próximo Dia</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <span className="font-semibold text-slate-700 capitalize ml-1">
            {viewMode === 'all'
              ? 'Exibindo todas as datas / próximas consultas'
              : viewMode === 'week'
                ? `Semana de ${formatLongDatePtBr(referenceDate)}`
                : viewMode === 'month'
                  ? `Mês de ${new Date(`${referenceDate}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`
                  : formatLongDatePtBr(referenceDate)}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadAppointments(false)}
            disabled={isSyncing}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-600 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Sincronizando...' : 'Sincronizar Agora'}</span>
          </button>

          <span className="text-slate-500 font-medium tabular-nums">
            {filteredAppointments.length}{' '}
            {filteredAppointments.length === 1 ? 'consulta' : 'consultas'}
            {lastSyncedAt && <span className="text-[10px] text-slate-400 ml-1.5">({lastSyncedAt})</span>}
          </span>
        </div>
      </div>

      {whatsappFeedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            whatsappFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : whatsappFeedback.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{whatsappFeedback.text}</span>
          <button
            type="button"
            onClick={() => setWhatsappFeedback(null)}
            className="text-[11px] font-bold underline shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {googleFeedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            googleFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span>{googleFeedback.text}</span>
          <button
            type="button"
            onClick={() => setGoogleFeedback(null)}
            className="text-[11px] font-bold underline shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Appointments Table (responsive overflow-x with unclipped Actions column) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-3.5 w-[135px]">Horário</th>
                <th className="py-3 px-3.5">Paciente & Contato</th>
                <th className="py-3 px-3.5">Profissional & Sala</th>
                <th className="py-3 px-3.5">Procedimento</th>
                <th className="py-3 px-3.5 w-[135px]">Status</th>
                <th className="py-3 px-3.5 text-right w-[290px]">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAppointments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 space-y-2">
                    <p>Nenhum agendamento encontrado para o filtro selecionado.</p>
                    {viewMode !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setViewMode('all')}
                        className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg border border-sky-200 transition"
                      >
                        Ver Todas as Datas / Próximas Consultas
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredAppointments.map((apt) => {
                  const startDt = new Date(apt.startTime);
                  const endDt = new Date(apt.endTime);
                  const startTimeStr = startDt.toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const endTimeStr = endDt.toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const durationMinutes =
                    apt.serviceDurationMinutesSnapshot ??
                    Math.max(5, Math.round((endDt.getTime() - startDt.getTime()) / 60000));
                  const dateStr = startDt.toLocaleDateString('pt-BR');
                  const profObj = professionals.find((p) => p.id === apt.professionalId);
                  const profTheme = getProfessionalTheme(apt.professionalId, profObj?.color);
                  const branchObj = branches.find((b) => b.id === apt.branchId);
                  const branchAddr = branchObj
                    ? `${branchObj.name} (${branchObj.street}, ${branchObj.number} - ${branchObj.city}/${branchObj.state})`
                    : undefined;
                  const waHref = apt.patientPhone
                    ? buildWhatsappUrl(apt.patientPhone, apt, branchAddr)
                    : '';
                  const isBusy = updatingId === apt.id;
                  const isPatientInactive = inactivePatientIds.has(apt.patientId);

                  return (
                    <tr
                      key={apt.id}
                      className={`${profTheme.border} ${
                        isPatientInactive
                          ? 'bg-slate-50/90 hover:bg-slate-100/80 transition'
                          : 'hover:bg-slate-50/70 transition'
                      }`}
                    >
                      {/* Time & Duration */}
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900 tabular-nums font-mono">
                          {startTimeStr} - {endTimeStr}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[11px] text-slate-500 tabular-nums font-mono">
                            {dateStr}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">
                            <Clock className="w-2.5 h-2.5 text-slate-500" />
                            {durationMinutes} min
                          </span>
                        </div>
                        {apt.isOverbook && (
                          <span className="inline-block mt-0.5 text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                            Encaixe
                          </span>
                        )}
                      </td>

                      {/* Patient */}
                      <td className="py-3 px-3.5 max-w-[230px]">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                          <span className={isPatientInactive ? 'text-slate-600' : ''}>{formatPatientNameUppercase(apt.patientName)}</span>
                          {isPatientInactive && (
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700 bg-slate-200 border border-slate-300 px-1.5 py-0.5 rounded">
                              INATIVO
                            </span>
                          )}
                          {apt.appointmentType === 'telemedicina' && (
                            <span className="text-[10px] text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded font-semibold">
                              Telemedicina
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono block">
                          {apt.patientPhone || 'Sem telefone'}
                        </span>
                        {apt.notes && (
                          <p className="text-[11px] text-slate-500 italic truncate mt-0.5" title={apt.notes}>
                            "{apt.notes}"
                          </p>
                        )}
                      </td>

                      {/* Professional & Room */}
                      <td className="py-3 px-3.5 max-w-[220px]">
                        <div
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold max-w-full ${profTheme.badge}`}
                        >
                          <span className={`w-2 h-2 rounded-full shrink-0 ${profTheme.dot}`} />
                          <Stethoscope className="w-3 h-3 shrink-0" />
                          <span className="truncate">{apt.professionalName}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 block truncate mt-0.5 pl-0.5">
                          {apt.roomName || 'Consultório 01'}
                        </span>
                      </td>

                      {/* Service & Branch */}
                      <td className="py-3 px-3.5 max-w-[190px]">
                        <span className="font-medium text-slate-800 block truncate">
                          {apt.serviceName || 'Consulta Médica'}
                        </span>
                        <span className="text-[10px] text-slate-500 block truncate mt-0.5">
                          {apt.branchName || branchObj?.name || 'Unidade'}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        {statusBadge(apt.status)}
                        {apt.googleSyncStatus === 'synced' && (
                          <span
                            className="inline-flex items-center gap-1 mt-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded"
                            title="Sincronizado com o Google Agenda do profissional"
                          >
                            <Calendar className="w-2.5 h-2.5" />
                            Google Agenda
                          </span>
                        )}
                        {apt.googleSyncStatus === 'sync_failed' && (
                          <div className="mt-1 flex items-center gap-1 flex-wrap">
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded"
                              title={apt.googleSyncError || 'Falha ao sincronizar com Google Agenda'}
                            >
                              Falha Google
                            </span>
                            {canEditAppointment && !isPatientInactive && (
                              <button
                                type="button"
                                disabled={retryingGoogleId === apt.id}
                                onClick={() => void handleRetryGoogleSync(apt)}
                                className="text-[10px] font-bold text-sky-700 hover:underline disabled:opacity-50"
                              >
                                {retryingGoogleId === apt.id ? 'Reenviando...' : 'Reenviar'}
                              </button>
                            )}
                          </div>
                        )}
                        {apt.cancellationReason && (
                          <p
                            className="text-[10px] text-rose-500 italic mt-0.5 max-w-[130px] truncate"
                            title={apt.cancellationReason}
                          >
                            {apt.cancellationReason}
                          </p>
                        )}
                      </td>

                      {/* Actions Column (Never clipped) */}
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {/* scheduled -> Confirmar + WhatsApp + Faltou + Cancelar */}
                          {apt.status === 'scheduled' && (
                            <>
                              {canEditAppointment && !isPatientInactive && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleUpdateStatus(apt.id, 'confirmed')}
                                  className="px-2.5 py-1 text-[11px] font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition"
                                >
                                  Confirmar
                                </button>
                              )}
                              {waHref && !isPatientInactive && (canEditAppointment || canCreateCommunication) && (
                                resolveMegaapiCredentials(clinic).isConfigured ? (
                                  <button
                                    type="button"
                                    disabled={sendingWhatsappId === apt.id}
                                    onClick={() => void handleSendAppointmentWhatsapp(apt, branchAddr)}
                                    className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition inline-flex items-center gap-1 disabled:opacity-60"
                                    title="Enviar confirmação automática via WhatsApp"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>{sendingWhatsappId === apt.id ? 'Enviando...' : 'WhatsApp'}</span>
                                  </button>
                                ) : (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => void handleSendAppointmentWhatsapp(apt, branchAddr)}
                                    className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition inline-flex items-center gap-1"
                                    title="Enviar confirmação via WhatsApp"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>WhatsApp</span>
                                  </a>
                                )
                              )}
                              {canEditAppointment && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleUpdateStatus(apt.id, 'no_show')}
                                  className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                >
                                  Faltou
                                </button>
                              )}
                              {(canEditAppointment || canDeleteAppointment) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setCancellationModalAppt(apt)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-rose-700 hover:bg-slate-100 rounded-lg transition"
                                >
                                  Cancelar
                                </button>
                              )}
                            </>
                          )}

                          {/* confirmed -> Chegou + WhatsApp + Faltou + Cancelar */}
                          {apt.status === 'confirmed' && (
                            <>
                              {canEditAppointment && !isPatientInactive && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleUpdateStatus(apt.id, 'waiting_room')}
                                  className="px-2.5 py-1 text-[11px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition inline-flex items-center gap-1"
                                >
                                  <UserCheck className="w-3 h-3" />
                                  <span>Chegou</span>
                                </button>
                              )}
                              {waHref && !isPatientInactive && (canEditAppointment || canCreateCommunication) && (
                                resolveMegaapiCredentials(clinic).isConfigured ? (
                                  <button
                                    type="button"
                                    disabled={sendingWhatsappId === apt.id}
                                    onClick={() => void handleSendAppointmentWhatsapp(apt, branchAddr)}
                                    className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition inline-flex items-center gap-1 disabled:opacity-60"
                                    title="Enviar mensagem de confirmação via WhatsApp"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>{sendingWhatsappId === apt.id ? 'Enviando...' : 'WhatsApp'}</span>
                                  </button>
                                ) : (
                                  <a
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => void handleSendAppointmentWhatsapp(apt, branchAddr)}
                                    className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition inline-flex items-center gap-1"
                                    title="Enviar mensagem de confirmação no WhatsApp"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>WhatsApp</span>
                                  </a>
                                )
                              )}
                              {canEditAppointment && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleUpdateStatus(apt.id, 'no_show')}
                                  className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                >
                                  Faltou
                                </button>
                              )}
                              {(canEditAppointment || canDeleteAppointment) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setCancellationModalAppt(apt)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-rose-700 hover:bg-slate-100 rounded-lg transition"
                                >
                                  Cancelar
                                </button>
                              )}
                            </>
                          )}

                          {/* waiting_room -> Chamar / Iniciar + Faltou + Cancelar */}
                          {apt.status === 'waiting_room' && (
                            <>
                              {canEditAppointment && !isPatientInactive && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleUpdateStatus(apt.id, 'in_consultation')}
                                  className="px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition inline-flex items-center gap-1"
                                >
                                  <Play className="w-3 h-3" />
                                  <span>Chamar / Iniciar</span>
                                </button>
                              )}
                              {canEditAppointment && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleUpdateStatus(apt.id, 'no_show')}
                                  className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                >
                                  Faltou
                                </button>
                              )}
                              {(canEditAppointment || canDeleteAppointment) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setCancellationModalAppt(apt)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-rose-700 hover:bg-slate-100 rounded-lg transition"
                                >
                                  Cancelar
                                </button>
                              )}
                            </>
                          )}

                          {/* in_consultation -> Prontuário + Concluir */}
                          {apt.status === 'in_consultation' && (
                            <>
                              {onNavigateToRecord && canOpenMedicalRecords && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenMedicalRecord(apt)}
                                  className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition inline-flex items-center gap-1"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>Prontuário</span>
                                </button>
                              )}
                              {canEditAppointment && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleUpdateStatus(apt.id, 'completed')}
                                  className="px-2.5 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-lg transition inline-flex items-center gap-1"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Concluir</span>
                                </button>
                              )}
                            </>
                          )}

                          {/* completed -> allow historical PEP consultation even if patient is inactive */}
                          {apt.status === 'completed' && onNavigateToRecord && canOpenMedicalRecords && (
                            <button
                              type="button"
                              onClick={() => void handleOpenMedicalRecord(apt)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition inline-flex items-center gap-1"
                              title="Consultar prontuário histórico do atendimento"
                            >
                              <FileText className="w-3 h-3" />
                              <span>Prontuário</span>
                            </button>
                          )}

                          {/* completed / no_show / cancelled -> Reabrir / Reagendar (somente paciente ativo) */}
                          {(apt.status === 'completed' ||
                            apt.status === 'no_show' ||
                            apt.status === 'cancelled') &&
                            canEditAppointment &&
                            !isPatientInactive && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpdateStatus(apt.id, 'scheduled')}
                              className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition inline-flex items-center gap-1"
                              title="Reabrir agendamento para status Agendado"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reabrir / Reagendar</span>
                            </button>
                          )}

                          {/* Financial Billing Badge / Action (only for authorized users) */}
                          {canSeeFinancialStatus && apt.status !== 'cancelled' && (
                            billedAppointmentIds.has(apt.id) ? (
                              <span
                                className="px-2 py-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg inline-flex items-center gap-1"
                                title="Consulta já possui conta a receber gerada no Financeiro"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Faturado</span>
                              </span>
                            ) : (
                              canBillAppointment && !isPatientInactive && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (clinicPatients.length === 0) {
                                      const patRes = await ClinicalCloudService.fetchPatientsFromCloud(
                                        effectiveBranchId,
                                        { includeInactive: false, organizationId: organization.id }
                                      ).catch(() => ({ patients: [] as Patient[] }));
                                      setClinicPatients(patRes.patients);
                                    }
                                    setBillingAppointment(apt);
                                  }}
                                  className="px-2 py-1 text-[11px] font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition inline-flex items-center gap-1"
                                  title="Gerar Conta a Receber para esta consulta"
                                >
                                  <DollarSign className="w-3 h-3" />
                                  <span>Cobrar</span>
                                </button>
                              )
                            )
                          )}

                          {/* Edit button */}
                          {canEditAppointment && !isPatientInactive && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAppointment(apt);
                                setIsFormOpen(true);
                              }}
                              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition"
                              title="Editar Agendamento"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancellation Reason Modal */}
      {cancellationModalAppt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Confirmar Cancelamento</h3>
            <p className="text-xs text-slate-600">
              Você está cancelando a consulta de{' '}
              <strong>{cancellationModalAppt.patientName}</strong> com{' '}
              {cancellationModalAppt.professionalName}.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Motivo do Cancelamento
              </label>
              <textarea
                rows={3}
                value={cancellationReason}
                onChange={(e) => setCancellationReason(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancellationModalAppt(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-800"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmCancel()}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
              >
                Confirmar Cancelamento
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Appointment Form Modal */}
      <AppointmentFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        existingAppointment={editingAppointment}
        preselectedPatientId={preselectedPatientId}
        preselectedProfessionalId={preselectedProfessionalId}
        preselectedNotes={preselectedNotes}
        defaultOverbook={defaultOverbook}
        defaultDate={referenceDate}
        onOpenScheduleSettings={
          onNavigateTab && scheduleSettingsTarget
            ? () => {
                setIsFormOpen(false);
                onNavigateTab(scheduleSettingsTarget);
              }
            : undefined
        }
        onSaveSuccess={(warning) => {
          void loadAppointments(true);
          if (warning) {
            setGoogleFeedback({ type: 'warning', text: warning });
          }
        }}
      />

      {/* Waitlist Modal */}
      <WaitlistModal
        isOpen={isWaitlistOpen}
        onClose={() => setIsWaitlistOpen(false)}
        onBookPatient={(patientId, profId, notes) => {
          if (!canCreateAppointment) return;
          if (inactivePatientIds.has(patientId)) {
            setSyncError(
              'Este paciente encontra-se INATIVO e não pode receber novos agendamentos pela fila de espera. Reative-o na Gestão de Pacientes.'
            );
            return;
          }
          setEditingAppointment(null);
          setPreselectedPatientId(patientId);
          setPreselectedProfessionalId(profId);
          setPreselectedNotes(notes);
          setDefaultOverbook(true);
          setIsFormOpen(true);
        }}
      />

      {/* Consultation Billing Modal */}
      {canBillAppointment && (
        <BillClinicalOriginModal
          isOpen={Boolean(billingAppointment)}
          onClose={() => setBillingAppointment(null)}
          organizationId={organization.id}
          activeBranchId={effectiveBranchId}
          branches={authorizedBranches}
          categories={financialCategories}
          patients={clinicPatients}
          professionals={professionals}
          services={clinicServices}
          preselectedAppointment={billingAppointment}
          onBilled={loadBillingMetadata}
        />
      )}
    </div>
  );
};
