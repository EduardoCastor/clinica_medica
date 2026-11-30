export interface PasswordPolicyCheck {
  hasMinLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  passwordsMatch: boolean;
  isValid: boolean;
  errorMessage: string | null;
}

export interface RecoveryUrlSignals {
  hasError: boolean;
  errorCode: string | null;
  isRecoveryTypeHint: boolean;
  hasAccessTokenHint: boolean;
}

export interface RecoverySessionAuthorizationResult {
  valid: boolean;
  reason:
    | 'url_error'
    | 'no_session'
    | 'recovery_event'
    | 'url_recovery_type'
    | 'jwt_amr_recovery'
    | 'not_recovery_session';
}

export const EXPIRED_RECOVERY_LINK_MESSAGE =
  'Este link de recuperação de senha expirou ou não é mais válido. Solicite um novo link para continuar.';

export const PASSWORD_MISMATCH_MESSAGE = 'As senhas informadas não coincidem.';

export const PASSWORD_UPDATE_SUCCESS_MESSAGE =
  'Sua senha foi atualizada com sucesso. Agora você pode acessar o NexClin com sua nova senha.';

export function validatePasswordPolicy(
  newPassword: string,
  confirmPassword: string
): PasswordPolicyCheck {
  const hasMinLength = newPassword.length >= 8;
  const hasLetter = /[A-Za-zÀ-ÿ]/.test(newPassword);
  const hasNumber = /\d/.test(newPassword);
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;

  let errorMessage: string | null = null;
  if (!hasMinLength) {
    errorMessage = 'A nova senha deve conter no mínimo 8 caracteres.';
  } else if (!hasLetter) {
    errorMessage = 'A nova senha deve conter pelo menos uma letra.';
  } else if (!hasNumber) {
    errorMessage = 'A nova senha deve conter pelo menos um número.';
  } else if (newPassword !== confirmPassword) {
    errorMessage = PASSWORD_MISMATCH_MESSAGE;
  }

  return {
    hasMinLength,
    hasLetter,
    hasNumber,
    passwordsMatch,
    isValid: hasMinLength && hasLetter && hasNumber && newPassword === confirmPassword,
    errorMessage,
  };
}

export function extractRecoveryUrlSignals(rawUrlOrLocation: {
  search?: string;
  hash?: string;
}): RecoveryUrlSignals {
  const rawSearch = (rawUrlOrLocation.search || '').replace(/^\?/, '');
  const rawHash = (rawUrlOrLocation.hash || '').replace(/^#/, '');

  const searchParams = new URLSearchParams(rawSearch);
  const hashParams = new URLSearchParams(rawHash);

  const error = hashParams.get('error') || searchParams.get('error');
  const errorCode = hashParams.get('error_code') || searchParams.get('error_code');
  const errorDescription =
    hashParams.get('error_description') || searchParams.get('error_description');

  const typeValue = (hashParams.get('type') || searchParams.get('type') || '').toLowerCase();

  return {
    hasError: Boolean(error || errorCode || errorDescription),
    errorCode: errorCode || error || null,
    isRecoveryTypeHint: typeValue === 'recovery',
    hasAccessTokenHint: hashParams.has('access_token'),
  };
}

function decodeJwtClaimsWithoutLogging(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function hasJwtRecoveryAmrClaim(accessToken?: string | null): boolean {
  if (!accessToken) return false;
  const claims = decodeJwtClaimsWithoutLogging(accessToken);
  if (!claims || !Array.isArray(claims.amr)) return false;

  return claims.amr.some((entry) => {
    if (typeof entry === 'string') {
      return entry.toLowerCase() === 'recovery';
    }
    if (entry && typeof entry === 'object' && 'method' in entry) {
      const method = (entry as { method?: unknown }).method;
      return typeof method === 'string' && method.toLowerCase() === 'recovery';
    }
    return false;
  });
}

export function isSessionAuthorizedForRecovery(params: {
  sessionAccessToken?: string | null;
  hasRecoveryEvent: boolean;
  urlSignals: RecoveryUrlSignals;
}): RecoverySessionAuthorizationResult {
  if (params.urlSignals.hasError) {
    return { valid: false, reason: 'url_error' };
  }

  if (!params.sessionAccessToken) {
    return { valid: false, reason: 'no_session' };
  }

  if (params.hasRecoveryEvent) {
    return { valid: true, reason: 'recovery_event' };
  }

  if (params.urlSignals.isRecoveryTypeHint) {
    return { valid: true, reason: 'url_recovery_type' };
  }

  if (hasJwtRecoveryAmrClaim(params.sessionAccessToken)) {
    return { valid: true, reason: 'jwt_amr_recovery' };
  }

  return { valid: false, reason: 'not_recovery_session' };
}

export function translatePasswordResetError(rawMessage?: string | null): string {
  const msg = (rawMessage || '').trim().toLowerCase();
  if (!msg) {
    return 'Não foi possível atualizar sua senha no momento. Tente novamente ou solicite um novo link.';
  }

  if (
    msg.includes('same_password') ||
    msg.includes('different from the old password') ||
    msg.includes('should be different')
  ) {
    return 'A nova senha deve ser diferente da senha anterior.';
  }

  if (
    msg.includes('weak_password') ||
    msg.includes('password should be at least') ||
    msg.includes('password is too weak')
  ) {
    return 'A senha informada é muito fraca. Utilize pelo menos 8 caracteres com letras e números.';
  }

  if (
    msg.includes('otp_expired') ||
    msg.includes('expired') ||
    msg.includes('invalid') ||
    msg.includes('session') ||
    msg.includes('jwt') ||
    msg.includes('token') ||
    msg.includes('unauthorized') ||
    msg.includes('auth session missing')
  ) {
    return EXPIRED_RECOVERY_LINK_MESSAGE;
  }

  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
  }

  if (msg.includes('network') || msg.includes('failed to fetch') || msg.includes('fetch')) {
    return 'Falha de conexão ao tentar atualizar a senha. Verifique sua internet e tente novamente.';
  }

  return 'Não foi possível atualizar sua senha no momento. Solicite um novo link se o problema persistir.';
}
