import React, { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  FinancialCategory,
  Patient,
  Service,
} from '../../types';
import { StorageService } from '../../services/storage';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import { FinancialCloudService } from '../../services/financialCloudService';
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

interface AppointmentsModuleProps {
  onNavigateToRecord?: (patient: Patient) => void;
}

type ViewPeriodMode = 'day' | 'week' | 'month' | 'all';

function getLocalYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
  const dt = new Date(apt.startTime);
  const dateStr = dt.toLocaleDateString('pt-BR');
  const timeStr = dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `Olá, ${apt.patientName}! Confirmamos sua consulta (${apt.serviceName || 'Atendimento Médico'}) com ${apt.professionalName} no dia ${dateStr} às ${timeStr}${branchAddress ? ` na ${branchAddress}` : ''}. Caso precise remarcar, nos avise por aqui.`;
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

export const AppointmentsModule: React.FC<AppointmentsModuleProps> = ({ onNavigateToRecord }) => {
  const { activeBranchId, branches, clinic, organization } = useTenant();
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

  const shouldFilterByBranch = Boolean(
    activeBranchId && activeBranchId !== 'all' && isUuid(activeBranchId)
  );

  const [appointments, setAppointments] = useState<Appointment[]>(() =>
    StorageService.getAppointments(shouldFilterByBranch ? activeBranchId : undefined)
  );
  const professionals = StorageService.getProfessionals();

  // Interactive Date & View Filters
  const todayYmd = getLocalYmd();
  const [referenceDate, setReferenceDate] = useState<string>(todayYmd);
  const [viewMode, setViewMode] = useState<ViewPeriodMode>('all');
  const [selectedProfessional, setSelectedProfessional] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Sync & Feedback States
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [sendingWhatsappId, setSendingWhatsappId] = useState<string | null>(null);
  const [whatsappFeedback, setWhatsappFeedback] = useState<{
    type: 'success' | 'error';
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

  const loadBillingMetadata = useCallback(async () => {
    if (!canSeeFinancialStatus) return;
    const [finRes, catRes, srvRes] = await Promise.all([
      FinancialCloudService.fetchFinancialFromCloud(activeBranchId, organization.id),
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
  }, [canSeeFinancialStatus, activeBranchId, organization.id]);

  const loadAppointments = useCallback(
    async (silent = false) => {
      if (!silent) setIsSyncing(true);
      const [res, patRes] = await Promise.all([
        StorageService.fetchAppointmentsFromCloudDetailed(),
        ClinicalCloudService.fetchPatientsFromCloud(activeBranchId, { includeInactive: true }).catch(
          () => ({ patients: [] as Patient[] })
        ),
      ]);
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

      const filteredByBranch = shouldFilterByBranch
        ? res.appointments.filter((a) => a.branchId === activeBranchId)
        : res.appointments;

      setAppointments(filteredByBranch);
      void loadBillingMetadata();
      setLastSyncedAt(
        new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      if (!silent) setIsSyncing(false);
    },
    [activeBranchId, shouldFilterByBranch, loadBillingMetadata]
  );

  useEffect(() => {
    void loadAppointments(false);
  }, [loadAppointments]);

  // Supabase Realtime subscription + localStorage listener + 30s fallback polling
  useEffect(() => {
    const supabase = getSupabase();
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

    if (supabase) {
      channel = supabase
        .channel('appointments-realtime')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'appointments' },
          () => {
            void loadAppointments(true);
          }
        )
        .subscribe();
    }

    const handleStorageUpdate = () => {
      setAppointments(
        StorageService.getAppointments(shouldFilterByBranch ? activeBranchId : undefined)
      );
    };
    window.addEventListener('medsync_storage_update', handleStorageUpdate);

    const pollInterval = window.setInterval(() => {
      if (getSupabase()) {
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
  }, [activeBranchId, shouldFilterByBranch, loadAppointments]);

  const handleUpdateStatus = async (
    id: string,
    status: AppointmentStatus,
    reasonOrNotes?: string
  ) => {
    setUpdatingId(id);
    const res = await StorageService.updateAppointmentStatusInCloud(id, status, reasonOrNotes);
    if (!res.success && res.error) {
      setSyncError(`Não foi possível atualizar o status no servidor (${res.error}).`);
    } else if (res.googleWarning) {
      setGoogleFeedback({ type: 'warning', text: res.googleWarning });
    }
    setAppointments(
      StorageService.getAppointments(shouldFilterByBranch ? activeBranchId : undefined)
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

    if (megaCreds.isConfigured) {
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
      await StorageService.sendMessageToCloud({
        organizationId: apt.organizationId || clinic.organizationId,
        branchId: apt.branchId,
        patientId: apt.patientId,
        appointmentId: apt.id,
        patientName: apt.patientName,
        recipientPhone: apt.patientPhone,
        channel: 'whatsapp',
        direction: 'outbound',
        content: text,
        status: 'sent',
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

  // Period + Search + Status + Professional Filtering
  const filteredAppointments = appointments
    .filter((apt) => {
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

      if (selectedProfessional !== 'all') {
        const selectedProfObj = professionals.find((p) => p.id === selectedProfessional);
        const matchesId = apt.professionalId === selectedProfessional;
        const matchesName = Boolean(
          selectedProfObj &&
            apt.professionalName.toLowerCase().includes(selectedProfObj.fullName.toLowerCase())
        );
        if (!matchesId && !matchesName) {
          return false;
        }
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
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Agenda Visual de Consultas
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Gestão de atendimentos em tempo real integrada ao portal <code className="font-mono text-slate-700">{bookingDomain}</code>.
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
      <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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

        {/* Right: Search & Dropdowns */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Buscar paciente ou procedimento..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 w-56"
            />
          </div>

          <select
            value={selectedProfessional}
            onChange={(e) => setSelectedProfessional(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">Todos os Profissionais</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>

          <select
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
                  const dateStr = startDt.toLocaleDateString('pt-BR');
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
                      className={
                        isPatientInactive
                          ? 'bg-slate-50/90 hover:bg-slate-100/80 transition'
                          : 'hover:bg-slate-50/70 transition'
                      }
                    >
                      {/* Time */}
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900 tabular-nums font-mono">
                          {startTimeStr} - {endTimeStr}
                        </div>
                        <span className="text-[11px] text-slate-500 tabular-nums font-mono block">
                          {dateStr}
                        </span>
                        {apt.isOverbook && (
                          <span className="inline-block mt-0.5 text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                            Encaixe
                          </span>
                        )}
                      </td>

                      {/* Patient */}
                      <td className="py-3 px-3.5 max-w-[230px]">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                          <span className={isPatientInactive ? 'text-slate-600' : ''}>{apt.patientName}</span>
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
                      <td className="py-3 px-3.5 max-w-[210px]">
                        <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                          <Stethoscope className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                          <span className="truncate">{apt.professionalName}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {apt.roomName || 'Consultório 01'}
                        </span>
                      </td>

                      {/* Service */}
                      <td className="py-3 px-3.5 max-w-[190px]">
                        <span className="font-medium text-slate-800 block truncate">
                          {apt.serviceName || 'Consulta Médica'}
                        </span>
                        <span className="text-[10px] text-slate-400 block truncate">
                          {apt.branchName || branchObj?.name || 'Unidade Matriz'}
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
                                        activeBranchId,
                                        { includeInactive: false }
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
          activeBranchId={activeBranchId}
          branches={branches}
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
