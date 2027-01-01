import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Calendar,
  AlertTriangle,
  Loader2,
  UserPlus,
  Users,
  RefreshCw,
  CheckCircle2,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  Patient,
  Professional,
  ProfessionalAvailabilityRule,
  ProfessionalTimeBlock,
  Service,
  Specialty,
} from '../../types';
import { StorageService } from '../../services/storage';
import {
  formatPatientNameUppercase,
  sortPatientsAlphabetically,
} from '../../services/patientFormatting';
import { PatientAutocomplete } from '../../components/PatientAutocomplete';
import { PatientSearchOption } from '../../services/patientSearch';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import {
  ServicesCloudService,
  buildAvailableSlotSuggestions,
  calculateEndTimeFromStart,
  evaluateLocalSlotAvailability,
  resolveProfessionalSelectionOnServiceChange,
} from '../../services/servicesCloudService';
import {
  SpecialtiesCloudService,
  getProfessionalSpecialtyIds,
  isSpecialtyVisibleToOrgAndBranch,
} from '../../services/specialtiesCloudService';
import { useTenant } from '../../contexts/TenantContext';
import { fetchAvailableSlots, N8nAvailableSlot } from '../../services/n8nService';
import { formatCpf, formatPhone } from '../../services/brazilianFormatters';
import { GoogleCalendarService } from '../../services/googleCalendarService';

interface AppointmentFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingAppointment?: Appointment | null;
  preselectedPatientId?: string;
  preselectedProfessionalId?: string;
  preselectedNotes?: string;
  defaultOverbook?: boolean;
  defaultDate?: string;
  onOpenScheduleSettings?: () => void;
  onSaveSuccess: (googleSyncWarning?: string) => void;
}

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const AppointmentFormModal: React.FC<AppointmentFormModalProps> = ({
  isOpen,
  onClose,
  existingAppointment,
  preselectedPatientId,
  preselectedProfessionalId,
  preselectedNotes,
  defaultOverbook = false,
  defaultDate,
  onOpenScheduleSettings,
  onSaveSuccess,
}) => {
  const { branches, activeBranchId, clinic, organization } = useTenant();
  const [patients, setPatients] = useState<Patient[]>(() =>
    StorageService.getPatients(undefined, { includeInactive: false, organizationId: organization.id })
  );
  const [professionals, setProfessionals] = useState<Professional[]>(() =>
    StorageService.getProfessionals(organization.id).filter((p) => p.isActive !== false)
  );
  const [allServices, setAllServices] = useState<Service[]>(() =>
    StorageService.getServices(organization.id)
  );
  const [cloudAppointments, setCloudAppointments] = useState<Appointment[]>(() =>
    StorageService.getAppointments(undefined, organization.id)
  );
  const [availabilityRules, setAvailabilityRules] = useState<ProfessionalAvailabilityRule[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<ProfessionalTimeBlock[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>(() =>
    StorageService.getSpecialties(organization.id)
  );
  const rooms = StorageService.getRooms(organization.id);

  const defaultBranch = activeBranchId !== 'all' ? activeBranchId : branches[0]?.id || '';

  const [patientMode, setPatientMode] = useState<'existing' | 'new'>('existing');
  const [branchId, setBranchId] = useState(defaultBranch);
  const [patientId, setPatientId] = useState(patients[0]?.id || '');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('all');
  const [professionalId, setProfessionalId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [roomId, setRoomId] = useState(rooms[0]?.id || '');

  // New inline patient fields
  const [newPatientName, setNewPatientName] = useState('');
  const [newPatientCpf, setNewPatientCpf] = useState('');
  const [newPatientPhone, setNewPatientPhone] = useState('');
  const [newPatientEmail, setNewPatientEmail] = useState('');

  const [date, setDate] = useState(defaultDate || getLocalTodayIso());
  const [time, setTime] = useState('09:00');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [status, setStatus] = useState<AppointmentStatus>('scheduled');
  const [appointmentType, setAppointmentType] = useState<'presencial' | 'telemedicina'>('presencial');
  const [notes, setNotes] = useState('');
  const [isOverbook, setIsOverbook] = useState(false);
  const [sendToN8n, setSendToN8n] = useState(true);

  // External/Google slots state
  const [n8nSlots, setN8nSlots] = useState<N8nAvailableSlot[]>([]);
  const [externalSlotsLoaded, setExternalSlotsLoaded] = useState(false);
  const [googleWarning, setGoogleWarning] = useState('');
  const [requiresConfirmation, setRequiresConfirmation] = useState(false);
  const [availabilityCode, setAvailabilityCode] = useState('');
  const [autoSelectedInfo, setAutoSelectedInfo] = useState<{ id: string; fullName: string } | null>(
    null
  );
  const [selectedN8nInicio, setSelectedN8nInicio] = useState<string>('');
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsInfo, setSlotsInfo] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [googleCalStatusByProf, setGoogleCalStatusByProf] = useState<
    Record<string, string>
  >({});
  const loadSlotsSeqRef = useRef(0);

  const autoSelectEnabled = Boolean(clinic.autoSelectProfessional);

  const patientAutocompleteOptions = useMemo<PatientSearchOption[]>(() => {
    const list: PatientSearchOption[] = [];
    if (
      existingAppointment &&
      existingAppointment.patientId &&
      !patients.some((p) => p.id === existingAppointment.patientId)
    ) {
      list.push({
        id: existingAppointment.patientId,
        fullName: existingAppointment.patientName || 'Paciente',
        isActive: false,
        organizationId: organization.id,
        disabled: true,
        displayLabel: `${formatPatientNameUppercase(existingAppointment.patientName)} (INATIVO — histórico preservado)`,
      });
    }
    for (const p of patients) {
      list.push({
        id: p.id,
        fullName: p.fullName,
        socialName: p.socialName,
        documentCpf: p.documentCpf,
        phone: p.phone,
        whatsapp: p.whatsapp,
        isActive: p.isActive,
        organizationId: p.organizationId || organization.id,
      });
    }
    return list;
  }, [patients, existingAppointment, organization.id]);

  const handleRemotePatientSearch = async (query: string): Promise<PatientSearchOption[]> => {
    const res = await ClinicalCloudService.searchPatientsFromCloud({
      query,
      branchId: activeBranchId,
      organizationId: organization.id,
      includeInactive: false,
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
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const latestPatients = StorageService.getPatients(undefined, {
      includeInactive: false,
      organizationId: organization.id,
    });
    const latestProfs = StorageService.getProfessionals(organization.id).filter(
      (p) => p.isActive !== false
    );
    const latestServices = StorageService.getServices(organization.id);
    const activeServicesInit = latestServices.filter((s) => s.isActive !== false);

    setPatients(latestPatients);
    setProfessionals(latestProfs);
    setAllServices(latestServices);
    setSpecialties(StorageService.getSpecialties(organization.id));
    setSpecialtyFilter('all');
    setCloudAppointments(StorageService.getAppointments(undefined, organization.id));
    setErrorMessage('');

    if (existingAppointment) {
      const dt = new Date(existingAppointment.startTime);
      const localDate = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const localTime = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
      const endDt = new Date(existingAppointment.endTime);
      const diffMins =
        existingAppointment.serviceDurationMinutesSnapshot ||
        Math.max(5, Math.round((endDt.getTime() - dt.getTime()) / 60000));

      setPatientMode('existing');
      setBranchId(existingAppointment.branchId || defaultBranch);
      setPatientId(existingAppointment.patientId || latestPatients[0]?.id || '');
      setServiceId(existingAppointment.serviceId || activeServicesInit[0]?.id || '');
      setProfessionalId(existingAppointment.professionalId || '');
      setRoomId(existingAppointment.roomId || rooms[0]?.id || '');
      setDate(localDate);
      setTime(localTime);
      setDurationMinutes(diffMins || 30);
      setStatus(existingAppointment.status);
      setAppointmentType(existingAppointment.appointmentType || 'presencial');
      setNotes(existingAppointment.notes || '');
      setIsOverbook(Boolean(existingAppointment.isOverbook));
      setSendToN8n(false);
    } else {
      const profResolution = resolveProfessionalSelectionOnServiceChange(
        undefined,
        latestProfs,
        preselectedProfessionalId || '',
        defaultBranch,
        { requireExplicitSelection: true, autoSelectEnabled: false }
      );
      const preselectedIsActive =
        preselectedPatientId && latestPatients.some((p) => p.id === preselectedPatientId);

      setPatientMode(latestPatients.length > 0 ? 'existing' : 'new');
      setBranchId(defaultBranch);
      setPatientId(preselectedIsActive ? preselectedPatientId || '' : latestPatients[0]?.id || '');
      setServiceId('');
      setProfessionalId(
        preselectedProfessionalId &&
          profResolution.compatibleProfessionals.some((p) => p.id === preselectedProfessionalId)
          ? preselectedProfessionalId
          : ''
      );
      setRoomId(rooms[0]?.id || '');
      setDate(defaultDate || getLocalTodayIso());
      setTime('09:00');
      setDurationMinutes(30);
      setStatus('scheduled');
      setAppointmentType('presencial');
      setNotes(preselectedNotes || '');
      setIsOverbook(defaultOverbook);
      setSendToN8n(true);
      setNewPatientName('');
      setNewPatientCpf('');
      setNewPatientPhone('');
      setNewPatientEmail('');
    }
    setSelectedN8nInicio('');
    setExternalSlotsLoaded(false);
    setGoogleWarning('');
    setRequiresConfirmation(false);
    setAvailabilityCode('');
    setAutoSelectedInfo(null);

    Promise.all([
      ClinicalCloudService.fetchPatientsFromCloud(defaultBranch, {
        includeInactive: false,
        organizationId: organization.id,
      }),
      ServicesCloudService.fetchActiveProfessionalsFromCloud({
        organizationId: organization.id,
      }),
      ServicesCloudService.fetchServicesWithProfessionalsFromCloud({
        organizationId: organization.id,
        includeInactive: true,
      }),
      ServicesCloudService.fetchAvailabilityAndBlocksFromCloud({
        organizationId: organization.id,
      }),
      StorageService.fetchAppointmentsFromCloudDetailed(undefined, {
        organizationId: organization.id,
      }),
      SpecialtiesCloudService.fetchSpecialtiesFromCloud({
        organizationId: organization.id,
        includeInactive: false,
      }),
      GoogleCalendarService.fetchStatus(organization.id).catch(() => ({
        integration: null,
        professionalCalendars: [],
        syncLogs: [],
      })),
    ]).then(([patRes, profResCloud, srvRes, schedRes, aptRes, specRes, googleRes]) => {
      if (cancelled) return;
      if (specRes.specialties.length > 0) {
        setSpecialties(specRes.specialties);
      }

      const calMap: Record<string, string> = {};
      for (const cal of googleRes.professionalCalendars || []) {
        calMap[cal.professionalId] = cal.syncStatus || 'linked';
      }
      setGoogleCalStatusByProf(calMap);

      const freshProfs =
        profResCloud.professionals.length > 0 ? profResCloud.professionals : latestProfs;
      if (profResCloud.professionals.length > 0) {
        setProfessionals(profResCloud.professionals);
      }

      const activeList = sortPatientsAlphabetically(
        patRes.patients.filter((p) => p.isActive !== false)
      );
      setPatients(activeList);

      if (srvRes.services.length > 0) {
        setAllServices(srvRes.services);
        const activeSrvs = srvRes.services.filter((s) => s.isActive !== false);
        if (!existingAppointment) {
          setServiceId((prevSrvId) => {
            if (!prevSrvId) {
              // Sem procedimento pré-selecionado: mantém todos os profissionais ativos visíveis
              return '';
            }
            const kept = activeSrvs.find((s) => s.id === prevSrvId);
            if (kept) {
              setDurationMinutes(kept.durationMinutes);
              const profRes = resolveProfessionalSelectionOnServiceChange(
                kept,
                freshProfs,
                preselectedProfessionalId || '',
                defaultBranch,
                { requireExplicitSelection: true, autoSelectEnabled: false }
              );
              setProfessionalId((prevP) =>
                prevP && profRes.compatibleProfessionals.some((p) => p.id === prevP) ? prevP : ''
              );
              return kept.id;
            }
            return '';
          });
        }
      } else if (!existingAppointment && profResCloud.professionals.length > 0) {
        setProfessionalId((prevP) =>
          prevP && freshProfs.some((p) => p.id === prevP) ? prevP : ''
        );
      }

      setAvailabilityRules(schedRes.rules);
      setTimeBlocks(schedRes.blocks);
      setCloudAppointments(aptRes.appointments);

      if (!existingAppointment) {
        if (activeList.length > 0) {
          setPatientMode((prev) => (prev === 'new' && !newPatientName ? 'existing' : prev));
        }
        const preselectedValid =
          preselectedPatientId && activeList.some((p) => p.id === preselectedPatientId);
        setPatientId((prev) => {
          if (prev && activeList.some((p) => p.id === prev)) return prev;
          if (preselectedValid && preselectedPatientId) return preselectedPatientId;
          return activeList[0]?.id || '';
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    existingAppointment,
    preselectedPatientId,
    preselectedProfessionalId,
    preselectedNotes,
    defaultOverbook,
    defaultDate,
    defaultBranch,
    organization.id,
  ]);

  // Procedimentos selecionáveis: ativos para novos agendamentos (e o histórico preservado na edição)
  const selectableServices = useMemo(() => {
    return allServices.filter((s) => {
      if (s.isActive !== false) return true;
      return Boolean(existingAppointment && existingAppointment.serviceId === s.id);
    });
  }, [allServices, existingAppointment]);

  const selectedService = useMemo(
    () => allServices.find((s) => s.id === serviceId),
    [allServices, serviceId]
  );

  // Profissionais compatíveis com o procedimento + filial (sem seleção automática silenciosa)
  const professionalMatch = useMemo(
    () =>
      resolveProfessionalSelectionOnServiceChange(
        selectedService,
        professionals,
        professionalId,
        branchId,
        { requireExplicitSelection: true, autoSelectEnabled: false }
      ),
    [selectedService, professionals, professionalId, branchId]
  );

  const compatibleProfessionals = professionalMatch.compatibleProfessionals;
  const isAutoSelectedCurrent = Boolean(
    autoSelectedInfo && professionalId && autoSelectedInfo.id === professionalId
  );

  const visibleSpecialties = useMemo(
    () =>
      specialties.filter(
        (s) =>
          s.isActive !== false &&
          isSpecialtyVisibleToOrgAndBranch(s, organization.id, branchId)
      ),
    [specialties, organization.id, branchId]
  );

  useEffect(() => {
    if (specialtyFilter !== 'all' && !visibleSpecialties.some((s) => s.id === specialtyFilter)) {
      setSpecialtyFilter('all');
    }
  }, [specialtyFilter, visibleSpecialties]);

  const filteredCompatibleProfessionals = useMemo(() => {
    if (specialtyFilter === 'all') return compatibleProfessionals;
    return compatibleProfessionals.filter((p) => {
      if (existingAppointment && existingAppointment.professionalId === p.id) return true;
      return getProfessionalSpecialtyIds(p).includes(specialtyFilter);
    });
  }, [compatibleProfessionals, specialtyFilter, existingAppointment]);

  const invalidateAvailability = () => {
    setN8nSlots([]);
    setSelectedN8nInicio('');
    setExternalSlotsLoaded(false);
    setGoogleWarning('');
    setRequiresConfirmation(false);
    setAvailabilityCode('');
    setSlotsInfo('');
  };

  const handleSelectSpecialtyFilter = (nextSpecId: string) => {
    setSpecialtyFilter(nextSpecId);
    invalidateAvailability();
    setAutoSelectedInfo(null);
    if (nextSpecId === 'all') return;
    const matching = compatibleProfessionals.filter((p) =>
      getProfessionalSpecialtyIds(p).includes(nextSpecId)
    );
    // Nunca seleciona automaticamente o primeiro profissional ao trocar de especialidade
    if (!matching.some((p) => p.id === professionalId)) {
      setProfessionalId('');
    }
  };

  const handleSelectService = (nextServiceId: string) => {
    setServiceId(nextServiceId);
    invalidateAvailability();
    setAutoSelectedInfo(null);
    const srv = allServices.find((s) => s.id === nextServiceId);
    if (srv) {
      setDurationMinutes(srv.durationMinutes);
      const profRes = resolveProfessionalSelectionOnServiceChange(
        srv,
        professionals,
        professionalId,
        branchId,
        { requireExplicitSelection: true, autoSelectEnabled: false }
      );
      if (specialtyFilter !== 'all') {
        const matching = profRes.compatibleProfessionals.filter((p) =>
          getProfessionalSpecialtyIds(p).includes(specialtyFilter)
        );
        if (!matching.some((p) => p.id === professionalId)) {
          setProfessionalId('');
        }
      } else if (!profRes.compatibleProfessionals.some((p) => p.id === professionalId)) {
        setProfessionalId('');
      }
    }
  };

  // Cálculo automático do horário previsto de término
  const computedWindow = useMemo(
    () => calculateEndTimeFromStart(date, time, durationMinutes),
    [date, time, durationMinutes]
  );

  // Sugestões reais da agenda local (respeitando expediente, intervalos, bloqueios e cancelados livres)
  const localSlotSuggestions = useMemo(
    () =>
      buildAvailableSlotSuggestions({
        dateYmd: date,
        branchId,
        professionalId,
        service: selectedService,
        durationMinutes,
        excludeAppointmentId: existingAppointment?.id,
        timeZone: organization.timezone,
        appointments: cloudAppointments,
        availabilityRules,
        timeBlocks,
      }),
    [
      date,
      branchId,
      professionalId,
      selectedService,
      durationMinutes,
      existingAppointment?.id,
      organization.timezone,
      cloudAppointments,
      availabilityRules,
      timeBlocks,
    ]
  );

  // Avaliação instantânea de conflito/bloqueio/expediente do horário selecionado
  const slotValidation = useMemo(() => {
    if (status === 'cancelled') return { available: true };
    if (!professionalId) {
      return {
        available: false,
        reason: 'Selecione um profissional habilitado para validar a disponibilidade da agenda.',
      };
    }
    return evaluateLocalSlotAvailability({
      branchId,
      professionalId,
      service: selectedService,
      startIso: computedWindow.startIso,
      endIso: computedWindow.endIso,
      excludeAppointmentId: existingAppointment?.id,
      isOverbook,
      isNewAppointment: !existingAppointment,
      timeZone: organization.timezone,
      appointments: cloudAppointments,
      availabilityRules,
      timeBlocks,
    });
  }, [
    status,
    branchId,
    professionalId,
    selectedService,
    computedWindow.startIso,
    computedWindow.endIso,
    existingAppointment,
    isOverbook,
    organization.timezone,
    cloudAppointments,
    availabilityRules,
    timeBlocks,
  ]);

  const loadSlots = async (targetDate: string) => {
    if (!targetDate) return;
    const reqSeq = ++loadSlotsSeqRef.current;
    setSlotsLoading(true);
    setSlotsInfo('');
    setGoogleWarning('');
    setRequiresConfirmation(false);
    setAvailabilityCode('');
    setExternalSlotsLoaded(false);
    try {
      const [aptRes, schedRes] = await Promise.all([
        StorageService.fetchAppointmentsFromCloudDetailed(undefined, {
          organizationId: organization.id,
        }),
        ServicesCloudService.fetchAvailabilityAndBlocksFromCloud({
          organizationId: organization.id,
        }),
      ]);
      if (reqSeq !== loadSlotsSeqRef.current) return;
      setCloudAppointments(aptRes.appointments);
      setAvailabilityRules(schedRes.rules);
      setTimeBlocks(schedRes.blocks);

      // Modo manual (padrão): exige escolha explícita e NÃO consulta agendas de outros profissionais
      if (!professionalId && !autoSelectEnabled) {
        setN8nSlots([]);
        setSlotsInfo(
          'Selecione manualmente o profissional responsável para consultar os horários disponíveis.'
        );
        return;
      }

      if (clinic.n8nWebhookDisponibilidade || organization.id) {
        const res = await fetchAvailableSlots(targetDate, {
          webhookDisponibilidade: clinic.n8nWebhookDisponibilidade,
          tenantSlug: organization.slug,
          organizationId: organization.id,
          branchId,
          professionalId: professionalId || undefined,
          specialtyId: specialtyFilter !== 'all' ? specialtyFilter : undefined,
          serviceId: serviceId || undefined,
          durationMinutes,
          timezone: organization.timezone,
          // Prioriza Edge Function autenticada (validação dupla real contra regras + Google Agenda)
          preferEdge: true,
        });
        if (reqSeq !== loadSlotsSeqRef.current) return;

        setAvailabilityCode(res.code || '');

        if (res.autoSelected && res.selectedProfessional?.id && !professionalId) {
          setAutoSelectedInfo({
            id: res.selectedProfessional.id,
            fullName: res.selectedProfessional.fullName,
          });
          setProfessionalId(res.selectedProfessional.id);
        }

        const needsConfirm = Boolean(
          res.requiresConfirmation ||
            res.code === 'GOOGLE_DISCONNECTED' ||
            res.code === 'GOOGLE_CALENDAR_NOT_LINKED' ||
            res.code === 'GOOGLE_UNAVAILABLE'
        );
        setRequiresConfirmation(needsConfirm);
        setN8nSlots(needsConfirm ? [] : res.slots);

        if (res.googleWarning) {
          setGoogleWarning(res.googleWarning);
        } else if (needsConfirm) {
          setGoogleWarning(
            res.mensagem ||
              'Não foi possível validar o Google Agenda deste profissional agora. A agenda deverá aguardar confirmação.'
          );
        }

        const trustedExternal = Boolean(
          (res.source === 'edge' || res.source === 'n8n') && !res.error && !needsConfirm
        );
        setExternalSlotsLoaded(trustedExternal);

        if (res.code === 'NO_SCHEDULE_CONFIGURED') {
          setSlotsInfo('Profissional sem agenda aberta para o período desejado.');
        } else if (res.slots.length === 0 && res.mensagem) {
          setSlotsInfo(res.mensagem);
        }
      } else {
        setN8nSlots([]);
        setRequiresConfirmation(true);
        setGoogleWarning(
          'Integração Google Agenda indisponível neste ambiente. A agenda deverá aguardar confirmação.'
        );
      }
    } finally {
      if (reqSeq === loadSlotsSeqRef.current) {
        setSlotsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (isOpen && date) {
      void loadSlots(date);
    }
  }, [isOpen, date, branchId, professionalId, specialtyFilter, serviceId, durationMinutes, autoSelectEnabled]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (patientMode === 'new') {
      const cleanCpf = newPatientCpf.replace(/\D/g, '');
      const cleanPhone = newPatientPhone.replace(/\D/g, '');
      if (!newPatientName.trim() || newPatientName.trim().length < 3) {
        setErrorMessage('Informe o nome completo do novo paciente.');
        return;
      }
      if (cleanCpf.length !== 11) {
        setErrorMessage('Informe um CPF válido com 11 dígitos.');
        return;
      }
      if (cleanPhone.length < 10) {
        setErrorMessage('Informe um WhatsApp válido com DDD.');
        return;
      }
    } else if (!patientId) {
      setErrorMessage('Selecione um paciente ou cadastre um novo.');
      return;
    }

    if (!professionalId) {
      setErrorMessage('Selecione um profissional habilitado para este procedimento.');
      return;
    }

    if (selectableServices.length > 0 && serviceId && !selectedService) {
      setErrorMessage('O procedimento selecionado não foi encontrado. Selecione outro procedimento.');
      return;
    }

    if (!slotValidation.available) {
      setErrorMessage(
        slotValidation.reason || 'O horário selecionado não está disponível para agendamento.'
      );
      return;
    }

    const room = rooms.find((r) => r.id === roomId);
    const effectiveStatus: AppointmentStatus =
      requiresConfirmation && status === 'confirmed' ? 'scheduled' : status;
    setIsSubmitting(true);

    const res = await StorageService.createAppointmentInCloud({
      organizationId: organization.id,
      existingAppointmentId: existingAppointment?.id,
      existingPatientId: patientMode === 'existing' ? patientId : undefined,
      newPatient:
        patientMode === 'new'
          ? {
              fullName: newPatientName.trim(),
              documentCpf: newPatientCpf,
              phone: newPatientPhone,
              whatsapp: newPatientPhone,
              email: newPatientEmail.trim(),
            }
          : undefined,
      branchId,
      professionalId,
      serviceId: selectedService?.id,
      serviceName: selectedService?.name || existingAppointment?.serviceName,
      roomId: room?.id,
      roomName: room?.name,
      startTime: computedWindow.startIso,
      endTime: computedWindow.endIso,
      status: effectiveStatus,
      appointmentType,
      notes,
      isOverbook,
      dateYmd: date,
      horaFormatada: time,
      n8nInicio: selectedN8nInicio || computedWindow.startIso,
      sendToN8n: Boolean(sendToN8n && !existingAppointment && !requiresConfirmation),
    });

    setIsSubmitting(false);

    if (!res.success) {
      setErrorMessage(res.message || 'Erro ao salvar agendamento.');
      return;
    }

    const warnings = [
      res.googleSyncWarning,
      res.whatsappWarning,
      requiresConfirmation
        ? 'Agendamento registrado, mas a agenda deverá aguardar confirmação (Google Agenda não validado).'
        : undefined,
    ].filter(Boolean) as string[];
    const finalWarning = warnings.length > 0 ? warnings.join(' ') : undefined;
    onSaveSuccess(finalWarning);
    onClose();
  };

  const matchedBranchRooms = rooms.filter((r) => r.branchId === branchId);
  const branchRooms = matchedBranchRooms.length > 0 ? matchedBranchRooms : rooms;

  // Fail-closed: nunca exibe slots locais como confirmados se Google falhar ou se não houver agenda aberta
  const displayedSlots =
    !professionalId ||
    requiresConfirmation ||
    availabilityCode === 'NO_SCHEDULE_CONFIGURED' ||
    !externalSlotsLoaded
      ? []
      : n8nSlots.length === 0
        ? []
        : localSlotSuggestions.length > 0
          ? localSlotSuggestions.filter((localSlot) =>
              n8nSlots.some((ext) => ext.hora === localSlot.hora)
            )
          : n8nSlots.map((s) => {
              const calc = calculateEndTimeFromStart(date, s.hora, durationMinutes);
              return {
                hora: s.hora,
                endHm: calc.endHm,
                startIso: s.inicio,
                endIso: calc.endIso,
              };
            });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-6">
        {/* Header */}
        <div className="bg-slate-900 text-white p-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-sky-500/20 text-sky-400 rounded-lg">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                {existingAppointment ? 'Editar Consulta Médica' : 'Novo Agendamento'}
              </h3>
              <p className="text-xs text-slate-400">
                Duração automática por procedimento, filtro de profissional habilitado e validação anti-conflito
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMessage && (
          <div className="p-3 bg-rose-50 border-b border-rose-200 flex items-start gap-2.5 text-xs text-rose-700">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
            <div>
              <strong className="font-semibold">Atenção:</strong> {errorMessage}
            </div>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Filial / Unidade</label>
              <select
                value={branchId}
                onChange={(e) => {
                  const nextBranchId = e.target.value;
                  setBranchId(nextBranchId);
                  if (!existingAppointment) {
                    invalidateAvailability();
                    setAutoSelectedInfo(null);
                    const profRes = resolveProfessionalSelectionOnServiceChange(
                      selectedService,
                      professionals,
                      professionalId,
                      nextBranchId,
                      { requireExplicitSelection: true, autoSelectEnabled: false }
                    );
                    if (!profRes.compatibleProfessionals.some((p) => p.id === professionalId)) {
                      setProfessionalId('');
                    }
                  }
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Modalidade</label>
              <select
                value={appointmentType}
                onChange={(e) => setAppointmentType(e.target.value as 'presencial' | 'telemedicina')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="presencial">Presencial (Consultório)</option>
                <option value="telemedicina">Telemedicina (Online)</option>
              </select>
            </div>
          </div>

          {/* Patient Selection vs Inline Registration */}
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800">Paciente</span>
              {!existingAppointment && (
                <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPatientMode('existing')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition ${
                      patientMode === 'existing'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    <span>Já Cadastrado</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatientMode('new')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition ${
                      patientMode === 'new'
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>Cadastrar Novo</span>
                  </button>
                </div>
              )}
            </div>

            {patientMode === 'existing' ? (
              <PatientAutocomplete
                options={patientAutocompleteOptions}
                value={patientId}
                onChange={(nextId) => setPatientId(nextId)}
                organizationId={organization.id}
                placeholder="Digite o nome, CPF ou telefone do paciente..."
                emptyListMessage="Nenhum paciente ativo cadastrado"
                ariaLabel="Selecionar paciente"
                subtitleMode="full"
                onRemoteSearch={handleRemotePatientSearch}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Nome Completo *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Ana Paula Ferreira"
                    value={newPatientName}
                    onChange={(e) => setNewPatientName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">CPF *</label>
                  <input
                    type="text"
                    required
                    maxLength={14}
                    placeholder="000.000.000-00"
                    value={newPatientCpf}
                    onChange={(e) => setNewPatientCpf(formatCpf(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">WhatsApp *</label>
                  <input
                    type="tel"
                    required
                    maxLength={15}
                    placeholder="(22) 99908-9122"
                    value={newPatientPhone}
                    onChange={(e) => setNewPatientPhone(formatPhone(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">E-mail (Opcional)</label>
                  <input
                    type="email"
                    placeholder="paciente@email.com"
                    value={newPatientEmail}
                    onChange={(e) => setNewPatientEmail(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Filtro opcional por Especialidade Médica */}
          {visibleSpecialties.length > 0 && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Filtrar Profissional por Especialidade (opcional)
              </label>
              <select
                value={specialtyFilter}
                onChange={(e) => handleSelectSpecialtyFilter(e.target.value)}
                aria-label="Filtrar profissional por especialidade"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="all">Todas as especialidades (sem filtro)</option>
                {visibleSpecialties.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Procedimento / Serviço (SOMENTE Nome + Duração; SEM preço/valor) & Profissional Habilitado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Procedimento / Serviço
              </label>
              <select
                value={serviceId}
                onChange={(e) => handleSelectService(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="">
                  {selectableServices.length === 0
                    ? 'Nenhum procedimento ativo cadastrado'
                    : 'Todos os profissionais / Selecione o procedimento...'}
                </option>
                {selectableServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.durationMinutes} min)
                    {s.isActive === false ? ' [Inativo]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">
                  Profissional Responsável
                </label>
                {isAutoSelectedCurrent && (
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                    Seleção automática
                  </span>
                )}
              </div>
              <select
                value={professionalId}
                onChange={(e) => {
                  invalidateAvailability();
                  setAutoSelectedInfo(null);
                  setProfessionalId(e.target.value);
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {filteredCompatibleProfessionals.length === 0 ? (
                  <option value="">
                    {specialtyFilter !== 'all'
                      ? 'Nenhum profissional com esta especialidade para o procedimento'
                      : 'Nenhum profissional habilitado'}
                  </option>
                ) : (
                  <option value="">
                    {autoSelectEnabled
                      ? 'Seleção automática (primeiro horário disponível)...'
                      : 'Selecione o profissional...'}
                  </option>
                )}
                {filteredCompatibleProfessionals.map((pr) => {
                  const gStatus = googleCalStatusByProf[pr.id];
                  const gLabel =
                    gStatus === 'synced'
                      ? ' • Google OK'
                      : gStatus
                        ? ` • Google: ${gStatus}`
                        : ' • Sem Google';
                  return (
                    <option key={pr.id} value={pr.id}>
                      {pr.fullName} ({pr.councilNumber}){gLabel}
                    </option>
                  );
                })}
              </select>
              {isAutoSelectedCurrent && (
                <p className="text-[10px] text-emerald-700 mt-1">
                  Selecionado automaticamente com validação dupla (expediente + Google Agenda). Você pode alterar manualmente acima.
                </p>
              )}
            </div>
          </div>

          {/* Date, Start Time, Duration & Computed End Time */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Data</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => {
                    invalidateAvailability();
                    setDate(e.target.value);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Horário de Início</label>
                <input
                  type="time"
                  required
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    const matched = n8nSlots.find((s) => s.hora === e.target.value);
                    setSelectedN8nInicio(matched?.inicio || '');
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Duração</label>
                <div className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded-lg font-mono tabular-nums font-bold text-slate-800 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                  <span>{durationMinutes} min</span>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Término Previsto
                </label>
                <div className="w-full px-3 py-2 border border-sky-200 bg-sky-50 rounded-lg font-mono tabular-nums font-bold text-sky-900">
                  {computedWindow.endHm}
                </div>
              </div>
            </div>

            {/* Real-time conflict / availability feedback */}
            {!slotValidation.available && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-800">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1">
                  <strong className="font-bold block">Horário Indisponível</strong>
                  <span>{slotValidation.reason}</span>
                  {slotValidation.code === 'NO_SCHEDULE_CONFIGURED' && onOpenScheduleSettings && (
                    <div>
                      <button
                        type="button"
                        onClick={onOpenScheduleSettings}
                        className="mt-1 inline-flex items-center gap-1 font-bold text-sky-700 hover:text-sky-900 underline"
                      >
                        Configurar expediente do profissional
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Availability Bar */}
            <div className="p-3 bg-sky-50/70 rounded-xl border border-sky-200/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-sky-900">
                  Horários Disponíveis na Agenda ({durationMinutes} min)
                </span>
                <button
                  type="button"
                  onClick={() => void loadSlots(date)}
                  disabled={slotsLoading}
                  className="text-[11px] font-semibold text-sky-700 hover:text-sky-900 inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${slotsLoading ? 'animate-spin' : ''}`} />
                  <span>{slotsLoading ? 'Consultando...' : 'Atualizar Horários'}</span>
                </button>
              </div>

              {googleWarning && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-[11px] text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-bold block">A agenda deverá aguardar confirmação</strong>
                    <span>{googleWarning}</span>
                  </div>
                </div>
              )}

              {slotsLoading ? (
                <div className="text-[11px] text-sky-700 flex items-center gap-1.5 py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Consultando agenda em tempo real...</span>
                </div>
              ) : displayedSlots.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {displayedSlots.map((slot) => (
                    <button
                      key={`${slot.hora}_${slot.startIso}`}
                      type="button"
                      onClick={() => {
                        setTime(slot.hora);
                        setSelectedN8nInicio(slot.startIso);
                      }}
                      title={`Início ${slot.hora} · Término ${slot.endHm}`}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border transition tabular-nums ${
                        time === slot.hora
                          ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-sky-400 hover:text-sky-800'
                      }`}
                    >
                      {slot.hora} – {slot.endHm}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-600 space-y-1">
                  <p>
                    {slotsInfo ||
                      'Nenhum horário livre encontrado para esta data e duração com as regras de expediente/bloqueios atuais.'}
                  </p>
                  {availabilityCode === 'NO_SCHEDULE_CONFIGURED' && onOpenScheduleSettings && (
                    <button
                      type="button"
                      onClick={onOpenScheduleSettings}
                      className="font-bold text-sky-700 hover:text-sky-900 underline"
                    >
                      Abrir Equipe & Profissionais para configurar dias e horários
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Sala / Consultório</label>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {branchRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status da Consulta</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AppointmentStatus)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="scheduled">Agendado</option>
                <option value="confirmed">Confirmado</option>
                <option value="waiting_room">Na Sala de Espera</option>
                <option value="in_consultation">Em Atendimento</option>
                <option value="completed">Concluído</option>
                <option value="no_show">Faltou (Não Compareceu)</option>
                <option value="cancelled">Cancelado</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Observações Internas</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Queixa relatada na marcação, solicitações especiais, etc."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Encaixe Toggle */}
            <label className="p-3 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between gap-2 cursor-pointer">
              <div className="text-xs text-amber-800">
                <span className="font-bold block">Permitir Encaixe</span>
                <span className="text-[11px] text-amber-700">
                  Permite sobreposição de horários (mantém bloqueios/expediente).
                </span>
              </div>
              <input
                type="checkbox"
                checked={isOverbook}
                onChange={(e) => setIsOverbook(e.target.checked)}
                className="w-4 h-4 text-sky-600 rounded focus:ring-sky-500"
              />
            </label>

            {/* Automatic Notification Toggle */}
            {!existingAppointment && (
              <label className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between gap-2 cursor-pointer">
                <div className="text-xs text-emerald-900">
                  <span className="font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Enviar Confirmação Automática
                  </span>
                  <span className="text-[11px] text-emerald-700">
                    Notifica o paciente sobre a consulta via WhatsApp.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={sendToN8n}
                  onChange={(e) => setSendToN8n(e.target.checked)}
                  className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                />
              </label>
            )}
          </div>

          {/* Buttons */}
          <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-800 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !slotValidation.available}
              className="px-5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg shadow-sm transition inline-flex items-center gap-2"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Salvando...' : 'Salvar Agendamento'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
