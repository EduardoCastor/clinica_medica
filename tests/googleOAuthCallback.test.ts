import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';
import { decryptSecretAesGcm, signOAuthState } from '../src/services/googleCalendarCore.ts';

const ROOT = process.cwd();
const NEWTON_ORG_ID = '11111111-1111-4111-8111-111111111111';
const BETA_ORG_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_NEWTON_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADMIN_NEWTON_PROFILE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ADMIN_BETA_USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ADMIN_BETA_PROFILE_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const VIEWONLY_USER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const VIEWONLY_PROFILE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const PATIENT_USER_ID = '99999999-9999-4999-8999-999999999999';
const PATIENT_PROFILE_ID = '88888888-8888-4888-8888-888888888888';

type GoogleOAuthHandlerFactory = (deps?: {
  getEnv?: (key: string) => string | undefined;
  createAdminClient?: (url: string, key: string) => unknown;
  createAuthClient?: (url: string, key: string, authHeader: string) => unknown;
  fetchImpl?: typeof fetch;
  now?: () => number;
}) => (req: Request) => Promise<Response>;

let loadedFactory: GoogleOAuthHandlerFactory | null = null;

async function loadEdgeHandlerFactory(): Promise<GoogleOAuthHandlerFactory> {
  if (loadedFactory) return loadedFactory;

  const entryPath = path.join(ROOT, 'supabase/functions/google-calendar-oauth/index.ts');
  const tmpDir = path.join(ROOT, 'node_modules/.tmp-test-oauth');
  fs.mkdirSync(tmpDir, { recursive: true });
  const outFile = path.join(tmpDir, 'google-calendar-oauth.bundle.mjs');

  await esbuild.build({
    entryPoints: [entryPath],
    outfile: outFile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    plugins: [
      {
        name: 'rewrite-esm-sh',
        setup(build) {
          build.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase\/supabase-js/ }, () => ({
            path: '@supabase/supabase-js',
            external: true,
          }));
        },
      },
    ],
  });

  const mod = (await import(`${pathToFileURL(outFile).href}?t=${Date.now()}`)) as {
    createGoogleOAuthHandler: GoogleOAuthHandlerFactory;
  };
  loadedFactory = mod.createGoogleOAuthHandler;
  return loadedFactory;
}

interface MockDbState {
  organizations: Array<Record<string, unknown>>;
  userProfiles: Array<Record<string, unknown>>;
  userMenuPermissions: Array<Record<string, unknown>>;
  rolePermissions: Array<Record<string, unknown>>;
  clinicDomains: Array<Record<string, unknown>>;
  professionals: Array<Record<string, unknown>>;
  oauthStates: Array<Record<string, unknown>>;
  integrations: Array<Record<string, unknown>>;
  oauthSecrets: Array<Record<string, unknown>>;
  profCalendars: Array<Record<string, unknown>>;
  syncLogs: Array<Record<string, unknown>>;
  protectedRpcCalls: Array<Record<string, unknown>>;
}

function createInitialDb(): MockDbState {
  return {
    organizations: [
      { id: NEWTON_ORG_ID, status: 'active', timezone: 'America/Sao_Paulo' },
      { id: BETA_ORG_ID, status: 'active', timezone: 'America/Sao_Paulo' },
    ],
    userProfiles: [
      {
        id: ADMIN_NEWTON_PROFILE_ID,
        user_id: ADMIN_NEWTON_USER_ID,
        organization_id: NEWTON_ORG_ID,
        role_code: 'clinic_admin',
        is_active: true,
        email: 'admin@drnewtonmureb.com.br',
      },
      {
        id: ADMIN_BETA_PROFILE_ID,
        user_id: ADMIN_BETA_USER_ID,
        organization_id: BETA_ORG_ID,
        role_code: 'clinic_admin',
        is_active: true,
        email: 'contato@clinicabeta.com.br',
      },
      {
        id: VIEWONLY_PROFILE_ID,
        user_id: VIEWONLY_USER_ID,
        organization_id: NEWTON_ORG_ID,
        role_code: 'receptionist',
        is_active: true,
        email: 'recepcao@drnewtonmureb.com.br',
      },
      {
        id: PATIENT_PROFILE_ID,
        user_id: PATIENT_USER_ID,
        organization_id: NEWTON_ORG_ID,
        role_code: 'patient',
        is_active: true,
        email: 'paciente@teste.com.br',
      },
    ],
    userMenuPermissions: [
      {
        user_profile_id: VIEWONLY_PROFILE_ID,
        menu_key: 'settings',
        can_view: true,
        can_edit: false,
        can_admin: false,
        is_custom_override: true,
      },
    ],
    rolePermissions: [
      {
        organization_id: null,
        role_code: 'receptionist',
        menu_key: 'settings',
        can_edit: false,
        can_admin: false,
      },
    ],
    clinicDomains: [
      {
        organization_id: NEWTON_ORG_ID,
        domain: 'app.drnewtonmureb.com.br',
        is_active: true,
      },
    ],
    professionals: [
      {
        id: '10101010-1010-4010-8010-101010101010',
        organization_id: NEWTON_ORG_ID,
        full_name: 'Dr. Newton Mureb',
        is_active: true,
      },
      {
        id: '20202020-2020-4020-8020-202020202020',
        organization_id: NEWTON_ORG_ID,
        full_name: 'Dra. Juliana Mendes',
        is_active: true,
      },
      {
        id: '30303030-3030-4030-8030-303030303030',
        organization_id: BETA_ORG_ID,
        full_name: 'Dr. Carlos Silva',
        is_active: true,
      },
    ],
    oauthStates: [],
    integrations: [],
    oauthSecrets: [],
    profCalendars: [],
    syncLogs: [],
    protectedRpcCalls: [],
  };
}

function getTableRows(db: MockDbState, table: string): Array<Record<string, unknown>> {
  switch (table) {
    case 'organizations':
      return db.organizations;
    case 'user_profiles':
      return db.userProfiles;
    case 'user_menu_permissions':
      return db.userMenuPermissions;
    case 'role_permissions':
      return db.rolePermissions;
    case 'clinic_domains':
      return db.clinicDomains;
    case 'professionals':
      return db.professionals;
    case 'google_calendar_oauth_states':
      return db.oauthStates;
    case 'google_calendar_integrations':
      return db.integrations;
    case 'google_calendar_oauth_secrets':
      return db.oauthSecrets;
    case 'professional_google_calendars':
      return db.profCalendars;
    case 'google_calendar_sync_logs':
      return db.syncLogs;
    default:
      throw new Error(`Unexpected table in test mock: ${table}`);
  }
}

class MockQueryBuilder {
  private filters: Array<(row: Record<string, unknown>) => boolean> = [];
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private payload: Record<string, unknown> | Array<Record<string, unknown>> | null = null;
  private conflictCols: string[] = [];

  constructor(private db: MockDbState, private table: string) {}

  select() {
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((row) => row[col] === val);
    return this;
  }

  or(expr: string) {
    // Handles `organization_id.is.null,organization_id.eq.<uuid>`
    const parts = expr.split(',');
    this.filters.push((row) =>
      parts.some((p) => {
        if (p.endsWith('.is.null')) {
          const col = p.replace('.is.null', '');
          return row[col] == null;
        }
        const eqIdx = p.indexOf('.eq.');
        if (eqIdx > 0) {
          const col = p.slice(0, eqIdx);
          const val = p.slice(eqIdx + 4);
          return String(row[col] || '') === val;
        }
        return false;
      })
    );
    return this;
  }

  order() {
    return this;
  }

  limit() {
    return this;
  }

  insert(data: Record<string, unknown> | Array<Record<string, unknown>>) {
    this.op = 'insert';
    this.payload = data;
    return this.execute();
  }

  update(data: Record<string, unknown>) {
    this.op = 'update';
    this.payload = data;
    return this;
  }

  upsert(data: Record<string, unknown>, opts?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = data;
    this.conflictCols = (opts?.onConflict || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return this.execute();
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  private applyFilters(rows: Array<Record<string, unknown>>) {
    return rows.filter((r) => this.filters.every((fn) => fn(r)));
  }

  private execute(): Promise<{ data: unknown; error: null | { message: string } }> {
    const rows = getTableRows(this.db, this.table);

    if (this.op === 'select') {
      return Promise.resolve({ data: this.applyFilters(rows), error: null });
    }

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload!];
      for (const item of items) {
        rows.push({ id: item.id || crypto.randomUUID(), ...item });
      }
      return Promise.resolve({ data: items, error: null });
    }

    if (this.op === 'update') {
      const matched = this.applyFilters(rows);
      for (const row of matched) {
        Object.assign(row, this.payload);
      }
      return Promise.resolve({ data: matched, error: null });
    }

    if (this.op === 'upsert') {
      const item = this.payload as Record<string, unknown>;
      const existing = rows.find((r) =>
        this.conflictCols.every((c) => r[c] !== undefined && r[c] === item[c])
      );
      if (existing) {
        Object.assign(existing, item);
      } else {
        rows.push({ id: item.id || crypto.randomUUID(), ...item });
      }
      return Promise.resolve({ data: item, error: null });
    }

    if (this.op === 'delete') {
      const remaining = rows.filter((r) => !this.filters.every((fn) => fn(r)));
      rows.length = 0;
      rows.push(...remaining);
      return Promise.resolve({ data: null, error: null });
    }

    return Promise.resolve({ data: null, error: null });
  }

  maybeSingle() {
    const rows = this.applyFilters(getTableRows(this.db, this.table));
    return Promise.resolve({ data: rows[0] || null, error: null });
  }

  then<TResult1 = { data: unknown; error: null | { message: string } }>(
    onfulfilled?: ((value: { data: unknown; error: null | { message: string } }) => TResult1 | PromiseLike<TResult1>) | null
  ) {
    return this.execute().then(onfulfilled);
  }
}

function createHarness(options?: {
  tokenFail?: boolean;
  tokenErrorPayload?: Record<string, unknown>;
  omitRefreshToken?: boolean;
  nowMs?: () => number;
}) {
  const db = createInitialDb();
  let currentNow = Date.now();
  const nowFn = options?.nowMs || (() => currentNow);

  const env: Record<string, string> = {
    SUPABASE_URL: 'https://ihebxlhbrihgzrjvwdwb.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key-test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-test',
    GOOGLE_OAUTH_CLIENT_ID: 'client-id-test.apps.googleusercontent.com',
    GOOGLE_OAUTH_CLIENT_SECRET: 'GOCSPX-super-secret-client-test',
    GOOGLE_TOKENS_ENCRYPTION_KEY: 'nexclin-master-encryption-key-32bytes',
    GOOGLE_OAUTH_STATE_SECRET: 'nexclin-state-hmac-secret-key-32bytes',
    GOOGLE_OAUTH_REDIRECT_URI:
      'https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth',
    APP_URL: 'https://app.nexclin.com.br',
  };

  const tokenToUser: Record<string, { id: string; email: string }> = {
    'jwt-newton-admin': { id: ADMIN_NEWTON_USER_ID, email: 'admin@drnewtonmureb.com.br' },
    'jwt-beta-admin': { id: ADMIN_BETA_USER_ID, email: 'contato@clinicabeta.com.br' },
    'jwt-viewonly': { id: VIEWONLY_USER_ID, email: 'recepcao@drnewtonmureb.com.br' },
    'jwt-patient': { id: PATIENT_USER_ID, email: 'paciente@teste.com.br' },
  };

  const fetchCalls: Array<{ url: string; method: string; body?: string }> = [];
  const createdGoogleCalendars: Array<{ summary: string }> = [];
  let forceTokenFail = Boolean(options?.tokenFail);
  let forceRefreshInvalidGrant = false;
  let forceRefreshServerError = false;
  let forceTokenNetworkError = false;
  const nonceLocks = new Map<string, Promise<void>>();

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    fetchCalls.push({ url, method, body });

    if (url === 'https://oauth2.googleapis.com/token') {
      if (forceTokenNetworkError) {
        throw new Error('ECONNRESET: transient upstream Google outage');
      }
      if (forceRefreshServerError && body?.includes('grant_type=refresh_token')) {
        return new Response(
          JSON.stringify({
            error: 'temporarily_unavailable',
            error_description: 'Google OAuth backend returned HTTP 503.',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (forceRefreshInvalidGrant && body?.includes('grant_type=refresh_token')) {
        return new Response(
          JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Token has been expired or revoked.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (forceTokenFail) {
        return new Response(
          JSON.stringify(
            options?.tokenErrorPayload || {
              error: 'invalid_grant',
              error_description: 'Malformed auth code.',
            }
          ),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const isNewton = !body?.includes('code=code-beta');
      return new Response(
        JSON.stringify({
          access_token: isNewton ? 'ya29.ACCESS_NEWTON_TEST' : 'ya29.ACCESS_BETA_TEST',
          ...(options?.omitRefreshToken
            ? {}
            : { refresh_token: isNewton ? '1//0gREFRESH_NEWTON' : '1//0gREFRESH_BETA' }),
          expires_in: 3600,
          scope: 'https://www.googleapis.com/auth/calendar openid',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
      const auth = String((init?.headers as Record<string, string>)?.Authorization || '');
      const isBeta = auth.includes('ACCESS_BETA_TEST');
      return new Response(
        JSON.stringify({
          id: isBeta ? 'sub-beta-1' : 'sub-newton-1',
          email: isBeta ? 'contato@clinicabeta.com.br' : 'admin@drnewtonmureb.com.br',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://www.googleapis.com/calendar/v3/users/me/calendarList')) {
      const auth = String((init?.headers as Record<string, string>)?.Authorization || '');
      const isBeta = auth.includes('ACCESS_BETA_TEST');
      return new Response(
        JSON.stringify({
          items: isBeta
            ? [{ id: 'beta-primary', summary: 'Agenda Geral', primary: true }]
            : [{ id: 'newton-agenda-clinica-id', summary: 'AGENDA CLÍNICA', primary: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://www.googleapis.com/calendar/v3/calendars' && method === 'POST') {
      const parsed = JSON.parse(body || '{}') as { summary?: string; timeZone?: string };
      createdGoogleCalendars.push({ summary: String(parsed.summary || '') });
      return new Response(
        JSON.stringify({
          id: `created-cal-${createdGoogleCalendars.length}`,
          summary: parsed.summary,
          timeZone: parsed.timeZone || 'America/Sao_Paulo',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ error: `Unexpected URL: ${url}` }), { status: 404 });
  };

  const adminClient = {
    from: (table: string) => new MockQueryBuilder(db, table),
    rpc: async (fnName: string, args: Record<string, unknown>) => {
      if (fnName === 'medsync_consume_google_oauth_state') {
        const nonce = String(args.p_state_nonce || '').trim();
        const orgId = String(args.p_organization_id || '').trim();
        const userId = String(args.p_user_id || '').trim();

        const prevLock = nonceLocks.get(nonce) || Promise.resolve();
        let releaseLock!: () => void;
        const currentLock = new Promise<void>((resolve) => {
          releaseLock = resolve;
        });
        nonceLocks.set(nonce, prevLock.then(() => currentLock));
        await prevLock;

        try {
          // Pequeno atraso assíncrono para simular transação real sob FOR UPDATE
          await new Promise((r) => setTimeout(r, 10));
          const row = db.oauthStates.find((s) => s.state_nonce === nonce);
          if (!row) {
            return {
              data: { valid: false, error_code: 'STATE_NOT_FOUND', message: 'Sessão de autorização OAuth não encontrada ou já descartada.' },
              error: null,
            };
          }
          if (row.organization_id !== orgId) {
            return {
              data: { valid: false, error_code: 'STATE_ORG_MISMATCH', message: 'Contexto organizacional do OAuth não corresponde à solicitação original.' },
              error: null,
            };
          }
          if (row.user_id !== userId) {
            return {
              data: { valid: false, error_code: 'STATE_USER_MISMATCH', message: 'Usuário da sessão OAuth não corresponde ao iniciador.' },
              error: null,
            };
          }
          if (row.status !== 'pending') {
            return {
              data: { valid: false, error_code: 'STATE_REUSED', message: 'Esta solicitação de autorização Google já foi utilizada ou encerrada. Inicie uma nova conexão.' },
              error: null,
            };
          }
          if (new Date(String(row.expires_at)).getTime() <= nowFn()) {
            row.status = 'expired';
            row.error_code = 'STATE_EXPIRED';
            return {
              data: { valid: false, error_code: 'STATE_EXPIRED', message: 'Sessão de autorização OAuth expirada.' },
              error: null,
            };
          }
          row.status = 'consumed';
          row.consumed_at = new Date(nowFn()).toISOString();
          return {
            data: {
              valid: true,
              state_id: row.id,
              organization_id: row.organization_id,
              user_id: row.user_id,
              profile_id: row.profile_id,
              expected_email: row.expected_email,
              return_origin: row.return_origin,
            },
            error: null,
          };
        } finally {
          releaseLock();
        }
      }

      if (fnName === 'medsync_link_protected_newton_mureb_calendar') {
        db.protectedRpcCalls.push(args);
        const existingIdx = db.profCalendars.findIndex(
          (c) =>
            c.organization_id === args.p_organization_id &&
            c.professional_id === args.p_professional_id
        );
        const record = {
          organization_id: args.p_organization_id,
          professional_id: args.p_professional_id,
          calendar_id: args.p_calendar_id,
          calendar_name: args.p_calendar_name,
          google_account_email: args.p_google_account_email,
          is_primary_calendar: true,
          is_protected_mapping: true,
          sync_status: 'synced',
        };
        if (existingIdx >= 0) db.profCalendars[existingIdx] = record;
        else db.profCalendars.push(record);
        return { data: { ok: true }, error: null };
      }

      throw new Error(`Unexpected RPC: ${fnName}`);
    },
  };

  const createAuthClient = (_url: string, _anon: string, authHeader: string) => ({
    auth: {
      getUser: async (token?: string) => {
        const clean = (token || authHeader.replace(/^Bearer\s+/i, '')).trim();
        const found = tokenToUser[clean];
        if (!found) {
          return { data: { user: null }, error: { message: 'invalid JWT' } };
        }
        return { data: { user: { id: found.id, email: found.email } }, error: null };
      },
    },
  });

  return {
    db,
    env,
    fetchCalls,
    createdGoogleCalendars,
    adminClient,
    setNow: (val: number) => {
      currentNow = val;
    },
    setTokenFail: (val: boolean) => {
      forceTokenFail = val;
    },
    setRefreshInvalidGrant: (val: boolean) => {
      forceRefreshInvalidGrant = val;
    },
    setRefreshServerError: (val: boolean) => {
      forceRefreshServerError = val;
    },
    setTokenNetworkError: (val: boolean) => {
      forceTokenNetworkError = val;
    },
    getHandler: async () => {
      const factory = await loadEdgeHandlerFactory();
      return factory({
        getEnv: (k) => env[k],
        createAdminClient: () => adminClient as never,
        createAuthClient: createAuthClient as never,
        fetchImpl: mockFetch,
        now: nowFn,
      });
    },
  };
}

function makeStartOAuthReq(body: Record<string, unknown>, jwt?: string): Request {
  return new Request('https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
    },
    body: JSON.stringify({ action: 'start_oauth', ...body }),
  });
}

test('Cenário 1: start_oauth com usuário administrativo autenticado gera authUrl e persiste state_nonce único', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const res = await handler(
    makeStartOAuthReq(
      {
        organizationId: NEWTON_ORG_ID,
        googleAccountEmail: 'admin@drnewtonmureb.com.br',
        returnOrigin: 'https://app.nexclin.com.br',
      },
      'jwt-newton-admin'
    )
  );

  assert.equal(res.status, 200);
  const data = (await res.json()) as { success: boolean; authUrl: string; redirectUri: string };
  assert.equal(data.success, true);
  assert.equal(
    data.redirectUri,
    'https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth'
  );

  const authUrl = new URL(data.authUrl);
  assert.equal(authUrl.origin, 'https://accounts.google.com');
  assert.ok(authUrl.searchParams.get('state'));
  assert.equal(harness.db.oauthStates.length, 1);
  assert.equal(harness.db.oauthStates[0].status, 'pending');
  assert.equal(harness.db.oauthStates[0].organization_id, NEWTON_ORG_ID);
});

test('Cenário 2: start_oauth sem token é rejeitado com HTTP 401', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const res = await handler(
    makeStartOAuthReq({
      organizationId: NEWTON_ORG_ID,
      returnOrigin: 'https://app.nexclin.com.br',
    })
  );

  assert.equal(res.status, 401);
  assert.equal(harness.db.oauthStates.length, 0);
});

test('Cenário 3: start_oauth com JWT inválido/expirado é rejeitado com HTTP 401', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const res = await handler(
    makeStartOAuthReq(
      {
        organizationId: NEWTON_ORG_ID,
        returnOrigin: 'https://app.nexclin.com.br',
      },
      'jwt-expired-or-forged'
    )
  );

  assert.equal(res.status, 401);
  assert.equal(harness.db.oauthStates.length, 0);
});

test('Cenário 4: start_oauth por usuário sem permissão, perfil patient ou de outra clínica é bloqueado com HTTP 403', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const resViewOnly = await handler(
    makeStartOAuthReq({ organizationId: NEWTON_ORG_ID }, 'jwt-viewonly')
  );
  assert.equal(resViewOnly.status, 403);

  const resPatient = await handler(
    makeStartOAuthReq({ organizationId: NEWTON_ORG_ID }, 'jwt-patient')
  );
  assert.equal(resPatient.status, 403);

  const resCrossTenant = await handler(
    makeStartOAuthReq({ organizationId: NEWTON_ORG_ID }, 'jwt-beta-admin')
  );
  assert.equal(resCrossTenant.status, 403);
  assert.equal(harness.db.oauthStates.length, 0);
});

test('Cenário 5: callback GET sem Authorization header com code e state válidos conclui OAuth e config.toml desabilita verify_jwt', async () => {
  const configToml = fs.readFileSync(path.join(ROOT, 'supabase/config.toml'), 'utf8');
  assert.match(configToml, /project_id\s*=\s*"ihebxlhbrihgzrjvwdwb"/);
  assert.match(configToml, /\[functions\.google-calendar-oauth\]\s*[\r\n]+verify_jwt\s*=\s*false/);

  const harness = createHarness();
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq(
      {
        organizationId: BETA_ORG_ID,
        googleAccountEmail: 'contato@clinicabeta.com.br',
        returnOrigin: 'https://app.nexclin.com.br',
      },
      'jwt-beta-admin'
    )
  );
  const startJson = (await startRes.json()) as { authUrl: string };
  const stateParam = new URL(startJson.authUrl).searchParams.get('state')!;

  const callbackReq = new Request(
    `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
      stateParam
    )}`,
    { method: 'GET' }
  );

  const callbackRes = await handler(callbackReq);
  assert.equal(callbackRes.status, 200);
  const html = await callbackRes.text();
  assert.match(html, /Google Agenda conectado com sucesso/);
  assert.equal(html.includes('UNAUTHORIZED_NO_AUTH_HEADER'), false);
  assert.equal(harness.db.oauthStates[0].status, 'consumed');
  assert.equal(harness.db.integrations[0].connection_status, 'connected');
});

test('Cenário 6: callback GET com state ausente é rejeitado com HTTP 400 sem trocar código com Google', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const res = await handler(
    new Request(
      'https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=4/fake-code',
      { method: 'GET' }
    )
  );

  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /state OAuth ausente/i);
  assert.equal(harness.fetchCalls.length, 0);
});

test('Cenário 7: callback GET com state adulterado/assinatura inválida é rejeitado antes de qualquer troca com Google', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const startJson = (await startRes.json()) as { authUrl: string };
  const stateParam = new URL(startJson.authUrl).searchParams.get('state')!;
  const tampered = `${stateParam.slice(0, -4)}AAAA`;

  const res = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
        tampered
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /Assinatura do state OAuth inválida/);
  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(harness.db.oauthStates[0].status, 'pending');
});

test('Cenário 8: callback GET com state expirado é rejeitado antes de qualquer troca com Google', async () => {
  let fakeNow = 1_700_000_000_000;
  const harness = createHarness({ nowMs: () => fakeNow });
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const startJson = (await startRes.json()) as { authUrl: string };
  const stateParam = new URL(startJson.authUrl).searchParams.get('state')!;

  // Avança 16 minutos (além do TTL de 15 minutos)
  fakeNow += 16 * 60 * 1000;

  const res = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
        stateParam
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /expirada/i);
  assert.equal(harness.fetchCalls.length, 0);
});

test('Cenário 9: replay attack com state já consumido é bloqueado sem chamar Google e preserva conexão ativa', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateParam = new URL(((await startRes.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const callbackUrl = `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
    stateParam
  )}`;

  const firstRes = await handler(new Request(callbackUrl, { method: 'GET' }));
  assert.equal(firstRes.status, 200);
  const callsAfterFirst = harness.fetchCalls.length;
  assert.ok(callsAfterFirst > 0);

  const replayRes = await handler(new Request(callbackUrl, { method: 'GET' }));
  assert.equal(replayRes.status, 400);
  const replayHtml = await replayRes.text();
  assert.match(replayHtml, /já foi utilizada/i);
  assert.equal(harness.fetchCalls.length, callsAfterFirst);
  assert.equal(harness.db.integrations[0].connection_status, 'connected');
});

test('Cenário 10: cancelamento de autorização (error=access_denied) com conexão inexistente registra cancelamento sem marcar como revoked', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateParam = new URL(((await startRes.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;

  const res = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?error=access_denied&state=${encodeURIComponent(
        stateParam
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /cancelada/i);
  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(harness.db.integrations[0].connection_status, 'disconnected');
  assert.equal(harness.db.integrations[0].oauth_status, 'pending');
  assert.notEqual(harness.db.integrations[0].oauth_status, 'revoked');
  assert.equal(harness.db.oauthStates[0].status, 'failed');
  assert.equal(harness.db.syncLogs[0].action, 'oauth_consent_cancelled');
});

test('Cenário 11: callback GET com code ausente registra erro e rejeita antes de chamar /token', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateParam = new URL(((await startRes.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;

  const res = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?state=${encodeURIComponent(
        stateParam
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /Código de autorização do Google não informado/);
  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(harness.db.integrations[0].connection_status, 'error');
});

test('Cenário 12: falha no token endpoint do Google trata erro sem expor code, client_secret ou chaves', async () => {
  const harness = createHarness({ tokenFail: true });
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateParam = new URL(((await startRes.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;

  const res = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-secret-4/xyz&state=${encodeURIComponent(
        stateParam
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /Malformed auth code/);
  assert.equal(html.includes(harness.env.GOOGLE_OAUTH_CLIENT_SECRET), false);
  assert.equal(html.includes(harness.env.GOOGLE_TOKENS_ENCRYPTION_KEY), false);
  assert.equal(html.includes('code-beta-secret-4/xyz'), false);
  assert.equal(harness.db.integrations[0].connection_status, 'error');
});

test('Cenário 13: tokens são criptografados com AES-256-GCM e isolados em tabela service_role-only', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateParam = new URL(((await startRes.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;

  const res = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
        stateParam
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(res.status, 200);

  const secretRow = harness.db.oauthSecrets[0];
  assert.ok(secretRow);
  assert.notEqual(secretRow.encrypted_refresh_token, '1//0gREFRESH_BETA');
  assert.notEqual(secretRow.encrypted_access_token, 'ya29.ACCESS_BETA_TEST');
  assert.notEqual(secretRow.encryption_iv, secretRow.access_token_iv);

  const decryptedRefresh = await decryptSecretAesGcm(
    String(secretRow.encrypted_refresh_token),
    String(secretRow.encryption_iv),
    harness.env.GOOGLE_TOKENS_ENCRYPTION_KEY
  );
  assert.equal(decryptedRefresh, '1//0gREFRESH_BETA');

  const statesMigration = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261210000000_google_oauth_single_use_states.sql'),
    'utf8'
  );
  assert.match(
    statesMigration,
    /REVOKE ALL ON TABLE public\.google_calendar_oauth_states FROM PUBLIC, anon, authenticated/
  );
  assert.match(
    statesMigration,
    /REVOKE ALL ON FUNCTION public\.medsync_consume_google_oauth_state\(TEXT, UUID, UUID\) FROM PUBLIC, anon, authenticated/
  );
});

test('Cenário 14: multi-tenancy preserva AGENDA CLÍNICA (Dr. Newton Mureb), isola clínicas e bloqueia open redirect', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  // Tenta passar returnOrigin malicioso — deve cair no fallback https://app.nexclin.com.br
  const startNewton = await handler(
    makeStartOAuthReq(
      {
        organizationId: NEWTON_ORG_ID,
        googleAccountEmail: 'admin@drnewtonmureb.com.br',
        returnOrigin: 'https://evil-phishing.example.com',
      },
      'jwt-newton-admin'
    )
  );
  const newtonState = new URL(((await startNewton.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbNewton = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-newton-ok&state=${encodeURIComponent(
        newtonState
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(cbNewton.status, 200);
  const htmlNewton = await cbNewton.text();
  assert.equal(htmlNewton.includes('evil-phishing.example.com'), false);
  assert.match(htmlNewton, /https:\/\/app\.nexclin\.com\.br/);
  assert.equal(htmlNewton.includes('code-newton-ok'), false);
  assert.equal(htmlNewton.includes('ya29.ACCESS_NEWTON_TEST'), false);

  // Dr. Newton Mureb preservado em AGENDA CLÍNICA e Dra. Juliana recebeu nova agenda individual
  assert.equal(harness.db.protectedRpcCalls.length, 1);
  assert.equal(harness.db.protectedRpcCalls[0].p_calendar_name, 'AGENDA CLÍNICA');
  assert.ok(harness.createdGoogleCalendars.some((c) => c.summary === 'AGENDA - DRA. JULIANA MENDES'));
  assert.equal(
    harness.createdGoogleCalendars.some((c) => c.summary.includes('NEWTON MUREB')),
    false
  );

  // Segunda clínica conecta de forma independente sem cruzar dados
  const startBeta = await handler(
    makeStartOAuthReq(
      {
        organizationId: BETA_ORG_ID,
        googleAccountEmail: 'contato@clinicabeta.com.br',
        returnOrigin: 'https://app.nexclin.com.br',
      },
      'jwt-beta-admin'
    )
  );
  const betaState = new URL(((await startBeta.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbBeta = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
        betaState
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(cbBeta.status, 200);
  assert.equal(harness.db.integrations.length, 2);
  assert.equal(harness.db.oauthSecrets.length, 2);
});

test('Cenário 15: frontend limpa URL pós-retorno sem duplicar estado e nunca expõe segredos ou projeto incorreto', () => {
  const settingsTsx = fs.readFileSync(path.join(ROOT, 'src/modules/clinic/ClinicSettings.tsx'), 'utf8');
  const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  const oauthFn = fs.readFileSync(
    path.join(ROOT, 'supabase/functions/google-calendar-oauth/index.ts'),
    'utf8'
  );
  const configToml = fs.readFileSync(path.join(ROOT, 'supabase/config.toml'), 'utf8');

  assert.match(settingsTsx, /window\.history\.replaceState/);
  assert.match(settingsTsx, /gcal_oauth/);
  assert.match(settingsTsx, /visibilitychange/);
  assert.match(appTsx, /gcal_tab/);
  assert.equal(/window\.(open|alert)\s*\(/i.test(settingsTsx), false);
  assert.equal(/GOOGLE_OAUTH_CLIENT_SECRET|GOOGLE_TOKENS_ENCRYPTION_KEY/.test(settingsTsx), false);
  assert.equal(/knmzzndugadmklzzgtaa/.test(oauthFn), false);
  assert.equal(/knmzzndugadmklzzgtaa/.test(configToml), false);
});

test('Cenário 16: cancelamento (error=access_denied) com conexão ativa preserva status, tokens criptografados e AGENDA CLÍNICA', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  // 1. Conecta Clínica Dr. Newton Mureb primeiro
  const initialStart = await handler(
    makeStartOAuthReq(
      {
        organizationId: NEWTON_ORG_ID,
        googleAccountEmail: 'admin@drnewtonmureb.com.br',
        returnOrigin: 'https://app.drnewtonmureb.com.br',
      },
      'jwt-newton-admin'
    )
  );
  const initialState = new URL(((await initialStart.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const initialCb = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-newton-ok&state=${encodeURIComponent(
        initialState
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(initialCb.status, 200);

  const originalCipherRefresh = harness.db.oauthSecrets[0].encrypted_refresh_token;
  const originalCalendarsSnapshot = JSON.stringify(harness.db.profCalendars);

  // 2. Inicia reautorização e usuário cancela no Google (access_denied)
  const reconnectStart = await handler(
    makeStartOAuthReq(
      {
        organizationId: NEWTON_ORG_ID,
        googleAccountEmail: 'admin@drnewtonmureb.com.br',
        returnOrigin: 'https://app.drnewtonmureb.com.br',
      },
      'jwt-newton-admin'
    )
  );
  const reconnectState = new URL(((await reconnectStart.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cancelRes = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?error=access_denied&state=${encodeURIComponent(
        reconnectState
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(cancelRes.status, 400);
  const cancelHtml = await cancelRes.text();
  assert.match(cancelHtml, /conexão ativa existente da clínica foi preservada/i);
  assert.match(cancelHtml, /https:\/\/app\.drnewtonmureb\.com\.br/);
  assert.equal(harness.db.integrations[0].connection_status, 'connected');
  assert.equal(harness.db.integrations[0].oauth_status, 'authorized');
  assert.equal(harness.db.oauthSecrets[0].encrypted_refresh_token, originalCipherRefresh);
  assert.equal(JSON.stringify(harness.db.profCalendars), originalCalendarsSnapshot);
  assert.ok(harness.db.syncLogs.some((l) => l.action === 'oauth_reconnect_cancelled' && l.status === 'warning'));
});

test('Cenário 17: diferenciação estrita entre cancelamento de consentimento, falha técnica e revogação efetiva', async () => {
  // 1. Falha técnica do Google (error=server_error) em clínica sem conexão -> error / error
  const harnessTech = createHarness();
  const handlerTech = await harnessTech.getHandler();
  const s1 = await handlerTech(makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin'));
  const st1 = new URL(((await s1.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbTech = await handlerTech(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?error=server_error&state=${encodeURIComponent(
        st1
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(cbTech.status, 400);
  assert.equal(harnessTech.db.integrations[0].connection_status, 'error');
  assert.equal(harnessTech.db.integrations[0].oauth_status, 'error');

  // 2. Revogação efetiva (invalid_grant no refresh_token em test_connection) -> revoked / revoked
  const harnessRevoke = createHarness();
  const handlerRevoke = await harnessRevoke.getHandler();
  const s2 = await handlerRevoke(makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin'));
  const st2 = new URL(((await s2.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbOk = await handlerRevoke(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
        st2
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(cbOk.status, 200);

  harnessRevoke.setRefreshInvalidGrant(true);
  const testRes = await handlerRevoke(
    new Request('https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer jwt-beta-admin',
      },
      body: JSON.stringify({ action: 'test_connection', organizationId: BETA_ORG_ID }),
    })
  );
  assert.equal(testRes.status, 400);
  assert.equal(harnessRevoke.db.integrations[0].connection_status, 'revoked');
  assert.equal(harnessRevoke.db.integrations[0].oauth_status, 'revoked');
});

test('Cenário 18: falha de token exchange durante reautorização preserva conexão ativa, tokens e AGENDA CLÍNICA', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const start1 = await handler(
    makeStartOAuthReq(
      { organizationId: NEWTON_ORG_ID, googleAccountEmail: 'admin@drnewtonmureb.com.br' },
      'jwt-newton-admin'
    )
  );
  const state1 = new URL(((await start1.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cb1 = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-newton-ok&state=${encodeURIComponent(
        state1
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(cb1.status, 200);

  const originalSecret = harness.db.oauthSecrets[0].encrypted_refresh_token;
  const originalCalendars = JSON.stringify(harness.db.profCalendars);

  // Simula falha no token endpoint durante reautorização
  harness.setTokenFail(true);
  const start2 = await handler(
    makeStartOAuthReq(
      { organizationId: NEWTON_ORG_ID, googleAccountEmail: 'admin@drnewtonmureb.com.br' },
      'jwt-newton-admin'
    )
  );
  const state2 = new URL(((await start2.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbFail = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=broken-code&state=${encodeURIComponent(
        state2
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(cbFail.status, 400);
  const failHtml = await cbFail.text();
  assert.match(failHtml, /conexão ativa existente da clínica foi preservada/i);
  assert.equal(harness.db.integrations[0].connection_status, 'connected');
  assert.equal(harness.db.integrations[0].oauth_status, 'authorized');
  assert.equal(harness.db.oauthSecrets[0].encrypted_refresh_token, originalSecret);
  assert.equal(JSON.stringify(harness.db.profCalendars), originalCalendars);
});

test('Cenário 19: duas requisições simultâneas tentando consumir o mesmo state permitem apenas 1 conexão e bloqueiam a concorrente', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startRes = await handler(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateParam = new URL(((await startRes.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const callbackUrl = `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
    stateParam
  )}`;

  const [resA, resB] = await Promise.all([
    handler(new Request(callbackUrl, { method: 'GET' })),
    handler(new Request(callbackUrl, { method: 'GET' })),
  ]);

  const statuses = [resA.status, resB.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 400]);

  const tokenCalls = harness.fetchCalls.filter((c) => c.url === 'https://oauth2.googleapis.com/token');
  assert.equal(tokenCalls.length, 1);
  assert.equal(harness.db.oauthStates[0].status, 'consumed');
});

test('Cenário 20: tentativa de consumo cruzado entre organizações é bloqueada com STATE_ORG_MISMATCH sem consumir state', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startNewton = await handler(
    makeStartOAuthReq({ organizationId: NEWTON_ORG_ID }, 'jwt-newton-admin')
  );
  assert.equal(startNewton.status, 200);
  const nonce = String(harness.db.oauthStates[0].state_nonce);

  // Simula tentativa de consumo do nonce da Clínica Newton usando BETA_ORG_ID
  const rpcRes = await harness.adminClient.rpc('medsync_consume_google_oauth_state', {
    p_state_nonce: nonce,
    p_organization_id: BETA_ORG_ID,
    p_user_id: ADMIN_NEWTON_USER_ID,
  });

  assert.equal((rpcRes.data as Record<string, unknown>).valid, false);
  assert.equal((rpcRes.data as Record<string, unknown>).error_code, 'STATE_ORG_MISMATCH');
  assert.equal(harness.db.oauthStates[0].status, 'pending');
});

test('Cenário 21: privilégios SQL da tabela e RPC bloqueiam anon e authenticated e restringem execução a service_role', () => {
  const migrationSql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261210000000_google_oauth_single_use_states.sql'),
    'utf8'
  );

  assert.match(migrationSql, /ALTER TABLE public\.google_calendar_oauth_states ENABLE ROW LEVEL SECURITY;/);
  assert.match(
    migrationSql,
    /REVOKE ALL ON TABLE public\.google_calendar_oauth_states FROM PUBLIC, anon, authenticated;/
  );
  assert.match(migrationSql, /GRANT ALL ON TABLE public\.google_calendar_oauth_states TO service_role;/);
  assert.match(
    migrationSql,
    /REVOKE ALL ON FUNCTION public\.medsync_consume_google_oauth_state\(TEXT, UUID, UUID\) FROM PUBLIC, anon, authenticated;/
  );
  assert.match(
    migrationSql,
    /GRANT EXECUTE ON FUNCTION public\.medsync_consume_google_oauth_state\(TEXT, UUID, UUID\) TO service_role;/
  );
  assert.match(migrationSql, /SECURITY DEFINER/);
  assert.match(migrationSql, /SET search_path = public/);
  assert.equal(/CREATE POLICY .* ON public\.google_calendar_oauth_states/i.test(migrationSql), false);
});

test('Cenário 22: callback com state HMAC válido mas registro inexistente no banco é rejeitado antes de chamar Google /token', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const forgedButSignedState = await signOAuthState(
    {
      organizationId: BETA_ORG_ID,
      userId: ADMIN_BETA_USER_ID,
      returnOrigin: 'https://app.nexclin.com.br',
      nonce: 'nonexistent-nonce-99999999',
      iat: Date.now(),
      exp: Date.now() + 10 * 60 * 1000,
    },
    harness.env.GOOGLE_OAUTH_STATE_SECRET
  );

  const res = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
        forgedButSignedState
      )}`,
      { method: 'GET' }
    )
  );

  assert.equal(res.status, 400);
  const html = await res.text();
  assert.match(html, /não encontrada|inválida/i);
  assert.equal(harness.fetchCalls.length, 0);
});

test('Cenário 23: reutilização do callback após conclusão ou após falha de token exchange é bloqueada sem nova chamada ao Google', async () => {
  // Parte A: Reutilização após falha no token exchange
  const harnessFail = createHarness({ tokenFail: true });
  const handlerFail = await harnessFail.getHandler();

  const startFail = await handlerFail(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateFail = new URL(((await startFail.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbUrlFail = `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=bad-code&state=${encodeURIComponent(
    stateFail
  )}`;

  const firstFail = await handlerFail(new Request(cbUrlFail, { method: 'GET' }));
  assert.equal(firstFail.status, 400);
  assert.equal(harnessFail.fetchCalls.length, 1);
  assert.equal(harnessFail.db.oauthStates[0].status, 'failed');

  const replayAfterFail = await handlerFail(new Request(cbUrlFail, { method: 'GET' }));
  assert.equal(replayAfterFail.status, 400);
  const replayHtml = await replayAfterFail.text();
  assert.match(replayHtml, /já foi utilizada/i);
  assert.equal(harnessFail.fetchCalls.length, 1);

  // Parte B: Reutilização após conclusão bem-sucedida
  const harnessOk = createHarness();
  const handlerOk = await harnessOk.getHandler();
  const startOk = await handlerOk(
    makeStartOAuthReq({ organizationId: BETA_ORG_ID }, 'jwt-beta-admin')
  );
  const stateOk = new URL(((await startOk.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbUrlOk = `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-beta-ok&state=${encodeURIComponent(
    stateOk
  )}`;

  const firstOk = await handlerOk(new Request(cbUrlOk, { method: 'GET' }));
  assert.equal(firstOk.status, 200);
  const countAfterOk = harnessOk.fetchCalls.length;

  const replayAfterOk = await handlerOk(new Request(cbUrlOk, { method: 'GET' }));
  assert.equal(replayAfterOk.status, 400);
  assert.equal(harnessOk.fetchCalls.length, countAfterOk);
});

test('Cenário 24: tentativa de consumo por outro usuário da mesma clínica é bloqueada com STATE_USER_MISMATCH sem consumir state', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  const startNewton = await handler(
    makeStartOAuthReq({ organizationId: NEWTON_ORG_ID }, 'jwt-newton-admin')
  );
  assert.equal(startNewton.status, 200);
  const nonce = String(harness.db.oauthStates[0].state_nonce);

  // Simula tentativa de consumo do nonce iniciado pelo ADMIN_NEWTON_USER_ID usando outro user_id (VIEWONLY_USER_ID)
  const rpcRes = await harness.adminClient.rpc('medsync_consume_google_oauth_state', {
    p_state_nonce: nonce,
    p_organization_id: NEWTON_ORG_ID,
    p_user_id: VIEWONLY_USER_ID,
  });

  assert.equal((rpcRes.data as Record<string, unknown>).valid, false);
  assert.equal((rpcRes.data as Record<string, unknown>).error_code, 'STATE_USER_MISMATCH');
  assert.equal(harness.db.oauthStates[0].status, 'pending');
});

test('Cenário 25: falha técnica (HTTP 503 ou erro de rede) em test_connection ou callback nunca marca integração como revoked e preserva conexão ativa', async () => {
  const harness = createHarness();
  const handler = await harness.getHandler();

  // 1. Conecta Clínica Dr. Newton Mureb primeiro
  const startOk = await handler(
    makeStartOAuthReq(
      { organizationId: NEWTON_ORG_ID, googleAccountEmail: 'admin@drnewtonmureb.com.br' },
      'jwt-newton-admin'
    )
  );
  const stateOk = new URL(((await startOk.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbOk = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-newton-ok&state=${encodeURIComponent(
        stateOk
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(cbOk.status, 200);

  const originalSecret = harness.db.oauthSecrets[0].encrypted_refresh_token;
  const originalCalendars = JSON.stringify(harness.db.profCalendars);

  // 2. Erro de rede na tentativa de reautorização preserva conexão ativa e AGENDA CLÍNICA
  harness.setTokenNetworkError(true);
  const startRetry = await handler(
    makeStartOAuthReq(
      { organizationId: NEWTON_ORG_ID, googleAccountEmail: 'admin@drnewtonmureb.com.br' },
      'jwt-newton-admin'
    )
  );
  const stateRetry = new URL(((await startRetry.json()) as { authUrl: string }).authUrl).searchParams.get('state')!;
  const cbNetErr = await handler(
    new Request(
      `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth?code=code-newton-ok&state=${encodeURIComponent(
        stateRetry
      )}`,
      { method: 'GET' }
    )
  );
  assert.equal(cbNetErr.status, 500);
  assert.equal(harness.db.integrations[0].connection_status, 'connected');
  assert.equal(harness.db.integrations[0].oauth_status, 'authorized');
  assert.equal(harness.db.oauthSecrets[0].encrypted_refresh_token, originalSecret);
  assert.equal(JSON.stringify(harness.db.profCalendars), originalCalendars);

  // 3. Falha técnica HTTP 503 em test_connection marca 'error' (e NUNCA 'revoked')
  harness.setTokenNetworkError(false);
  harness.setRefreshServerError(true);
  const testErrRes = await handler(
    new Request('https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer jwt-newton-admin',
      },
      body: JSON.stringify({ action: 'test_connection', organizationId: NEWTON_ORG_ID }),
    })
  );
  assert.equal(testErrRes.status, 400);
  assert.equal(harness.db.integrations[0].connection_status, 'error');
  assert.equal(harness.db.integrations[0].oauth_status, 'error');
  assert.notEqual(harness.db.integrations[0].connection_status, 'revoked');
  assert.notEqual(harness.db.integrations[0].oauth_status, 'revoked');
});


