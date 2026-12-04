import {
  GoogleAccountCalendarSummary,
  GoogleCalendarIntegration,
  GoogleCalendarSyncLog,
  ProfessionalGoogleCalendar,
} from '../types';
import { getSupabase, getSupabaseCredentials } from './supabaseClient';
import { maskCalendarIdForDisplay } from './googleCalendarCore';

export { maskCalendarIdForDisplay };

function isUuid(val?: string | null): val is string {
  return Boolean(
    val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())
  );
}

export function mapGoogleIntegrationRow(
  row: Record<string, unknown> | null | undefined
): GoogleCalendarIntegration | null {
  if (!row || !row.id) return null;
  return {
    id: String(row.id),
    organizationId: String(row.organization_id || ''),
    googleAccountEmail: row.google_account_email ? String(row.google_account_email) : undefined,
    connectionStatus: (String(row.connection_status || 'disconnected') as GoogleCalendarIntegration['connectionStatus']),
    oauthStatus: (String(row.oauth_status || 'pending') as GoogleCalendarIntegration['oauthStatus']),
    scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : [],
    connectedAt: row.connected_at ? String(row.connected_at) : undefined,
    connectedByUserId: row.connected_by_user_id ? String(row.connected_by_user_id) : undefined,
    connectedByProfileId: row.connected_by_profile_id ? String(row.connected_by_profile_id) : undefined,
    connectedByEmail: row.connected_by_email ? String(row.connected_by_email) : undefined,
    lastSyncAt: row.last_sync_at ? String(row.last_sync_at) : undefined,
    lastTestedAt: row.last_tested_at ? String(row.last_tested_at) : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function mapProfessionalGoogleCalendarRow(
  row: Record<string, unknown> | null | undefined
): ProfessionalGoogleCalendar | null {
  if (!row || !row.id) return null;
  return {
    id: String(row.id),
    organizationId: String(row.organization_id || ''),
    professionalId: String(row.professional_id || ''),
    branchId: row.branch_id ? String(row.branch_id) : null,
    googleAccountEmail: String(row.google_account_email || ''),
    calendarId: String(row.calendar_id || ''),
    calendarName: String(row.calendar_name || ''),
    calendarTimezone: String(row.calendar_timezone || 'America/Sao_Paulo'),
    isPrimaryCalendar: Boolean(row.is_primary_calendar),
    isProtectedMapping: Boolean(row.is_protected_mapping),
    syncStatus: (String(row.sync_status || 'pending') as ProfessionalGoogleCalendar['syncStatus']),
    lastSyncAt: row.last_sync_at ? String(row.last_sync_at) : undefined,
    lastTestedAt: row.last_tested_at ? String(row.last_tested_at) : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapSyncLogRow(row: Record<string, unknown>): GoogleCalendarSyncLog {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id || ''),
    professionalId: row.professional_id ? String(row.professional_id) : undefined,
    appointmentId: row.appointment_id ? String(row.appointment_id) : undefined,
    action: String(row.action || ''),
    status: (String(row.status || 'success') as GoogleCalendarSyncLog['status']),
    details:
      row.details && typeof row.details === 'object'
        ? (row.details as Record<string, unknown>)
        : undefined,
    errorMessage: row.error_message ? String(row.error_message) : undefined,
    actorEmail: row.actor_email ? String(row.actor_email) : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

async function callAuthenticatedFunction<T = Record<string, unknown>>(
  functionName: 'google-calendar-oauth' | 'google-calendar-sync',
  body: Record<string, unknown>
): Promise<{ data?: T; error?: string; status?: number }> {
  const supabase = getSupabase();
  if (!supabase) {
    return { error: 'Conexão com o Supabase não configurada neste ambiente.' };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) {
    return { error: 'Sessão expirada. Faça login novamente para continuar.', status: 401 };
  }

  const { url, anonKey } = getSupabaseCredentials();
  if (!url || !anonKey) {
    return { error: 'Credenciais do Supabase não configuradas.' };
  }

  try {
    const response = await fetch(`${url}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });

    let parsed: Record<string, unknown> = {};
    try {
      parsed = (await response.json()) as Record<string, unknown>;
    } catch {
      // ignore non-json
    }

    if (!response.ok) {
      return {
        data: parsed as T,
        error: String(parsed.error || `Erro na integração Google (HTTP ${response.status}).`),
        status: response.status,
      };
    }

    return { data: parsed as T, status: response.status };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Falha de comunicação com o serviço Google Agenda: ${err.message}`
          : 'Falha de comunicação com o serviço Google Agenda.',
    };
  }
}

export const GoogleCalendarService = {
  async fetchStatus(organizationId: string): Promise<{
    integration: GoogleCalendarIntegration | null;
    professionalCalendars: ProfessionalGoogleCalendar[];
    syncLogs: GoogleCalendarSyncLog[];
    error?: string;
  }> {
    if (!isUuid(organizationId)) {
      return { integration: null, professionalCalendars: [], syncLogs: [] };
    }

    const fnRes = await callAuthenticatedFunction<{
      success?: boolean;
      integration?: Record<string, unknown> | null;
      professionalCalendars?: Array<Record<string, unknown>>;
      syncLogs?: Array<Record<string, unknown>>;
    }>('google-calendar-sync', {
      action: 'get_integration_status',
      organizationId,
    });

    if (!fnRes.error && fnRes.data?.success) {
      return {
        integration: mapGoogleIntegrationRow(fnRes.data.integration),
        professionalCalendars: (fnRes.data.professionalCalendars || [])
          .map(mapProfessionalGoogleCalendarRow)
          .filter((c): c is ProfessionalGoogleCalendar => Boolean(c)),
        syncLogs: (fnRes.data.syncLogs || []).map(mapSyncLogRow),
      };
    }

    // Fallback direto via RLS caso a Edge Function ainda não esteja publicada
    const supabase = getSupabase();
    if (!supabase) {
      return { integration: null, professionalCalendars: [], syncLogs: [], error: fnRes.error };
    }

    try {
      const [intRes, calRes, logRes] = await Promise.all([
        supabase
          .from('google_calendar_integrations')
          .select('*')
          .eq('organization_id', organizationId)
          .maybeSingle(),
        supabase
          .from('professional_google_calendars')
          .select('*')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: true }),
        supabase
          .from('google_calendar_sync_logs')
          .select('*')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      return {
        integration: mapGoogleIntegrationRow(
          intRes.data as Record<string, unknown> | null | undefined
        ),
        professionalCalendars: (
          (calRes.data || []) as Array<Record<string, unknown>>
        )
          .map(mapProfessionalGoogleCalendarRow)
          .filter((c): c is ProfessionalGoogleCalendar => Boolean(c)),
        syncLogs: ((logRes.data || []) as Array<Record<string, unknown>>).map(mapSyncLogRow),
        error: fnRes.error,
      };
    } catch {
      return { integration: null, professionalCalendars: [], syncLogs: [], error: fnRes.error };
    }
  },

  async startOAuthAuthorization(
    organizationId: string,
    googleAccountEmail?: string
  ): Promise<{ success: boolean; authUrl?: string; error?: string }> {
    if (!isUuid(organizationId)) {
      return { success: false, error: 'Organização inválida para conectar Google Agenda.' };
    }

    const res = await callAuthenticatedFunction<{
      success?: boolean;
      authUrl?: string;
    }>('google-calendar-oauth', {
      action: 'start_oauth',
      organizationId,
      googleAccountEmail: googleAccountEmail?.trim() || undefined,
      returnOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
    });

    if (res.error || !res.data?.authUrl) {
      return {
        success: false,
        error: res.error || 'Não foi possível iniciar a autorização com o Google.',
      };
    }

    return { success: true, authUrl: res.data.authUrl };
  },

  async testConnection(organizationId: string): Promise<{
    success: boolean;
    googleAccountEmail?: string;
    calendarsCount?: number;
    error?: string;
  }> {
    const res = await callAuthenticatedFunction<{
      success?: boolean;
      googleAccountEmail?: string;
      calendarsCount?: number;
    }>('google-calendar-oauth', {
      action: 'test_connection',
      organizationId,
    });

    if (res.error || !res.data?.success) {
      return { success: false, error: res.error || 'Falha ao testar conexão Google.' };
    }
    return {
      success: true,
      googleAccountEmail: res.data.googleAccountEmail,
      calendarsCount: res.data.calendarsCount,
    };
  },

  async listAccountCalendars(organizationId: string): Promise<{
    success: boolean;
    calendars: GoogleAccountCalendarSummary[];
    error?: string;
  }> {
    const res = await callAuthenticatedFunction<{
      success?: boolean;
      calendars?: GoogleAccountCalendarSummary[];
    }>('google-calendar-oauth', {
      action: 'list_account_calendars',
      organizationId,
    });

    if (res.error || !res.data?.success) {
      return {
        success: false,
        calendars: [],
        error: res.error || 'Não foi possível listar agendas da conta Google conectada.',
      };
    }
    return { success: true, calendars: res.data.calendars || [] };
  },

  async disconnect(organizationId: string): Promise<{ success: boolean; error?: string }> {
    const res = await callAuthenticatedFunction<{ success?: boolean }>('google-calendar-oauth', {
      action: 'disconnect',
      organizationId,
    });
    if (res.error || !res.data?.success) {
      return { success: false, error: res.error || 'Falha ao desconectar conta Google.' };
    }
    return { success: true };
  },

  async syncOrganizationCalendars(organizationId: string): Promise<{
    success: boolean;
    syncedCount?: number;
    createdCount?: number;
    professionalCalendars?: ProfessionalGoogleCalendar[];
    error?: string;
  }> {
    const res = await callAuthenticatedFunction<{
      success?: boolean;
      syncedCount?: number;
      createdCount?: number;
      professionalCalendars?: Array<Record<string, unknown>>;
    }>('google-calendar-sync', {
      action: 'sync_organization_calendars',
      organizationId,
    });

    if (res.error || !res.data?.success) {
      return {
        success: false,
        error: res.error || 'Falha ao sincronizar agendas dos profissionais.',
      };
    }

    return {
      success: true,
      syncedCount: res.data.syncedCount,
      createdCount: res.data.createdCount,
      professionalCalendars: (res.data.professionalCalendars || [])
        .map(mapProfessionalGoogleCalendarRow)
        .filter((c): c is ProfessionalGoogleCalendar => Boolean(c)),
    };
  },

  async testProfessionalCalendar(
    organizationId: string,
    professionalId: string
  ): Promise<{
    success: boolean;
    calendarId?: string;
    calendarName?: string;
    timeZone?: string;
    error?: string;
  }> {
    const res = await callAuthenticatedFunction<{
      success?: boolean;
      calendarId?: string;
      calendarName?: string;
      timeZone?: string;
    }>('google-calendar-sync', {
      action: 'test_professional_calendar',
      organizationId,
      professionalId,
    });

    if (res.error || !res.data?.success) {
      return { success: false, error: res.error || 'Falha ao testar agenda do profissional.' };
    }
    return {
      success: true,
      calendarId: res.data.calendarId,
      calendarName: res.data.calendarName,
      timeZone: res.data.timeZone,
    };
  },

  async reassociateProfessionalCalendar(
    organizationId: string,
    professionalId: string,
    calendarId: string
  ): Promise<{
    success: boolean;
    professionalCalendar?: ProfessionalGoogleCalendar | null;
    error?: string;
  }> {
    const res = await callAuthenticatedFunction<{
      success?: boolean;
      professionalCalendar?: Record<string, unknown>;
    }>('google-calendar-sync', {
      action: 'reassociate_professional_calendar',
      organizationId,
      professionalId,
      calendarId,
    });

    if (res.error || !res.data?.success) {
      return { success: false, error: res.error || 'Falha ao reassociar agenda do profissional.' };
    }
    return {
      success: true,
      professionalCalendar: mapProfessionalGoogleCalendarRow(res.data.professionalCalendar),
    };
  },

  async syncAppointmentEvent(
    organizationId: string,
    appointmentId: string
  ): Promise<{
    success: boolean;
    skipped?: boolean;
    googleCalendarId?: string;
    googleEventId?: string;
    error?: string;
  }> {
    if (!isUuid(organizationId) || !isUuid(appointmentId)) {
      return { success: false, skipped: true };
    }
    const res = await callAuthenticatedFunction<{
      success?: boolean;
      skipped?: boolean;
      googleCalendarId?: string;
      googleEventId?: string;
    }>('google-calendar-sync', {
      action: 'sync_appointment_event',
      organizationId,
      appointmentId,
    });

    if (res.data?.skipped) {
      return { success: false, skipped: true, error: res.error };
    }
    if (res.error || !res.data?.success) {
      return { success: false, error: res.error || 'Falha ao sincronizar consulta com Google Agenda.' };
    }
    return {
      success: true,
      googleCalendarId: res.data.googleCalendarId,
      googleEventId: res.data.googleEventId,
    };
  },

  async cancelAppointmentEvent(
    organizationId: string,
    appointmentId: string
  ): Promise<{ success: boolean; skipped?: boolean; error?: string }> {
    if (!isUuid(organizationId) || !isUuid(appointmentId)) {
      return { success: false, skipped: true };
    }
    const res = await callAuthenticatedFunction<{
      success?: boolean;
      skipped?: boolean;
    }>('google-calendar-sync', {
      action: 'cancel_appointment_event',
      organizationId,
      appointmentId,
    });

    if (res.data?.skipped) {
      return { success: true, skipped: true };
    }
    if (res.error || !res.data?.success) {
      return { success: false, error: res.error || 'Falha ao cancelar evento no Google Agenda.' };
    }
    return { success: true };
  },
};
