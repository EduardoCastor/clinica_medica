// Supabase Edge Function: google-calendar-oauth
// Gerencia o fluxo OAuth 2.0 multi-tenant do Google Agenda por organização/clínica.
// Autocontida para deploy via CLI/Dashboard sem dependências relativas externas.
// Segredos obrigatórios no Supabase Edge Function Secrets:
// - SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// - GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET
// - GOOGLE_TOKENS_ENCRYPTION_KEY (>= 16 chars, AES-256-GCM)
// Opcionais:
// - GOOGLE_OAUTH_REDIRECT_URI (padrão: ${SUPABASE_URL}/functions/v1/google-calendar-oauth)
// - GOOGLE_OAUTH_STATE_SECRET (fallback para GOOGLE_TOKENS_ENCRYPTION_KEY)
// - APP_URL (padrão: https://app.nexclin.com.br)

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

const NEWTON_MUREB_ADMIN_EMAIL = 'admin@drnewtonmureb.com.br';
const PROTECTED_AGENDA_CLINICA_NAME = 'AGENDA CLÍNICA';
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';
const DEFAULT_APP_URL = (Deno.env.get('APP_URL') || 'https://app.nexclin.com.br')
  .trim()
  .replace(/\/+$/, '');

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
  'localhost',
  '127.0.0.1',
]);

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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

function resolveSafeReturnOrigin(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return DEFAULT_APP_URL;
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    const isLocal = parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
    const isAllowed =
      parsed.protocol === 'https:' &&
      (ALLOWED_RETURN_HOSTS.has(host) || host.endsWith('.nexclin.com.br'));
    if (!isLocal && !isAllowed) return DEFAULT_APP_URL;
    return parsed.origin;
  } catch {
    return DEFAULT_APP_URL;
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
  secret: string
): Promise<{ valid: boolean; payload?: OAuthStatePayload; error?: string }> {
  try {
    if (!token || !token.includes('.')) {
      return { valid: false, error: 'Parâmetro state inválido.' };
    }
    const [body, sig] = token.split('.');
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
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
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
  organizationId: string
): Promise<{
  authorized: boolean;
  userId?: string;
  profileId?: string;
  userEmail?: string;
  error?: string;
  status?: number;
}> {
  const { data: userRes, error: userErr } = await authClient.auth.getUser();
  const user = userRes?.user;
  if (userErr || !user) {
    return { authorized: false, error: 'Sessão inválida ou expirada.', status: 401 };
  }

  const { data: profileRows } = await adminClient
    .from('user_profiles')
    .select('id, organization_id, role_code, is_active, email')
    .eq('user_id', user.id)
    .eq('is_active', true);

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

  const activeProfile = orgProfile || superAdminProfile;
  const roleCode = String(activeProfile?.role_code || '');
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

async function refreshGoogleAccessToken(params: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ accessToken: string; expiresIn: number; scope?: string }> {
  const form = new URLSearchParams({
    client_id: params.clientId,
    client_secret: params.clientSecret,
    refresh_token: params.refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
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

async function fetchGoogleCalendarList(accessToken: string): Promise<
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

    const res = await fetch(url.toString(), {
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
  }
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
      fetchGoogleCalendarList(params.accessToken),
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
        const createRes = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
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
      error_message: err instanceof Error ? err.message : String(err),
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
}): Response {
  const payloadJson = JSON.stringify({
    type: 'nexclin:google-oauth-result',
    success: params.success,
    message: params.message,
    organizationId: params.organizationId || null,
    googleAccountEmail: params.googleAccountEmail || null,
  });
  const safeTargetOrigin = JSON.stringify(params.returnOrigin || DEFAULT_APP_URL);
  const titleText = params.success ? 'Google Agenda conectado com sucesso' : 'Falha ao conectar Google Agenda';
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
    <button type="button" onclick="window.close()" style="background:#0284c7;color:#fff;border:none;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer;">
      Fechar janela e voltar ao NexClin
    </button>
  </div>
  <script>
    (function () {
      var data = ${payloadJson};
      var targetOrigin = ${safeTargetOrigin};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, targetOrigin);
          setTimeout(function () { window.close(); }, 1100);
        }
      } catch (e) {
        // fallback para fechamento manual
      }
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: params.success ? 200 : 400,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const googleClientId = (Deno.env.get('GOOGLE_OAUTH_CLIENT_ID') || '').trim();
  const googleClientSecret = (Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET') || '').trim();
  const encryptionKey = (Deno.env.get('GOOGLE_TOKENS_ENCRYPTION_KEY') || '').trim();
  const stateSecret = (Deno.env.get('GOOGLE_OAUTH_STATE_SECRET') || encryptionKey).trim();
  const redirectUri = (
    Deno.env.get('GOOGLE_OAUTH_REDIRECT_URI') ||
    `${supabaseUrl}/functions/v1/google-calendar-oauth`
  ).trim();

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Variáveis base do Supabase não configuradas.' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. GET Callback direto do Google OAuth 2.0
  if (req.method === 'GET') {
    const reqUrl = new URL(req.url);
    const code = reqUrl.searchParams.get('code') || '';
    const stateToken = reqUrl.searchParams.get('state') || '';
    const oauthError = reqUrl.searchParams.get('error') || '';

    if (!stateSecret || stateSecret.length < 16) {
      return buildOAuthCallbackHtml({
        success: false,
        message: 'Segredo de criptografia OAuth não configurado no servidor Supabase.',
        returnOrigin: DEFAULT_APP_URL,
      });
    }

    const verifiedState = await verifyState(stateToken, stateSecret);
    if (!verifiedState.valid || !verifiedState.payload) {
      return buildOAuthCallbackHtml({
        success: false,
        message: verifiedState.error || 'Parâmetro de segurança OAuth inválido ou expirado.',
        returnOrigin: DEFAULT_APP_URL,
      });
    }

    const state = verifiedState.payload;

    if (oauthError) {
      await adminClient.from('google_calendar_integrations').upsert(
        {
          organization_id: state.organizationId,
          connection_status: 'error',
          oauth_status: oauthError === 'access_denied' ? 'revoked' : 'error',
          last_error: `Autorização Google recusada ou cancelada (${oauthError}).`,
        },
        { onConflict: 'organization_id' }
      );
      return buildOAuthCallbackHtml({
        success: false,
        message: `Autorização cancelada ou recusada no Google (${oauthError}).`,
        organizationId: state.organizationId,
        returnOrigin: state.returnOrigin,
      });
    }

    if (!code || !googleClientId || !googleClientSecret || !encryptionKey || encryptionKey.length < 16) {
      return buildOAuthCallbackHtml({
        success: false,
        message: 'Credenciais OAuth do Google ou chave de criptografia ausentes no servidor.',
        organizationId: state.organizationId,
        returnOrigin: state.returnOrigin,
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

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenForm.toString(),
      });
      const tokenData = (await tokenRes.json()) as Record<string, unknown>;

      if (!tokenRes.ok || !tokenData.access_token) {
        const errMsg = String(tokenData.error_description || tokenData.error || 'Falha na troca do código OAuth.');
        await adminClient.from('google_calendar_integrations').upsert(
          {
            organization_id: state.organizationId,
            connection_status: 'error',
            oauth_status: 'error',
            last_error: errMsg,
          },
          { onConflict: 'organization_id' }
        );
        return buildOAuthCallbackHtml({
          success: false,
          message: errMsg,
          organizationId: state.organizationId,
          returnOrigin: state.returnOrigin,
        });
      }

      const accessToken = String(tokenData.access_token);
      const refreshToken = tokenData.refresh_token ? String(tokenData.refresh_token) : '';
      const expiresIn = Number(tokenData.expires_in || 3500);
      const grantedScopes = String(tokenData.scope || GOOGLE_SCOPES.join(' '))
        .split(/\s+/)
        .filter(Boolean);

      // Identificar e-mail real autenticado no Google
      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const userInfo = (await userInfoRes.json()) as Record<string, unknown>;
      const googleEmail = String(userInfo.email || state.expectedEmail || '').trim().toLowerCase();
      const googleSub = userInfo.id ? String(userInfo.id) : null;

      if (!googleEmail) {
        return buildOAuthCallbackHtml({
          success: false,
          message: 'Não foi possível identificar o e-mail da conta Google autorizada.',
          organizationId: state.organizationId,
          returnOrigin: state.returnOrigin,
        });
      }

      // Se Google não reemitiu refresh_token (raro com prompt=consent), preserva existente se for mesma conta
      let refreshTokenToStore = refreshToken;
      if (!refreshTokenToStore) {
        const { data: prevSecret } = await adminClient
          .from('google_calendar_oauth_secrets')
          .select('encrypted_refresh_token, encryption_iv')
          .eq('organization_id', state.organizationId)
          .maybeSingle();
        if (prevSecret?.encrypted_refresh_token && prevSecret?.encryption_iv) {
          refreshTokenToStore = await decryptAesGcm(
            String(prevSecret.encrypted_refresh_token),
            String(prevSecret.encryption_iv),
            encryptionKey
          );
        }
      }

      if (!refreshTokenToStore) {
        return buildOAuthCallbackHtml({
          success: false,
          message: 'O Google não retornou um refresh_token offline. Remova o acesso anterior na sua conta Google e reconecte.',
          organizationId: state.organizationId,
          returnOrigin: state.returnOrigin,
        });
      }

      const encryptedRefresh = await encryptAesGcm(refreshTokenToStore, encryptionKey);
      const encryptedAccess = await encryptAesGcm(accessToken, encryptionKey);
      const expiresAtIso = new Date(Date.now() + expiresIn * 1000).toISOString();

      await adminClient.from('google_calendar_oauth_secrets').upsert(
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

      await adminClient.from('google_calendar_integrations').upsert(
        {
          organization_id: state.organizationId,
          google_account_email: googleEmail,
          google_subject_id: googleSub,
          connection_status: 'connected',
          oauth_status: 'authorized',
          scopes: grantedScopes,
          connected_at: new Date().toISOString(),
          connected_by_user_id: state.userId,
          connected_by_profile_id: isUuid(state.profileId) ? state.profileId : null,
          connected_by_email: state.actorEmail || null,
          last_error: null,
        },
        { onConflict: 'organization_id' }
      );

      await reconcileCalendarsOnConnect(adminClient, {
        organizationId: state.organizationId,
        googleAccountEmail: googleEmail,
        accessToken,
        actorUserId: state.userId,
        actorEmail: state.actorEmail,
      });

      return buildOAuthCallbackHtml({
        success: true,
        message: 'Conta Google conectada e agendas dos profissionais sincronizadas com segurança.',
        organizationId: state.organizationId,
        googleAccountEmail: googleEmail,
        returnOrigin: state.returnOrigin,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro interno ao concluir OAuth Google.';
      await adminClient.from('google_calendar_integrations').upsert(
        {
          organization_id: state.organizationId,
          connection_status: 'error',
          oauth_status: 'error',
          last_error: msg,
        },
        { onConflict: 'organization_id' }
      );
      return buildOAuthCallbackHtml({
        success: false,
        message: msg,
        organizationId: state.organizationId,
        returnOrigin: state.returnOrigin,
      });
    }
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Token de autenticação não informado.' }, 401);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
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

  const caller = await authorizeCallerForOrg(adminClient, authClient, organizationId);
  if (!caller.authorized || !caller.userId) {
    return jsonResponse({ error: caller.error || 'Acesso negado.' }, caller.status || 403);
  }

  if (action === 'start_oauth') {
    if (!googleClientId || !googleClientSecret || !encryptionKey || encryptionKey.length < 16) {
      return jsonResponse(
        {
          error:
            'Credenciais do Google OAuth (GOOGLE_OAUTH_CLIENT_ID / SECRET / GOOGLE_TOKENS_ENCRYPTION_KEY) não configuradas no Supabase Edge Functions.',
        },
        500
      );
    }

    const expectedEmail =
      typeof body.googleAccountEmail === 'string'
        ? body.googleAccountEmail.trim().toLowerCase()
        : undefined;
    const returnOrigin = resolveSafeReturnOrigin(body.returnOrigin);

    const statePayload: OAuthStatePayload = {
      organizationId,
      userId: caller.userId,
      profileId: caller.profileId,
      actorEmail: caller.userEmail,
      expectedEmail,
      returnOrigin,
      nonce: crypto.randomUUID(),
      iat: Date.now(),
      exp: Date.now() + 15 * 60 * 1000,
    };

    const signedState = await signState(statePayload, stateSecret);

    // Só marca pending_oauth se ainda não estiver connected (preserva integração ativa caso usuário feche o popup)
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
      const tokenInfo = await refreshGoogleAccessToken({
        refreshToken,
        clientId: googleClientId,
        clientSecret: googleClientSecret,
      });

      const [userInfoRes, calendars] = await Promise.all([
        fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${tokenInfo.accessToken}` },
        }),
        fetchGoogleCalendarList(tokenInfo.accessToken),
      ]);

      const userInfo = (await userInfoRes.json()) as Record<string, unknown>;
      const verifiedEmail = userInfo.email ? String(userInfo.email).toLowerCase() : null;

      await adminClient
        .from('google_calendar_integrations')
        .update({
          ...(verifiedEmail ? { google_account_email: verifiedEmail } : {}),
          connection_status: 'connected',
          oauth_status: 'authorized',
          last_tested_at: new Date().toISOString(),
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
      const msg = err instanceof Error ? err.message : 'Falha ao validar conexão Google.';
      const isRevoked = msg.includes('invalid_grant');
      await adminClient
        .from('google_calendar_integrations')
        .update({
          connection_status: isRevoked ? 'revoked' : 'error',
          oauth_status: isRevoked ? 'revoked' : 'error',
          last_tested_at: new Date().toISOString(),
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
        await fetch('https://oauth2.googleapis.com/revoke', {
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
});
