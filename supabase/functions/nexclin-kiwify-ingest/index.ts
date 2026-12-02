// Supabase Edge Function: nexclin-kiwify-ingest
// Endpoint dedicado para ingestão segura de eventos Kiwify normalizados pelo n8n.
// Fluxo: Kiwify -> n8n (NexClin - Kiwify - Supabase via n8n) -> nexclin-kiwify-ingest -> medsync_process_kiwify_webhook_event

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';
import {
  normalizeKiwifyWebhookPayload,
  verifyNexclinIngestSecret,
  verifyOptionalKiwifySignature,
} from '../_shared/kiwifyIngestUtils.ts';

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
  const urlObj = new URL(req.url);
  const querySig = urlObj.searchParams.get('signature') || '';
  const sigCheck = await verifyOptionalKiwifySignature({
    rawPayloadForSig: normalized.rawBodyForSig || rawBody,
    providedSignature: headerSig || querySig,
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
