import { getSupabaseCredentials } from './supabaseClient';

export type InstitutionalContactReason = 'demo' | 'support' | 'training';

export interface InstitutionalContactPayload {
  reason: InstitutionalContactReason;
  fullName: string;
  clinicName: string;
  email: string;
  phone: string;
  professionalsCount?: string;
  cityState?: string;
  message?: string;
  consentAccepted: boolean;
  /** Honeypot anti-spam invisível — deve permanecer vazio para humanos. */
  website?: string;
}

export interface InstitutionalContactResult {
  success: boolean;
  id?: string;
  error?: string;
}

export interface InstitutionalContactValidationResult {
  valid: boolean;
  fieldErrors: Partial<Record<keyof InstitutionalContactPayload, string>>;
  firstError?: string;
}

export function validateInstitutionalContactPayload(
  payload: InstitutionalContactPayload
): InstitutionalContactValidationResult {
  const fieldErrors: Partial<Record<keyof InstitutionalContactPayload, string>> = {};

  const fullName = payload.fullName.trim();
  const clinicName = payload.clinicName.trim();
  const email = payload.email.trim();
  const phoneDigits = payload.phone.replace(/\D/g, '');

  if (fullName.length < 3) {
    fieldErrors.fullName = 'Informe seu nome completo (mínimo 3 caracteres).';
  }
  if (clinicName.length < 2) {
    fieldErrors.clinicName = 'Informe o nome da clínica ou empresa.';
  }
  if (!email) {
    fieldErrors.email = 'Informe seu e-mail corporativo ou de contato.';
  } else if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    fieldErrors.email = 'Informe um endereço de e-mail válido.';
  }
  if (!payload.phone.trim()) {
    fieldErrors.phone = 'Informe um telefone ou WhatsApp.';
  } else if (phoneDigits.length < 8 || phoneDigits.length > 15) {
    fieldErrors.phone = 'Informe um telefone ou WhatsApp válido (ex.: (11) 98765-4321).';
  }
  if (payload.professionalsCount && payload.professionalsCount.trim().length > 60) {
    fieldErrors.professionalsCount = 'Máximo de 60 caracteres.';
  }
  if (payload.cityState && payload.cityState.trim().length > 120) {
    fieldErrors.cityState = 'Máximo de 120 caracteres.';
  }
  if (payload.message && payload.message.trim().length > 2000) {
    fieldErrors.message = 'A mensagem deve ter no máximo 2000 caracteres.';
  }
  if (!payload.consentAccepted) {
    fieldErrors.consentAccepted =
      'Você precisa autorizar o uso dos dados informados para enviar a solicitação.';
  }

  const keys = Object.keys(fieldErrors) as Array<keyof InstitutionalContactPayload>;
  return {
    valid: keys.length === 0,
    fieldErrors,
    firstError: keys.length > 0 ? fieldErrors[keys[0]] : undefined,
  };
}

export async function submitInstitutionalContactEmail(
  payload: InstitutionalContactPayload
): Promise<InstitutionalContactResult> {
  const validation = validateInstitutionalContactPayload(payload);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.firstError || 'Verifique os campos obrigatórios antes de enviar.',
    };
  }

  const { url, anonKey } = getSupabaseCredentials();
  if (!url || !anonKey) {
    return {
      success: false,
      error:
        'Não foi possível conectar ao servidor de envio no momento. Tente novamente mais tarde.',
    };
  }

  try {
    const response = await fetch(`${url}/functions/v1/nexclin-contact-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({
        reason: payload.reason === 'support' ? 'support' : 'demo',
        fullName: payload.fullName.trim(),
        clinicName: payload.clinicName.trim(),
        email: payload.email.trim(),
        phone: payload.phone.trim(),
        professionalsCount: payload.professionalsCount?.trim() || '',
        cityState: payload.cityState?.trim() || '',
        message:
          payload.reason === 'training'
            ? `[Interesse: Treinamento presencial e implantação]${
                payload.message?.trim() ? `\n${payload.message.trim()}` : ''
              }`
            : payload.message?.trim() || '',
        consentAccepted: payload.consentAccepted === true,
        website: payload.website || '',
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      id?: string;
      error?: string;
    };

    if (!response.ok || data.success !== true) {
      return {
        success: false,
        error:
          data.error ||
          'Verifique sua conexão e tente novamente. Se o problema persistir, tente novamente mais tarde.',
      };
    }

    return {
      success: true,
      id: data.id,
    };
  } catch {
    return {
      success: false,
      error:
        'Verifique sua conexão e tente novamente. Se o problema persistir, tente novamente mais tarde.',
    };
  }
}
