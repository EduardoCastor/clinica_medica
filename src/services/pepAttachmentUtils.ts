import type {
  EvolutionAttachmentMimeType,
  EvolutionFieldKey,
  EvolutionMethod,
  MedicalRecordEntry,
  MedicalRecordFieldAttachment,
} from '../types';

export const MAX_EVOLUTION_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_EVOLUTION_ATTACHMENT_MIME_TYPES = new Set<EvolutionAttachmentMimeType>([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const EVOLUTION_ATTACHMENT_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';

export const EVOLUTION_FIELD_LABELS: Record<EvolutionFieldKey, string> = {
  subjective: 'S — Subjetivo (Queixa Principal & Histórico)',
  objective: 'O — Objetivo (Exame Físico & Sinais Vitais)',
  assessment: 'A — Avaliação (Hipótese Diagnóstica & CID-10)',
  plan: 'P — Plano Terapêutico & Condutas',
  free_evolution: 'Evolução Clínica Livre',
};

export const SOAP_FIELD_KEYS: EvolutionFieldKey[] = [
  'subjective',
  'objective',
  'assessment',
  'plan',
];

const EXTENSION_MIME_MAP: Record<string, EvolutionAttachmentMimeType> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Inspects file magic bytes so spoofed extensions or spoofed Content-Type headers are rejected.
 */
export function detectClinicalMimeTypeFromBytes(
  bytes: Uint8Array
): EvolutionAttachmentMimeType | null {
  if (!bytes || bytes.length < 4) return null;

  // PDF: "%PDF-" (25 50 44 46 2D)
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function validateEvolutionAttachmentFile(params: {
  fileName: string;
  sizeBytes: number;
  headerBytes: Uint8Array;
  declaredMimeType?: string;
}):
  | { valid: true; mimeType: EvolutionAttachmentMimeType }
  | { valid: false; error: string } {
  const { fileName, sizeBytes, headerBytes, declaredMimeType } = params;

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { valid: false, error: `O arquivo "${fileName}" está vazio.` };
  }

  if (sizeBytes > MAX_EVOLUTION_ATTACHMENT_BYTES) {
    return {
      valid: false,
      error: `O arquivo "${fileName}" excede o limite máximo permitido de 15 MB.`,
    };
  }

  const detectedMime = detectClinicalMimeTypeFromBytes(headerBytes);
  if (!detectedMime || !ALLOWED_EVOLUTION_ATTACHMENT_MIME_TYPES.has(detectedMime)) {
    return {
      valid: false,
      error: `Assinatura de arquivo não permitida para "${fileName}". Aceito apenas PDF, JPG, PNG ou WEBP válidos.`,
    };
  }

  const ext = (fileName.split('.').pop() || '').trim().toLowerCase();
  const extMime = EXTENSION_MIME_MAP[ext];
  if (ext && extMime && extMime !== detectedMime) {
    return {
      valid: false,
      error: `A extensão de "${fileName}" não corresponde ao conteúdo real do arquivo (${detectedMime}).`,
    };
  }

  const normalizedDeclared = (declaredMimeType || '').trim().toLowerCase();
  if (normalizedDeclared && normalizedDeclared !== detectedMime) {
    const isJpegAlias =
      detectedMime === 'image/jpeg' &&
      (normalizedDeclared === 'image/jpg' || normalizedDeclared === 'image/pjpeg');
    if (!isJpegAlias) {
      return {
        valid: false,
        error: `O tipo informado para "${fileName}" (${normalizedDeclared}) diverge do arquivo real (${detectedMime}).`,
      };
    }
  }

  return { valid: true, mimeType: detectedMime };
}

export async function readFileHeaderBytes(file: Blob, byteCount = 16): Promise<Uint8Array> {
  const slice = file.slice(0, byteCount);
  const buffer = await slice.arrayBuffer();
  return new Uint8Array(buffer);
}

export async function computeFileSha256Hex(file: Blob): Promise<string | undefined> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return undefined;
    const buffer = await file.arrayBuffer();
    const digest = await subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

export function sanitizeEvolutionAttachmentFileName(name: string): string {
  const normalized = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || `anexo_${Date.now()}.pdf`;
}

export function buildEvolutionAttachmentStoragePath(params: {
  organizationId: string;
  patientId: string;
  medicalRecordId: string;
  fieldKey: EvolutionFieldKey;
  fileName: string;
  uniqueToken?: string;
}): string {
  const safeName = sanitizeEvolutionAttachmentFileName(params.fileName);
  const token =
    params.uniqueToken ||
    (typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
  return `${params.organizationId}/${params.patientId}/evolutions/${params.medicalRecordId}/${params.fieldKey}/${token}_${safeName}`;
}

export function isMethodFieldCompatible(
  method: EvolutionMethod,
  fieldKey: EvolutionFieldKey
): boolean {
  if (method === 'free_text') {
    return fieldKey === 'free_evolution';
  }
  return (
    fieldKey === 'subjective' ||
    fieldKey === 'objective' ||
    fieldKey === 'assessment' ||
    fieldKey === 'plan'
  );
}

export function validateEvolutionDraftBeforeSave(params: {
  consultationType: EvolutionMethod;
  chiefComplaint: string;
  therapeuticPlan: string;
  evolutionNotes: string;
}): { valid: true } | { valid: false; message: string } {
  if (params.consultationType === 'free_text') {
    if (!params.evolutionNotes.trim()) {
      return {
        valid: false,
        message: 'Por favor, descreva a Evolução Clínica Livre antes de salvar ou assinar.',
      };
    }
    return { valid: true };
  }

  if (!params.chiefComplaint.trim() || !params.therapeuticPlan.trim()) {
    return {
      valid: false,
      message: 'Por favor, informe ao menos a Queixa Principal (S) e o Plano Terapêutico (P).',
    };
  }
  return { valid: true };
}

export function resolveEvolutionSummaryText(
  record: Pick<
    MedicalRecordEntry,
    'consultationType' | 'chiefComplaint' | 'therapeuticPlan' | 'evolutionNotes'
  >
): string {
  if (record.consultationType === 'free_text') {
    return (
      (record.evolutionNotes || '').trim() ||
      (record.chiefComplaint || '').trim() ||
      (record.therapeuticPlan || '').trim() ||
      'Evolução clínica em texto livre registrada.'
    );
  }
  return (
    (record.chiefComplaint || '').trim() ||
    (record.evolutionNotes || '').trim() ||
    (record.therapeuticPlan || '').trim() ||
    'Evolução clínica registrada.'
  );
}

export function groupAttachmentsByField(
  attachments: MedicalRecordFieldAttachment[] = []
): {
  byField: Record<EvolutionFieldKey, MedicalRecordFieldAttachment[]>;
  byAddendum: Map<string, MedicalRecordFieldAttachment[]>;
} {
  const byField: Record<EvolutionFieldKey, MedicalRecordFieldAttachment[]> = {
    subjective: [],
    objective: [],
    assessment: [],
    plan: [],
    free_evolution: [],
  };
  const byAddendum = new Map<string, MedicalRecordFieldAttachment[]>();

  for (const att of attachments) {
    if (att.addendumId) {
      const list = byAddendum.get(att.addendumId) || [];
      list.push(att);
      byAddendum.set(att.addendumId, list);
    } else if (att.fieldKey in byField) {
      byField[att.fieldKey].push(att);
    }
  }

  return { byField, byAddendum };
}

export function formatAttachmentFileSize(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
