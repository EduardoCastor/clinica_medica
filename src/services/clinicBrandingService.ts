import { Clinic } from '../types';
import { getSupabase, hasCloudBackend } from './supabaseClient';
import { StorageService } from './storage';

export const CLINIC_BRANDING_BUCKET = 'clinic-branding';
export const MAX_CLINIC_LOGO_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_CLINIC_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
export const ALLOWED_CLINIC_LOGO_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'webp',
] as const;

export const CLINIC_TENANT_SYNC_CHANNEL = 'nexclin-tenant-sync';

export interface ClinicLogoValidationResult {
  valid: boolean;
  extension?: 'png' | 'jpg' | 'webp';
  contentType?: 'image/png' | 'image/jpeg' | 'image/webp';
  error?: string;
}

export interface ClinicIdentityBroadcastPayload {
  type: 'clinic_identity_updated';
  organizationId: string;
  clinicId?: string;
  logoUrl?: string;
  updatedAt: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value?: string | null): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

export function validateClinicLogoFile(
  file: Pick<File, 'name' | 'type' | 'size'> | null | undefined
): ClinicLogoValidationResult {
  if (!file) {
    return { valid: false, error: 'Nenhum arquivo selecionado.' };
  }

  if (file.size <= 0) {
    return { valid: false, error: 'O arquivo selecionado está vazio.' };
  }

  if (file.size > MAX_CLINIC_LOGO_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    return {
      valid: false,
      error: `O logotipo excede o limite de 5 MB (${sizeMb} MB). Reduza a imagem e tente novamente.`,
    };
  }

  const rawExt = (file.name.split('.').pop() || '').trim().toLowerCase();
  const rawMime = (file.type || '').trim().toLowerCase();

  let contentType: 'image/png' | 'image/jpeg' | 'image/webp' | undefined;
  let extension: 'png' | 'jpg' | 'webp' | undefined;

  if (rawMime === 'image/png' || (!rawMime && rawExt === 'png')) {
    contentType = 'image/png';
    extension = 'png';
  } else if (
    rawMime === 'image/jpeg' ||
    rawMime === 'image/jpg' ||
    (!rawMime && (rawExt === 'jpg' || rawExt === 'jpeg'))
  ) {
    contentType = 'image/jpeg';
    extension = 'jpg';
  } else if (rawMime === 'image/webp' || (!rawMime && rawExt === 'webp')) {
    contentType = 'image/webp';
    extension = 'webp';
  }

  const isAllowedExtension =
    !rawExt ||
    (ALLOWED_CLINIC_LOGO_EXTENSIONS as readonly string[]).includes(rawExt);

  if (!contentType || !extension || !isAllowedExtension) {
    return {
      valid: false,
      error: 'Formato inválido. Utilize imagens PNG, JPG, JPEG ou WEBP de até 5 MB.',
    };
  }

  return {
    valid: true,
    extension,
    contentType,
  };
}

export function isValidExternalLogoUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (/^data:/i.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function appendCacheBuster(
  url: string,
  version: number | string = Date.now()
): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (/^data:|^blob:/i.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed);
    parsed.searchParams.set('v', String(version));
    return parsed.toString();
  } catch {
    const clean = trimmed.replace(/([?&])v=[^&]*(&|$)/, '$1').replace(/[?&]$/, '');
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}v=${encodeURIComponent(String(version))}`;
  }
}

export function extractClinicBrandingStoragePath(url?: string | null): string | null {
  const trimmed = (url || '').trim();
  if (!trimmed || /^data:|^blob:/i.test(trimmed)) return null;

  const markerPublic = `/storage/v1/object/public/${CLINIC_BRANDING_BUCKET}/`;
  const markerSign = `/storage/v1/object/sign/${CLINIC_BRANDING_BUCKET}/`;

  let pathPart: string | null = null;
  const pubIdx = trimmed.indexOf(markerPublic);
  if (pubIdx >= 0) {
    pathPart = trimmed.slice(pubIdx + markerPublic.length);
  } else {
    const signIdx = trimmed.indexOf(markerSign);
    if (signIdx >= 0) {
      pathPart = trimmed.slice(signIdx + markerSign.length);
    }
  }

  if (!pathPart) return null;
  const withoutQuery = pathPart.split('?')[0].split('#')[0];
  try {
    return decodeURIComponent(withoutQuery).replace(/^\/+/, '') || null;
  } catch {
    return withoutQuery.replace(/^\/+/, '') || null;
  }
}

export function isPathScopedToOrganization(
  storagePath: string | null | undefined,
  organizationId: string
): boolean {
  if (!storagePath || !isValidUuid(organizationId)) return false;
  return storagePath.toLowerCase().startsWith(`${organizationId.trim().toLowerCase()}/`);
}

export function broadcastClinicIdentityUpdate(
  payload: Omit<ClinicIdentityBroadcastPayload, 'type' | 'updatedAt'> & { updatedAt?: string }
): void {
  if (typeof window === 'undefined') return;
  const message: ClinicIdentityBroadcastPayload = {
    type: 'clinic_identity_updated',
    organizationId: payload.organizationId,
    clinicId: payload.clinicId,
    logoUrl: payload.logoUrl,
    updatedAt: payload.updatedAt || new Date().toISOString(),
  };

  window.dispatchEvent(new CustomEvent('medsync-clinic-updated', { detail: message }));
  window.dispatchEvent(new Event('medsync_storage_update'));

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CLINIC_TENANT_SYNC_CHANNEL);
      channel.postMessage(message);
      channel.close();
    }
  } catch {
    // BroadcastChannel indisponível em alguns contextos restritos
  }
}

export async function uploadClinicLogoToStorage(params: {
  file: File;
  organizationId?: string;
  clinicId?: string;
  previousLogoUrl?: string;
}): Promise<{
  success: boolean;
  logoUrl?: string;
  storagePath?: string;
  clinic?: Clinic;
  warning?: string;
  error?: string;
}> {
  const validation = validateClinicLogoFile(params.file);
  if (!validation.valid || !validation.extension || !validation.contentType) {
    return {
      success: false,
      error: validation.error || 'Arquivo de logotipo inválido.',
    };
  }

  const supabase = getSupabase();
  if (!supabase || !hasCloudBackend()) {
    return {
      success: false,
      error:
        'Conexão com o Supabase Storage não configurada neste ambiente para persistir o logotipo.',
    };
  }

  const storedClinic = StorageService.getClinic();
  const storedOrg = StorageService.getOrganization();

  let targetOrgId = isValidUuid(params.organizationId)
    ? params.organizationId
    : isValidUuid(storedClinic.organizationId)
      ? storedClinic.organizationId
      : isValidUuid(storedOrg.id)
        ? storedOrg.id
        : undefined;

  if (!targetOrgId && storedOrg.slug) {
    const { data: orgRow } = await supabase
      .from('organizations')
      .select('id')
      .eq('slug', storedOrg.slug.trim().toLowerCase())
      .limit(1)
      .maybeSingle();
    if (orgRow?.id && isValidUuid(String(orgRow.id))) {
      targetOrgId = String(orgRow.id);
    }
  }

  if (!targetOrgId) {
    return {
      success: false,
      error: 'Organização ativa não identificada para armazenar o logotipo com isolamento multi-tenant.',
    };
  }

  let targetClinicId = isValidUuid(params.clinicId)
    ? params.clinicId
    : isValidUuid(storedClinic.id)
      ? storedClinic.id
      : undefined;

  if (!targetClinicId) {
    const { data: clinicRow } = await supabase
      .from('clinics')
      .select('id')
      .eq('organization_id', targetOrgId)
      .limit(1)
      .maybeSingle();
    if (clinicRow?.id && isValidUuid(String(clinicRow.id))) {
      targetClinicId = String(clinicRow.id);
    }
  }

  if (!targetClinicId) {
    return {
      success: false,
      error: 'Registro da clínica não localizado no Supabase para vincular o logotipo.',
    };
  }

  const timestamp = Date.now();
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const objectPath = `${targetOrgId}/logo_${timestamp}_${randomSuffix}.${validation.extension}`;

  const { data: uploadData, error: uploadError } = await supabase.storage
    .from(CLINIC_BRANDING_BUCKET)
    .upload(objectPath, params.file, {
      cacheControl: '3600',
      contentType: validation.contentType,
      upsert: false,
    });

  if (uploadError || !uploadData?.path) {
    return {
      success: false,
      error: uploadError?.message || 'Falha ao enviar o logotipo para o Supabase Storage.',
    };
  }

  const { data: publicUrlData } = supabase.storage
    .from(CLINIC_BRANDING_BUCKET)
    .getPublicUrl(uploadData.path);

  const rawPublicUrl = publicUrlData?.publicUrl || '';
  if (!rawPublicUrl) {
    await supabase.storage.from(CLINIC_BRANDING_BUCKET).remove([uploadData.path]);
    return {
      success: false,
      error: 'Não foi possível obter a URL pública do logotipo enviado.',
    };
  }

  const versionedUrl = appendCacheBuster(rawPublicUrl, timestamp);

  const saveRes = await StorageService.saveClinicToCloud({
    id: targetClinicId,
    organizationId: targetOrgId,
    logoUrl: versionedUrl,
  });

  if (!saveRes.success || !saveRes.syncedCloud) {
    // Evita arquivo órfão no Storage quando a gravação no banco falha
    await supabase.storage.from(CLINIC_BRANDING_BUCKET).remove([uploadData.path]);
    return {
      success: false,
      error:
        saveRes.error ||
        'O logotipo foi enviado, mas não pôde ser salvo no cadastro da clínica no banco de dados.',
    };
  }

  let warning: string | undefined;
  const previousPath = extractClinicBrandingStoragePath(params.previousLogoUrl);
  if (
    previousPath &&
    previousPath !== uploadData.path &&
    isPathScopedToOrganization(previousPath, targetOrgId)
  ) {
    const { error: removePrevErr } = await supabase.storage
      .from(CLINIC_BRANDING_BUCKET)
      .remove([previousPath]);
    if (removePrevErr) {
      warning = `Novo logotipo salvo, mas não foi possível remover o arquivo anterior (${removePrevErr.message}).`;
    }
  }

  broadcastClinicIdentityUpdate({
    organizationId: targetOrgId,
    clinicId: saveRes.clinic.id,
    logoUrl: saveRes.clinic.logoUrl,
  });

  return {
    success: true,
    logoUrl: saveRes.clinic.logoUrl || versionedUrl,
    storagePath: uploadData.path,
    clinic: saveRes.clinic,
    warning,
  };
}

export async function removeClinicLogo(params: {
  organizationId?: string;
  clinicId?: string;
  previousLogoUrl?: string;
}): Promise<{
  success: boolean;
  clinic?: Clinic;
  warning?: string;
  error?: string;
}> {
  const storedClinic = StorageService.getClinic();
  const storedOrg = StorageService.getOrganization();
  const targetOrgId = isValidUuid(params.organizationId)
    ? params.organizationId
    : isValidUuid(storedClinic.organizationId)
      ? storedClinic.organizationId
      : storedOrg.id;

  const targetClinicId = isValidUuid(params.clinicId)
    ? params.clinicId
    : storedClinic.id;

  const saveRes = await StorageService.saveClinicToCloud({
    id: targetClinicId,
    organizationId: targetOrgId,
    logoUrl: '',
  });

  if (hasCloudBackend() && (!saveRes.success || !saveRes.syncedCloud)) {
    return {
      success: false,
      error: saveRes.error || 'Não foi possível remover o logotipo no banco de dados.',
    };
  }

  let warning: string | undefined;
  const supabase = getSupabase();
  const previousPath = extractClinicBrandingStoragePath(params.previousLogoUrl);
  if (
    supabase &&
    previousPath &&
    targetOrgId &&
    isPathScopedToOrganization(previousPath, targetOrgId)
  ) {
    const { error: removeErr } = await supabase.storage
      .from(CLINIC_BRANDING_BUCKET)
      .remove([previousPath]);
    if (removeErr) {
      warning = `Logotipo removido do cadastro, mas o arquivo anterior permaneceu no Storage (${removeErr.message}).`;
    }
  }

  if (targetOrgId) {
    broadcastClinicIdentityUpdate({
      organizationId: targetOrgId,
      clinicId: saveRes.clinic.id,
      logoUrl: '',
    });
  }

  return {
    success: true,
    clinic: saveRes.clinic,
    warning,
  };
}
