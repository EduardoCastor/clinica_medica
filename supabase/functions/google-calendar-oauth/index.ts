// Supabase Edge Function: google-calendar-oauth
// Gerencia o fluxo OAuth 2.0 multi-tenant do Google Agenda por organização/clínica.
// Autocontida para deploy via CLI/Dashboard sem dependências relativas externas.
// IMPORTANTE: O callback GET do Google OAuth NÃO envia header Authorization; portanto,
// esta função DEVE operar com verify_jwt = false no gateway do Supabase, realizando
// validação manual rigorosa de JWT + RBAC nas rotas POST autenticadas e validação
// independente (HMAC + expiração + consumo atômico de uso único) no callback GET.
//
// Segredos obrigatórios no Supabase Edge Function Secrets:
// - SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// - GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET
// - GOOGLE_TOKENS_ENCRYPTION_KEY (>= 16 chars, AES-256-GCM)
// Opcionais:
// - GOOGLE_OAUTH_REDIRECT_URI (padrão: ${SUPABASE_URL}/functions/v1/google-calendar-oauth)
// - GOOGLE_OAUTH_STATE_SECRET (fallback para GOOGLE_TOKENS_ENCRYPTION_KEY)
// - APP_URL (padrão: https://app.nexclin.com.br)
// - ALLOWED_APP_ORIGINS (lista separada por vírgulas)

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

const NEWTON_MUREB_ADMIN_EMAIL = 'admin@drnewtonmureb.com.br';
const PROTECTED_AGENDA_CLINICA_NAME = 'AGENDA CLÍNICA';
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';
const FALLBACK_APP_URL = 'https://app.nexclin.com.br';

const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
  'openid',
];

const ALLOWED_RETURN_HOSTS = new Set([
  'nexclin.com.br',
  'www.nexclin.com.br',
  'app.nexclin.com.br',
  'admin.nexclin.com.br',
  'app.drnewtonmureb.com.br',
  'localhost',
  '127.0.0.1',
]);

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export interface GoogleOAuthHandlerDeps {
  getEnv?: (key: string) => string | undefined;
  createAdminClient?: (url: string, serviceRoleKey: string) => SupabaseClient;
  createAuthClient?: (url: string, anonKey: string, authHeader: string) => SupabaseClient;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function readRuntimeEnv(key: string, customGetEnv?: (k: string) => string | undefined): string {
  if (customGetEnv) {
    return (customGetEnv(key) || '').trim();
  }
  const denoObj = (globalThis as unknown as {
    Deno?: { env?: { get?: (k: string) => string | undefined } };
  }).Deno;
  if (denoObj?.env?.get) {
    return (denoObj.env.get(key) || '').trim();
  }
  const procObj = (globalThis as unknown as {
    process?: { env?: Record<string, string | undefined> };
  }).process;
  if (procObj?.env) {
    return (procObj.env[key] || '').trim();
  }
  return '';
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isUuid(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())
  );
}

function parseAllowedHostsFromEnv(rawAllowedOrigins: string): Set<string> {
  const hosts = new Set<string>();
  for (const item of rawAllowedOrigins.split(',')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      hosts.add(parsed.hostname.toLowerCase());
    } catch {
      hosts.add(trimmed.toLowerCase().replace(/:\d+$/, ''));
    }
  }
  return hosts;
}

function resolveSafeReturnOrigin(
  raw: unknown,
  defaultAppUrl: string,
  extraAllowedHosts?: Set<string>
): string {
  const safeFallback = (() => {
    try {
      return new URL(defaultAppUrl || FALLBACK_APP_URL).origin;
    } catch {
      return FALLBACK_APP_URL;
    }
  })();

  if (typeof raw !== 'string' || !raw.trim()) return safeFallback;
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    const isLocal = parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
    const isAllowedHttps =
      parsed.protocol === 'https:' &&
      (ALLOWED_RETURN_HOSTS.has(host) ||
        host.endsWith('.nexclin.com.br') ||
        Boolean(extraAllowedHosts?.has(host)));
    if (!isLocal && !isAllowedHttps) return safeFallback;
    return parsed.origin;
  } catch {
    return safeFallback;
  }
}

function normalizeText(value: string | null | undefined): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function isProtectedAgendaClinicaName(summary: string | null | undefined): boolean {
  return normalizeText(summary) === 'AGENDA CLINICA';
}

function sanitizeLogErrorMessage(raw: unknown, fallback = 'Falha operacional na integração Google OAuth.'): string {
  const msg = String(raw || '').trim();
  if (!msg) return fallback;
  return msg
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_TOKEN]')
    .replace(/1\/\/[A-Za-z0-9\-_]+/g, '[REDACTED_REFRESH_TOKEN]')
    .replace(/GOCSPX-[A-Za-z0-9\-_]+/g, '[REDACTED_SECRET]')
    .replace(/4\/[A-Za-z0-9\-_]+/g, '[REDACTED_CODE]')
    .slice(0, 400);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return base64ToBytes(`${normalized}${pad}`);
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

async function deriveAesKey(masterSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(masterSecret.trim())
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptAesGcm(
  plaintext: string,
  masterSecret: string
): Promise<{ ciphertext: string; iv: string }> {
  const key = await deriveAesKey(masterSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
    iv: bytesToBase64(iv),
  };
}

async function decryptAesGcm(
  ciphertext: string,
  iv: string,
  masterSecret: string
): Promise<string> {
  const key = await deriveAesKey(masterSecret);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(base64ToBytes(iv)) },
    key,
    new Uint8Array(base64ToBytes(ciphertext))
  );
  return new TextDecoder().decode(plain);
}

interface OAuthStatePayload {
  organizationId: string;
  userId: string;
  profileId?: string;
  actorEmail?: string;
  expectedEmail?: string;
  returnOrigin: string;
  nonce: string;
  iat: number;
  exp: number;
}

async function signState(payload: OAuthStatePayload, secret: string): Promise<string> {
  const body = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return `${body}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

async function verifyState(
  token: string,
  secret: string,
  nowMs: number
): Promise<{ valid: boolean; payload?: OAuthStatePayload; error?: string }> {
  try {
    if (!token || !token.includes('.')) {
      return { valid: false, error: 'Parâmetro state inválido.' };
    }
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { valid: false, error: 'Formato do parâmetro state OAuth inválido.' };
    }
    const [body, sig] = parts;
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const expectedSig = bytesToBase64Url(
      new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
    );
    if (!timingSafeEqualStrings(sig, expectedSig)) {
      return { valid: false, error: 'Assinatura do state OAuth inválida.' };
    }
    const parsed = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(body))
    ) as OAuthStatePayload;
    if (!isUuid(parsed.organizationId) || !isUuid(parsed.userId)) {
      return { valid: false, error: 'Contexto organizacional do OAuth inválido.' };
    }
    if (typeof parsed.nonce !== 'string' || parsed.nonce.trim().length < 8) {
      return { valid: false, error: 'Identificador único (nonce) do state OAuth ausente.' };
    }
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || nowMs > parsed.exp) {
      return { valid: false, error: 'Sessão de autorização expirada. Tente conectar novamente.' };
    }
    return { valid: true, payload: parsed };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'State inválido.' };
  }
}

async function authorizeCallerForOrg(
  adminClient: SupabaseClient,
  authClient: SupabaseClient,
  accessToken: string,
  organizationId: string
): Promise<{
  authorized: boolean;
  userId?: string;
  profileId?: string;
  userEmail?: string;
  error?: string;
  status?: number;
}> {
  const { data: userRes, error: userErr } = await authClient.auth.getUser(accessToken);
  const user = userRes?.user;
  if (userErr || !user || !user.id) {
    return { authorized: false, error: 'Sessão inválida ou expirada.', status: 401 };
  }

  const [{ data: orgRow }, { data: profileRows, error: profileErr }] = await Promise.all([
    adminClient
      .from('organizations')
      .select('id, status')
      .eq('id', organizationId)
      .maybeSingle(),
    adminClient
      .from('user_profiles')
      .select('id, organization_id, role_code, is_active, email')
      .eq('user_id', user.id)
      .eq('is_active', true),
  ]);

  if (!orgRow) {
    return {
      authorized: false,
      error: 'Clínica não encontrada ou indisponível para integração.',
      status: 404,
    };
  }

  if (profileErr) {
    return {
      authorized: false,
      error: 'Não foi possível validar o perfil e as permissões do usuário.',
      status: 500,
    };
  }

  const profiles = (profileRows || []) as Array<Record<string, unknown>>;
  const orgProfile = profiles.find((p) => String(p.organization_id || '') === organizationId);
  const superAdminProfile = profiles.find((p) => String(p.role_code || '') === 'super_admin');

  if (!orgProfile && !superAdminProfile) {
    return {
      authorized: false,
      error: 'Seu usuário não possui permissão para gerenciar integrações desta clínica.',
      status: 403,
    };
  }

  if (!superAdminProfile && String(orgRow.status || '') === 'suspended') {
    return {
      authorized: false,
      error: 'Esta organização está suspensa e não pode alterar integrações.',
      status: 403,
    };
  }

  const activeProfile = orgProfile || superAdminProfile;
  const roleCode = String(activeProfile?.role_code || '').trim();
  if (!roleCode || roleCode === 'patient') {
    return {
      authorized: false,
      error: 'Operação não permitida para este perfil de acesso.',
      status: 403,
    };
  }

  if (roleCode === 'super_admin' || roleCode === 'clinic_admin') {
    return {
      authorized: true,
      userId: user.id,
      profileId: activeProfile?.id ? String(activeProfile.id) : undefined,
      userEmail: user.email || (activeProfile?.email ? String(activeProfile.email) : undefined),
    };
  }

  // Verificar permissão granular de settings (edit/admin)
  if (orgProfile?.id) {
    const { data: userPerm } = await adminClient
      .from('user_menu_permissions')
      .select('can_edit, can_admin, is_custom_override')
      .eq('user_profile_id', orgProfile.id)
      .eq('menu_key', 'settings')
      .maybeSingle();

    if (userPerm?.is_custom_override) {
      if (userPerm.can_edit || userPerm.can_admin) {
        return {
          authorized: true,
          userId: user.id,
          profileId: String(orgProfile.id),
          userEmail: user.email || String(orgProfile.email || ''),
        };
      }
      return {
        authorized: false,
        error: 'Permissão de edição em Configurações necessária para gerenciar Google Agenda.',
        status: 403,
      };
    }

    const { data: rolePerm } = await adminClient
      .from('role_permissions')
      .select('can_edit, can_admin, organization_id')
      .eq('role_code', roleCode)
      .eq('menu_key', 'settings')
      .or(`organization_id.is.null,organization_id.eq.${organizationId}`)
      .order('organization_id', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (rolePerm && (rolePerm.can_edit || rolePerm.can_admin)) {
      return {
        authorized: true,
        userId: user.id,
        profileId: String(orgProfile.id),
        userEmail: user.email || String(orgProfile.email || ''),
      };
    }
  }

  return {
    authorized: false,
    error: 'Apenas administradores da clínica ou usuários autorizados em Configurações podem alterar esta integração.',
    status: 403,
  };
}

async function refreshGoogleAccessToken(
  params: {
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  },
  fetchImpl: typeof fetch
): Promise<{ accessToken: string; expiresIn: number; scope?: string }> {
  const form = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    refresh_token: params.refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || !data.access_token) {
    const errCode = String(data.error || 'token_refresh_failed');
    const errDesc = String(data.error_description || 'Falha ao renovar token OAuth do Google.');
    throw new Error(`${errCode}: ${errDesc}`);
  }
  return {
    accessToken: String(data.access_token),
    expiresIn: Number(data.expires_in || 3500),
    scope: data.scope ? String(data.scope) : undefined,
  };
}

async function fetchGoogleCalendarList(
  accessToken: string,
  fetchImpl: typeof fetch
): Promise<
  Array<{
    id: string;
    summary: string;
    timeZone?: string;
    primary?: boolean;
    accessRole?: string;
  }>
> {
  const calendars: Array<{
    id: string;
    summary: string;
    timeZone?: string;
    primary?: boolean;
    accessRole?: string;
  }> = [];
  let pageToken = '';
  for (let i = 0; i < 10; i += 1) {
    const url = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList');
    url.searchParams.set('minAccessRole', 'writer');
    url.searchParams.set('maxResults', '250');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetchImpl(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(
        String((data.error as Record<string, unknown>)?.message || 'Falha ao listar agendas no Google Calendar.')
      );
    }
    const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    for (const item of items) {
      if (item.id && item.summary) {
        calendars.push({
          id: String(item.id),
          summary: String(item.summary),
          timeZone: item.timeZone ? String(item.timeZone) : undefined,
          primary: Boolean(item.primary),
          accessRole: item.accessRole ? String(item.accessRole) : undefined,
        });
      }
    }
    pageToken = data.nextPageToken ? String(data.nextPageToken) : '';
    if (!pageToken) break;
  }
  return calendars;
}

async function reconcileCalendarsOnConnect(
  adminClient: SupabaseClient,
  params: {
    organizationId: string;
    googleAccountEmail: string;
    accessToken: string;
    actorUserId: string;
    actorEmail?: string;
  },
  fetchImpl: typeof fetch
) {
  try {
    const { data: orgRow } = await adminClient
      .from('organizations')
      .select('timezone')
      .eq('id', params.organizationId)
      .maybeSingle();
    const timezone = String(orgRow?.timezone || DEFAULT_TIMEZONE);

    const [{ data: profRows }, { data: existingLinks }, googleCalendars] = await Promise.all([
      adminClient
        .from('professionals')
        .select('id, full_name, is_active')
        .eq('organization_id', params.organizationId)
        .eq('is_active', true),
      adminClient
        .from('professional_google_calendars')
        .select('*')
        .eq('organization_id', params.organizationId),
      fetchGoogleCalendarList(params.accessToken, fetchImpl),
    ]);

    const existingMap = new Map<string, Record<string, unknown>>();
    for (const row of (existingLinks || []) as Array<Record<string, unknown>>) {
      existingMap.set(String(row.professional_id), row);
    }

    const isNewtonMurebClinic =
      params.googleAccountEmail.trim().toLowerCase() === NEWTON_MUREB_ADMIN_EMAIL;
    const agendaClinica = googleCalendars.find((c) => isProtectedAgendaClinicaName(c.summary));

    let linkedCount = 0;
    let createdCount = 0;

    for (const prof of (profRows || []) as Array<Record<string, unknown>>) {
      const profId = String(prof.id);
      const profName = String(prof.full_name || 'Profissional');
      const existing = existingMap.get(profId);

      // Proteção absoluta da agenda existente da Clínica Dr. Newton Mureb ("AGENDA CLÍNICA")
      const isNewtonProf =
        (isNewtonMurebClinic && normalizeText(profName).includes('NEWTON MUREB')) ||
        Boolean(existing?.is_protected_mapping) ||
        isProtectedAgendaClinicaName(existing?.calendar_name ? String(existing.calendar_name) : '');

      if (isNewtonProf && (agendaClinica || existing?.calendar_id)) {
        const targetCalId = agendaClinica?.id || String(existing?.calendar_id);
        const targetCalName = agendaClinica?.summary || String(existing?.calendar_name || PROTECTED_AGENDA_CLINICA_NAME);
        await adminClient.rpc('medsync_link_protected_newton_mureb_calendar', {
          p_organization_id: params.organizationId,
          p_professional_id: profId,
          p_calendar_id: targetCalId,
          p_calendar_name: targetCalName,
          p_google_account_email: params.googleAccountEmail,
          p_branch_id: existing?.branch_id ? String(existing.branch_id) : null,
        });
        linkedCount += 1;
        continue;
      }

      if (existing?.calendar_id) {
        const matchedExisting = googleCalendars.find((c) => c.id === String(existing.calendar_id));
        if (matchedExisting) {
          await adminClient
            .from('professional_google_calendars')
            .update({
              google_account_email: params.googleAccountEmail,
              calendar_name: matchedExisting.summary,
              calendar_timezone: matchedExisting.timeZone || timezone,
              sync_status: 'synced',
              last_sync_at: new Date().toISOString(),
              last_error: null,
            })
            .eq('id', existing.id);
          linkedCount += 1;
          continue;
        }
      }

      const expectedName = `AGENDA - ${profName.replace(/\s+/g, ' ').trim().toUpperCase()}`;
      let targetCalendar = googleCalendars.find(
        (c) => normalizeText(c.summary) === normalizeText(expectedName)
      );

      if (!targetCalendar) {
        const createRes = await fetchImpl('https://www.googleapis.com/calendar/v3/calendars', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            summary: expectedName,
            timeZone: timezone,
            description: `Agenda individual do profissional ${profName} gerenciada pelo NexClin`,
          }),
        });
        const createdData = (await createRes.json()) as Record<string, unknown>;
        if (createRes.ok && createdData.id) {
          targetCalendar = {
            id: String(createdData.id),
            summary: String(createdData.summary || expectedName),
            timeZone: String(createdData.timeZone || timezone),
            primary: false,
          };
          googleCalendars.push(targetCalendar);
          createdCount += 1;
        }
      }

      if (targetCalendar) {
        await adminClient.from('professional_google_calendars').upsert(
          {
            organization_id: params.organizationId,
            professional_id: profId,
            google_account_email: params.googleAccountEmail,
            calendar_id: targetCalendar.id,
            calendar_name: targetCalendar.summary,
            calendar_timezone: targetCalendar.timeZone || timezone,
            is_primary_calendar: Boolean(targetCalendar.primary),
            is_protected_mapping: false,
            sync_status: 'synced',
            last_sync_at: new Date().toISOString(),
            last_error: null,
          },
          { onConflict: 'organization_id,professional_id' }
        );
        linkedCount += 1;
      }
    }

    await adminClient
      .from('google_calendar_integrations')
      .update({ last_sync_at: new Date().toISOString(), last_error: null })
      .eq('organization_id', params.organizationId);

    await adminClient.from('google_calendar_sync_logs').insert({
      organization_id: params.organizationId,
      action: 'oauth_connected_initial_sync',
      status: 'success',
      details: {
        google_account_email: params.googleAccountEmail,
        linked_count: linkedCount,
        created_count: createdCount,
      },
      actor_user_id: params.actorUserId,
      actor_email: params.actorEmail || null,
    });
  } catch (err) {
    await adminClient.from('google_calendar_sync_logs').insert({
      organization_id: params.organizationId,
      action: 'oauth_connected_initial_sync',
      status: 'warning',
      error_message: sanitizeLogErrorMessage(err),
      actor_user_id: params.actorUserId,
      actor_email: params.actorEmail || null,
    });
  }
}

function buildOAuthCallbackHtml(params: {
  success: boolean;
  message: string;
  organizationId?: string;
  googleAccountEmail?: string;
  returnOrigin: string;
  extraAllowedHosts?: Set<string>;
  statusCode?: number;
}): Response {
  const safeOrigin = resolveSafeReturnOrigin(
    params.returnOrigin,
    FALLBACK_APP_URL,
    params.extraAllowedHosts
  );
  const returnUrlObj = new URL(safeOrigin);
  returnUrlObj.searchParams.set('gcal_tab', 'settings');
  returnUrlObj.searchParams.set('gcal_oauth', params.success ? 'success' : 'error');
  if (params.organizationId && isUuid(params.organizationId)) {
    returnUrlObj.searchParams.set('gcal_org', params.organizationId);
  }
  const safeReturnUrl = returnUrlObj.toString();

  const payloadJson = JSON.stringify({
    type: 'nexclin:google-oauth-result',
    success: params.success,
    message: params.message,
    organizationId: params.organizationId || null,
    googleAccountEmail: params.googleAccountEmail || null,
  });
  const safeTargetOriginJson = JSON.stringify(safeOrigin);
  const safeReturnUrlJson = JSON.stringify(safeReturnUrl);

  const titleText = params.success
    ? 'Google Agenda conectado com sucesso'
    : 'Falha ao conectar Google Agenda';
  const badgeClass = params.success
    ? 'background:#dcfce7;color:#166534;border:1px solid #86efac;'
    : 'background:#ffe4e6;color:#9f1239;border:1px solid #fda4af;';

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(titleText)} — NexClin</title>
</head>
<body style="font-family:Inter,system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;">
  <div style="max-width:460px;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 12px 32px rgba(15,23,42,0.08);text-align:center;">
    <div style="display:inline-block;padding:6px 12px;border-radius:8px;font-size:12px;font-weight:700;${badgeClass}">
      ${escapeHtml(titleText)}
    </div>
    <h1 style="font-size:18px;margin:16px 0 8px;">${escapeHtml(params.googleAccountEmail || 'Integração Google Agenda')}</h1>
    <p style="font-size:13px;color:#475569;line-height:1.5;margin:0 0 20px;">${escapeHtml(params.message)}</p>
    <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
      <a href="${escapeHtml(safeReturnUrl)}" style="background:#0284c7;color:#fff;text-decoration:none;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:600;display:inline-block;">
        Voltar ao NexClin
      </a>
      <button type="button" onclick="window.close()" style="background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer;">
        Fechar aba
      </button>
    </div>
  </div>
  <script>
    (function () {
      var data = ${payloadJson};
      var targetOrigin = ${safeTargetOriginJson};
      var returnUrl = ${safeReturnUrlJson};
      var notifiedOpener = false;
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, targetOrigin);
          notifiedOpener = true;
          setTimeout(function () { window.close(); }, 900);
        }
      } catch (e) {
        notifiedOpener = false;
      }
      if (!notifiedOpener) {
        setTimeout(function () {
          window.location.replace(returnUrl);
        }, 1200);
      }
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: params.statusCode ?? (params.success ? 200 : 400),
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function createGoogleOAuthHandler(deps: GoogleOAuthHandlerDeps = {}) {
  const getEnv = (key: string) => readRuntimeEnv(key, deps.getEnv);
  const fetchImpl = deps.fetchImpl || fetch;
  const nowFn = deps.now || (() => Date.now());

  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
    }

    const supabaseUrl = getEnv('SUPABASE_URL');
    const anonKey = getEnv('SUPABASE_ANON_KEY');
    const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
    const googleClientId = getEnv('GOOGLE_OAUTH_CLIENT_ID');
    const googleClientSecret = getEnv('GOOGLE_OAUTH_CLIENT_SECRET');
    const encryptionKey = getEnv('GOOGLE_TOKENS_ENCRYPTION_KEY');
    const stateSecret = getEnv('GOOGLE_OAUTH_STATE_SECRET') || encryptionKey;
    const defaultAppUrl = (getEnv('APP_URL') || FALLBACK_APP_URL).replace(/\/+$/, '');
    const extraAllowedHosts = parseAllowedHostsFromEnv(getEnv('ALLOWED_APP_ORIGINS'));
    const redirectUri =
      getEnv('GOOGLE_OAUTH_REDIRECT_URI') || `${supabaseUrl}/functions/v1/google-calendar-oauth`;

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: 'Variáveis base do Supabase não configuradas.' }, 500);
    }

    const adminClient = deps.createAdminClient
      ? deps.createAdminClient(supabaseUrl, serviceRoleKey)
      : createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });

    // 1. GET Callback direto do Google OAuth 2.0 (não exige Authorization header do browser)
    if (req.method === 'GET') {
      const reqUrl = new URL(req.url);
      const code = (reqUrl.searchParams.get('code') || '').trim();
      const stateToken = (reqUrl.searchParams.get('state') || '').trim();
      const oauthError = (reqUrl.searchParams.get('error') || '').trim();

      if (!stateSecret || stateSecret.length < 16) {
        return buildOAuthCallbackHtml({
          success: false,
          message: 'Segredo de criptografia OAuth não configurado no servidor Supabase.',
          returnOrigin: defaultAppUrl,
          statusCode: 500,
        });
      }

      if (!stateToken) {
        return buildOAuthCallbackHtml({
          success: false,
          message: 'Parâmetro de segurança state OAuth ausente no retorno do Google.',
          returnOrigin: defaultAppUrl,
          statusCode: 400,
        });
      }

      // Validação independente 1: assinatura HMAC-SHA256 + estrutura + TTL
      const verifiedState = await verifyState(stateToken, stateSecret, nowFn());
      if (!verifiedState.valid || !verifiedState.payload) {
        return buildOAuthCallbackHtml({
          success: false,
          message: verifiedState.error || 'Parâmetro de segurança OAuth inválido ou expirado.',
          returnOrigin: defaultAppUrl,
          statusCode: 400,
        });
      }

      const state = verifiedState.payload;

      // Validação independente 2: consumo atômico de uso único no banco (anti-replay / anti-tampering)
      const { data: consumeResult, error: consumeErr } = await adminClient.rpc(
        'medsync_consume_google_oauth_state',
        {
          p_state_nonce: state.nonce,
          p_organization_id: state.organizationId,
          p_user_id: state.userId,
        }
      );

      const consumeData = (consumeResult || {}) as Record<string, unknown>;
      if (
        consumeErr ||
        consumeData.valid !== true ||
        String(consumeData.organization_id || '') !== state.organizationId ||
        String(consumeData.user_id || '') !== state.userId
      ) {
        const errMessage =
          typeof consumeData.message === 'string' && consumeData.message
            ? consumeData.message
            : 'Sessão de autorização OAuth inválida, expirada ou já utilizada.';
        const fallbackOrigin = resolveSafeReturnOrigin(
          state.returnOrigin,
          defaultAppUrl,
          extraAllowedHosts
        );
        return buildOAuthCallbackHtml({
          success: false,
          message: errMessage,
          organizationId: state.organizationId,
          returnOrigin: fallbackOrigin,
          extraAllowedHosts,
          statusCode: 400,
        });
      }

      const persistedReturnOrigin =
        typeof consumeData.return_origin === 'string' && consumeData.return_origin.trim()
          ? consumeData.return_origin.trim()
          : state.returnOrigin;

      const callbackExtraHosts = new Set([
        ...extraAllowedHosts,
        ...(() => {
          try {
            const parsed = new URL(persistedReturnOrigin);
            return parsed.protocol === 'https:' ? [parsed.hostname.toLowerCase()] : [];
          } catch {
            return [];
          }
        })(),
      ]);

      const safeReturnOrigin = resolveSafeReturnOrigin(
        persistedReturnOrigin,
        defaultAppUrl,
        callbackExtraHosts
      );

      // Verifica se a organização já possui uma conexão ativa antes de registrar falhas de reautorização
      const { data: existingIntegration } = await adminClient
        .from('google_calendar_integrations')
        .select('id, connection_status, oauth_status, google_account_email')
        .eq('organization_id', state.organizationId)
        .maybeSingle();

      const hasActiveConnection = existingIntegration?.connection_status === 'connected';
      const activeAccountEmail = existingIntegration?.google_account_email
        ? String(existingIntegration.google_account_email)
        : undefined;

      if (oauthError) {
        const sanitizedOAuthErr = oauthError.replace(/[^a-zA-Z0-9_\-.]/g, '').slice(0, 64) || 'oauth_error';
        const isConsentCancelled = oauthError === 'access_denied';

        await adminClient
          .from('google_calendar_oauth_states')
          .update({ status: 'failed', error_code: sanitizedOAuthErr })
          .eq('state_nonce', state.nonce);

        if (hasActiveConnection) {
          await adminClient.from('google_calendar_sync_logs').insert({
            organization_id: state.organizationId,
            action: isConsentCancelled ? 'oauth_reconnect_cancelled' : 'oauth_reconnect_error',
            status: isConsentCancelled ? 'warning' : 'error',
            error_message: isConsentCancelled
              ? 'Reautorização Google cancelada pelo usuário (access_denied). Conexão ativa preservada.'
              : `Falha na reautorização Google (${sanitizedOAuthErr}). Conexão ativa preservada.`,
            actor_user_id: state.userId,
            actor_email: state.actorEmail || null,
          });

          return buildOAuthCallbackHtml({
            success: false,
            message: isConsentCancelled
              ? 'Autorização cancelada no Google (access_denied). A conexão ativa existente da clínica foi preservada.'
              : `Não foi possível concluir a reautorização no Google (${sanitizedOAuthErr}). A conexão ativa existente da clínica foi preservada.`,
            organizationId: state.organizationId,
            googleAccountEmail: activeAccountEmail,
            returnOrigin: safeReturnOrigin,
            extraAllowedHosts: callbackExtraHosts,
            statusCode: 400,
          });
        }

        await adminClient.from('google_calendar_integrations').upsert(
          {
            organization_id: state.organizationId,
            connection_status: isConsentCancelled ? 'disconnected' : 'error',
            oauth_status: isConsentCancelled ? 'pending' : 'error',
            last_error: isConsentCancelled
              ? 'Autorização Google cancelada pelo usuário (access_denied).'
              : `Falha técnica na autorização Google (${sanitizedOAuthErr}).`,
          },
          { onConflict: 'organization_id' }
        );

        await adminClient.from('google_calendar_sync_logs').insert({
          organization_id: state.organizationId,
          action: isConsentCancelled ? 'oauth_consent_cancelled' : 'oauth_callback_error',
          status: isConsentCancelled ? 'warning' : 'error',
          error_message: isConsentCancelled
            ? 'Consentimento OAuth cancelado pelo usuário (access_denied).'
            : `Erro no retorno OAuth do Google (${sanitizedOAuthErr}).`,
          actor_user_id: state.userId,
          actor_email: state.actorEmail || null,
        });

        return buildOAuthCallbackHtml({
          success: false,
          message: isConsentCancelled
            ? 'Autorização cancelada no Google pelo usuário (access_denied).'
            : `Autorização recusada ou com erro técnico no Google (${sanitizedOAuthErr}).`,
          organizationId: state.organizationId,
          returnOrigin: safeReturnOrigin,
          extraAllowedHosts: callbackExtraHosts,
          statusCode: 400,
        });
      }

      if (!code) {
        await adminClient
          .from('google_calendar_oauth_states')
          .update({ status: 'failed', error_code: 'missing_code' })
          .eq('state_nonce', state.nonce);

        if (!hasActiveConnection) {
          await adminClient.from('google_calendar_integrations').upsert(
            {
              organization_id: state.organizationId,
              connection_status: 'error',
              oauth_status: 'error',
              last_error: 'Código de autorização OAuth ausente no retorno do Google.',
            },
            { onConflict: 'organization_id' }
          );
        }

        await adminClient.from('google_calendar_sync_logs').insert({
          organization_id: state.organizationId,
          action: hasActiveConnection ? 'oauth_reconnect_error' : 'oauth_callback_error',
          status: 'error',
          error_message: hasActiveConnection
            ? 'Código OAuth ausente no retorno da reautorização. Conexão ativa preservada.'
            : 'Código de autorização OAuth ausente no retorno do Google.',
          actor_user_id: state.userId,
          actor_email: state.actorEmail || null,
        });

        return buildOAuthCallbackHtml({
          success: false,
          message: hasActiveConnection
            ? 'Código de autorização do Google não informado. A conexão ativa existente da clínica foi preservada.'
            : 'Código de autorização do Google não informado no retorno.',
          organizationId: state.organizationId,
          googleAccountEmail: activeAccountEmail,
          returnOrigin: safeReturnOrigin,
          extraAllowedHosts: callbackExtraHosts,
          statusCode: 400,
        });
      }

      if (!googleClientId || !googleClientSecret || !encryptionKey || encryptionKey.length < 16) {
        return buildOAuthCallbackHtml({
          success: false,
          message: 'Credenciais OAuth do Google ou chave de criptografia ausentes no servidor.',
          organizationId: state.organizationId,
          googleAccountEmail: activeAccountEmail,
          returnOrigin: safeReturnOrigin,
          extraAllowedHosts: callbackExtraHosts,
          statusCode: 500,
        });
      }

      try {
        const tokenForm = new URLSearchParams({
          code,
          client_id: googleClientId,
          client_secret: googleClientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        });

        const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenForm.toString(),
        });
        const tokenData = (await tokenRes.json()) as Record<string, unknown>;

        if (!tokenRes.ok || !tokenData.access_token) {
          const errMsg = sanitizeLogErrorMessage(
            tokenData.error_description || tokenData.error,
            'Falha na troca do código OAuth junto ao Google.'
          );
          await adminClient
            .from('google_calendar_oauth_states')
            .update({ status: 'failed', error_code: String(tokenData.error || 'token_exchange_failed').slice(0, 80) })
            .eq('state_nonce', state.nonce);

          if (!hasActiveConnection) {
            await adminClient.from('google_calendar_integrations').upsert(
              {
                organization_id: state.organizationId,
                connection_status: 'error',
                oauth_status: 'error',
                last_error: errMsg,
              },
              { onConflict: 'organization_id' }
            );
          }

          await adminClient.from('google_calendar_sync_logs').insert({
            organization_id: state.organizationId,
            action: 'oauth_token_exchange',
            status: 'error',
            error_message: hasActiveConnection
              ? `${errMsg} (Conexão ativa anterior preservada.)`
              : errMsg,
            actor_user_id: state.userId,
            actor_email: state.actorEmail || null,
          });

          return buildOAuthCallbackHtml({
            success: false,
            message: hasActiveConnection
              ? `${errMsg} A conexão ativa existente da clínica foi preservada.`
              : errMsg,
            organizationId: state.organizationId,
            googleAccountEmail: activeAccountEmail,
            returnOrigin: safeReturnOrigin,
            extraAllowedHosts: callbackExtraHosts,
            statusCode: 400,
          });
        }

        const accessToken = String(tokenData.access_token);
        const refreshToken = tokenData.refresh_token ? String(tokenData.refresh_token) : '';
        const expiresIn = Number(tokenData.expires_in || 3500);
        const grantedScopes = String(tokenData.scope || GOOGLE_SCOPES.join(' '))
          .split(/\s+/)
          .filter(Boolean);

        // Identificar e-mail real autenticado no Google
        const userInfoRes = await fetchImpl('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const userInfo = (await userInfoRes.json()) as Record<string, unknown>;
        if (!userInfoRes.ok) {
          throw new Error('Falha ao consultar informações da conta Google autorizada.');
        }

        const googleEmail = String(userInfo.email || state.expectedEmail || '').trim().toLowerCase();
        const googleSub = userInfo.id ? String(userInfo.id) : null;

        if (!googleEmail) {
          if (!hasActiveConnection) {
            await adminClient
              .from('google_calendar_integrations')
              .upsert(
                {
                  organization_id: state.organizationId,
                  connection_status: 'error',
                  oauth_status: 'error',
                  last_error: 'Não foi possível identificar o e-mail da conta Google autorizada.',
                },
                { onConflict: 'organization_id' }
              );
          }
          return buildOAuthCallbackHtml({
            success: false,
            message: hasActiveConnection
              ? 'Não foi possível identificar o e-mail da conta Google autorizada. A conexão ativa existente foi preservada.'
              : 'Não foi possível identificar o e-mail da conta Google autorizada.',
            organizationId: state.organizationId,
            googleAccountEmail: activeAccountEmail,
            returnOrigin: safeReturnOrigin,
            extraAllowedHosts: callbackExtraHosts,
            statusCode: 400,
          });
        }

        // Se Google não reemitiu refresh_token, preserva existente somente se for a mesma conta Google
        let refreshTokenToStore = refreshToken;
        if (!refreshTokenToStore) {
          const { data: prevSecret } = await adminClient
            .from('google_calendar_oauth_secrets')
            .select('encrypted_refresh_token, encryption_iv')
            .eq('organization_id', state.organizationId)
            .maybeSingle();

          const prevEmail = String(existingIntegration?.google_account_email || '').trim().toLowerCase();
          const sameGoogleAccount = !prevEmail || prevEmail === googleEmail;
          if (sameGoogleAccount && prevSecret?.encrypted_refresh_token && prevSecret?.encryption_iv) {
            refreshTokenToStore = await decryptAesGcm(
              String(prevSecret.encrypted_refresh_token),
              String(prevSecret.encryption_iv),
              encryptionKey
            );
          }
        }

        if (!refreshTokenToStore) {
          if (!hasActiveConnection) {
            await adminClient.from('google_calendar_integrations').upsert(
              {
                organization_id: state.organizationId,
                google_account_email: googleEmail,
                connection_status: 'error',
                oauth_status: 'error',
                last_error:
                  'O Google não retornou refresh_token offline. Remova o acesso anterior na conta Google e reconecte.',
              },
              { onConflict: 'organization_id' }
            );
          }
          return buildOAuthCallbackHtml({
            success: false,
            message: hasActiveConnection
              ? 'O Google não retornou um refresh_token offline para a nova conta. A conexão ativa anterior foi preservada.'
              : 'O Google não retornou um refresh_token offline. Remova o acesso anterior na sua conta Google e reconecte.',
            organizationId: state.organizationId,
            googleAccountEmail: activeAccountEmail || googleEmail,
            returnOrigin: safeReturnOrigin,
            extraAllowedHosts: callbackExtraHosts,
            statusCode: 400,
          });
        }

        const encryptedRefresh = await encryptAesGcm(refreshTokenToStore, encryptionKey);
        const encryptedAccess = await encryptAesGcm(accessToken, encryptionKey);
        const expiresAtIso = new Date(nowFn() + expiresIn * 1000).toISOString();

        const { error: secretSaveErr } = await adminClient
          .from('google_calendar_oauth_secrets')
          .upsert(
            {
              organization_id: state.organizationId,
              encrypted_refresh_token: encryptedRefresh.ciphertext,
              encryption_iv: encryptedRefresh.iv,
              encryption_key_version: 1,
              encrypted_access_token: encryptedAccess.ciphertext,
              access_token_iv: encryptedAccess.iv,
              token_expires_at: expiresAtIso,
            },
            { onConflict: 'organization_id' }
          );

        if (secretSaveErr) {
          throw new Error('Não foi possível salvar os tokens criptografados da clínica.');
        }

        const { error: integrationSaveErr } = await adminClient
          .from('google_calendar_integrations')
          .upsert(
            {
              organization_id: state.organizationId,
              google_account_email: googleEmail,
              google_subject_id: googleSub,
              connection_status: 'connected',
              oauth_status: 'authorized',
              scopes: grantedScopes,
              connected_at: new Date(nowFn()).toISOString(),
              connected_by_user_id: state.userId,
              connected_by_profile_id: isUuid(state.profileId) ? state.profileId : null,
              connected_by_email: state.actorEmail || null,
              last_error: null,
            },
            { onConflict: 'organization_id' }
          );

        if (integrationSaveErr) {
          throw new Error('Não foi possível atualizar o status da integração Google da clínica.');
        }

        await reconcileCalendarsOnConnect(
          adminClient,
          {
            organizationId: state.organizationId,
            googleAccountEmail: googleEmail,
            accessToken,
            actorUserId: state.userId,
            actorEmail: state.actorEmail,
          },
          fetchImpl
        );

        return buildOAuthCallbackHtml({
          success: true,
          message: 'Conta Google conectada e agendas dos profissionais sincronizadas com segurança.',
          organizationId: state.organizationId,
          googleAccountEmail: googleEmail,
          returnOrigin: safeReturnOrigin,
          extraAllowedHosts: callbackExtraHosts,
          statusCode: 200,
        });
      } catch (err) {
        const msg = sanitizeLogErrorMessage(err, 'Erro interno ao concluir OAuth Google.');
        await adminClient
          .from('google_calendar_oauth_states')
          .update({ status: 'failed', error_code: 'callback_internal_error' })
          .eq('state_nonce', state.nonce);

        if (!hasActiveConnection) {
          await adminClient.from('google_calendar_integrations').upsert(
            {
              organization_id: state.organizationId,
              connection_status: 'error',
              oauth_status: 'error',
              last_error: msg,
            },
            { onConflict: 'organization_id' }
          );
        }

        await adminClient.from('google_calendar_sync_logs').insert({
          organization_id: state.organizationId,
          action: 'oauth_callback_error',
          status: 'error',
          error_message: hasActiveConnection
            ? `${msg} (Conexão ativa anterior preservada.)`
            : msg,
          actor_user_id: state.userId,
          actor_email: state.actorEmail || null,
        });

        return buildOAuthCallbackHtml({
          success: false,
          message: hasActiveConnection
            ? `${msg} A conexão ativa existente da clínica foi preservada.`
            : msg,
          organizationId: state.organizationId,
          googleAccountEmail: activeAccountEmail,
          returnOrigin: safeReturnOrigin,
          extraAllowedHosts: callbackExtraHosts,
          statusCode: 500,
        });
      }
    }

    // 2. Rotas POST autenticadas manualmente via JWT + RBAC
    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Método não permitido.' }, 405);
    }

    const authHeader = (req.headers.get('Authorization') || '').trim();
    if (!authHeader.toLowerCase().startsWith('bearer ')) {
      return jsonResponse({ error: 'Token de autenticação não informado.' }, 401);
    }
    const accessToken = authHeader.slice(7).trim();
    if (!accessToken) {
      return jsonResponse({ error: 'Token de autenticação não informado.' }, 401);
    }

    const authClient = deps.createAuthClient
      ? deps.createAuthClient(supabaseUrl, anonKey, authHeader)
      : createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false },
        });

    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Corpo JSON inválido.' }, 400);
    }

    const action = String(body.action || '').trim();
    const organizationId = String(body.organizationId || '').trim();

    if (!isUuid(organizationId)) {
      return jsonResponse({ error: 'organizationId inválido ou ausente.' }, 400);
    }

    const caller = await authorizeCallerForOrg(
      adminClient,
      authClient,
      accessToken,
      organizationId
    );
    if (!caller.authorized || !caller.userId) {
      return jsonResponse({ error: caller.error || 'Acesso negado.' }, caller.status || 403);
    }

    if (action === 'start_oauth') {
      if (
        !googleClientId ||
        !googleClientSecret ||
        !encryptionKey ||
        encryptionKey.length < 16 ||
        !stateSecret ||
        stateSecret.length < 16
      ) {
        return jsonResponse(
          {
            error:
              'Credenciais do Google OAuth (GOOGLE_OAUTH_CLIENT_ID / SECRET / GOOGLE_TOKENS_ENCRYPTION_KEY) não configuradas no Supabase Edge Functions.',
          },
          500
        );
      }

      const expectedEmail =
        typeof body.googleAccountEmail === 'string' && body.googleAccountEmail.trim()
          ? body.googleAccountEmail.trim().toLowerCase()
          : undefined;

      // Verifica se o returnOrigin informado pertence aos domínios globais ou a um domínio verificado da organização
      const dynamicAllowedHosts = new Set(extraAllowedHosts);
      if (typeof body.returnOrigin === 'string' && body.returnOrigin.trim()) {
        try {
          const parsedOrigin = new URL(body.returnOrigin.trim());
          if (parsedOrigin.protocol === 'https:') {
            const candidateHost = parsedOrigin.hostname.toLowerCase();
            const { data: domainMatch } = await adminClient
              .from('clinic_domains')
              .select('domain')
              .eq('organization_id', organizationId)
              .eq('domain', candidateHost)
              .eq('is_active', true)
              .maybeSingle();
            if (domainMatch?.domain) {
              dynamicAllowedHosts.add(candidateHost);
            }
          }
        } catch {
          // URL inválida cai no fallback seguro
        }
      }

      const returnOrigin = resolveSafeReturnOrigin(
        body.returnOrigin,
        defaultAppUrl,
        dynamicAllowedHosts
      );

      const nowMs = nowFn();
      const expMs = nowMs + 15 * 60 * 1000;
      const nonce = crypto.randomUUID();

      const { error: statePersistErr } = await adminClient
        .from('google_calendar_oauth_states')
        .insert({
          state_nonce: nonce,
          organization_id: organizationId,
          user_id: caller.userId,
          profile_id: isUuid(caller.profileId) ? caller.profileId : null,
          expected_email: expectedEmail || null,
          return_origin: returnOrigin,
          status: 'pending',
          expires_at: new Date(expMs).toISOString(),
        });

      if (statePersistErr) {
        return jsonResponse(
          { error: 'Não foi possível registrar sessão de segurança para o fluxo OAuth.' },
          500
        );
      }

      const statePayload: OAuthStatePayload = {
        organizationId,
        userId: caller.userId,
        profileId: caller.profileId,
        actorEmail: caller.userEmail,
        expectedEmail,
        returnOrigin,
        nonce,
        iat: nowMs,
        exp: expMs,
      };

      const signedState = await signState(statePayload, stateSecret);

      // Só marca pending_oauth se ainda não estiver connected (preserva integração ativa caso usuário feche a aba)
      const { data: existingInt } = await adminClient
        .from('google_calendar_integrations')
        .select('id, connection_status')
        .eq('organization_id', organizationId)
        .maybeSingle();

      if (!existingInt) {
        await adminClient.from('google_calendar_integrations').insert({
          organization_id: organizationId,
          google_account_email: expectedEmail || null,
          connection_status: 'pending_oauth',
          oauth_status: 'pending',
        });
      } else if (existingInt.connection_status !== 'connected') {
        await adminClient
          .from('google_calendar_integrations')
          .update({
            ...(expectedEmail ? { google_account_email: expectedEmail } : {}),
            connection_status: 'pending_oauth',
            oauth_status: 'pending',
            last_error: null,
          })
          .eq('organization_id', organizationId);
      }

      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', googleClientId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', GOOGLE_SCOPES.join(' '));
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('prompt', 'consent');
      authUrl.searchParams.set('include_granted_scopes', 'true');
      authUrl.searchParams.set('state', signedState);
      if (expectedEmail) {
        authUrl.searchParams.set('login_hint', expectedEmail);
      }

      return jsonResponse({
        success: true,
        authUrl: authUrl.toString(),
        redirectUri,
      });
    }

    if (action === 'test_connection' || action === 'list_account_calendars') {
      if (!googleClientId || !googleClientSecret || !encryptionKey) {
        return jsonResponse({ error: 'Segredos Google OAuth não configurados no servidor.' }, 500);
      }

      const { data: secretRow } = await adminClient
        .from('google_calendar_oauth_secrets')
        .select('encrypted_refresh_token, encryption_iv')
        .eq('organization_id', organizationId)
        .maybeSingle();

      if (!secretRow?.encrypted_refresh_token || !secretRow?.encryption_iv) {
        return jsonResponse(
          { error: 'Nenhuma conta Google conectada para esta clínica.' },
          400
        );
      }

      try {
        const refreshToken = await decryptAesGcm(
          String(secretRow.encrypted_refresh_token),
          String(secretRow.encryption_iv),
          encryptionKey
        );
        const tokenInfo = await refreshGoogleAccessToken(
          {
            refreshToken,
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          },
          fetchImpl
        );

        const [userInfoRes, calendars] = await Promise.all([
          fetchImpl('https://www.googleapis.com/oauth2/v2/userinfo', {
            headers: { Authorization: `Bearer ${tokenInfo.accessToken}` },
          }),
          fetchGoogleCalendarList(tokenInfo.accessToken, fetchImpl),
        ]);

        const userInfo = (await userInfoRes.json()) as Record<string, unknown>;
        const verifiedEmail = userInfo.email ? String(userInfo.email).toLowerCase() : null;

        await adminClient
          .from('google_calendar_integrations')
          .update({
            ...(verifiedEmail ? { google_account_email: verifiedEmail } : {}),
            connection_status: 'connected',
            oauth_status: 'authorized',
            last_tested_at: new Date(nowFn()).toISOString(),
            last_error: null,
          })
          .eq('organization_id', organizationId);

        await adminClient.from('google_calendar_sync_logs').insert({
          organization_id: organizationId,
          action: action === 'test_connection' ? 'test_connection' : 'list_account_calendars',
          status: 'success',
          details: { calendars_count: calendars.length, google_account_email: verifiedEmail },
          actor_user_id: caller.userId,
          actor_email: caller.userEmail || null,
        });

        return jsonResponse({
          success: true,
          googleAccountEmail: verifiedEmail,
          calendarsCount: calendars.length,
          calendars: action === 'list_account_calendars' ? calendars : undefined,
        });
      } catch (err) {
        const msg = sanitizeLogErrorMessage(err, 'Falha ao validar conexão Google.');
        const isRevoked = msg.includes('invalid_grant');
        await adminClient
          .from('google_calendar_integrations')
          .update({
            connection_status: isRevoked ? 'revoked' : 'error',
            oauth_status: isRevoked ? 'revoked' : 'error',
            last_tested_at: new Date(nowFn()).toISOString(),
            last_error: msg,
          })
          .eq('organization_id', organizationId);

        await adminClient.from('google_calendar_sync_logs').insert({
          organization_id: organizationId,
          action,
          status: 'error',
          error_message: msg,
          actor_user_id: caller.userId,
          actor_email: caller.userEmail || null,
        });

        return jsonResponse({ error: msg }, 400);
      }
    }

    if (action === 'disconnect') {
      const { data: secretRow } = await adminClient
        .from('google_calendar_oauth_secrets')
        .select('encrypted_refresh_token, encryption_iv')
        .eq('organization_id', organizationId)
        .maybeSingle();

      if (secretRow?.encrypted_refresh_token && secretRow?.encryption_iv && encryptionKey) {
        try {
          const refreshToken = await decryptAesGcm(
            String(secretRow.encrypted_refresh_token),
            String(secretRow.encryption_iv),
            encryptionKey
          );
          await fetchImpl('https://oauth2.googleapis.com/revoke', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token: refreshToken }).toString(),
          });
        } catch {
          // Segue limpeza local mesmo se token já tiver sido revogado externamente
        }
      }

      await adminClient
        .from('google_calendar_oauth_secrets')
        .delete()
        .eq('organization_id', organizationId);

      await adminClient
        .from('google_calendar_integrations')
        .update({
          connection_status: 'disconnected',
          oauth_status: 'pending',
          last_error: null,
        })
        .eq('organization_id', organizationId);

      await adminClient.from('google_calendar_sync_logs').insert({
        organization_id: organizationId,
        action: 'disconnect_google_account',
        status: 'success',
        actor_user_id: caller.userId,
        actor_email: caller.userEmail || null,
      });

      return jsonResponse({ success: true });
    }

    return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
  };
}

const denoRuntime = (globalThis as unknown as {
  Deno?: { serve?: (handler: (req: Request) => Promise<Response> | Response) => void };
}).Deno;
if (denoRuntime && typeof denoRuntime.serve === 'function') {
  denoRuntime.serve(createGoogleOAuthHandler());
}
