import { SupabaseClient } from '@supabase/supabase-js';
import {
  AuditLog,
  Branch,
  Clinic,
  MenuKey,
  MenuPermissionSet,
  Organization,
  Professional,
  ProfessionalGoogleCalendar,
  ProfessionalSpecialtyLink,
  RolePermissionTemplate,
  Specialty,
  UserMenuPermissionRecord,
  UserProfile,
  UserRole,
} from '../types';
import { getSupabase, getSupabaseCredentials } from './supabaseClient';
import { NEUTRAL_CLINIC, StorageService } from './storage';
import {
  ALL_USER_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  MENU_DEFINITIONS,
  normalizeAdditionalRoles,
  resolveEffectivePermissions,
} from './rbacConfig';
import { mapDbOrgRowToOrganization } from './saasCloudService';
import { getEmailConfirmRedirectUrl, getPasswordResetRedirectUrl } from '../config/appConfig';
import { mapProfessionalGoogleCalendarRow } from './googleCalendarService';
import {
  mapDbSpecialtyRow,
  SpecialtiesCloudService,
  validateSpecialtyAssociationIntegrity,
} from './specialtiesCloudService';

export const isUuid = (val?: string | null): val is string =>
  Boolean(
    val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())
  );

function formatPgError(err: unknown, fallback: string): string {
  if (!err || typeof err !== 'object') return fallback;
  const e = err as { code?: string; message?: string; details?: string; hint?: string };
  if (e.code === '23505') {
    return 'Registro duplicado detectado (verifique o e-mail ou registro no conselho).';
  }
  if (e.code === '42501') {
    return 'Acesso negado: você não possui permissão para realizar esta operação.';
  }
  if (e.message) {
    return e.details ? `${e.message} (${e.details})` : e.message;
  }
  return fallback;
}

export interface AuthorizedOrganizationSummary {
  organizationId: string;
  organizationName: string;
  slug: string;
  status: string;
  licenseStatus: string;
  billingCycle?: string;
  trialEndsAt?: string | null;
  subscriptionRenewsAt?: string | null;
  clinicId?: string | null;
  clinicName: string;
  clinicLegalName?: string | null;
  clinicLogoUrl?: string | null;
  profileId: string;
  profileName: string;
  roleCode: UserRole;
}

export interface SessionContextPayload {
  authenticated: boolean;
  profileFound: boolean;
  isPlatformSuperAdmin?: boolean;
  requiresOrganizationSelection?: boolean;
  noClinicLinked?: boolean;
  organizationAccessDenied?: boolean;
  availableOrganizations?: AuthorizedOrganizationSummary[];
  profile?: UserProfile;
  organization?: Organization;
  clinic?: Clinic;
  branches?: Branch[];
  authorizedBranchIds?: string[];
  roleTemplates?: Partial<Record<UserRole, RolePermissionTemplate>>;
  effectivePermissions?: Record<MenuKey, UserMenuPermissionRecord>;
  error?: string;
}

export interface TeamBootstrapResult {
  source: 'cloud' | 'local';
  organizationId: string;
  organization?: Organization;
  branches: Branch[];
  specialties: Specialty[];
  professionals: Professional[];
  users: UserProfile[];
  roleTemplates: Record<UserRole, RolePermissionTemplate>;
  auditLogs: AuditLog[];
  error?: string;
}

export interface SuperAdminCandidateInfo {
  profileId: string;
  authUserId: string | null;
  organizationId: string | null;
  fullName: string;
  profileEmail: string;
  authEmail: string | null;
  pendingNewEmail?: string | null;
  emailConfirmedAt?: string | null;
  roleCode: string;
  isActive: boolean;
}

export interface BootstrapStatus {
  needsBootstrap: boolean;
  alreadyInitialized: boolean;
  organizationFound: boolean;
  organizationName: string;
  platformInitialized?: boolean;
  platformNeedsActivation?: boolean;
  checkedFromCloud: boolean;
  error?: string;
}

function mapBranchRow(row: Record<string, unknown>): Branch {
  const hours =
    row.opening_hours && typeof row.opening_hours === 'object'
      ? (row.opening_hours as Record<string, unknown>)
      : {};
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    clinicId: String(row.clinic_id || ''),
    name: String(row.name || ''),
    code: String(row.code || ''),
    isHeadquarters: Boolean(row.is_headquarters),
    documentNumber: String(row.document_number || ''),
    phone: String(row.phone || ''),
    whatsapp: String(row.whatsapp || ''),
    email: String(row.email || ''),
    postalCode: String(row.postal_code || ''),
    street: String(row.street || ''),
    number: String(row.number || ''),
    complement: row.complement ? String(row.complement) : undefined,
    neighborhood: String(row.neighborhood || ''),
    city: String(row.city || ''),
    state: String(row.state || ''),
    openingHours: {
      weekday: String(hours.weekday || '08:00 às 19:00'),
      saturday: hours.saturday ? String(hours.saturday) : undefined,
      sunday: hours.sunday ? String(hours.sunday) : undefined,
    },
    patientSharingMode: (row.patient_sharing_mode as Branch['patientSharingMode']) || 'model_b',
    isActive: row.is_active !== false,
  };
}

function mapOrganizationRow(row: Record<string, unknown>): Organization {
  const localOrg = StorageService.getOrganization();
  return mapDbOrgRowToOrganization(row, localOrg);
}

function mapClinicRow(row: Record<string, unknown>, org?: Organization): Clinic {
  const settings =
    row.settings && typeof row.settings === 'object'
      ? (row.settings as Record<string, unknown>)
      : {};
  const triggers =
    settings.automationTriggers && typeof settings.automationTriggers === 'object'
      ? (settings.automationTriggers as Record<string, unknown>)
      : {};

  return {
    ...NEUTRAL_CLINIC,
    id: String(row.id || ''),
    organizationId: String(row.organization_id || org?.id || ''),
    legalName: String(row.legal_name || row.trade_name || org?.name || ''),
    tradeName: String(row.trade_name || row.legal_name || org?.name || ''),
    documentNumber: String(row.document_number || ''),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    whatsapp: String(row.whatsapp || ''),
    logoUrl: row.logo_url ? String(row.logo_url) : undefined,
    primaryColor: row.primary_color ? String(row.primary_color) : NEUTRAL_CLINIC.primaryColor,
    institutionalBio: row.institutional_bio ? String(row.institutional_bio) : '',
    createdAt: row.created_at ? String(row.created_at) : new Date().toISOString(),
    municipalRegistration: row.municipal_registration ? String(row.municipal_registration) : undefined,
    n8nWebhookDisponibilidade: settings.n8nWebhookDisponibilidade
      ? String(settings.n8nWebhookDisponibilidade)
      : undefined,
    n8nWebhookAgendamento: settings.n8nWebhookAgendamento
      ? String(settings.n8nWebhookAgendamento)
      : undefined,
    n8nWebhookMegaapiInbound: settings.n8nWebhookMegaapiInbound
      ? String(settings.n8nWebhookMegaapiInbound)
      : undefined,
    megaapiInstanceUrl: settings.megaapiInstanceUrl ? String(settings.megaapiInstanceUrl) : undefined,
    megaapiInstanceKey: settings.megaapiInstanceKey ? String(settings.megaapiInstanceKey) : undefined,
    megaapiToken: settings.megaapiToken ? String(settings.megaapiToken) : undefined,
    automationTriggers: {
      immediateConfirmation:
        typeof triggers.immediateConfirmation === 'boolean'
          ? triggers.immediateConfirmation
          : true,
      confirmation48h:
        typeof triggers.confirmation48h === 'boolean'
          ? triggers.confirmation48h
          : true,
      reminder24h:
        typeof triggers.reminder24h === 'boolean'
          ? triggers.reminder24h
          : true,
      autoReplyConfirm:
        typeof triggers.autoReplyConfirm === 'boolean'
          ? triggers.autoReplyConfirm
          : true,
      postCare:
        typeof triggers.postCare === 'boolean'
          ? triggers.postCare
          : true,
    },
  };
}

function mapAuthorizedOrganizations(raw: unknown): AuthorizedOrganizationSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      organizationId: String(item.organization_id || ''),
      organizationName: String(item.organization_name || ''),
      slug: String(item.slug || ''),
      status: String(item.status || 'active'),
      licenseStatus: String(item.license_status || 'ATIVA'),
      billingCycle: item.billing_cycle ? String(item.billing_cycle) : undefined,
      trialEndsAt: item.trial_ends_at ? String(item.trial_ends_at) : null,
      subscriptionRenewsAt: item.subscription_renews_at ? String(item.subscription_renews_at) : null,
      clinicId: item.clinic_id ? String(item.clinic_id) : null,
      clinicName: String(item.clinic_name || item.organization_name || 'Clínica'),
      clinicLegalName: item.clinic_legal_name ? String(item.clinic_legal_name) : null,
      clinicLogoUrl: item.clinic_logo_url ? String(item.clinic_logo_url) : null,
      profileId: String(item.profile_id || ''),
      profileName: String(item.profile_name || ''),
      roleCode: (String(item.role_code || 'receptionist') as UserRole),
    }))
    .filter((org) => isUuid(org.organizationId));
}

function buildRoleTemplatesFromRows(
  rows: Array<Record<string, unknown>>
): Record<UserRole, RolePermissionTemplate> {
  const result = {} as Record<UserRole, RolePermissionTemplate>;
  for (const role of ALL_USER_ROLES) {
    result[role] = { ...DEFAULT_ROLE_PERMISSIONS[role] };
  }

  // Primeiro aplica globais (organization_id IS NULL), depois específicos da org
  const sorted = [...rows].sort((a, b) => {
    const aHasOrg = a.organization_id ? 1 : 0;
    const bHasOrg = b.organization_id ? 1 : 0;
    return aHasOrg - bHasOrg;
  });

  for (const row of sorted) {
    const roleCode = String(row.role_code || '') as UserRole;
    const menuKey = String(row.menu_key || '') as MenuKey;
    if (!ALL_USER_ROLES.includes(roleCode)) continue;
    if (!MENU_DEFINITIONS.some((m) => m.key === menuKey)) continue;

    result[roleCode] = {
      ...result[roleCode],
      [menuKey]: {
        canView: Boolean(row.can_view),
        canConsult: Boolean(row.can_consult),
        canCreate: Boolean(row.can_create),
        canEdit: Boolean(row.can_edit),
        canDelete: Boolean(row.can_delete),
        canAdmin: Boolean(row.can_admin),
      },
    };
  }

  return result;
}

function mapUserPermissionsRows(
  rows: Array<Record<string, unknown>>
): Partial<Record<MenuKey, UserMenuPermissionRecord>> {
  const map: Partial<Record<MenuKey, UserMenuPermissionRecord>> = {};
  for (const row of rows) {
    const menuKey = String(row.menu_key || '') as MenuKey;
    if (!MENU_DEFINITIONS.some((m) => m.key === menuKey)) continue;
    map[menuKey] = {
      menuKey,
      canView: Boolean(row.can_view),
      canConsult: Boolean(row.can_consult),
      canCreate: Boolean(row.can_create),
      canEdit: Boolean(row.can_edit),
      canDelete: Boolean(row.can_delete),
      canAdmin: Boolean(row.can_admin),
      isCustomOverride: row.is_custom_override !== false,
    };
  }
  return map;
}

function mapUserProfileRow(
  row: Record<string, unknown>,
  authorizedBranchIds: string[],
  userPermRows: Array<Record<string, unknown>>,
  additionalRoleValues?: unknown[]
): UserProfile {
  const primaryRole = (row.role_code as UserRole) || 'receptionist';
  const rawExtraRoles: UserRole[] = Array.isArray(additionalRoleValues)
    ? additionalRoleValues
        .map((item) => {
          if (typeof item === 'string') return item.trim() as UserRole;
          if (item && typeof item === 'object' && 'role_code' in item) {
            return String((item as Record<string, unknown>).role_code || '').trim() as UserRole;
          }
          return '' as UserRole;
        })
        .filter((r): r is UserRole => Boolean(r) && ALL_USER_ROLES.includes(r))
    : [];
  const additionalRoles = normalizeAdditionalRoles(primaryRole, rawExtraRoles);

  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : undefined,
    organizationId: row.organization_id ? String(row.organization_id) : '',
    defaultBranchId: row.default_branch_id ? String(row.default_branch_id) : undefined,
    authorizedBranchIds:
      authorizedBranchIds.length > 0
        ? authorizedBranchIds
        : row.default_branch_id
        ? [String(row.default_branch_id)]
        : [],
    fullName: String(row.full_name || ''),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
    role: primaryRole,
    additionalRoles,
    isActive: row.is_active !== false,
    permissions: mapUserPermissionsRows(userPermRows),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

async function resolveOrganizationUuid(
  supabase: SupabaseClient,
  orgHint?: string
): Promise<{ orgId?: string; organization?: Organization; error?: string }> {
  if (isUuid(orgHint)) {
    const { data, error } = await supabase
      .from('organizations')
      .select('*')
      .eq('id', orgHint)
      .maybeSingle();
    if (error) return { error: formatPgError(error, 'Erro ao buscar organização.') };
    if (data) return { orgId: String(data.id), organization: mapOrganizationRow(data as Record<string, unknown>) };
  }

  const localOrg = StorageService.getOrganization();
  if (isUuid(localOrg.id)) {
    const { data } = await supabase
      .from('organizations')
      .select('*')
      .eq('id', localOrg.id)
      .maybeSingle();
    if (data) return { orgId: String(data.id), organization: mapOrganizationRow(data as Record<string, unknown>) };
  }

  // Sem fallback implícito para a primeira organização ou clínica padrão:
  // tenta resolver exclusivamente pelo vínculo ativo do usuário autenticado
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData?.session?.user?.id;
  if (uid) {
    const { data: activeSel } = await supabase
      .from('user_active_organizations')
      .select('organization_id')
      .eq('user_id', uid)
      .maybeSingle();

    if (isUuid(activeSel?.organization_id)) {
      const { data: activeOrg } = await supabase
        .from('organizations')
        .select('*')
        .eq('id', activeSel.organization_id)
        .maybeSingle();
      if (activeOrg?.id) {
        return {
          orgId: String(activeOrg.id),
          organization: mapOrganizationRow(activeOrg as Record<string, unknown>),
        };
      }
    }

    const { data: userProfiles } = await supabase
      .from('user_profiles')
      .select('organization_id')
      .eq('user_id', uid)
      .eq('is_active', true)
      .not('organization_id', 'is', null);

    if (userProfiles && userProfiles.length === 1 && isUuid(userProfiles[0].organization_id)) {
      const { data: singleOrg } = await supabase
        .from('organizations')
        .select('*')
        .eq('id', userProfiles[0].organization_id)
        .maybeSingle();
      if (singleOrg?.id) {
        return {
          orgId: String(singleOrg.id),
          organization: mapOrganizationRow(singleOrg as Record<string, unknown>),
        };
      }
    }
  }

  return { error: 'Nenhuma clínica ativa selecionada para esta sessão.' };
}

async function invokeAnonEdgeFunction<T = Record<string, unknown>>(
  body: Record<string, unknown>
): Promise<{ data?: T; error?: string; status?: number }> {
  const { url, anonKey } = getSupabaseCredentials();
  if (!url || !anonKey) {
    return { error: 'Conexão com o servidor de contas não configurada.' };
  }

  try {
    const response = await fetch(`${url}/functions/v1/admin-team-management`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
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
      const msg =
        (parsed.error ? String(parsed.error) : '') ||
        `Não foi possível consultar o servidor (HTTP ${response.status}).`;
      return { data: parsed as T, error: msg, status: response.status };
    }

    return { data: parsed as T, status: response.status };
  } catch {
    return {
      error: 'Serviço de verificação temporariamente indisponível. Tente novamente em instantes.',
    };
  }
}

async function invokeAdminEdgeFunction<T = Record<string, unknown>>(
  supabase: SupabaseClient,
  body: Record<string, unknown>
): Promise<{ data?: T; error?: string; status?: number }> {
  const { data: sessionRes } = await supabase.auth.getSession();
  const accessToken = sessionRes?.session?.access_token;
  if (!accessToken) {
    return { error: 'Sessão expirada. Faça login novamente para continuar.', status: 401 };
  }

  const { url, anonKey } = getSupabaseCredentials();
  if (!url || !anonKey) {
    return { error: 'Conexão com o servidor de contas não configurada.' };
  }

  try {
    const response = await fetch(`${url}/functions/v1/admin-team-management`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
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
      const msg =
        (parsed.error ? String(parsed.error) : '') ||
        `Falha na operação administrativa (HTTP ${response.status}).`;
      return { data: parsed as T, error: msg, status: response.status };
    }

    return { data: parsed as T, status: response.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      error: `Serviço administrativo temporariamente indisponível (${msg}). Tente novamente em instantes.`,
    };
  }
}

export const TeamCloudService = {
  async fetchBootstrapStatus(): Promise<BootstrapStatus> {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        needsBootstrap: false,
        alreadyInitialized: false,
        organizationFound: false,
        organizationName: 'Clínica Principal',
        platformInitialized: false,
        platformNeedsActivation: false,
        checkedFromCloud: false,
      };
    }

    try {
      const { data, error } = await supabase.rpc('medsync_get_bootstrap_status');
      if (!error && data && typeof data === 'object') {
        const d = data as Record<string, unknown>;
        return {
          needsBootstrap: Boolean(d.needs_bootstrap),
          alreadyInitialized: Boolean(d.already_initialized),
          organizationFound: Boolean(d.organization_found),
          organizationName: String(d.organization_name || 'Clínica Principal'),
          platformInitialized: Boolean(d.platform_initialized),
          platformNeedsActivation: Boolean(d.platform_needs_activation),
          checkedFromCloud: true,
        };
      }
    } catch {
      // fallback para verificação via serviço administrativo
    }

    const fnRes = await invokeAnonEdgeFunction<{
      success?: boolean;
      needsBootstrap?: boolean;
      alreadyInitialized?: boolean;
      organizationFound?: boolean;
      organizationName?: string;
      platformInitialized?: boolean;
      platformNeedsActivation?: boolean;
    }>({ action: 'get_bootstrap_status' });

    if (fnRes.error || !fnRes.data?.success) {
      return {
        needsBootstrap: false,
        alreadyInitialized: false,
        organizationFound: false,
        organizationName: 'Clínica Principal',
        platformInitialized: false,
        platformNeedsActivation: false,
        checkedFromCloud: false,
        error: fnRes.error,
      };
    }

    return {
      needsBootstrap: Boolean(fnRes.data.needsBootstrap),
      alreadyInitialized: Boolean(fnRes.data.alreadyInitialized),
      organizationFound: Boolean(fnRes.data.organizationFound),
      organizationName: String(fnRes.data.organizationName || 'Clínica Principal'),
      platformInitialized: Boolean(fnRes.data.platformInitialized),
      platformNeedsActivation: Boolean(fnRes.data.platformNeedsActivation),
      checkedFromCloud: true,
    };
  },

  async bootstrapFirstSuperAdmin(fullName: string): Promise<{
    success: boolean;
    idempotent?: boolean;
    profileId?: string;
    organizationId?: string;
    error?: string;
  }> {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o servidor de autenticação indisponível.' };
    }

    const res = await invokeAdminEdgeFunction<{
      success?: boolean;
      idempotent?: boolean;
      profileId?: string;
      organizationId?: string;
      roleCode?: string;
    }>(supabase, {
      action: 'bootstrap_super_admin',
      fullName: fullName.trim(),
    });

    if (res.error || !res.data?.success) {
      return {
        success: false,
        error: res.error || 'Não foi possível concluir a inicialização do Super Administrador.',
      };
    }

    return {
      success: true,
      idempotent: Boolean(res.data.idempotent),
      profileId: res.data.profileId,
      organizationId: res.data.organizationId,
    };
  },

  async listMyOrganizations(): Promise<AuthorizedOrganizationSummary[]> {
    const supabase = getSupabase();
    if (!supabase) return [];

    const { data: sessionData } = await supabase.auth.getSession();
    const uid = sessionData?.session?.user?.id;
    if (!uid) return [];

    try {
      const { data, error } = await supabase.rpc('medsync_list_my_organizations');
      if (!error && Array.isArray(data)) {
        return mapAuthorizedOrganizations(data);
      }
    } catch {
      // fallback abaixo
    }

    const { data: profiles } = await supabase
      .from('user_profiles')
      .select('id, organization_id, full_name, role_code')
      .eq('user_id', uid)
      .eq('is_active', true)
      .not('organization_id', 'is', null);

    if (!profiles || profiles.length === 0) return [];

    const orgIds = Array.from(new Set(profiles.map((p) => String(p.organization_id))));
    const [orgsRes, clinicsRes] = await Promise.all([
      supabase.from('organizations').select('*').in('id', orgIds),
      supabase.from('clinics').select('id, organization_id, trade_name, legal_name, logo_url').in('organization_id', orgIds),
    ]);

    const orgMap = new Map<string, Record<string, unknown>>();
    for (const o of (orgsRes.data || []) as Array<Record<string, unknown>>) {
      orgMap.set(String(o.id), o);
    }
    const clinicMap = new Map<string, Record<string, unknown>>();
    for (const c of (clinicsRes.data || []) as Array<Record<string, unknown>>) {
      const oid = String(c.organization_id || '');
      if (!clinicMap.has(oid)) clinicMap.set(oid, c);
    }

    return profiles
      .map((p) => {
        const oid = String(p.organization_id || '');
        const o = orgMap.get(oid);
        const c = clinicMap.get(oid);
        if (!o) return null;
        return {
          organizationId: oid,
          organizationName: String(o.name || ''),
          slug: String(o.slug || ''),
          status: String(o.status || 'active'),
          licenseStatus: String(o.license_status || 'ATIVA'),
          billingCycle: o.billing_cycle ? String(o.billing_cycle) : undefined,
          trialEndsAt: o.trial_ends_at ? String(o.trial_ends_at) : null,
          subscriptionRenewsAt: o.subscription_renews_at ? String(o.subscription_renews_at) : null,
          clinicId: c?.id ? String(c.id) : null,
          clinicName: String(c?.trade_name || c?.legal_name || o.name || 'Clínica'),
          clinicLegalName: c?.legal_name ? String(c.legal_name) : null,
          clinicLogoUrl: c?.logo_url ? String(c.logo_url) : null,
          profileId: String(p.id),
          profileName: String(p.full_name || ''),
          roleCode: (String(p.role_code || 'receptionist') as UserRole),
        } as AuthorizedOrganizationSummary;
      })
      .filter((x): x is AuthorizedOrganizationSummary => Boolean(x));
  },

  async selectActiveOrganization(
    organizationId: string
  ): Promise<{ success: boolean; error?: string }> {
    const supabase = getSupabase();
    if (!supabase || !isUuid(organizationId)) {
      return { success: false, error: 'Organização inválida ou servidor indisponível.' };
    }

    try {
      const { error } = await supabase.rpc('medsync_set_active_organization', {
        p_organization_id: organizationId,
      });
      if (!error) {
        return { success: true };
      }
      if (error.message?.includes('ORG_ACCESS_DENIED')) {
        return {
          success: false,
          error: 'Seu usuário não possui vínculo ativo com esta clínica.',
        };
      }
      // Se a RPC ainda não existir no banco (PGRST202 / 42883), valida diretamente
      if (error.code !== 'PGRST202' && error.code !== '42883') {
        return { success: false, error: formatPgError(error, 'Falha ao selecionar a clínica.') };
      }
    } catch {
      // fallback abaixo
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const uid = sessionData?.session?.user?.id;
    if (!uid) return { success: false, error: 'Sessão expirada.' };

    const { data: prof } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('user_id', uid)
      .eq('organization_id', organizationId)
      .eq('is_active', true)
      .maybeSingle();

    if (!prof?.id) {
      return { success: false, error: 'Seu usuário não possui vínculo ativo com esta clínica.' };
    }
    return { success: true };
  },

  async fetchCurrentUserSessionContext(
    requestedOrganizationId?: string
  ): Promise<SessionContextPayload> {
    const supabase = getSupabase();
    if (!supabase) {
      return { authenticated: false, profileFound: false };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData?.session;
    if (!session?.user) {
      return { authenticated: false, profileFound: false };
    }

    try {
      const rpcArgs = isUuid(requestedOrganizationId)
        ? { p_organization_id: requestedOrganizationId }
        : undefined;
      const { data: rpcData, error: rpcErr } = rpcArgs
        ? await supabase.rpc('medsync_get_my_session_context', rpcArgs)
        : await supabase.rpc('medsync_get_my_session_context');

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        const payload = rpcData as Record<string, unknown>;
        if (!payload.authenticated) {
          return { authenticated: false, profileFound: false };
        }

        const availableOrganizations = mapAuthorizedOrganizations(payload.available_organizations);
        const isPlatformSuperAdminFlag = Boolean(payload.is_platform_super_admin);

        if (payload.organization_access_denied) {
          return {
            authenticated: true,
            profileFound: false,
            isPlatformSuperAdmin: isPlatformSuperAdminFlag,
            organizationAccessDenied: true,
            requiresOrganizationSelection: Boolean(payload.requires_organization_selection),
            noClinicLinked: Boolean(payload.no_clinic_linked),
            availableOrganizations,
            error:
              (payload.error ? String(payload.error) : '') ||
              'Seu usuário não possui permissão para acessar esta clínica.',
          };
        }

        if (payload.requires_organization_selection && !payload.profile_found) {
          return {
            authenticated: true,
            profileFound: false,
            isPlatformSuperAdmin: isPlatformSuperAdminFlag,
            requiresOrganizationSelection: true,
            noClinicLinked: false,
            availableOrganizations,
          };
        }

        if (payload.no_clinic_linked && !payload.profile_found) {
          return {
            authenticated: true,
            profileFound: false,
            isPlatformSuperAdmin: false,
            requiresOrganizationSelection: false,
            noClinicLinked: true,
            availableOrganizations: [],
          };
        }

        if (!payload.profile_found || !payload.profile) {
          return {
            authenticated: true,
            profileFound: false,
            isPlatformSuperAdmin: isPlatformSuperAdminFlag,
            requiresOrganizationSelection: Boolean(payload.requires_organization_selection),
            noClinicLinked: Boolean(payload.no_clinic_linked),
            availableOrganizations,
            error:
              (payload.error ? String(payload.error) : '') ||
              'Seu usuário ainda não está vinculado a uma clínica. Entre em contato com o administrador da sua organização.',
          };
        }

        const profRow = payload.profile as Record<string, unknown>;
        const authBranches = Array.isArray(payload.authorized_branch_ids)
          ? payload.authorized_branch_ids.map(String)
          : [];
        const userPermRows = Array.isArray(payload.user_permissions)
          ? (payload.user_permissions as Array<Record<string, unknown>>)
          : [];
        const rolePermRows = Array.isArray(payload.role_permissions)
          ? (payload.role_permissions as Array<Record<string, unknown>>)
          : [];

        const additionalRoleRows = Array.isArray(payload.additional_roles)
          ? payload.additional_roles
          : [];
        const profile = mapUserProfileRow(
          profRow,
          authBranches,
          userPermRows,
          additionalRoleRows
        );
        profile.lastSignInAt = session.user.last_sign_in_at;
        profile.emailConfirmedAt = session.user.email_confirmed_at;

        const roleTemplates = buildRoleTemplatesFromRows(rolePermRows);
        const effectivePermissions = resolveEffectivePermissions(
          profile.role,
          roleTemplates,
          profile.permissions,
          profile.additionalRoles
        );

        const orgObj = payload.organization
          ? mapOrganizationRow(payload.organization as Record<string, unknown>)
          : undefined;
        const clinicObj = payload.clinic
          ? mapClinicRow(payload.clinic as Record<string, unknown>, orgObj)
          : undefined;
        const branchesList = Array.isArray(payload.branches)
          ? (payload.branches as Array<Record<string, unknown>>).map(mapBranchRow)
          : undefined;

        const isPlatformSuperAdmin = Boolean(
          payload.is_platform_super_admin !== undefined
            ? payload.is_platform_super_admin
            : profile.role === 'super_admin' && profile.isActive
        );

        return {
          authenticated: true,
          profileFound: true,
          isPlatformSuperAdmin,
          requiresOrganizationSelection: false,
          noClinicLinked: false,
          organizationAccessDenied: false,
          availableOrganizations,
          profile,
          organization: orgObj,
          clinic: clinicObj,
          branches: branchesList,
          authorizedBranchIds: profile.authorizedBranchIds,
          roleTemplates,
          effectivePermissions,
        };
      }
    } catch {
      // Fallback para queries diretas caso a migration da RPC ainda não esteja aplicada
    }

    // 2. Fallback por consultas diretas autenticadas (suportando 0, 1 ou N clínicas)
    const { data: profRows, error: profErr } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('user_id', session.user.id)
      .eq('is_active', true);

    if (profErr) {
      return {
        authenticated: true,
        profileFound: false,
        error: formatPgError(profErr, 'Erro ao carregar perfil do usuário autenticado.'),
      };
    }

    const activeRows = (profRows || []) as Array<Record<string, unknown>>;
    const { data: platformAdminData } = await supabase
      .from('saas_platform_admins')
      .select('id, is_active, status')
      .eq('user_id', session.user.id)
      .eq('is_active', true)
      .eq('status', 'active')
      .maybeSingle();

    const availableOrgs = await this.listMyOrganizations();
    const clinicRows = activeRows.filter((r) => Boolean(r.organization_id));
    const platformRow = activeRows.find((r) => !r.organization_id && r.role_code === 'super_admin');
    const isPlatformSuperAdminFlag = Boolean(
      platformAdminData && activeRows.some((r) => r.role_code === 'super_admin')
    );

    let profRow: Record<string, unknown> | undefined;
    if (isUuid(requestedOrganizationId)) {
      profRow = clinicRows.find(
        (r) => String(r.organization_id || '') === requestedOrganizationId
      );
      if (!profRow) {
        return {
          authenticated: true,
          profileFound: false,
          isPlatformSuperAdmin: isPlatformSuperAdminFlag,
          organizationAccessDenied: true,
          requiresOrganizationSelection: clinicRows.length > 1,
          noClinicLinked: clinicRows.length === 0 && !isPlatformSuperAdminFlag,
          availableOrganizations: availableOrgs,
          error: 'ORG_ACCESS_DENIED: Seu usuário não possui vínculo ativo nesta clínica.',
        };
      }
    } else if (clinicRows.length === 1) {
      profRow = clinicRows[0];
    } else if (clinicRows.length > 1) {
      if (isPlatformSuperAdminFlag && platformRow) {
        profRow = platformRow;
      } else {
        return {
          authenticated: true,
          profileFound: false,
          isPlatformSuperAdmin: false,
          requiresOrganizationSelection: true,
          noClinicLinked: false,
          availableOrganizations: availableOrgs,
        };
      }
    } else if (platformRow && isPlatformSuperAdminFlag) {
      profRow = platformRow;
    } else {
      return {
        authenticated: true,
        profileFound: false,
        isPlatformSuperAdmin: false,
        requiresOrganizationSelection: false,
        noClinicLinked: true,
        availableOrganizations: [],
      };
    }

    const orgId = profRow.organization_id ? String(profRow.organization_id) : null;
    const [orgRes, clinicRes, branchRes, authBranchRes, rolePermRes, userPermRes, userRolesRes] =
      await Promise.all([
        orgId
          ? supabase.from('organizations').select('*').eq('id', orgId).maybeSingle()
          : Promise.resolve({ data: null }),
        orgId
          ? supabase.from('clinics').select('*').eq('organization_id', orgId).limit(1).maybeSingle()
          : Promise.resolve({ data: null }),
        orgId
          ? supabase
              .from('branches')
              .select('*')
              .eq('organization_id', orgId)
              .order('is_headquarters', { ascending: false })
          : Promise.resolve({ data: [] }),
        supabase.from('user_branch_access').select('branch_id').eq('user_profile_id', profRow.id),
        orgId
          ? supabase
              .from('role_permissions')
              .select('*')
              .or(`organization_id.is.null,organization_id.eq.${orgId}`)
          : supabase.from('role_permissions').select('*').is('organization_id', null),
        supabase.from('user_menu_permissions').select('*').eq('user_profile_id', profRow.id),
        orgId
          ? supabase
              .from('user_profile_roles')
              .select('role_code')
              .eq('user_profile_id', profRow.id)
              .eq('organization_id', orgId)
          : Promise.resolve({ data: [], error: null }),
      ]);

    const authBranchIds = (authBranchRes.data || []).map((r) => String((r as Record<string, unknown>).branch_id));
    const userPermRows = (userPermRes.data || []) as Array<Record<string, unknown>>;
    const rolePermRows = (rolePermRes.data || []) as Array<Record<string, unknown>>;
    const extraRoleRows =
      !userRolesRes.error && Array.isArray(userRolesRes.data)
        ? (userRolesRes.data as Array<Record<string, unknown>>)
        : [];

    const profile = mapUserProfileRow(profRow, authBranchIds, userPermRows, extraRoleRows);
    profile.lastSignInAt = session.user.last_sign_in_at;
    profile.emailConfirmedAt = session.user.email_confirmed_at;

    const roleTemplates = buildRoleTemplatesFromRows(rolePermRows);
    const effectivePermissions = resolveEffectivePermissions(
      profile.role,
      roleTemplates,
      profile.permissions,
      profile.additionalRoles
    );

    const orgObj = orgRes.data ? mapOrganizationRow(orgRes.data as Record<string, unknown>) : undefined;
    const clinicObj = clinicRes.data ? mapClinicRow(clinicRes.data as Record<string, unknown>, orgObj) : undefined;

    return {
      authenticated: true,
      profileFound: true,
      isPlatformSuperAdmin: isPlatformSuperAdminFlag,
      requiresOrganizationSelection: false,
      noClinicLinked: false,
      organizationAccessDenied: false,
      availableOrganizations: availableOrgs,
      profile,
      organization: orgObj,
      clinic: clinicObj,
      branches: (branchRes.data || []).map((b) => mapBranchRow(b as Record<string, unknown>)),
      authorizedBranchIds: profile.authorizedBranchIds,
      roleTemplates,
      effectivePermissions,
    };
  },

  async fetchTeamBootstrap(organizationIdHint?: string): Promise<TeamBootstrapResult> {
    const localRoleTemplates = StorageService.getRolePermissions();
    const localResult: TeamBootstrapResult = {
      source: 'local',
      organizationId: StorageService.getOrganization().id,
      organization: StorageService.getOrganization(),
      branches: StorageService.getBranches(),
      specialties: StorageService.getSpecialties(),
      professionals: StorageService.getProfessionals(),
      users: StorageService.getUsers(),
      roleTemplates: localRoleTemplates,
      auditLogs: StorageService.getAuditLogs(),
    };

    const supabase = getSupabase();
    if (!supabase) return localResult;

    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) {
      return {
        ...localResult,
        error: 'Autenticação necessária para sincronizar equipe com a nuvem.',
      };
    }

    const { orgId, organization, error: orgErr } = await resolveOrganizationUuid(
      supabase,
      organizationIdHint
    );
    if (!orgId) {
      return { ...localResult, error: orgErr };
    }

    try {
      const [
        branchesRes,
        specsRes,
        specBranchesRes,
        profsRes,
        profBranchesRes,
        profSpecsRes,
        usersRes,
        userBranchesRes,
        userMenuPermsRes,
        userRolesRes,
        rolePermsRes,
        auditRes,
        profGoogleCalsRes,
      ] = await Promise.all([
        supabase
          .from('branches')
          .select('*')
          .eq('organization_id', orgId)
          .order('is_headquarters', { ascending: false }),
        supabase
          .from('specialties')
          .select('*')
          .or(`organization_id.eq.${orgId},is_global_catalog.eq.true`)
          .order('name', { ascending: true }),
        supabase.from('specialty_branches').select('specialty_id, branch_id').eq('organization_id', orgId),
        supabase
          .from('professionals')
          .select('*')
          .eq('organization_id', orgId)
          .order('created_at', { ascending: true }),
        supabase.from('professional_branches').select('*').eq('organization_id', orgId),
        supabase.from('professional_specialties').select('*').eq('organization_id', orgId),
        supabase
          .from('user_profiles')
          .select('*')
          .eq('organization_id', orgId)
          .order('created_at', { ascending: true }),
        supabase.from('user_branch_access').select('*').eq('organization_id', orgId),
        supabase.from('user_menu_permissions').select('*').eq('organization_id', orgId),
        supabase
          .from('user_profile_roles')
          .select('user_profile_id, role_code')
          .eq('organization_id', orgId),
        supabase
          .from('role_permissions')
          .select('*')
          .or(`organization_id.is.null,organization_id.eq.${orgId}`),
        supabase
          .from('audit_logs')
          .select('*')
          .eq('organization_id', orgId)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('professional_google_calendars')
          .select('*')
          .eq('organization_id', orgId),
      ]);

      const branches = (branchesRes.data || []).map((r) => mapBranchRow(r as Record<string, unknown>));

      const specBranchMap = new Map<string, string[]>();
      if (!specBranchesRes.error && Array.isArray(specBranchesRes.data)) {
        for (const sb of specBranchesRes.data as Array<Record<string, unknown>>) {
          const sId = String(sb.specialty_id || '');
          const bId = String(sb.branch_id || '');
          if (!sId || !bId) continue;
          const list = specBranchMap.get(sId) || [];
          if (!list.includes(bId)) list.push(bId);
          specBranchMap.set(sId, list);
        }
      }

      let rawSpecData = specsRes.data as Array<Record<string, unknown>> | null;
      if (specsRes.error && specsRes.error.message?.includes('is_global_catalog')) {
        const legacySpecsRes = await supabase
          .from('specialties')
          .select('*')
          .eq('organization_id', orgId)
          .order('name', { ascending: true });
        rawSpecData = legacySpecsRes.data as Array<Record<string, unknown>> | null;
      }

      const specialties: Specialty[] = (rawSpecData || [])
        .map((row) => mapDbSpecialtyRow(row, specBranchMap))
        .filter((s) => Boolean(s.isGlobalCatalog) || s.organizationId === orgId)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

      const specById = new Map(specialties.map((s) => [s.id, s]));

      const profGoogleMap = new Map<string, ProfessionalGoogleCalendar>();
      if (!profGoogleCalsRes.error && Array.isArray(profGoogleCalsRes.data)) {
        for (const row of profGoogleCalsRes.data as Array<Record<string, unknown>>) {
          const mapped = mapProfessionalGoogleCalendarRow(row);
          if (mapped?.professionalId) {
            profGoogleMap.set(mapped.professionalId, mapped);
          }
        }
      }

      const profBranchRows = (profBranchesRes.data || []) as Array<Record<string, unknown>>;
      const profSpecRows = (!profSpecsRes.error && Array.isArray(profSpecsRes.data)
        ? profSpecsRes.data
        : []) as Array<Record<string, unknown>>;

      const professionals: Professional[] = (profsRes.data || []).map((row) => {
        const r = row as Record<string, unknown>;
        const profId = String(r.id);
        const linkedBranchIds = profBranchRows
          .filter((pb) => String(pb.professional_id) === profId)
          .map((pb) => String(pb.branch_id));

        const rawLinks = profSpecRows
          .filter((ps) => String(ps.professional_id) === profId)
          .sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)));

        const links: ProfessionalSpecialtyLink[] = rawLinks.map((l) => {
          const sId = String(l.specialty_id || '');
          const specObj = specById.get(sId);
          return {
            id: l.id ? String(l.id) : undefined,
            organizationId: String(l.organization_id || orgId),
            professionalId: profId,
            specialtyId: sId,
            specialtyName: specObj?.name,
            isPrimary: Boolean(l.is_primary),
            branchScope: 'inherit',
            isSpecialtyActive: specObj?.isActive !== false,
            associatedAt: l.associated_at ? String(l.associated_at) : undefined,
            updatedAt: l.updated_at ? String(l.updated_at) : undefined,
            updatedBy: l.updated_by ? String(l.updated_by) : undefined,
          };
        });

        const legacyPrimaryId = r.specialty_id ? String(r.specialty_id) : '';
        const specialtyIds =
          links.length > 0
            ? Array.from(new Set(links.map((l) => l.specialtyId).filter(Boolean)))
            : legacyPrimaryId
            ? [legacyPrimaryId]
            : [];
        const primarySpecId = specialtyIds[0] || '';
        const primarySpec = specById.get(primarySpecId);
        const specialtyNames = specialtyIds
          .map((id) => specById.get(id)?.name || '')
          .filter(Boolean);

        return {
          id: profId,
          organizationId: String(r.organization_id),
          userProfileId: r.user_profile_id ? String(r.user_profile_id) : undefined,
          fullName: String(r.full_name || ''),
          councilNumber: String(r.council_number || ''),
          specialtyId: primarySpecId,
          specialtyName: primarySpec?.name || specialtyNames[0],
          specialtyIds,
          specialtyNames,
          professionalSpecialties: links,
          branchIds:
            linkedBranchIds.length > 0
              ? linkedBranchIds
              : branches[0]?.id
              ? [branches[0].id]
              : [],
          phone: String(r.phone || ''),
          email: String(r.email || ''),
          bio: String(r.bio || ''),
          color: String(r.color || '#0284c7'),
          avatarUrl: r.avatar_url ? String(r.avatar_url) : undefined,
          isActive: r.is_active !== false,
          googleCalendar: profGoogleMap.get(profId) || null,
          createdAt: r.created_at ? String(r.created_at) : undefined,
          updatedAt: r.updated_at ? String(r.updated_at) : undefined,
        };
      });

      const userBranchRows = (userBranchesRes.data || []) as Array<Record<string, unknown>>;
      const userPermRows = (userMenuPermsRes.data || []) as Array<Record<string, unknown>>;
      const userRoleRows =
        !userRolesRes.error && Array.isArray(userRolesRes.data)
          ? (userRolesRes.data as Array<Record<string, unknown>>)
          : [];
      const users: UserProfile[] = (usersRes.data || []).map((row) => {
        const r = row as Record<string, unknown>;
        const pid = String(r.id);
        const authBranches = userBranchRows
          .filter((ub) => String(ub.user_profile_id) === pid)
          .map((ub) => String(ub.branch_id));
        const perms = userPermRows.filter((up) => String(up.user_profile_id) === pid);
        const extraRoles = userRoleRows.filter((ur) => String(ur.user_profile_id) === pid);
        return mapUserProfileRow(r, authBranches, perms, extraRoles);
      });

      const roleTemplates =
        rolePermsRes.data && rolePermsRes.data.length > 0
          ? buildRoleTemplatesFromRows(rolePermsRes.data as Array<Record<string, unknown>>)
          : localRoleTemplates;

      const auditLogs: AuditLog[] = (auditRes.data || []).map((row) => {
        const r = row as Record<string, unknown>;
        const detailsObj =
          r.details && typeof r.details === 'object'
            ? JSON.stringify(r.details)
            : String(r.details || '');
        const actorName =
          r.details &&
          typeof r.details === 'object' &&
          (r.details as Record<string, unknown>).actor_name
            ? String((r.details as Record<string, unknown>).actor_name)
            : String(r.user_role || 'Sistema');
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          userId: String(r.user_id || ''),
          userName: actorName,
          userRole: String(r.user_role || ''),
          action: String(r.action || ''),
          entity: String(r.entity || ''),
          entityId: r.entity_id ? String(r.entity_id) : undefined,
          details: detailsObj,
          timestamp: String(r.created_at || new Date().toISOString()),
        };
      });

      // Atualiza cache em memória/localStorage para manter outros módulos síncronos (Agenda, PEP) com os UUIDs reais
      if (organization) StorageService.updateOrganizationCache(organization);
      if (branches.length > 0) StorageService.replaceBranchesCache(branches);
      if (specialties.length > 0) StorageService.replaceSpecialtiesCache(specialties);
      if (professionals.length > 0) StorageService.replaceProfessionalsCache(professionals);
      if (users.length > 0) StorageService.replaceUsersCache(users);
      StorageService.saveRolePermissions(roleTemplates);

      return {
        source: 'cloud',
        organizationId: orgId,
        organization,
        branches,
        specialties,
        professionals,
        users,
        roleTemplates,
        auditLogs,
      };
    } catch (err) {
      return {
        ...localResult,
        error: formatPgError(err, 'Erro ao carregar equipe e permissões do servidor.'),
      };
    }
  },

  async saveProfessionalToCloud(input: {
    id?: string;
    organizationId: string;
    userProfileId?: string;
    fullName: string;
    councilNumber: string;
    specialtyId?: string;
    specialtyIds?: string[];
    specialtyName?: string;
    branchIds: string[];
    phone: string;
    email: string;
    bio: string;
    color?: string;
    isActive: boolean;
  }): Promise<{ success: boolean; professional?: Professional; error?: string }> {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        success: false,
        error: 'Conexão com o banco de dados não configurada neste ambiente.',
      };
    }

    const { orgId, error: orgErr } = await resolveOrganizationUuid(supabase, input.organizationId);
    if (!orgId) {
      return { success: false, error: orgErr || 'Organização não encontrada.' };
    }

    const normalizedCouncil = input.councilNumber.trim();
    if (!input.fullName.trim() || !normalizedCouncil) {
      return { success: false, error: 'Nome completo e número do conselho são obrigatórios.' };
    }

    // Impedir duplicidade de registro no conselho na mesma organização
    const { data: existingCouncil } = await supabase
      .from('professionals')
      .select('id, full_name, council_number')
      .eq('organization_id', orgId)
      .ilike('council_number', normalizedCouncil);

    const conflict = (existingCouncil || []).find((p) => String(p.id) !== input.id);
    if (conflict) {
      return {
        success: false,
        error: `Já existe um profissional cadastrado com o registro ${normalizedCouncil} (${conflict.full_name}).`,
      };
    }

    const requestedSpecIds = Array.from(
      new Set(
        (Array.isArray(input.specialtyIds)
          ? input.specialtyIds
          : input.specialtyId
          ? [input.specialtyId]
          : []
        ).filter(isUuid)
      )
    );
    const validBranchIds = input.branchIds.filter(isUuid);

    let catalogSpecialties: Specialty[] = [];
    if (requestedSpecIds.length > 0) {
      const catalogRes = await SpecialtiesCloudService.fetchSpecialtiesFromCloud({
        organizationId: orgId,
        includeInactive: true,
      });
      catalogSpecialties = catalogRes.specialties;
      const catalogMap = new Map(catalogSpecialties.map((s) => [s.id, s]));

      let existingSpecSet = new Set<string>();
      if (isUuid(input.id)) {
        const { data: existingSpecRows } = await supabase
          .from('professional_specialties')
          .select('specialty_id')
          .eq('organization_id', orgId)
          .eq('professional_id', input.id);
        existingSpecSet = new Set(
          ((existingSpecRows || []) as Array<Record<string, unknown>>).map((r) =>
            String(r.specialty_id)
          )
        );
        if (existingSpecSet.size === 0 && isUuid(input.specialtyId)) {
          const { data: legacyProfRow } = await supabase
            .from('professionals')
            .select('specialty_id')
            .eq('id', input.id)
            .maybeSingle();
          if (legacyProfRow?.specialty_id) {
            existingSpecSet.add(String(legacyProfRow.specialty_id));
          }
        }
      }

      for (const specId of requestedSpecIds) {
        const spec = catalogMap.get(specId);
        if (spec) {
          const integrity = validateSpecialtyAssociationIntegrity({
            specialty: spec,
            organizationId: orgId,
            targetBranchIds: validBranchIds,
            isNewAssociation: !existingSpecSet.has(specId),
          });
          if (!integrity.valid) {
            return { success: false, error: integrity.reason };
          }
        }
      }
    }

    const resolvedSpecId = requestedSpecIds[0] || (isUuid(input.specialtyId) ? input.specialtyId : null);

    const dbPayload = {
      organization_id: orgId,
      user_profile_id: isUuid(input.userProfileId) ? input.userProfileId : null,
      full_name: input.fullName.trim(),
      council_number: normalizedCouncil,
      specialty_id: resolvedSpecId,
      phone: input.phone.trim() || null,
      email: input.email.trim().toLowerCase() || null,
      bio: input.bio.trim() || null,
      color: input.color || '#0284c7',
      is_active: input.isActive,
      updated_at: new Date().toISOString(),
    };

    try {
      let savedRow: Record<string, unknown> | null = null;
      if (isUuid(input.id)) {
        const { data, error } = await supabase
          .from('professionals')
          .update(dbPayload)
          .eq('id', input.id)
          .eq('organization_id', orgId)
          .select('*')
          .single();
        if (error) {
          return { success: false, error: formatPgError(error, 'Falha ao atualizar profissional.') };
        }
        savedRow = data as Record<string, unknown>;
      } else {
        const { data, error } = await supabase
          .from('professionals')
          .insert(dbPayload)
          .select('*')
          .single();
        if (error) {
          return { success: false, error: formatPgError(error, 'Falha ao cadastrar profissional.') };
        }
        savedRow = data as Record<string, unknown>;
      }

      const profId = String(savedRow.id);

      // Sincronizar filiais vinculadas (professional_branches)
      const { error: delErr } = await supabase
        .from('professional_branches')
        .delete()
        .eq('professional_id', profId);

      if (delErr) {
        return {
          success: false,
          error: formatPgError(delErr, 'Profissional salvo, mas houve erro ao atualizar vínculos de filial.'),
        };
      }

      if (validBranchIds.length > 0) {
        const { error: insErr } = await supabase.from('professional_branches').insert(
          validBranchIds.map((bid) => ({
            organization_id: orgId,
            professional_id: profId,
            branch_id: bid,
          }))
        );
        if (insErr) {
          return {
            success: false,
            error: formatPgError(insErr, 'Erro ao vincular filiais ao profissional.'),
          };
        }
      }

      // Sincronizar múltiplas especialidades médicas (professional_specialties M:N)
      let links: ProfessionalSpecialtyLink[] = [];
      let primarySpecId = resolvedSpecId || '';
      if (Array.isArray(input.specialtyIds) || requestedSpecIds.length > 0) {
        const specSync = await SpecialtiesCloudService.syncProfessionalSpecialtiesInCloud({
          organizationId: orgId,
          professionalId: profId,
          specialtyIds: requestedSpecIds,
          professionalBranchIds: validBranchIds,
          availableSpecialties: catalogSpecialties,
        });
        if (!specSync.success) {
          return {
            success: false,
            error: specSync.error || 'Erro ao vincular especialidades do profissional.',
          };
        }
        links = specSync.links;
        primarySpecId = specSync.primarySpecialtyId || '';
      }

      const catalogMap = new Map(catalogSpecialties.map((s) => [s.id, s]));
      const specialtyNames = requestedSpecIds
        .map((id) => catalogMap.get(id)?.name || '')
        .filter(Boolean);

      const professional: Professional = {
        id: profId,
        organizationId: orgId,
        userProfileId: savedRow.user_profile_id ? String(savedRow.user_profile_id) : undefined,
        fullName: String(savedRow.full_name),
        councilNumber: String(savedRow.council_number),
        specialtyId: primarySpecId,
        specialtyName: catalogMap.get(primarySpecId)?.name || input.specialtyName,
        specialtyIds: requestedSpecIds,
        specialtyNames,
        professionalSpecialties: links,
        branchIds: validBranchIds,
        phone: String(savedRow.phone || ''),
        email: String(savedRow.email || ''),
        bio: String(savedRow.bio || ''),
        color: String(savedRow.color || '#0284c7'),
        isActive: savedRow.is_active !== false,
        createdAt: savedRow.created_at ? String(savedRow.created_at) : undefined,
        updatedAt: savedRow.updated_at ? String(savedRow.updated_at) : undefined,
      };

      StorageService.saveProfessional(professional);
      return { success: true, professional };
    } catch (err) {
      return { success: false, error: formatPgError(err, 'Erro ao salvar profissional no banco de dados.') };
    }
  },

  async toggleProfessionalActiveInCloud(
    professionalId: string,
    organizationId: string,
    isActive: boolean
  ): Promise<{ success: boolean; error?: string }> {
    const supabase = getSupabase();
    if (!supabase || !isUuid(professionalId)) {
      return { success: false, error: 'Profissional inválido ou banco de dados não conectado.' };
    }

    const { error } = await supabase
      .from('professionals')
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .eq('id', professionalId)
      .eq('organization_id', organizationId);

    if (error) {
      return { success: false, error: formatPgError(error, 'Erro ao atualizar status do profissional.') };
    }
    return { success: true };
  },

  async createUserViaAdminFunction(payload: {
    organizationId: string;
    fullName: string;
    email: string;
    phone: string;
    role: UserRole;
    additionalRoles?: UserRole[];
    defaultBranchId?: string | null;
    authorizedBranchIds: string[];
    isActive: boolean;
    authMode: 'invite' | 'password';
    password?: string;
    professionalId?: string | null;
    menuPermissions: UserMenuPermissionRecord[];
  }): Promise<{ success: boolean; error?: string; authMode?: string; reusedExistingAuth?: boolean }> {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o servidor indisponível neste ambiente.' };
    }

    const { orgId, error: orgErr } = await resolveOrganizationUuid(supabase, payload.organizationId);
    if (!orgId) {
      return { success: false, error: orgErr || 'Organização não localizada.' };
    }

    const cleanAdditionalRoles = normalizeAdditionalRoles(payload.role, payload.additionalRoles);

    const res = await invokeAdminEdgeFunction<{
      success?: boolean;
      authMode?: string;
      reusedExistingAuth?: boolean;
    }>(supabase, {
      action: 'create_user',
      organizationId: orgId,
      fullName: payload.fullName.trim(),
      email: payload.email.trim().toLowerCase(),
      phone: payload.phone.trim(),
      role: payload.role,
      additionalRoles: cleanAdditionalRoles,
      defaultBranchId: isUuid(payload.defaultBranchId) ? payload.defaultBranchId : null,
      authorizedBranchIds: payload.authorizedBranchIds.filter(isUuid),
      isActive: payload.isActive,
      authMode: payload.authMode,
      password: payload.password || '',
      professionalId: isUuid(payload.professionalId) ? payload.professionalId : null,
      menuPermissions: payload.menuPermissions,
      redirectTo: getEmailConfirmRedirectUrl(),
    });

    if (res.error) {
      return { success: false, error: res.error };
    }
    return {
      success: true,
      authMode: res.data?.authMode || payload.authMode,
      reusedExistingAuth: Boolean(res.data?.reusedExistingAuth),
    };
  },

  async saveUserAndPermissionsToCloud(payload: {
    targetProfileId: string;
    fullName: string;
    phone: string;
    role: UserRole;
    additionalRoles?: UserRole[];
    defaultBranchId?: string | null;
    authorizedBranchIds: string[];
    isActive: boolean;
    previousIsActive: boolean;
    menuPermissions: UserMenuPermissionRecord[];
  }): Promise<{ success: boolean; error?: string; warning?: string }> {
    const supabase = getSupabase();
    if (!supabase || !isUuid(payload.targetProfileId)) {
      return { success: false, error: 'Usuário inválido ou conexão com o servidor indisponível.' };
    }

    const rpcParams: Record<string, unknown> = {
      p_target_profile_id: payload.targetProfileId,
      p_full_name: payload.fullName.trim(),
      p_phone: payload.phone.trim(),
      p_role_code: payload.role,
      p_default_branch_id: isUuid(payload.defaultBranchId) ? payload.defaultBranchId : null,
      p_is_active: payload.isActive,
      p_authorized_branch_ids: payload.authorizedBranchIds.filter(isUuid),
      p_menu_permissions: payload.menuPermissions,
    };

    if (payload.additionalRoles !== undefined) {
      rpcParams.p_additional_roles = normalizeAdditionalRoles(
        payload.role,
        payload.additionalRoles
      );
    }

    const { error } = await supabase.rpc('medsync_save_user_rbac', rpcParams);

    if (error) {
      return {
        success: false,
        error: formatPgError(error, 'Falha ao salvar alterações do usuário e permissões.'),
      };
    }

    let warning: string | undefined;
    if (payload.isActive !== payload.previousIsActive) {
      const currentOrgId = StorageService.getOrganization().id;
      const authRes = await invokeAdminEdgeFunction(supabase, {
        action: 'sync_auth_user_status',
        organizationId: isUuid(currentOrgId) ? currentOrgId : undefined,
        targetProfileId: payload.targetProfileId,
        isActive: payload.isActive,
      });
      if (authRes.error) {
        warning = `Perfil atualizado, mas a sincronização de bloqueio retornou aviso: ${authRes.error}`;
      }
    }

    return { success: true, warning };
  },

  async saveRolePermissionsToCloud(
    organizationId: string,
    roleCode: UserRole,
    permissions: RolePermissionTemplate
  ): Promise<{ success: boolean; error?: string }> {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o servidor indisponível neste ambiente.' };
    }

    const { orgId, error: orgErr } = await resolveOrganizationUuid(supabase, organizationId);
    if (!orgId) {
      return { success: false, error: orgErr || 'Organização não localizada.' };
    }

    const permArray = MENU_DEFINITIONS.map((def) => {
      const set: MenuPermissionSet = permissions[def.key] || DEFAULT_ROLE_PERMISSIONS[roleCode][def.key];
      return {
        menuKey: def.key,
        canView: Boolean(set.canView),
        canConsult: Boolean(set.canConsult),
        canCreate: Boolean(set.canCreate),
        canEdit: Boolean(set.canEdit),
        canDelete: Boolean(def.supportsDelete && set.canDelete),
        canAdmin: Boolean(def.supportsAdmin && set.canAdmin),
      };
    });

    const { error } = await supabase.rpc('medsync_save_role_permissions', {
      p_organization_id: orgId,
      p_role_code: roleCode,
      p_permissions: permArray,
    });

    if (error) {
      return {
        success: false,
        error: formatPgError(error, 'Não foi possível salvar o modelo de permissões do papel.'),
      };
    }

    return { success: true };
  },

  async resendUserAccessLink(
    targetProfileId: string,
    email: string,
    mode: 'invite' | 'recovery'
  ): Promise<{ success: boolean; deliveredMode?: string; error?: string }> {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o servidor indisponível neste ambiente.' };
    }

    if (isUuid(targetProfileId)) {
      const currentOrgId = StorageService.getOrganization().id;
      const redirectTo =
        mode === 'invite' ? getEmailConfirmRedirectUrl() : getPasswordResetRedirectUrl();
      const fnRes = await invokeAdminEdgeFunction<{ deliveredMode?: string }>(supabase, {
        action: 'resend_invite_or_recovery',
        organizationId: isUuid(currentOrgId) ? currentOrgId : undefined,
        targetProfileId,
        mode,
        redirectTo,
      });
      if (!fnRes.error) {
        return { success: true, deliveredMode: fnRes.data?.deliveredMode || mode };
      }
      if (mode === 'invite') {
        return { success: false, error: fnRes.error };
      }
    }

    if (mode === 'recovery') {
      const redirectTo = getPasswordResetRedirectUrl();
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo,
      });
      if (error) {
        return { success: false, error: error.message };
      }
      return { success: true, deliveredMode: 'recovery' };
    }

    return {
      success: false,
      error: 'Não foi possível reenviar o convite no momento. Tente novamente em instantes.',
    };
  },

  async auditSuperAdminAccount(): Promise<{
    success: boolean;
    candidateCount?: number;
    candidates?: SuperAdminCandidateInfo[];
    error?: string;
  }> {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o servidor indisponível neste ambiente.' };
    }

    const res = await invokeAdminEdgeFunction<{
      success: boolean;
      candidateCount: number;
      candidates: SuperAdminCandidateInfo[];
    }>(supabase, { action: 'audit_super_admin_email' });

    if (res.error) {
      return { success: false, error: res.error };
    }
    return {
      success: true,
      candidateCount: res.data?.candidateCount ?? 0,
      candidates: res.data?.candidates ?? [],
    };
  },
};
