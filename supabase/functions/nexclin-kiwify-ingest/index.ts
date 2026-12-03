// Supabase Edge Function: nexclin-kiwify-ingest
// Endpoint dedicado para ingestão segura de eventos Kiwify normalizados pelo n8n.
// Fluxo: Kiwify -> n8n (NexClin - Kiwify - Supabase via n8n) -> nexclin-kiwify-ingest -> medsync_process_kiwify_webhook_event
// Autocontido (sem dependências relativas externas) para compatibilidade integral com CLI, Dashboard e bundler isolado.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

export type NormalizedKiwifyEventType =
  | 'order_approved'
  | 'pix_created'
  | 'billet_created'
  | 'order_rejected'
  | 'subscription_renewed'
  | 'subscription_late'
  | 'subscription_canceled'
  | 'order_refunded'
  | 'chargeback'
  | string;

export interface NormalizedKiwifyWebhookEvent {
  provider: 'kiwify';
  providerEventId: string;
  rawEventType: string;
  eventType: NormalizedKiwifyEventType;
  intentToken: string | null;
  referenceCode: string | null;
  externalOrderId: string | null;
  externalSubscriptionId: string | null;
  kiwifyProductId: string | null;
  kiwifyOfferId: string | null;
  customerEmail: string | null;
  customerName: string | null;
  paymentMethod: string | null;
  paidAmount: number | null;
  currency: string;
  accessUntil: string | null;
  occurredAt: string | null;
}

function timingSafeEqualAscii(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function computeHmacSha256Hex(secret: string, rawBody: string): Promise<string> {
  const keyData = new TextEncoder().encode(secret);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(rawBody));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function computeHmacSha1Hex(secret: string, rawBody: string): Promise<string> {
  const keyData = new TextEncoder().encode(secret);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(rawBody));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function asRecord(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

function pickFirstString(...candidates: unknown[]): string | null {
  for (const item of candidates) {
    if (typeof item === 'string' && item.trim()) {
      return item.trim();
    }
    if (typeof item === 'number' && Number.isFinite(item)) {
      return String(item);
    }
  }
  return null;
}

function roundTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizeKiwifyEventType(rawType: string): NormalizedKiwifyEventType {
  const clean = rawType.trim().toLowerCase();
  if (!clean) return '';

  const map: Record<string, NormalizedKiwifyEventType> = {
    order_approved: 'order_approved',
    compra_aprovada: 'order_approved',
    approved: 'order_approved',
    paid: 'order_approved',
    pix_created: 'pix_created',
    pix_gerado: 'pix_created',
    waiting_payment: 'pix_created',
    billet_created: 'billet_created',
    boleto_gerado: 'billet_created',
    boleto_created: 'billet_created',
    order_rejected: 'order_rejected',
    compra_recusada: 'order_rejected',
    order_refused: 'order_rejected',
    refused: 'order_rejected',
    payment_failed: 'order_rejected',
    subscription_renewed: 'subscription_renewed',
    assinatura_renovada: 'subscription_renewed',
    subscription_late: 'subscription_late',
    assinatura_atrasada: 'subscription_late',
    subscription_overdue: 'subscription_late',
    payment_late: 'subscription_late',
    overdue: 'subscription_late',
    subscription_canceled: 'subscription_canceled',
    subscription_cancelled: 'subscription_canceled',
    assinatura_cancelada: 'subscription_canceled',
    order_refunded: 'order_refunded',
    compra_reembolsada: 'order_refunded',
    refunded: 'order_refunded',
    chargeback: 'chargeback',
    chargedback: 'chargeback',
  };

  return map[clean] || clean;
}

function verifyNexclinIngestSecret(params: {
  providedSecret: string | null | undefined;
  expectedSecret: string | null | undefined;
}): { valid: boolean; reason?: string; status?: number } {
  const expected = (params.expectedSecret || '').trim();
  if (!expected) {
    return {
      valid: false,
      status: 503,
      reason: 'Segredo de ingestão NEXCLIN_KIWIFY_INGEST_SECRET não configurado no servidor Supabase.',
    };
  }

  const provided = (params.providedSecret || '').trim();
  if (!provided) {
    return {
      valid: false,
      status: 401,
      reason: 'Cabeçalho x-nexclin-webhook-secret ausente na requisição.',
    };
  }

  if (!timingSafeEqualAscii(provided, expected)) {
    return {
      valid: false,
      status: 401,
      reason: 'Segredo de ingestão x-nexclin-webhook-secret inválido.',
    };
  }

  return { valid: true };
}

async function verifyOptionalKiwifySignature(params: {
  rawPayloadForSig: string;
  providedSignature: string | null | undefined;
  kiwifySecret?: string | null;
  enforced?: boolean;
}): Promise<{ checked: boolean; valid: boolean; reason?: string }> {
  const secret = (params.kiwifySecret || '').trim();
  const provided = (params.providedSignature || '').trim().toLowerCase().replace(/^sha(1|256)=/, '');

  if (!secret) {
    return { checked: false, valid: !params.enforced };
  }

  if (!provided) {
    return {
      checked: true,
      valid: !params.enforced,
      reason: 'Assinatura Kiwify ausente no payload/cabeçalho.',
    };
  }

  if (/^[a-f0-9]{64}$/.test(provided)) {
    const expected256 = (await computeHmacSha256Hex(secret, params.rawPayloadForSig)).toLowerCase();
    const valid = timingSafeEqualAscii(provided, expected256);
    return { checked: true, valid, reason: valid ? undefined : 'Assinatura HMAC-SHA256 Kiwify divergente.' };
  }

  if (/^[a-f0-9]{40}$/.test(provided)) {
    const expected1 = (await computeHmacSha1Hex(secret, params.rawPayloadForSig)).toLowerCase();
    const valid = timingSafeEqualAscii(provided, expected1);
    return { checked: true, valid, reason: valid ? undefined : 'Assinatura HMAC-SHA1 Kiwify divergente.' };
  }

  return {
    checked: true,
    valid: false,
    reason: 'Formato de assinatura Kiwify não reconhecido.',
  };
}

function parseIsoOrNull(raw: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function extractKiwifyPayloadEnvelope(rawInput: unknown): {
  payload: Record<string, unknown> | null;
  signatureHint: string | null;
  rawBodyForSig: string;
} {
  let root: Record<string, unknown> | null = null;
  if (Array.isArray(rawInput)) {
    root = asRecord(rawInput[0]);
  } else {
    root = asRecord(rawInput);
  }

  if (!root) {
    return { payload: null, signatureHint: null, rawBodyForSig: '' };
  }

  // Suporta envelope estruturado enviado pelo n8n: { payload: {...}, rawBody: "...", signature: "..." }
  // ou { body: {...} } ou o JSON direto da Kiwify
  const nestedPayload =
    asRecord(root.payload) ||
    asRecord(root.kiwifyPayload) ||
    asRecord(root.data) ||
    asRecord(root.body) ||
    root;

  const signatureHint = pickFirstString(
    root.kiwifySignature,
    root.signature,
    nestedPayload?.signature
  );

  const rawBodyForSig =
    typeof root.rawBody === 'string' && root.rawBody.trim()
      ? root.rawBody
      : JSON.stringify(nestedPayload);

  return {
    payload: nestedPayload,
    signatureHint,
    rawBodyForSig,
  };
}

function normalizeKiwifyWebhookPayload(rawInput: unknown): {
  valid: boolean;
  event?: NormalizedKiwifyWebhookEvent;
  rawPayload?: Record<string, unknown>;
  signatureHint?: string | null;
  rawBodyForSig?: string;
  error?: string;
} {
  const { payload, signatureHint, rawBodyForSig } = extractKiwifyPayloadEnvelope(rawInput);
  if (!payload) {
    return { valid: false, error: 'Payload do webhook Kiwify ausente ou em formato inválido.' };
  }

  const orderObj = asRecord(payload.order) || asRecord(payload.Order);
  const subObj = asRecord(payload.Subscription) || asRecord(payload.subscription);
  const subPlanObj = asRecord(subObj?.plan);
  const productObj = asRecord(payload.Product) || asRecord(payload.product);
  const customerObj = asRecord(payload.Customer) || asRecord(payload.customer);
  const commissionsObj = asRecord(payload.Commissions) || asRecord(payload.commissions);
  const trackingObj = asRecord(payload.TrackingParameters) || asRecord(payload.tracking_parameters);
  const paymentObj = asRecord(payload.Payment) || asRecord(payload.payment);

  const rawEventType =
    pickFirstString(
      payload.webhook_event_type,
      payload.event_type,
      payload.event,
      payload.order_status,
      orderObj?.webhook_event_type,
      orderObj?.order_status
    ) || '';

  if (!rawEventType) {
    return { valid: false, error: 'Tipo de evento Kiwify (webhook_event_type / order_status) ausente.' };
  }

  const eventType = normalizeKiwifyEventType(rawEventType);

  const externalOrderId = pickFirstString(
    payload.order_id,
    payload.order_ref,
    orderObj?.order_id,
    orderObj?.order_ref
  );

  const externalSubscriptionId = pickFirstString(
    payload.subscription_id,
    subObj?.id,
    subObj?.subscription_id,
    orderObj?.subscription_id
  );

  const kiwifyProductId = pickFirstString(
    productObj?.product_id,
    productObj?.id,
    payload.product_id
  );

  const kiwifyOfferId = pickFirstString(
    productObj?.product_offer_id,
    productObj?.offer_id,
    payload.product_offer_id,
    payload.offer_id,
    subPlanObj?.id,
    subObj?.plan_id
  );

  const customerEmailRaw = pickFirstString(
    customerObj?.email,
    payload.customer_email,
    payload.email
  );
  const customerEmail = customerEmailRaw ? customerEmailRaw.toLowerCase() : null;

  const customerName = pickFirstString(
    customerObj?.full_name,
    customerObj?.name,
    payload.customer_name
  );

  const paymentMethod = pickFirstString(
    payload.payment_method,
    paymentObj?.method,
    orderObj?.payment_method
  );

  // Correlação de intentToken (NXI-...) e referenceCode (NEX-...)
  const trackingTokens = [
    pickFirstString(payload.intent_token),
    pickFirstString(payload.reference_code),
    pickFirstString(trackingObj?.s1),
    pickFirstString(trackingObj?.sck),
    pickFirstString(trackingObj?.src),
    pickFirstString(trackingObj?.s2),
    pickFirstString(payload.s1),
    pickFirstString(payload.sck),
  ].filter((v): v is string => Boolean(v));

  let intentToken: string | null = pickFirstString(payload.intent_token);
  let referenceCode: string | null = pickFirstString(payload.reference_code);

  for (const token of trackingTokens) {
    if (!intentToken && token.toUpperCase().startsWith('NXI-')) {
      intentToken = token;
    } else if (!referenceCode && (token.toUpperCase().startsWith('NEX-') || token.toUpperCase().startsWith('MED-'))) {
      referenceCode = token;
    }
  }
  if (!referenceCode && trackingObj?.s1 && typeof trackingObj.s1 === 'string') {
    const s1Clean = trackingObj.s1.trim();
    if (s1Clean && !s1Clean.toUpperCase().startsWith('NXI-')) {
      referenceCode = s1Clean;
    }
  }

  // Valor pago em BRL: prioriza decimais explícitos; caso contrário usa centavos (Commissions.charge_amount)
  let paidAmount: number | null = null;
  const decimalCandidate =
    payload.paid_amount ??
    payload.amount ??
    payload.order_amount ??
    paymentObj?.amount ??
    orderObj?.paid_amount;

  const centsCandidate =
    payload.amount_cents ??
    commissionsObj?.charge_amount ??
    commissionsObj?.product_base_price ??
    paymentObj?.charge_amount;

  if (decimalCandidate !== undefined && decimalCandidate !== null && String(decimalCandidate).trim() !== '') {
    const parsed = Number(String(decimalCandidate).replace(',', '.'));
    if (Number.isFinite(parsed)) {
      paidAmount = roundTwoDecimals(parsed);
    }
  } else if (centsCandidate !== undefined && centsCandidate !== null && String(centsCandidate).trim() !== '') {
    const parsedCents = Number(centsCandidate);
    if (Number.isFinite(parsedCents)) {
      paidAmount = roundTwoDecimals(parsedCents / 100);
    }
  }

  const currency = (
    pickFirstString(payload.currency, commissionsObj?.currency, 'BRL') || 'BRL'
  ).toUpperCase();

  const occurredAt = parseIsoOrNull(
    pickFirstString(payload.updated_at, payload.approved_date, payload.created_at)
  );

  const accessUntil = parseIsoOrNull(
    pickFirstString(
      subObj?.next_payment,
      payload.next_payment,
      payload.access_until,
      payload.current_period_end
    )
  );

  // Event ID determinístico (jamais usar Date.now()) para garantir idempotência real
  const explicitEventId = pickFirstString(
    payload.event_id,
    payload.webhook_id,
    payload.id
  );

  const deterministicFallback =
    externalOrderId || externalSubscriptionId
      ? `${eventType}:${externalOrderId || externalSubscriptionId}:${occurredAt || payload.created_at || 'v1'}`
      : null;

  const providerEventId = explicitEventId || deterministicFallback || '';
  if (!providerEventId) {
    return {
      valid: false,
      error:
        'Não foi possível determinar identificador idempotente do evento (event_id, order_id e subscription_id ausentes).',
    };
  }

  return {
    valid: true,
    rawPayload: payload,
    signatureHint,
    rawBodyForSig,
    event: {
      provider: 'kiwify',
      providerEventId,
      rawEventType,
      eventType,
      intentToken,
      referenceCode,
      externalOrderId,
      externalSubscriptionId,
      kiwifyProductId,
      kiwifyOfferId,
      customerEmail,
      customerName,
      paymentMethod: paymentMethod ? paymentMethod.toLowerCase() : null,
      paidAmount,
      currency,
      accessUntil,
      occurredAt,
    },
  };
}

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-nexclin-webhook-secret, x-webhook-secret, x-kiwify-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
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
  const ingestSecret = (Deno.env.get('NEXCLIN_KIWIFY_INGEST_SECRET') || '').trim();
  const kiwifyWebhookSecret = (Deno.env.get('KIWIFY_WEBHOOK_SECRET') || '').trim();
  const enforceKiwifySig =
    (Deno.env.get('KIWIFY_SIGNATURE_ENFORCED') || '').trim().toLowerCase() === 'true';

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Configuração do servidor Supabase incompleta.' }, 500);
  }

  // Autenticação server-to-server n8n -> Supabase Edge Function via cabeçalho secreto (fail-closed)
  const providedIngestSecret =
    req.headers.get('x-nexclin-webhook-secret') ||
    req.headers.get('x-webhook-secret') ||
    '';

  const secretCheck = verifyNexclinIngestSecret({
    providedSecret: providedIngestSecret,
    expectedSecret: ingestSecret,
  });

  if (!secretCheck.valid) {
    return jsonResponse(
      {
        success: false,
        code: secretCheck.status === 503 ? 'INGEST_SECRET_NOT_CONFIGURED' : 'UNAUTHORIZED_WEBHOOK',
        error: secretCheck.reason || 'Segredo de ingestão inválido ou ausente.',
      },
      secretCheck.status || 401
    );
  }

  const rawBody = await req.text();
  if (!rawBody || rawBody.length > 512_000) {
    return jsonResponse(
      { success: false, code: 'INVALID_BODY_SIZE', error: 'Corpo ausente ou acima de 512 KB.' },
      400
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ success: false, code: 'INVALID_JSON', error: 'JSON inválido.' }, 400);
  }

  const normalized = normalizeKiwifyWebhookPayload(parsedJson);
  if (!normalized.valid || !normalized.event) {
    return jsonResponse(
      {
        success: false,
        code: 'INVALID_KIWIFY_PAYLOAD',
        error: normalized.error || 'Campos obrigatórios do evento Kiwify ausentes.',
      },
      400
    );
  }

  // Validação adicional da assinatura original da Kiwify (quando KIWIFY_WEBHOOK_SECRET estiver configurado)
  const headerSig = req.headers.get('x-kiwify-signature') || normalized.signatureHint || '';
  const sigCheck = await verifyOptionalKiwifySignature({
    rawPayloadForSig: normalized.rawBodyForSig || rawBody,
    providedSignature: headerSig,
    kiwifySecret: kiwifyWebhookSecret,
    enforced: enforceKiwifySig,
  });

  if (!sigCheck.valid && enforceKiwifySig) {
    return jsonResponse(
      {
        success: false,
        code: 'INVALID_KIWIFY_SIGNATURE',
        error: sigCheck.reason || 'Assinatura HMAC original da Kiwify inválida.',
      },
      401
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const evt = normalized.event;

  const { data: rpcResult, error: rpcErr } = await adminClient.rpc(
    'medsync_process_kiwify_webhook_event',
    {
      p_provider: evt.provider,
      p_provider_event_id: evt.providerEventId,
      p_event_type: evt.eventType,
      p_signature_valid: Boolean(sigCheck.checked ? sigCheck.valid : true),
      p_intent_token: evt.intentToken,
      p_reference_code: evt.referenceCode,
      p_external_order_id: evt.externalOrderId,
      p_external_subscription_id: evt.externalSubscriptionId,
      p_kiwify_product_id: evt.kiwifyProductId,
      p_kiwify_offer_id: evt.kiwifyOfferId,
      p_customer_email: evt.customerEmail,
      p_payment_method: evt.paymentMethod,
      p_paid_amount: evt.paidAmount,
      p_currency: evt.currency,
      p_access_until: evt.accessUntil,
      p_normalized_event: evt,
      p_raw_payload: normalized.rawPayload || parsedJson,
    }
  );

  if (rpcErr) {
    return jsonResponse(
      {
        success: false,
        code: 'DATABASE_PROCESSING_ERROR',
        error: rpcErr.message || 'Falha transacional ao processar evento Kiwify.',
      },
      500
    );
  }

  const outcome = (rpcResult || {}) as Record<string, unknown>;
  if (outcome.success === false && !outcome.unreconciled) {
    return jsonResponse(outcome, 422);
  }

  return jsonResponse(
    {
      ...outcome,
      normalizedEventType: evt.eventType,
      providerEventId: evt.providerEventId,
    },
    200
  );
});
