// Supabase Edge Function: nexclin-contact-email
// Envio direto de solicitações de demonstração e suporte do site institucional NexClin via Resend.
// O destinatário é fixado exclusivamente no servidor (contato@nexclin.com.br).

const DEFAULT_RECIPIENT = 'contato@nexclin.com.br';
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutos
const RATE_LIMIT_MAX_REQUESTS = 5;

const ipBuckets = new Map<string, number[]>();

type ContactReason = 'demo' | 'support';

interface ValidatedContactPayload {
  reason: ContactReason;
  fullName: string;
  clinicName: string;
  email: string;
  phone: string;
  professionalsCount: string;
  cityState: string;
  message: string;
}

function getAllowedOrigins(): string[] {
  const configured = (Deno.env.get('CONTACT_ALLOWED_ORIGINS') || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (configured.length > 0) return configured;

  return [
    'https://nexclin.com.br',
    'https://www.nexclin.com.br',
    'https://app.nexclin.com.br',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ];
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get('origin') || '').trim().replace(/\/+$/, '');
  const allowed = getAllowedOrigins();
  const isAllowed =
    !origin ||
    allowed.includes(origin) ||
    /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin);

  return {
    ...(origin && isAllowed ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(body: unknown, status: number, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function sanitizeMultiline(value: string, maxLen: number): string {
  return value.replace(/\0/g, '').replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  const first = forwarded.split(',')[0]?.trim();
  return first || req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || 'unknown';
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isRateLimited(bucketKey: string, nowMs: number): boolean {
  const existing = (ipBuckets.get(bucketKey) || []).filter(
    (ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS
  );
  if (existing.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipBuckets.set(bucketKey, existing);
    return true;
  }
  existing.push(nowMs);
  ipBuckets.set(bucketKey, existing);

  if (ipBuckets.size > 500) {
    for (const [key, list] of ipBuckets.entries()) {
      const fresh = list.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) {
        ipBuckets.delete(key);
      } else {
        ipBuckets.set(key, fresh);
      }
    }
  }
  return false;
}

function validatePayload(body: Record<string, unknown>): {
  data?: ValidatedContactPayload;
  error?: string;
} {
  const rawReason = String(body.reason || 'demo').trim().toLowerCase();
  const reason: ContactReason = rawReason === 'support' ? 'support' : 'demo';

  const fullName = stripHeaderControls(String(body.fullName || '')).slice(0, 120);
  const clinicName = stripHeaderControls(String(body.clinicName || '')).slice(0, 150);
  const email = stripHeaderControls(String(body.email || '')).toLowerCase().slice(0, 160);
  const phone = stripHeaderControls(String(body.phone || '')).slice(0, 30);
  const professionalsCount = stripHeaderControls(String(body.professionalsCount || '')).slice(0, 60);
  const cityState = stripHeaderControls(String(body.cityState || '')).slice(0, 120);
  const message = sanitizeMultiline(String(body.message || ''), 2000);
  const consentAccepted = body.consentAccepted === true;

  if (fullName.length < 3) {
    return { error: 'Informe seu nome completo (mínimo 3 caracteres).' };
  }
  if (clinicName.length < 2) {
    return { error: 'Informe o nome da clínica ou empresa.' };
  }
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    return { error: 'Informe um endereço de e-mail válido.' };
  }
  const phoneDigits = phone.replace(/\D/g, '');
  if (phoneDigits.length < 8 || phoneDigits.length > 15) {
    return { error: 'Informe um telefone ou WhatsApp válido.' };
  }
  if (!consentAccepted) {
    return {
      error: 'É necessário autorizar o uso dos dados informados para envio da solicitação.',
    };
  }

  return {
    data: {
      reason,
      fullName,
      clinicName,
      email,
      phone,
      professionalsCount,
      cityState,
      message,
    },
  };
}

function formatBrazilDateTime(date: Date): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function buildEmailContent(payload: ValidatedContactPayload, requestedAt: Date): {
  subject: string;
  text: string;
  html: string;
} {
  const isSupport = payload.reason === 'support';
  const subject = isSupport
    ? '[NexClin] Solicitação de suporte'
    : '[NexClin] Nova solicitação de demonstração';

  const heading = isSupport
    ? 'Nova solicitação de suporte do NexClin'
    : 'Nova solicitação de demonstração do NexClin';

  const profLabel = payload.professionalsCount || 'Não informado';
  const cityLabel = payload.cityState || 'Não informado';
  const messageLabel = payload.message || 'Nenhuma mensagem adicional informada.';
  const dateStr = `${formatBrazilDateTime(requestedAt)} (America/Sao_Paulo)`;
  const originLabel = 'Site institucional NexClin';

  const text = [
    heading,
    '',
    `Nome: ${payload.fullName}`,
    `Clínica/Empresa: ${payload.clinicName}`,
    `E-mail: ${payload.email}`,
    `Telefone/WhatsApp: ${payload.phone}`,
    `Quantidade de profissionais: ${profLabel}`,
    `Cidade/Estado: ${cityLabel}`,
    '',
    'Mensagem:',
    messageLabel,
    '',
    `Data e horário da solicitação: ${dateStr}`,
    `Identificação da origem: ${originLabel}`,
  ].join('\n');

  const htmlMessage = escapeHtml(messageLabel).replace(/\n/g, '<br />');

  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0f172a;padding:20px 24px;color:#ffffff;">
        <p style="margin:0 0 4px 0;font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:#7dd3fc;">NexClin</p>
        <h1 style="margin:0;font-size:18px;font-weight:700;">${escapeHtml(heading)}</h1>
      </div>
      <div style="padding:24px;font-size:14px;line-height:1.55;">
        <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;width:42%;font-weight:600;">Nome</td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(payload.fullName)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;font-weight:600;">Clínica/Empresa</td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(payload.clinicName)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;font-weight:600;">E-mail</td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(payload.email)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;font-weight:600;">Telefone/WhatsApp</td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(payload.phone)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;font-weight:600;">Quantidade de profissionais</td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(profLabel)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;font-weight:600;">Cidade/Estado</td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(cityLabel)}</td>
          </tr>
        </table>
        <div style="margin-bottom:18px;">
          <p style="margin:0 0 6px 0;font-weight:600;color:#475569;">Mensagem</p>
          <div style="padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;color:#0f172a;">${htmlMessage}</div>
        </div>
        <p style="margin:0 0 4px 0;font-size:12px;color:#64748b;"><strong>Data e horário da solicitação:</strong> ${escapeHtml(dateStr)}</p>
        <p style="margin:0;font-size:12px;color:#64748b;"><strong>Identificação da origem:</strong> ${escapeHtml(originLabel)}</p>
      </div>
    </div>
  </body>
</html>
  `.trim();

  return { subject, text, html };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405, corsHeaders);
  }

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 16_384) {
      return jsonResponse({ error: 'Payload excede o limite permitido.' }, 413, corsHeaders);
    }
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Corpo JSON inválido.' }, 400, corsHeaders);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ error: 'Formato de requisição inválido.' }, 400, corsHeaders);
  }

  // Honeypot anti-spam: bots que preencham o campo oculto recebem resposta neutra sem disparo.
  const honeypot = String(body.website || '').trim();
  if (honeypot.length > 0) {
    return jsonResponse({ success: true }, 200, corsHeaders);
  }

  const clientIp = extractClientIp(req);
  const ipHash = await sha256Hex(clientIp);
  if (isRateLimited(ipHash, Date.now())) {
    return jsonResponse(
      {
        error:
          'Muitas tentativas em um curto intervalo. Aguarde alguns minutos e tente novamente.',
      },
      429,
      corsHeaders
    );
  }

  const validation = validatePayload(body);
  if (validation.error || !validation.data) {
    return jsonResponse({ error: validation.error || 'Dados inválidos.' }, 400, corsHeaders);
  }

  const resendApiKey = (Deno.env.get('RESEND_API_KEY') || '').trim();
  const emailFrom = stripHeaderControls(Deno.env.get('CONTACT_EMAIL_FROM') || '');
  const emailTo = stripHeaderControls(Deno.env.get('CONTACT_EMAIL_TO') || DEFAULT_RECIPIENT);

  if (!resendApiKey || !emailFrom) {
    console.error('[nexclin-contact-email] Secrets RESEND_API_KEY ou CONTACT_EMAIL_FROM ausentes.');
    return jsonResponse(
      {
        error:
          'Serviço de envio de e-mail temporariamente indisponível. Tente novamente mais tarde.',
      },
      503,
      corsHeaders
    );
  }

  const { subject, text, html } = buildEmailContent(validation.data, new Date());

  try {
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [emailTo],
        reply_to: validation.data.email,
        subject,
        text,
        html,
      }),
    });

    const resendBody = (await resendRes.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      name?: string;
    };

    if (!resendRes.ok || !resendBody.id) {
      console.error(
        '[nexclin-contact-email] Falha na API do Resend:',
        resendRes.status,
        resendBody.name || 'resend_error'
      );
      return jsonResponse(
        {
          error: 'Não foi possível enviar sua solicitação no momento. Tente novamente em instantes.',
        },
        502,
        corsHeaders
      );
    }

    return jsonResponse({ success: true, id: resendBody.id }, 200, corsHeaders);
  } catch (err) {
    console.error(
      '[nexclin-contact-email] Erro de rede ao chamar provedor:',
      err instanceof Error ? err.name : 'unknown_error'
    );
    return jsonResponse(
      {
        error: 'Erro de comunicação ao enviar sua solicitação. Tente novamente em instantes.',
      },
      502,
      corsHeaders
    );
  }
});
