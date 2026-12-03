// Supabase Edge Function: saas-payment-webhook
// Integração de webhook de pagamentos (ex.: Kiwify) com hardening de produção:
// - Falha fechada (HTTP 503) enquanto o formato oficial da assinatura do gateway não estiver confirmado
// - Rejeita chave secreta enviada diretamente como assinatura (somente HMAC-SHA256 criptográfico)
// - Exige event_id determinístico, order_id, reference_code, moeda e valor pago exatos
// - Delega atualização de invoice + organization + subscription + audit_logs para RPC transacional única no PostgreSQL
// Autocontido (sem dependências relativas externas) para compatibilidade integral com CLI, Dashboard e bundler isolado.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

export interface WebhookReadinessCheck {
  ready: boolean;
  reason?: string;
}

export interface ParsedWebhookEvent {
  provider: string;
  providerEventId: string;
  eventType: string;
  referenceCode: string;
  externalOrderId: string;
  paidAmount: number | null;
  currency: string;
}

function isPaymentWebhookIntegrationReady(params: {
  webhookSecret?: string;
  signatureFormatConfirmed?: string;
}): WebhookReadinessCheck {
  const secret = (params.webhookSecret || '').trim();
  const confirmed = (params.signatureFormatConfirmed || '').trim().toLowerCase() === 'true';

  if (!secret) {
    return {
      ready: false,
      reason:
        'Integração pendente de configuração: KIWIFY_WEBHOOK_SECRET / PAYMENT_WEBHOOK_SECRET não configurado no servidor.',
    };
  }

  if (!confirmed) {
    return {
      ready: false,
      reason:
        'Integração pendente de validação oficial do gateway: defina PAYMENT_WEBHOOK_SIGNATURE_CONFIRMED=true após confirmar o formato exato da assinatura HMAC da Kiwify/gateway na conta oficial.',
    };
  }

  return { ready: true };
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

async function verifyWebhookHmacSignature(params: {
  rawBody: string;
  providedSignature: string | null | undefined;
  secret: string;
}): Promise<{ valid: boolean; reason?: string }> {
  const secret = (params.secret || '').trim();
  if (!secret) {
    return { valid: false, reason: 'Segredo de webhook ausente.' };
  }

  let sig = (params.providedSignature || '').trim().toLowerCase();
  if (!sig) {
    return { valid: false, reason: 'Assinatura ausente no cabeçalho da requisição.' };
  }

  if (sig.startsWith('sha256=')) {
    sig = sig.slice('sha256='.length).trim();
  }

  // Bloqueia explicitamente o envio da própria chave secreta como assinatura
  if (sig === secret.toLowerCase()) {
    return { valid: false, reason: 'Assinatura inválida: chave secreta enviada diretamente não é aceita.' };
  }

  if (!/^[a-f0-9]{64}$/.test(sig)) {
    return { valid: false, reason: 'Formato de assinatura HMAC-SHA256 inválido.' };
  }

  const expectedHmac = (await computeHmacSha256Hex(secret, params.rawBody)).toLowerCase();
  if (!timingSafeEqualAscii(sig, expectedHmac)) {
    return { valid: false, reason: 'Assinatura HMAC divergente do payload recebido.' };
  }

  return { valid: true };
}

function extractWebhookEventFields(payload: Record<string, unknown>): {
  valid: boolean;
  event?: ParsedWebhookEvent;
  error?: string;
} {
  const provider = String(payload.provider || 'kiwify').trim().toLowerCase();
  const eventType = String(
    payload.webhook_event_type || payload.event_type || payload.order_status || ''
  )
    .trim()
    .toLowerCase();

  // Identificador determinístico obrigatório (jamais usar Date.now())
  const rawEventId = payload.event_id ?? payload.id;
  const providerEventId = rawEventId !== undefined && rawEventId !== null ? String(rawEventId).trim() : '';

  const tracking =
    payload.TrackingParameters && typeof payload.TrackingParameters === 'object'
      ? (payload.TrackingParameters as Record<string, unknown>)
      : null;

  const referenceCode = String(payload.reference_code || tracking?.s1 || '').trim();
  const externalOrderId = String(payload.order_id || '').trim();

  if (!providerEventId) {
    return { valid: false, error: 'Identificador do evento (event_id/id) é obrigatório.' };
  }
  if (!eventType) {
    return { valid: false, error: 'Tipo do evento de pagamento é obrigatório.' };
  }
  if (!referenceCode && !externalOrderId) {
    return { valid: false, error: 'Código de referência ou order_id da cobrança é obrigatório.' };
  }

  // Extrai valor pago em BRL (aceita paid_amount decimal ou integer_cents se explicitado)
  let paidAmount: number | null = null;
  const commissions =
    payload.Commissions && typeof payload.Commissions === 'object'
      ? (payload.Commissions as Record<string, unknown>)
      : null;

  const rawDecimalAmount = payload.paid_amount ?? payload.amount;
  const rawCentsAmount = payload.amount_cents ?? commissions?.charge_amount;

  if (rawDecimalAmount !== undefined && rawDecimalAmount !== null && rawDecimalAmount !== '') {
    const num = Number(rawDecimalAmount);
    if (Number.isFinite(num)) {
      paidAmount = Math.round((num + Number.EPSILON) * 100) / 100;
    }
  } else if (rawCentsAmount !== undefined && rawCentsAmount !== null && rawCentsAmount !== '') {
    const cents = Number(rawCentsAmount);
    if (Number.isFinite(cents)) {
      paidAmount = Math.round((cents / 100 + Number.EPSILON) * 100) / 100;
    }
  }

  const currency = String(payload.currency || 'BRL').trim().toUpperCase();

  return {
    valid: true,
    event: {
      provider,
      providerEventId,
      eventType,
      referenceCode,
      externalOrderId,
      paidAmount,
      currency,
    },
  };
}

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-kiwify-signature, x-webhook-signature',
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
  const webhookSecret = (
    Deno.env.get('KIWIFY_WEBHOOK_SECRET') ||
    Deno.env.get('PAYMENT_WEBHOOK_SECRET') ||
    ''
  ).trim();
  const signatureFormatConfirmed = (
    Deno.env.get('PAYMENT_WEBHOOK_SIGNATURE_CONFIRMED') ||
    Deno.env.get('KIWIFY_SIGNATURE_FORMAT_CONFIRMED') ||
    ''
  ).trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Configuração do servidor Supabase incompleta.' }, 500);
  }

  // Enquanto o formato oficial de assinatura do gateway não estiver confirmado e configurado,
  // mantém a rota sinalizada como pendente de configuração (fail-closed, sem inventar formato).
  const readiness = isPaymentWebhookIntegrationReady({
    webhookSecret,
    signatureFormatConfirmed,
  });
  if (!readiness.ready) {
    return jsonResponse(
      {
        error: readiness.reason,
        code: 'PAYMENT_WEBHOOK_PENDING_CONFIGURATION',
      },
      503
    );
  }

  const rawBody = await req.text();
  if (!rawBody || rawBody.length > 512_000) {
    return jsonResponse({ error: 'Corpo da requisição ausente ou excede o limite permitido.' }, 400);
  }

  // Lê assinatura exclusivamente de cabeçalhos HTTP (jamais aceitar querystring ou chave secreta direta)
  const providedSignature =
    req.headers.get('x-webhook-signature') ||
    req.headers.get('x-kiwify-signature') ||
    '';

  const sigCheck = await verifyWebhookHmacSignature({
    rawBody,
    providedSignature,
    secret: webhookSecret,
  });

  if (!sigCheck.valid) {
    return jsonResponse(
      { error: sigCheck.reason || 'Assinatura HMAC de webhook inválida ou ausente.' },
      401
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Payload JSON inválido.' }, 400);
  }

  const parsed = extractWebhookEventFields(payload);
  if (!parsed.valid || !parsed.event) {
    return jsonResponse({ error: parsed.error || 'Campos obrigatórios do evento ausentes.' }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Executa validação de fatura, valor, moeda, organização, plano, ciclo e atualização de licença
  // dentro de uma única transação atômica no PostgreSQL.
  const { data: rpcResult, error: rpcErr } = await adminClient.rpc(
    'medsync_process_payment_webhook_event',
    {
      p_provider: parsed.event.provider,
      p_provider_event_id: parsed.event.providerEventId,
      p_event_type: parsed.event.eventType,
      p_reference_code: parsed.event.referenceCode,
      p_external_order_id: parsed.event.externalOrderId,
      p_paid_amount: parsed.event.paidAmount,
      p_currency: parsed.event.currency,
      p_payload: payload,
    }
  );

  if (rpcErr) {
    return jsonResponse(
      { error: rpcErr.message || 'Falha transacional ao processar evento de pagamento.' },
      500
    );
  }

  const outcome = (rpcResult || {}) as Record<string, unknown>;
  if (outcome.success === false) {
    return jsonResponse(outcome, 422);
  }

  return jsonResponse(outcome, 200);
});
