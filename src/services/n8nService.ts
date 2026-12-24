import { Appointment, Patient } from '../types';
import { StorageService } from './storage';
import { getSupabase, getSupabaseCredentials } from './supabaseClient';
import { formatCpf } from './brazilianFormatters';
import { sendWhatsAppMessage, resolveMegaapiCredentials } from './megaApiService';
import { GoogleCalendarService } from './googleCalendarService';

export const DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE =
  'https://n8n.srv1352561.hstgr.cloud/webhook/agendadisp';

export const DEFAULT_N8N_WEBHOOK_AGENDAMENTO =
  'https://n8n.srv1352561.hstgr.cloud/webhook/agendaclinica';

function isUuid(val?: string | null): val is string {
  return Boolean(
    val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())
  );
}

export interface N8nAvailableSlot {
  inicio: string;
  hora: string;
}

export interface FetchAvailableSlotsResponse {
  slots: N8nAvailableSlot[];
  mensagem: string;
  code?: string;
  error?: string;
  googleEventsAvailable?: boolean;
  requiresConfirmation?: boolean;
  googleWarning?: string;
  autoSelectEnabled?: boolean;
  autoSelected?: boolean;
  selectionCriterion?: string;
  selectedProfessional?: {
    id: string;
    fullName: string;
    councilNumber?: string;
    email?: string;
  };
  source?: 'n8n' | 'edge';
}

export interface TenantN8nConfig {
  webhookDisponibilidade?: string;
  webhookAgendamento?: string;
  tenantSlug?: string;
  organizationId?: string;
  clinicCnpj?: string;
  branchId?: string;
  professionalId?: string;
  specialtyId?: string;
  serviceId?: string;
  durationMinutes?: number;
  timezone?: string;
  preferEdge?: boolean;
}

export interface SubmitBookingInput {
  unidade: string;
  branchId: string;
  especialista: string;
  professionalId: string;
  serviceId?: string;
  tipoAtendimento: string;
  nome: string;
  cpfDigits: string;
  celularDigits: string;
  celularFormatted: string;
  email?: string;
  assunto?: string;
  data: string; // YYYY-MM-DD
  inicio: string;
  horaFormatada: string; // HH:mm
  durationMinutes?: number;
  tenantConfig?: TenantN8nConfig;
}

export interface SubmitBookingResult {
  success: boolean;
  error?: string;
  patient?: Patient;
  appointment?: Appointment;
  syncedSupabase?: boolean;
}

async function fetchPublicAvailabilityFromEdge(
  dataSelecionada: string,
  tenantConfig?: TenantN8nConfig
): Promise<FetchAvailableSlotsResponse | null> {
  const { url, anonKey } = getSupabaseCredentials();
  if (!url || !anonKey) return null;

  const org = StorageService.getOrganization();
  const orgId = isUuid(tenantConfig?.organizationId)
    ? tenantConfig?.organizationId
    : isUuid(org.id)
      ? org.id
      : undefined;
  const tenantSlug = tenantConfig?.tenantSlug || org.slug || undefined;

  if (!orgId && !tenantSlug) return null;

  try {
    const response = await fetch(`${url}/functions/v1/google-calendar-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({
        action: 'public_availability',
        organizationId: orgId,
        tenantSlug,
        branchId: isUuid(tenantConfig?.branchId) ? tenantConfig?.branchId : undefined,
        professionalId: isUuid(tenantConfig?.professionalId)
          ? tenantConfig?.professionalId
          : undefined,
        specialtyId: isUuid(tenantConfig?.specialtyId) ? tenantConfig?.specialtyId : undefined,
        serviceId: isUuid(tenantConfig?.serviceId) ? tenantConfig?.serviceId : undefined,
        dateYmd: dataSelecionada,
        durationMinutes: tenantConfig?.durationMinutes,
        timezone: tenantConfig?.timezone || org.timezone,
      }),
    });

    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    const rawSlots = Array.isArray(data?.slots) ? data.slots : [];
    const slots: N8nAvailableSlot[] = (rawSlots as Array<{ inicio?: unknown; hora?: unknown }>)
      .filter((s) => Boolean(s && typeof s === 'object'))
      .map((s) => ({
        inicio: String(s.inicio || ''),
        hora: String(s.hora || ''),
      }))
      .filter((s) => Boolean(s.inicio && s.hora));

    const googleEventsAvailable =
      typeof data?.googleEventsAvailable === 'boolean' ? data.googleEventsAvailable : undefined;
    const requiresConfirmation =
      typeof data?.requiresConfirmation === 'boolean' ? data.requiresConfirmation : undefined;
    const googleWarning =
      typeof data?.googleWarning === 'string' && data.googleWarning.trim()
        ? data.googleWarning.trim()
        : undefined;
    const code =
      typeof data?.code === 'string' && data.code.trim() ? data.code.trim() : undefined;
    const rawSelProf =
      data?.selectedProfessional && typeof data.selectedProfessional === 'object'
        ? (data.selectedProfessional as Record<string, unknown>)
        : null;
    const selectedProfessional =
      rawSelProf && rawSelProf.id
        ? {
            id: String(rawSelProf.id),
            fullName: String(rawSelProf.fullName || ''),
            councilNumber: rawSelProf.councilNumber
              ? String(rawSelProf.councilNumber)
              : undefined,
            email: rawSelProf.email ? String(rawSelProf.email) : undefined,
          }
        : undefined;

    return {
      slots,
      mensagem:
        typeof data?.mensagem === 'string' && data.mensagem
          ? data.mensagem
          : slots.length === 0
            ? 'Nenhum horário disponível nesta data.'
            : '',
      ...(code ? { code } : {}),
      ...(googleEventsAvailable !== undefined ? { googleEventsAvailable } : {}),
      ...(requiresConfirmation !== undefined ? { requiresConfirmation } : {}),
      ...(googleWarning ? { googleWarning } : {}),
      ...(typeof data?.autoSelectEnabled === 'boolean'
        ? { autoSelectEnabled: data.autoSelectEnabled }
        : {}),
      ...(typeof data?.autoSelected === 'boolean' ? { autoSelected: data.autoSelected } : {}),
      ...(typeof data?.selectionCriterion === 'string'
        ? { selectionCriterion: data.selectionCriterion }
        : {}),
      ...(selectedProfessional ? { selectedProfessional } : {}),
      source: 'edge',
    };
  } catch {
    return null;
  }
}

/**
 * Fetches available time slots from the tenant's configured n8n availability webhook
 * (passing multi-tenant clinic & professional identifiers) with Edge Function consolidation fallback.
 */
export async function fetchAvailableSlots(
  dataSelecionada: string,
  tenantConfig?: TenantN8nConfig
): Promise<FetchAvailableSlotsResponse> {
  const clinic = StorageService.getClinic();
  const org = StorageService.getOrganization();

  if (tenantConfig?.preferEdge) {
    const edgeFirst = await fetchPublicAvailabilityFromEdge(dataSelecionada, tenantConfig);
    if (edgeFirst) return edgeFirst;
  }

  const webhookUrl = (
    tenantConfig?.webhookDisponibilidade ||
    clinic.n8nWebhookDisponibilidade ||
    DEFAULT_N8N_WEBHOOK_DISPONIBILIDADE
  ).trim();

  const tenantSlug = (tenantConfig?.tenantSlug || org.slug || '').trim();
  const orgId = isUuid(tenantConfig?.organizationId)
    ? tenantConfig?.organizationId
    : isUuid(org.id)
      ? org.id
      : '';

  if (!orgId && !tenantSlug) {
    return {
      slots: [],
      mensagem: 'Clínica não identificada para consultar horários disponíveis.',
      error: 'Tenant ou organização não informada.',
    };
  }

  try {
    const urlObj = new URL(webhookUrl);
    urlObj.searchParams.set('data', dataSelecionada);
    if (tenantSlug) {
      urlObj.searchParams.set('tenant', tenantSlug);
      urlObj.searchParams.set('tenant_slug', tenantSlug);
    }
    if (orgId) urlObj.searchParams.set('organization_id', orgId);
    if (isUuid(tenantConfig?.branchId)) urlObj.searchParams.set('branch_id', tenantConfig.branchId);
    if (isUuid(tenantConfig?.professionalId)) {
      urlObj.searchParams.set('professional_id', tenantConfig.professionalId);
    }
    if (isUuid(tenantConfig?.specialtyId)) {
      urlObj.searchParams.set('specialty_id', tenantConfig.specialtyId);
    }
    if (isUuid(tenantConfig?.serviceId)) urlObj.searchParams.set('service_id', tenantConfig.serviceId);
    if (tenantConfig?.durationMinutes && tenantConfig.durationMinutes > 0) {
      urlObj.searchParams.set('duration_minutes', String(tenantConfig.durationMinutes));
    }

    const response = await fetch(urlObj.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      const edgeFallback = await fetchPublicAvailabilityFromEdge(dataSelecionada, tenantConfig);
      if (edgeFallback) return edgeFallback;

      return {
        slots: [],
        requiresConfirmation: true,
        googleEventsAvailable: false,
        code: 'GOOGLE_UNAVAILABLE',
        mensagem:
          'Não foi possível consultar os horários disponíveis no momento. A agenda deverá aguardar confirmação.',
        error: `Erro HTTP ${response.status} ao consultar disponibilidade.`,
      };
    }

    const resultado = await response.json();
    const dados = Array.isArray(resultado) ? resultado[0] : resultado;
    const rawSlots = Array.isArray(dados?.slots) ? dados.slots : [];

    const slots: N8nAvailableSlot[] = (rawSlots as Array<{ inicio?: unknown; hora?: unknown }>)
      .filter((s) => Boolean(s && typeof s === 'object'))
      .map((s) => ({
        inicio: String(s.inicio || ''),
        hora: String(s.hora || ''),
      }))
      .filter((s) => Boolean(s.inicio && s.hora));

    const mensagem: string =
      dados?.mensagem || (slots.length === 0 ? 'Nenhum horário disponível nesta data.' : '');

    return {
      slots,
      mensagem,
      ...(typeof dados?.code === 'string' ? { code: dados.code } : {}),
      ...(typeof dados?.requiresConfirmation === 'boolean'
        ? { requiresConfirmation: dados.requiresConfirmation }
        : {}),
      ...(typeof dados?.googleEventsAvailable === 'boolean'
        ? { googleEventsAvailable: dados.googleEventsAvailable }
        : {}),
      ...(typeof dados?.googleWarning === 'string' && dados.googleWarning.trim()
        ? { googleWarning: dados.googleWarning.trim() }
        : {}),
      ...(typeof dados?.autoSelected === 'boolean' ? { autoSelected: dados.autoSelected } : {}),
      ...(dados?.selectedProfessional &&
      typeof dados.selectedProfessional === 'object' &&
      (dados.selectedProfessional as Record<string, unknown>).id
        ? {
            selectedProfessional: {
              id: String((dados.selectedProfessional as Record<string, unknown>).id),
              fullName: String(
                (dados.selectedProfessional as Record<string, unknown>).fullName || ''
              ),
            },
          }
        : {}),
      source: 'n8n',
    };
  } catch (err) {
    const edgeFallback = await fetchPublicAvailabilityFromEdge(dataSelecionada, tenantConfig);
    if (edgeFallback) return edgeFallback;

    const msg = err instanceof Error ? err.message : 'Erro de conexão com o serviço de agenda.';
    return {
      slots: [],
      requiresConfirmation: true,
      googleEventsAvailable: false,
      code: 'GOOGLE_UNAVAILABLE',
      mensagem:
        'Não foi possível carregar os horários no momento. A agenda deverá aguardar confirmação.',
      error: msg,
    };
  }
}

/**
 * Builds the end ISO datetime string preserving local offset or falling back to local ISO construction.
 */
function buildStartEndIso(data: string, horaFormatada: string, inicio: string, durationMinutes = 50): {
  startIso: string;
  endIso: string;
} {
  // If n8n returned a valid full ISO datetime for inicio, compute end from it
  const parsedInicio = Date.parse(inicio);
  const [hhStr, mmStr] = horaFormatada.split(':');
  const hh = Number(hhStr) || 8;
  const mm = Number(mmStr) || 0;

  if (!Number.isNaN(parsedInicio) && inicio.includes('T')) {
    const startDate = new Date(parsedInicio);
    const endDate = new Date(parsedInicio + durationMinutes * 60 * 1000);
    return {
      startIso: startDate.toISOString(),
      endIso: endDate.toISOString(),
    };
  }

  // Build local date without UTC day shift
  const [y, m, d] = data.split('-').map(Number);
  const localStart = new Date(y, (m || 1) - 1, d || 1, hh, mm, 0, 0);
  const localEnd = new Date(localStart.getTime() + durationMinutes * 60 * 1000);

  return {
    startIso: localStart.toISOString(),
    endIso: localEnd.toISOString(),
  };
}

/**
 * Submits online booking to the n8n booking webhook and, upon HTTP 2xx,
 * automatically synchronizes patient + appointment into StorageService (ERP) and Supabase
 * without creating duplicate Supabase rows or Google Calendar events.
 */
export async function submitBookingToN8nAndSupabase(
  input: SubmitBookingInput
): Promise<SubmitBookingResult> {
  const clinic = StorageService.getClinic();
  const org = StorageService.getOrganization();
  const scopedOrgHint =
    (isUuid(input.tenantConfig?.organizationId) && input.tenantConfig?.organizationId) ||
    (isUuid(org.id) && org.id) ||
    undefined;
  const services = StorageService.getServices(scopedOrgHint);
  const branches = StorageService.getBranches(scopedOrgHint);
  const professionals = StorageService.getProfessionals(scopedOrgHint);

  const targetBranch = branches.find((b) => b.id === input.branchId) || (branches.length === 1 ? branches[0] : undefined);
  const targetProfessional = input.professionalId
    ? professionals.find((p) => p.id === input.professionalId)
    : professionals.length === 1
      ? professionals[0]
      : undefined;

  if (!targetProfessional && !isUuid(input.professionalId)) {
    return {
      success: false,
      error: 'Selecione o profissional desejado antes de confirmar o agendamento.',
    };
  }

  const matchedService =
    (input.serviceId ? services.find((s) => s.id === input.serviceId) : undefined) ||
    services.find((s) => s.name.toLowerCase() === input.tipoAtendimento.toLowerCase()) ||
    services[0];

  const duration = input.durationMinutes || matchedService?.durationMinutes || 50;

  const webhookAgendamento = (
    input.tenantConfig?.webhookAgendamento ||
    clinic.n8nWebhookAgendamento ||
    DEFAULT_N8N_WEBHOOK_AGENDAMENTO
  ).trim();

  const cleanCpf = input.cpfDigits.replace(/\D/g, '');
  const cleanPhone = input.celularDigits.replace(/\D/g, '');
  const celularE164 = cleanPhone.startsWith('55') && cleanPhone.length >= 12
    ? `+${cleanPhone}`
    : `+55${cleanPhone}`;

  const tenantSlug = input.tenantConfig?.tenantSlug || org.slug || '';
  const organizationId = input.tenantConfig?.organizationId || org.id || '';
  const clinicCnpj = input.tenantConfig?.clinicCnpj || clinic.documentNumber || '';

  const payload = {
    unidade: input.unidade,
    branch_id: targetBranch?.id || input.branchId || '',
    especialista: input.especialista,
    professional_id: targetProfessional?.id || input.professionalId || '',
    service_id: matchedService?.id || input.serviceId || '',
    tipo_atendimento: input.tipoAtendimento,
    duration_minutes: duration,
    appointment_type: 'presencial',
    nome: input.nome.trim(),
    cpf: cleanCpf,
    celular: celularE164,
    email: input.email || '',
    assunto: input.assunto || '',
    data: input.data,
    horario: input.inicio,
    hora_formatada: input.horaFormatada,
    inicio: input.inicio,
    tenant_slug: tenantSlug,
    organization_id: organizationId,
    clinic_cnpj: clinicCnpj,
  };

  // 1. Send POST to production n8n webhook
  let response: Response;
  try {
    response = await fetch(webhookAgendamento, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha de rede ao enviar agendamento.';
    return {
      success: false,
      error: `Erro de conexão com o servidor de agendamentos: ${msg}`,
    };
  }

  let n8nParsed: Record<string, unknown> | null = null;
  try {
    const rawText = await response.text();
    if (rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
      const parsed = JSON.parse(rawText);
      n8nParsed = Array.isArray(parsed)
        ? ((parsed[0] as Record<string, unknown>) || null)
        : (parsed as Record<string, unknown>);
    }
  } catch {
    n8nParsed = null;
  }

  if (!response.ok || n8nParsed?.success === false) {
    const parsedErr =
      typeof n8nParsed?.error === 'string' && n8nParsed.error
        ? n8nParsed.error
        : typeof n8nParsed?.message === 'string' && n8nParsed.message
          ? n8nParsed.message
          : '';
    const detail = parsedErr || `Erro HTTP ${response.status}`;
    return {
      success: false,
      error: `Não foi possível confirmar o agendamento no momento (${detail}). Tente novamente.`,
    };
  }

  const n8nAppointmentId =
    typeof n8nParsed?.appointment_id === 'string' && isUuid(n8nParsed.appointment_id)
      ? n8nParsed.appointment_id
      : undefined;
  const n8nGoogleCalendarId =
    typeof n8nParsed?.google_calendar_id === 'string' ? n8nParsed.google_calendar_id : undefined;
  const n8nGoogleEventId =
    typeof n8nParsed?.google_event_id === 'string' ? n8nParsed.google_event_id : undefined;

  // 2. Sync Patient + Appointment to localStorage ERP immediately
  const formattedCpf = formatCpf(cleanCpf);
  const nowIso = new Date().toISOString();

  const existingLocalPatient = StorageService.findPatientByCpf(formattedCpf, {
    includeInactive: true,
  });
  if (existingLocalPatient && existingLocalPatient.isActive === false) {
    return {
      success: false,
      error:
        'Cadastro de paciente inativo nesta clínica. Entre em contato com a recepção para reativar seu cadastro.',
      syncedSupabase: false,
    };
  }

  const supabase = getSupabase();
  let publicRpcResult: Record<string, unknown> | null = null;
  if (supabase && !n8nAppointmentId) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData?.session) {
        const supaOrgId = isUuid(organizationId) ? organizationId : undefined;
        let checkOrgId = supaOrgId;
        if (!checkOrgId && tenantSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', tenantSlug.trim().toLowerCase())
            .limit(1)
            .maybeSingle();
          checkOrgId = orgRow?.id ? String(orgRow.id) : undefined;
        }
        if (checkOrgId) {
          const { data: existingCloudPatient } = await supabase
            .from('patients')
            .select('id, is_active')
            .eq('organization_id', checkOrgId)
            .or(`document_cpf.eq.${formattedCpf},document_cpf.eq.${cleanCpf}`)
            .limit(1)
            .maybeSingle();
          if (existingCloudPatient && existingCloudPatient.is_active === false) {
            return {
              success: false,
              error:
                'Cadastro de paciente inativo nesta clínica. Reative o paciente na Gestão de Pacientes antes de realizar novos agendamentos.',
              syncedSupabase: false,
            };
          }
        }
      }
    } catch (preCheckErr) {
      console.warn('Aviso ao verificar status do paciente no Supabase:', preCheckErr);
    }
  }

  const newPatientRecord: Patient = {
    id: `pat_agenda_${Date.now()}`,
    organizationId,
    originBranchId: targetBranch?.id || input.branchId || '',
    authorizedBranchIds: targetBranch?.id || input.branchId ? [targetBranch?.id || input.branchId] : [],
    sharingMode: 'model_b_shared',
    fullName: input.nome.trim(),
    documentCpf: formattedCpf,
    birthDate: '',
    gender: 'N',
    phone: input.celularFormatted,
    whatsapp: input.celularFormatted,
    email: input.email || '',
    lgpdConsent: true,
    lgpdConsentDate: nowIso,
    administrativeNotes: `Cadastro originado via Agendamento Online (agenda.${tenantSlug}) · Tipo: ${input.tipoAtendimento}`,
    isActive: true,
    createdAt: nowIso,
  };

  const { startIso, endIso } = buildStartEndIso(
    input.data,
    input.horaFormatada,
    input.inicio,
    duration
  );

  // 3. Synchronize gracefully with Supabase (if n8n didn't already persist via broker)
  let syncedSupabase = Boolean(n8nAppointmentId);
  if (supabase && !n8nAppointmentId) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData?.session) {
        // Portal público anônimo: utiliza RPC SECURITY DEFINER sem expor SELECT público em patients/appointments
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('medsync_public_book_appointment', {
          p_org_slug: tenantSlug,
          p_full_name: newPatientRecord.fullName,
          p_document_cpf: cleanCpf,
          p_phone: input.celularFormatted,
          p_email: input.email || '',
          p_start_time: startIso,
          p_end_time: endIso,
          p_notes: `Agendamento online confirmado. Horário selecionado: ${input.data} às ${input.horaFormatada}.`,
        });
        publicRpcResult = (rpcRes as Record<string, unknown> | null) || null;
        if (!rpcErr && publicRpcResult?.code === 'PATIENT_INACTIVE') {
          return {
            success: false,
            error: String(
              publicRpcResult.error ||
                'Cadastro de paciente inativo nesta clínica. Entre em contato com a recepção para reativar seu cadastro.'
            ),
            syncedSupabase: false,
          };
        }
        if (!rpcErr && publicRpcResult?.success) {
          syncedSupabase = true;
        }
      }
    } catch (supaErr) {
      console.warn('Aviso ao validar agendamento público com Supabase:', supaErr);
    }
  }

  const savedPatient = StorageService.upsertPatientByCpf(newPatientRecord);
  if (savedPatient.isActive === false) {
    return {
      success: false,
      error:
        'Cadastro de paciente inativo nesta clínica. Reative o paciente antes de realizar novos agendamentos.',
      syncedSupabase: false,
    };
  }

  const resolvedApptId = n8nAppointmentId || `apt_n8n_${Date.now()}`;
  const newAppointment: Appointment = {
    id: resolvedApptId,
    organizationId,
    branchId: targetBranch?.id || input.branchId || '',
    patientId: savedPatient.id,
    patientName: savedPatient.fullName,
    patientPhone: input.celularFormatted,
    professionalId: targetProfessional?.id || input.professionalId || '',
    professionalName: input.especialista || targetProfessional?.fullName || 'Profissional da Clínica',
    serviceId: matchedService?.id || input.serviceId || 'srv_consulta',
    serviceName: input.tipoAtendimento,
    startTime: startIso,
    endTime: endIso,
    status: 'scheduled',
    appointmentType: 'presencial',
    isOverbook: false,
    notes: `Agendamento online confirmado. Horário selecionado: ${input.data} às ${input.horaFormatada}.`,
    googleCalendarId: n8nGoogleCalendarId,
    googleEventId: n8nGoogleEventId,
    googleSyncStatus: n8nGoogleEventId ? 'synced' : undefined,
    createdAt: nowIso,
  };

  StorageService.saveAppointment(newAppointment);

  const confirmationMessage = `Olá, ${savedPatient.fullName}! Seu agendamento (${input.tipoAtendimento}) com ${newAppointment.professionalName} foi confirmado para ${input.data.split('-').reverse().join('/')} às ${input.horaFormatada} em ${input.unidade}.`;

  const megaapiCreds = resolveMegaapiCredentials(clinic);
  if (megaapiCreds.isConfigured && megaapiCreds.hasInstanceKey) {
    await sendWhatsAppMessage(input.celularFormatted, confirmationMessage, clinic, {
      organizationId,
      branchId: targetBranch?.id || input.branchId || '',
      patientId: savedPatient.id,
      patientName: savedPatient.fullName,
      recordAttemptOnFailure: true,
    });
  } else {
    await StorageService.sendMessageToCloud({
      organizationId,
      branchId: targetBranch?.id || input.branchId || '',
      patientId: savedPatient.id,
      patientName: savedPatient.fullName,
      recipientPhone: input.celularFormatted,
      channel: 'whatsapp',
      direction: 'outbound',
      content: confirmationMessage,
      status: 'delivered',
    });
  }

  // Sessão autenticada no Supabase: sincroniza registro na base respeitando profissional/unidade/procedimento selecionados
  if (supabase && !syncedSupabase) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData?.session) {
        let supaOrgId = isUuid(organizationId) ? organizationId : undefined;
        if (!supaOrgId && tenantSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', tenantSlug.trim().toLowerCase())
            .limit(1)
            .maybeSingle();
          supaOrgId = orgRow?.id ? String(orgRow.id) : undefined;
        }

        if (supaOrgId) {
          let resolvedBranchId = isUuid(targetBranch?.id)
            ? targetBranch.id
            : isUuid(input.branchId)
              ? input.branchId
              : undefined;
          if (!resolvedBranchId) {
            const { data: branchRow } = await supabase
              .from('branches')
              .select('id')
              .eq('organization_id', supaOrgId)
              .limit(1)
              .maybeSingle();
            resolvedBranchId = branchRow?.id ? String(branchRow.id) : undefined;
          }

          let resolvedProfId = isUuid(targetProfessional?.id)
            ? targetProfessional.id
            : isUuid(input.professionalId)
              ? input.professionalId
              : undefined;
          if (!resolvedProfId) {
            const { data: profRows } = await supabase
              .from('professionals')
              .select('id')
              .eq('organization_id', supaOrgId)
              .eq('is_active', true)
              .limit(2);
            if (profRows && profRows.length === 1) {
              resolvedProfId = String(profRows[0].id);
            }
          }

          let resolvedSrvId = isUuid(matchedService?.id)
            ? matchedService.id
            : isUuid(input.serviceId)
              ? input.serviceId
              : undefined;
          if (!resolvedSrvId) {
            const { data: srvRow } = await supabase
              .from('services')
              .select('id')
              .eq('organization_id', supaOrgId)
              .eq('is_active', true)
              .limit(1)
              .maybeSingle();
            resolvedSrvId = srvRow?.id ? String(srvRow.id) : undefined;
          }

          const { data: existingPatient } = await supabase
            .from('patients')
            .select('id, is_active')
            .eq('organization_id', supaOrgId)
            .or(`document_cpf.eq.${formattedCpf},document_cpf.eq.${cleanCpf}`)
            .limit(1)
            .maybeSingle();

          if (existingPatient && existingPatient.is_active === false) {
            return {
              success: false,
              error:
                'Cadastro de paciente inativo nesta clínica. Reative o paciente antes de agendar.',
              syncedSupabase: false,
            };
          }

          let supaPatientId = existingPatient?.id as string | undefined;

          if (!supaPatientId && resolvedBranchId) {
            const { data: insertedPatient } = await supabase
              .from('patients')
              .insert({
                organization_id: supaOrgId,
                origin_branch_id: resolvedBranchId,
                full_name: savedPatient.fullName,
                document_cpf: formattedCpf,
                phone: input.celularFormatted,
                whatsapp: input.celularFormatted,
                email: input.email || null,
                lgpd_consent: true,
                lgpd_consent_date: nowIso,
                sharing_mode: 'model_b_shared',
                administrative_notes: newPatientRecord.administrativeNotes || null,
              })
              .select('id')
              .single();

            supaPatientId = insertedPatient?.id;
          }

          if (supaPatientId && resolvedBranchId && resolvedProfId) {
            const { data: insertedApt, error: aptError } = await supabase
              .from('appointments')
              .insert({
                organization_id: supaOrgId,
                branch_id: resolvedBranchId,
                patient_id: supaPatientId,
                professional_id: resolvedProfId,
                service_id: resolvedSrvId || null,
                service_name_snapshot: input.tipoAtendimento,
                service_duration_minutes_snapshot: duration,
                start_time: startIso,
                end_time: endIso,
                status: 'scheduled',
                appointment_type: 'presencial',
                notes: newAppointment.notes,
                booking_origin: 'portal',
                google_calendar_id: n8nGoogleCalendarId || null,
                google_event_id: n8nGoogleEventId || null,
                google_sync_status: n8nGoogleEventId ? 'synced' : 'pending',
              })
              .select('id')
              .single();

            if (!aptError && insertedApt?.id) {
              syncedSupabase = true;
              if (!n8nGoogleEventId) {
                await GoogleCalendarService.syncAppointmentEvent(
                  supaOrgId,
                  String(insertedApt.id)
                );
              }
            }
          }
        }
      }
    } catch (supaErr) {
      console.warn('Aviso ao sincronizar agendamento com Supabase (n8n já confirmado):', supaErr);
    }
  }

  return {
    success: true,
    patient: savedPatient,
    appointment: newAppointment,
    syncedSupabase,
  };
}

