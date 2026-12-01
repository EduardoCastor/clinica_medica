// Supabase Edge Function: clinic-website-domains
// Gerenciamento seguro de subdomínios automáticos (*.nexclin.com.br),
// domínios personalizados e verificação real de DNS + SSL/TLS por organização.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBDOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$/;
const FQDN_REGEX = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

const RESERVED_SUBDOMAINS = new Set([
  'app', 'www', 'api', 'admin', 'mail', 'smtp', 'imap', 'pop', 'cdn',
  'static', 'assets', 'support', 'suporte', 'docs', 'blog', 'status',
  'auth', 'login', 'panel', 'painel', 'agenda', 'saas', 'superadmin',
  'staging', 'dev', 'test', 'root', 'ns1', 'ns2', 'ftp', 'webmail',
  'webhook', 'webhooks', 'portal', 'billing', 'checkout', 'pay',
  'nexclin', 'medsync', 'help', 'ajuda', 'contato', 'comercial',
]);

const EXPECTED_CNAME_TARGETS = ['cname.vercel-dns.com', 'cname.vercel-dns.com.'];
const EXPECTED_APEX_A_RECORDS = new Set(['76.76.21.21', '76.76.21.22', '76.76.21.93', '76.76.21.142', '76.76.21.164', '76.76.21.241']);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function normalizeSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

function normalizeHostname(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .split(':')[0]
    .replace(/\.+$/, '');
}

function isIpOrLocalhost(host: string): boolean {
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost')) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':')) return true;
  return false;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(byteLength = 12): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface DohAnswer {
  name?: string;
  type?: number;
  TTL?: number;
  data?: string;
}

async function queryDnsRecords(name: string, recordType: 'TXT' | 'CNAME' | 'A'): Promise<{
  records: string[];
  provider: string;
  error?: string;
}> {
  const cleanName = name.replace(/\.+$/, '');
  const typeCode = recordType === 'A' ? 1 : recordType === 'CNAME' ? 5 : 16;

  // 1) Google Public DNS-over-HTTPS
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(
      `https://dns.google/resolve?name=${encodeURIComponent(cleanName)}&type=${recordType}`,
      { signal: controller.signal, headers: { Accept: 'application/dns-json' } }
    );
    clearTimeout(timer);
    if (res.ok) {
      const payload = (await res.json()) as { Answer?: DohAnswer[] };
      const answers = Array.isArray(payload.Answer) ? payload.Answer : [];
      const records = answers
        .filter((a) => a.type === typeCode && typeof a.data === 'string')
        .map((a) => String(a.data).replace(/^"|"$/g, '').replace(/""/g, '').trim());
      return { records, provider: 'dns.google' };
    }
  } catch {
    // fallback para Cloudflare DoH
  }

  // 2) Cloudflare DNS-over-HTTPS fallback
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(cleanName)}&type=${recordType}`,
      { signal: controller.signal, headers: { Accept: 'application/dns-json' } }
    );
    clearTimeout(timer);
    if (res.ok) {
      const payload = (await res.json()) as { Answer?: DohAnswer[] };
      const answers = Array.isArray(payload.Answer) ? payload.Answer : [];
      const records = answers
        .filter((a) => a.type === typeCode && typeof a.data === 'string')
        .map((a) => String(a.data).replace(/^"|"$/g, '').replace(/""/g, '').trim());
      return { records, provider: 'cloudflare-dns' };
    }
    return { records: [], provider: 'cloudflare-dns', error: `HTTP ${res.status}` };
  } catch (err) {
    return {
      records: [],
      provider: 'doh-failed',
      error: err instanceof Error ? err.message : 'Falha ao consultar DNS público.',
    };
  }
}

async function probeHttpsTls(hostname: string): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
}> {
  if (!FQDN_REGEX.test(hostname) || isIpOrLocalhost(hostname)) {
    return { ok: false, error: 'Hostname inválido para sondagem TLS.' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const res = await fetch(`https://${hostname}/`, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return { ok: res.status >= 200 && res.status < 500, statusCode: res.status };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Handshaking HTTPS/SSL ainda indisponível.',
    };
  }
}

async function syncVercelProjectDomain(
  action: 'add' | 'verify' | 'remove',
  domain: string
): Promise<{ configured: boolean; synced: boolean; verified?: boolean; detail?: string }> {
  const token = Deno.env.get('VERCEL_API_TOKEN')?.trim();
  const projectId = Deno.env.get('VERCEL_PROJECT_ID')?.trim();
  const teamId = Deno.env.get('VERCEL_TEAM_ID')?.trim();
  if (!token || !projectId) {
    return { configured: false, synced: false };
  }

  const teamQuery = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
  try {
    if (action === 'add') {
      const res = await fetch(
        `https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/domains${teamQuery}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: domain }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return {
        configured: true,
        synced: res.ok || res.status === 409,
        verified: Boolean(data.verified),
        detail: typeof data.error === 'object' && data.error ? String((data.error as Record<string, unknown>).message || '') : undefined,
      };
    }

    if (action === 'verify') {
      const res = await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}/verify${teamQuery}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return {
        configured: true,
        synced: res.ok,
        verified: Boolean(data.verified),
        detail: typeof data.error === 'object' && data.error ? String((data.error as Record<string, unknown>).message || '') : undefined,
      };
    }

    const res = await fetch(
      `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}${teamQuery}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    return { configured: true, synced: res.ok || res.status === 404 };
  } catch (err) {
    return {
      configured: true,
      synced: false,
      detail: err instanceof Error ? err.message : 'Erro na integração Vercel API',
    };
  }
}

async function authorizeCallerForOrganization(
  adminClient: SupabaseClient,
  authHeader: string | null,
  targetOrgId: string
): Promise<{
  authorized: boolean;
  userId?: string;
  profileId?: string;
  roleCode?: string;
  error?: string;
  status?: number;
}> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { authorized: false, error: 'Sessão autenticada obrigatória.', status: 401 };
  }
  if (!UUID_REGEX.test(targetOrgId)) {
    return { authorized: false, error: 'Identificador da organização inválido.', status: 400 };
  }

  const jwt = authHeader.slice('Bearer '.length).trim();
  const { data: userRes, error: userErr } = await adminClient.auth.getUser(jwt);
  if (userErr || !userRes?.user) {
    return { authorized: false, error: 'Token de autenticação inválido ou expirado.', status: 401 };
  }

  const userId = userRes.user.id;

  // 1) Verifica se é Super Admin da plataforma SaaS
  const { data: saasProfile } = await adminClient
    .from('user_profiles')
    .select('id, role_code, is_active')
    .eq('user_id', userId)
    .is('organization_id', null)
    .eq('role_code', 'super_admin')
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();

  if (saasProfile?.id) {
    return {
      authorized: true,
      userId,
      profileId: String(saasProfile.id),
      roleCode: 'super_admin',
    };
  }

  // 2) Verifica vínculo ativo do usuário na organização solicitada
  const { data: orgProfile } = await adminClient
    .from('user_profiles')
    .select('id, role_code, is_active')
    .eq('user_id', userId)
    .eq('organization_id', targetOrgId)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();

  if (!orgProfile?.id) {
    return {
      authorized: false,
      error: 'Isolamento multi-tenant: você não possui permissão nesta organização.',
      status: 403,
    };
  }

  const roleCode = String(orgProfile.role_code);
  if (roleCode === 'super_admin' || roleCode === 'clinic_admin') {
    return {
      authorized: true,
      userId,
      profileId: String(orgProfile.id),
      roleCode,
    };
  }

  // 3) Verifica permissão granular para website_builder ou settings
  const { data: overrides } = await adminClient
    .from('user_menu_permissions')
    .select('menu_key, can_edit, can_admin, is_custom_override')
    .eq('user_profile_id', orgProfile.id)
    .in('menu_key', ['website_builder', 'settings']);

  const overrideList = (overrides || []) as Array<Record<string, unknown>>;
  const websiteOverride = overrideList.find((o) => o.menu_key === 'website_builder' && o.is_custom_override);
  if (websiteOverride) {
    if (websiteOverride.can_edit || websiteOverride.can_admin) {
      return { authorized: true, userId, profileId: String(orgProfile.id), roleCode };
    }
    return {
      authorized: false,
      error: 'Seu perfil não possui permissão para gerenciar o site e os domínios da clínica.',
      status: 403,
    };
  }

  const { data: rolePerms } = await adminClient
    .from('role_permissions')
    .select('organization_id, menu_key, can_edit, can_admin')
    .eq('role_code', roleCode)
    .in('menu_key', ['website_builder', 'settings']);

  const permRows = (rolePerms || []) as Array<Record<string, unknown>>;
  const websitePerm =
    permRows.find((r) => r.menu_key === 'website_builder' && r.organization_id === targetOrgId) ||
    permRows.find((r) => r.menu_key === 'website_builder' && !r.organization_id);

  if (websitePerm && (websitePerm.can_edit || websitePerm.can_admin)) {
    return { authorized: true, userId, profileId: String(orgProfile.id), roleCode };
  }

  return {
    authorized: false,
    error: 'Permissão insuficiente no módulo de Site Institucional.',
    status: 403,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Configuração do servidor incompleta.' }, 500);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Corpo JSON inválido.' }, 400);
  }

  const action = String(body.action || '').trim();
  const organizationId = String(body.organizationId || '').trim();
  if (!action || !organizationId) {
    return jsonResponse({ error: 'Parâmetros action e organizationId são obrigatórios.' }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const authCheck = await authorizeCallerForOrganization(
    adminClient,
    req.headers.get('Authorization'),
    organizationId
  );

  if (!authCheck.authorized) {
    return jsonResponse(
      { error: authCheck.error || 'Acesso negado.' },
      authCheck.status || 403
    );
  }

  const { data: clinicRow } = await adminClient
    .from('clinics')
    .select('id, trade_name')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  const clinicId = clinicRow?.id ? String(clinicRow.id) : '';
  if (!clinicId) {
    return jsonResponse({ error: 'Clínica não encontrada para esta organização.' }, 404);
  }

  // -------------------------------------------------------------------------
  // AÇÃO 1: Listar domínios da clínica
  // -------------------------------------------------------------------------
  if (action === 'list_domains') {
    const { data: domainRows, error: domErr } = await adminClient
      .from('clinic_domains')
      .select('*')
      .eq('organization_id', organizationId)
      .order('is_subdomain', { ascending: false })
      .order('created_at', { ascending: true });

    if (domErr) {
      return jsonResponse({ error: domErr.message }, 500);
    }

    const { data: siteRow } = await adminClient
      .from('websites')
      .select('id, slug, subdomain, custom_domain, primary_domain_mode, is_published')
      .eq('organization_id', organizationId)
      .limit(1)
      .maybeSingle();

    return jsonResponse({
      success: true,
      domains: domainRows || [],
      website: siteRow || null,
    });
  }

  // -------------------------------------------------------------------------
  // AÇÃO 2: Verificar disponibilidade de subdomínio (*.nexclin.com.br)
  // -------------------------------------------------------------------------
  if (action === 'check_subdomain_availability') {
    const slug = normalizeSlug(String(body.subdomain || ''));
    if (slug.length < 3 || !SUBDOMAIN_REGEX.test(slug)) {
      return jsonResponse({
        success: true,
        available: false,
        normalizedSubdomain: slug,
        reason: 'INVALID_FORMAT',
        message: 'Use entre 3 e 63 caracteres (letras minúsculas, números e hífens).',
      });
    }

    if (RESERVED_SUBDOMAINS.has(slug)) {
      return jsonResponse({
        success: true,
        available: false,
        normalizedSubdomain: slug,
        reason: 'RESERVED',
        message: `O subdomínio "${slug}.nexclin.com.br" é reservado pela plataforma NexClin.`,
      });
    }

    const fullHost = `${slug}.nexclin.com.br`;

    const [{ data: existingSite }, { data: existingDom }] = await Promise.all([
      adminClient
        .from('websites')
        .select('id, organization_id')
        .ilike('subdomain', slug)
        .neq('organization_id', organizationId)
        .limit(1)
        .maybeSingle(),
      adminClient
        .from('clinic_domains')
        .select('id, organization_id')
        .ilike('domain', fullHost)
        .neq('organization_id', organizationId)
        .limit(1)
        .maybeSingle(),
    ]);

    const taken = Boolean(existingSite?.id || existingDom?.id);
    return jsonResponse({
      success: true,
      available: !taken,
      normalizedSubdomain: slug,
      fullDomain: fullHost,
      reason: taken ? 'ALREADY_TAKEN' : 'AVAILABLE',
      message: taken
        ? `O endereço "${fullHost}" já está em uso por outra clínica.`
        : `O endereço "${fullHost}" está disponível para sua clínica.`,
    });
  }

  // -------------------------------------------------------------------------
  // AÇÃO 3: Registrar / atualizar subdomínio automático (*.nexclin.com.br)
  // -------------------------------------------------------------------------
  if (action === 'claim_subdomain') {
    const slug = normalizeSlug(String(body.subdomain || ''));
    if (slug.length < 3 || !SUBDOMAIN_REGEX.test(slug)) {
      return jsonResponse({
        error: 'Subdomínio inválido. Utilize entre 3 e 63 caracteres (a-z, 0-9 e hífen).',
      }, 400);
    }
    if (RESERVED_SUBDOMAINS.has(slug)) {
      return jsonResponse({
        error: `O subdomínio "${slug}" é reservado para serviços internos da plataforma NexClin.`,
      }, 400);
    }

    const fullHost = `${slug}.nexclin.com.br`;
    const [{ data: conflictSite }, { data: conflictDom }] = await Promise.all([
      adminClient
        .from('websites')
        .select('id')
        .ilike('subdomain', slug)
        .neq('organization_id', organizationId)
        .limit(1)
        .maybeSingle(),
      adminClient
        .from('clinic_domains')
        .select('id')
        .ilike('domain', fullHost)
        .neq('organization_id', organizationId)
        .limit(1)
        .maybeSingle(),
    ]);

    if (conflictSite?.id || conflictDom?.id) {
      return jsonResponse({
        error: `O subdomínio "${fullHost}" já pertence a outra clínica.`,
      }, 409);
    }

    // Atualiza ou cria registro em websites
    const { data: siteRow } = await adminClient
      .from('websites')
      .select('id, primary_domain_mode')
      .eq('organization_id', organizationId)
      .limit(1)
      .maybeSingle();

    if (siteRow?.id) {
      const { error: updErr } = await adminClient
        .from('websites')
        .update({ subdomain: slug, updated_at: new Date().toISOString() })
        .eq('id', siteRow.id);
      if (updErr) {
        return jsonResponse({ error: updErr.message }, 500);
      }
    }

    // Desativa subdomínio anterior desta clínica se tiver mudado de slug
    await adminClient
      .from('clinic_domains')
      .delete()
      .eq('organization_id', organizationId)
      .eq('is_subdomain', true)
      .neq('domain', fullHost);

    const token = `nexclin-subdomain-${randomHex(8)}`;
    const tokenHash = await sha256Hex(token);

    const { data: savedDom, error: domUpsertErr } = await adminClient
      .from('clinic_domains')
      .upsert(
        {
          organization_id: organizationId,
          clinic_id: clinicId,
          domain: fullHost,
          domain_type: 'subdomain',
          is_verified: true,
          is_active: true,
          verification_token: token,
          verification_token_hash: tokenHash,
          dns_status: 'verified',
          ssl_status: 'active',
          expected_cname: 'cname.vercel-dns.com',
          lifecycle_status: 'ACTIVE',
          is_primary: !siteRow?.primary_domain_mode || siteRow.primary_domain_mode === 'subdomain',
          is_subdomain: true,
          txt_record_host: `_nexclin-verification.${fullHost}`,
          verified_at: new Date().toISOString(),
          last_dns_check_at: new Date().toISOString(),
          created_by: authCheck.userId,
        },
        { onConflict: 'domain' }
      )
      .select('*')
      .maybeSingle();

    if (domUpsertErr) {
      return jsonResponse({ error: domUpsertErr.message }, 500);
    }

    await adminClient.from('clinic_domain_events').insert({
      organization_id: organizationId,
      clinic_domain_id: savedDom?.id || null,
      domain: fullHost,
      actor_user_id: authCheck.userId,
      event_type: 'subdomain_claimed',
      new_status: 'ACTIVE',
      diagnostics: { subdomain: slug },
    });

    return jsonResponse({
      success: true,
      subdomain: slug,
      domain: savedDom,
      fullDomain: fullHost,
    });
  }

  // -------------------------------------------------------------------------
  // AÇÃO 4: Cadastrar domínio personalizado (ex: www.suaclinica.com.br)
  // -------------------------------------------------------------------------
  if (action === 'register_custom_domain') {
    const cleanDomain = normalizeHostname(String(body.domain || ''));
    if (!cleanDomain || isIpOrLocalhost(cleanDomain) || !FQDN_REGEX.test(cleanDomain)) {
      return jsonResponse({
        error: 'Informe um domínio válido (ex: www.suaclinica.com.br ou clinicax.com.br).',
      }, 400);
    }
    if (cleanDomain === 'nexclin.com.br' || cleanDomain.endsWith('.nexclin.com.br')) {
      return jsonResponse({
        error: 'Para usar um endereço *.nexclin.com.br utilize a seção de subdomínio automático.',
      }, 400);
    }

    // Impede sequestro / colisão entre clínicas
    const bare = cleanDomain.replace(/^www\./, '');
    const conflictCandidates = Array.from(new Set([cleanDomain, bare, `www.${bare}`]));
    const { data: existingForeign } = await adminClient
      .from('clinic_domains')
      .select('id, organization_id, domain')
      .in('domain', conflictCandidates)
      .neq('organization_id', organizationId)
      .limit(1)
      .maybeSingle();

    if (existingForeign?.id) {
      return jsonResponse({
        error: `O domínio "${existingForeign.domain}" já está vinculado a outra clínica na plataforma.`,
      }, 409);
    }

    const { data: existingOwn } = await adminClient
      .from('clinic_domains')
      .select('*')
      .eq('organization_id', organizationId)
      .ilike('domain', cleanDomain)
      .limit(1)
      .maybeSingle();

    if (existingOwn?.id) {
      return jsonResponse({
        success: true,
        domain: existingOwn,
        alreadyExists: true,
      });
    }

    const token = `nexclin-verify-${randomHex(12)}`;
    const tokenHash = await sha256Hex(token);
    const txtHost = `_nexclin-verification.${cleanDomain}`;
    const vercelSync = await syncVercelProjectDomain('add', cleanDomain);

    const { data: insertedDom, error: insertErr } = await adminClient
      .from('clinic_domains')
      .insert({
        organization_id: organizationId,
        clinic_id: clinicId,
        domain: cleanDomain,
        domain_type: 'custom_website',
        is_verified: false,
        is_active: true,
        verification_token: token,
        verification_token_hash: tokenHash,
        dns_status: 'pending',
        ssl_status: 'pending',
        expected_cname: 'cname.vercel-dns.com',
        lifecycle_status: 'AWAITING_DNS',
        is_primary: false,
        is_subdomain: false,
        txt_record_host: txtHost,
        dns_records_snapshot: {
          expectedCname: 'cname.vercel-dns.com',
          expectedApexA: '76.76.21.21',
          txtHost,
          vercelConfigured: vercelSync.configured,
          vercelSynced: vercelSync.synced,
        },
        created_by: authCheck.userId,
      })
      .select('*')
      .maybeSingle();

    if (insertErr) {
      return jsonResponse({ error: insertErr.message }, 500);
    }

    await adminClient.from('clinic_domain_events').insert({
      organization_id: organizationId,
      clinic_domain_id: insertedDom?.id || null,
      domain: cleanDomain,
      actor_user_id: authCheck.userId,
      event_type: 'custom_domain_registered',
      previous_status: 'NOT_CONFIGURED',
      new_status: 'AWAITING_DNS',
      diagnostics: { vercelSync },
    });

    return jsonResponse({
      success: true,
      domain: insertedDom,
      vercelSync,
    });
  }

  // -------------------------------------------------------------------------
  // AÇÃO 5: Verificar DNS real via DNS-over-HTTPS (TXT + CNAME/A)
  // -------------------------------------------------------------------------
  if (action === 'verify_custom_domain_dns') {
    const domainId = String(body.domainId || '').trim();
    if (!UUID_REGEX.test(domainId)) {
      return jsonResponse({ error: 'domainId inválido.' }, 400);
    }

    const { data: domRow } = await adminClient
      .from('clinic_domains')
      .select('*')
      .eq('id', domainId)
      .eq('organization_id', organizationId)
      .limit(1)
      .maybeSingle();

    if (!domRow) {
      return jsonResponse({ error: 'Domínio não encontrado para esta organização.' }, 404);
    }

    const host = String(domRow.domain).toLowerCase();
    const expectedToken = String(domRow.verification_token || '');
    const txtHost = String(domRow.txt_record_host || `_nexclin-verification.${host}`);

    const [txtSubRes, txtApexRes, cnameRes, aRes] = await Promise.all([
      queryDnsRecords(txtHost, 'TXT'),
      queryDnsRecords(host, 'TXT'),
      queryDnsRecords(host, 'CNAME'),
      queryDnsRecords(host, 'A'),
    ]);

    const allTxt = [...txtSubRes.records, ...txtApexRes.records];
    const hasTxtMatch = Boolean(expectedToken && allTxt.some((val) => val.includes(expectedToken)));
    const hasCnameMatch = cnameRes.records.some((val) => {
      const normalizedVal = val.toLowerCase().replace(/\.+$/, '');
      return EXPECTED_CNAME_TARGETS.some((target) => normalizedVal === target.replace(/\.+$/, '')) ||
        normalizedVal.endsWith('.vercel-dns.com');
    });
    const hasApexAMatch = aRes.records.some((ip) => EXPECTED_APEX_A_RECORDS.has(ip.trim()));
    const hasRoutingPointed = hasCnameMatch || hasApexAMatch;

    const vercelVerify = await syncVercelProjectDomain('verify', host);
    const nowIso = new Date().toISOString();

    let nextDnsStatus: 'pending' | 'dns_configured' | 'propagating' | 'verified' | 'error' = 'propagating';
    let nextSslStatus: 'pending' | 'provisioning' | 'active' | 'error' = 'pending';
    let nextLifecycle = 'AWAITING_DNS';
    let isVerified = false;
    let lastError: string | null = null;
    let tlsProbe: { ok: boolean; statusCode?: number; error?: string } | null = null;

    if (hasTxtMatch && hasRoutingPointed) {
      isVerified = true;
      nextDnsStatus = 'verified';
      tlsProbe = await probeHttpsTls(host);

      if (tlsProbe.ok && (!vercelVerify.configured || vercelVerify.verified !== false)) {
        nextSslStatus = 'active';
        nextLifecycle = 'ACTIVE';
      } else {
        nextSslStatus = 'provisioning';
        nextLifecycle = 'AWAITING_SSL';
      }
    } else if (!hasTxtMatch && !hasRoutingPointed) {
      nextDnsStatus = 'pending';
      nextLifecycle = 'AWAITING_DNS';
      lastError = 'Registros TXT de verificação e CNAME/A ainda não detectados no DNS público.';
    } else if (!hasTxtMatch) {
      nextDnsStatus = 'propagating';
      nextLifecycle = 'AWAITING_DNS';
      lastError = `Apontamento encontrado, mas o registro TXT (${txtHost}) com o token de propriedade ainda não foi encontrado.`;
    } else {
      nextDnsStatus = 'dns_configured';
      nextLifecycle = 'CONFIG_ERROR';
      lastError = `Token TXT confirmado, mas o registro CNAME (${domRow.expected_cname}) ou A (76.76.21.21) ainda não aponta para o NexClin.`;
    }

    const diagnostics = {
      checkedAt: nowIso,
      providerTxt: txtSubRes.provider,
      txtRecordsFound: allTxt,
      cnameRecordsFound: cnameRes.records,
      aRecordsFound: aRes.records,
      hasTxtMatch,
      hasCnameMatch,
      hasApexAMatch,
      tlsProbe,
      vercelVerify,
    };

    const { data: updatedDom, error: updErr } = await adminClient
      .from('clinic_domains')
      .update({
        is_verified: isVerified,
        dns_status: nextDnsStatus,
        ssl_status: nextSslStatus,
        lifecycle_status: nextLifecycle,
        dns_records_snapshot: diagnostics,
        verified_at: isVerified ? (domRow.verified_at || nowIso) : null,
        last_dns_check_at: nowIso,
        ssl_checked_at: tlsProbe ? nowIso : domRow.ssl_checked_at,
        last_error: lastError,
        updated_at: nowIso,
      })
      .eq('id', domRow.id)
      .select('*')
      .maybeSingle();

    if (updErr) {
      return jsonResponse({ error: updErr.message }, 500);
    }

    await adminClient.from('clinic_domain_events').insert({
      organization_id: organizationId,
      clinic_domain_id: domRow.id,
      domain: host,
      actor_user_id: authCheck.userId,
      event_type: 'dns_verification_checked',
      previous_status: domRow.lifecycle_status,
      new_status: nextLifecycle,
      diagnostics,
    });

    return jsonResponse({
      success: true,
      verified: isVerified,
      lifecycleStatus: nextLifecycle,
      domain: updatedDom,
      diagnostics,
      message:
        nextLifecycle === 'ACTIVE'
          ? `DNS validado e certificado HTTPS/SSL ativo para ${host}!`
          : nextLifecycle === 'AWAITING_SSL'
            ? `DNS validado com sucesso para ${host}! Aguardando conclusão automática do certificado SSL.`
            : lastError || 'Verificação DNS concluída; aguardando propagação.',
    });
  }

  // -------------------------------------------------------------------------
  // AÇÃO 6: Verificar certificado SSL/TLS real (somente após DNS validado)
  // -------------------------------------------------------------------------
  if (action === 'check_custom_domain_ssl') {
    const domainId = String(body.domainId || '').trim();
    if (!UUID_REGEX.test(domainId)) {
      return jsonResponse({ error: 'domainId inválido.' }, 400);
    }

    const { data: domRow } = await adminClient
      .from('clinic_domains')
      .select('*')
      .eq('id', domainId)
      .eq('organization_id', organizationId)
      .limit(1)
      .maybeSingle();

    if (!domRow) {
      return jsonResponse({ error: 'Domínio não encontrado.' }, 404);
    }

    if (!domRow.is_verified) {
      return jsonResponse({
        error: 'Conclua primeiro a validação de propriedade e apontamento DNS antes de verificar o SSL.',
      }, 400);
    }

    const host = String(domRow.domain).toLowerCase();
    const [tlsProbe, vercelVerify] = await Promise.all([
      probeHttpsTls(host),
      syncVercelProjectDomain('verify', host),
    ]);
    const nowIso = new Date().toISOString();

    const sslReady = tlsProbe.ok && (!vercelVerify.configured || vercelVerify.verified !== false);
    const nextSslStatus = sslReady ? 'active' : 'provisioning';
    const nextLifecycle = sslReady ? 'ACTIVE' : 'AWAITING_SSL';

    const { data: updatedDom, error: updErr } = await adminClient
      .from('clinic_domains')
      .update({
        ssl_status: nextSslStatus,
        lifecycle_status: nextLifecycle,
        ssl_checked_at: nowIso,
        last_error: sslReady ? null : (tlsProbe.error || 'Certificado TLS ainda em provisionamento pela borda.'),
        updated_at: nowIso,
      })
      .eq('id', domRow.id)
      .select('*')
      .maybeSingle();

    if (updErr) {
      return jsonResponse({ error: updErr.message }, 500);
    }

    await adminClient.from('clinic_domain_events').insert({
      organization_id: organizationId,
      clinic_domain_id: domRow.id,
      domain: host,
      actor_user_id: authCheck.userId,
      event_type: 'ssl_checked',
      previous_status: domRow.lifecycle_status,
      new_status: nextLifecycle,
      diagnostics: { tlsProbe, vercelVerify },
    });

    return jsonResponse({
      success: true,
      sslActive: sslReady,
      lifecycleStatus: nextLifecycle,
      domain: updatedDom,
      message: sslReady
        ? `Certificado SSL ativo para ${host}. Domínio pronto para uso em produção.`
        : 'Certificado SSL ainda está em emissão/propagação. Tente novamente em alguns minutos.',
    });
  }

  // -------------------------------------------------------------------------
  // AÇÃO 7: Definir endereço principal (Subdomínio NexClin vs Domínio Próprio)
  // -------------------------------------------------------------------------
  if (action === 'set_primary_domain') {
    const mode = body.mode === 'custom_domain' ? 'custom_domain' : 'subdomain';
    const domainId = body.domainId ? String(body.domainId).trim() : '';

    let customHost: string | null = null;
    if (mode === 'custom_domain') {
      if (!UUID_REGEX.test(domainId)) {
        return jsonResponse({ error: 'Selecione um domínio personalizado válido.' }, 400);
      }
      const { data: targetDom } = await adminClient
        .from('clinic_domains')
        .select('*')
        .eq('id', domainId)
        .eq('organization_id', organizationId)
        .limit(1)
        .maybeSingle();

      if (!targetDom || targetDom.is_subdomain) {
        return jsonResponse({ error: 'Domínio personalizado não localizado para esta clínica.' }, 404);
      }
      if (!targetDom.is_verified || !targetDom.is_active) {
        return jsonResponse({
          error: 'Valide o DNS e mantenha o domínio ativo antes de defini-lo como endereço principal.',
        }, 400);
      }
      customHost = String(targetDom.domain);
    }

    await adminClient
      .from('clinic_domains')
      .update({ is_primary: false })
      .eq('organization_id', organizationId);

    if (mode === 'custom_domain' && domainId) {
      await adminClient
        .from('clinic_domains')
        .update({ is_primary: true })
        .eq('id', domainId)
        .eq('organization_id', organizationId);
    } else {
      await adminClient
        .from('clinic_domains')
        .update({ is_primary: true })
        .eq('organization_id', organizationId)
        .eq('is_subdomain', true);
    }

    const siteUpdate: Record<string, unknown> = {
      primary_domain_mode: mode,
      updated_at: new Date().toISOString(),
    };
    if (customHost) {
      siteUpdate.custom_domain = customHost;
    }

    const { data: updatedSite, error: siteErr } = await adminClient
      .from('websites')
      .update(siteUpdate)
      .eq('organization_id', organizationId)
      .select('*')
      .maybeSingle();

    if (siteErr) {
      return jsonResponse({ error: siteErr.message }, 500);
    }

    return jsonResponse({
      success: true,
      primaryDomainMode: mode,
      website: updatedSite,
    });
  }

  // -------------------------------------------------------------------------
  // AÇÃO 8: Ativar / Desativar ou Remover domínio personalizado
  // -------------------------------------------------------------------------
  if (action === 'toggle_domain_status' || action === 'remove_custom_domain') {
    const domainId = String(body.domainId || '').trim();
    if (!UUID_REGEX.test(domainId)) {
      return jsonResponse({ error: 'domainId inválido.' }, 400);
    }

    const { data: domRow } = await adminClient
      .from('clinic_domains')
      .select('*')
      .eq('id', domainId)
      .eq('organization_id', organizationId)
      .limit(1)
      .maybeSingle();

    if (!domRow) {
      return jsonResponse({ error: 'Domínio não localizado.' }, 404);
    }

    if (action === 'toggle_domain_status') {
      const nextActive = !domRow.is_active;
      const nextLifecycle = !nextActive
        ? 'DISABLED'
        : domRow.is_verified && domRow.ssl_status === 'active'
          ? 'ACTIVE'
          : domRow.is_verified
            ? 'AWAITING_SSL'
            : 'AWAITING_DNS';

      const { data: updatedDom, error: updErr } = await adminClient
        .from('clinic_domains')
        .update({
          is_active: nextActive,
          lifecycle_status: nextLifecycle,
          updated_at: new Date().toISOString(),
        })
        .eq('id', domRow.id)
        .select('*')
        .maybeSingle();

      if (updErr) {
        return jsonResponse({ error: updErr.message }, 500);
      }

      await adminClient.from('clinic_domain_events').insert({
        organization_id: organizationId,
        clinic_domain_id: domRow.id,
        domain: domRow.domain,
        actor_user_id: authCheck.userId,
        event_type: nextActive ? 'domain_enabled' : 'domain_disabled',
        previous_status: domRow.lifecycle_status,
        new_status: nextLifecycle,
      });

      return jsonResponse({ success: true, domain: updatedDom });
    }

    if (domRow.is_subdomain) {
      return jsonResponse({
        error: 'O subdomínio automático NexClin não pode ser removido; utilize a edição de slug para alterá-lo.',
      }, 400);
    }

    await syncVercelProjectDomain('remove', String(domRow.domain));

    const { error: delErr } = await adminClient
      .from('clinic_domains')
      .delete()
      .eq('id', domRow.id)
      .eq('organization_id', organizationId);

    if (delErr) {
      return jsonResponse({ error: delErr.message }, 500);
    }

    await adminClient
      .from('websites')
      .update({
        custom_domain: null,
        primary_domain_mode: 'subdomain',
        updated_at: new Date().toISOString(),
      })
      .eq('organization_id', organizationId)
      .ilike('custom_domain', String(domRow.domain));

    await adminClient.from('clinic_domain_events').insert({
      organization_id: organizationId,
      clinic_domain_id: null,
      domain: domRow.domain,
      actor_user_id: authCheck.userId,
      event_type: 'custom_domain_removed',
      previous_status: domRow.lifecycle_status,
      new_status: 'NOT_CONFIGURED',
    });

    return jsonResponse({ success: true, removedDomain: domRow.domain });
  }

  return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
});
