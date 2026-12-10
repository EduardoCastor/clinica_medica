import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Paperclip,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import type {
  EvolutionAttachmentMimeType,
  EvolutionFieldKey,
  MedicalRecordFieldAttachment,
} from '../../types';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import {
  EVOLUTION_ATTACHMENT_ACCEPT,
  formatAttachmentFileSize,
  readFileHeaderBytes,
  validateEvolutionAttachmentFile,
} from '../../services/pepAttachmentUtils';

export interface PendingEvolutionAttachment {
  localId: string;
  fieldKey: EvolutionFieldKey;
  file: File;
  mimeType: EvolutionAttachmentMimeType;
  objectUrl: string;
  description?: string;
}

export interface PreviewAttachmentState {
  title: string;
  url: string;
  mimeType: string;
  fileName: string;
  fileSizeBytes?: number;
  isLocalDraft?: boolean;
}

// In-memory short-lived signed URL cache (240s, strictly shorter than 300s Supabase TTL)
const signedUrlMemoryCache = new Map<string, { url: string; expiresAt: number }>();

async function resolveCachedSignedUrl(
  att: MedicalRecordFieldAttachment,
  auditLabel?: string
): Promise<{ url?: string; error?: string }> {
  const cacheKey = `${att.storageBucket}:${att.storagePath}`;
  const cached = signedUrlMemoryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { url: cached.url };
  }

  const res = await ClinicalCloudService.getSignedDocumentUrl(
    att.storageBucket,
    att.storagePath,
    300,
    auditLabel
      ? {
          organizationId: att.organizationId,
          entityId: att.medicalRecordId,
          label: auditLabel,
        }
      : undefined
  );

  if (res.url) {
    signedUrlMemoryCache.set(cacheKey, {
      url: res.url,
      expiresAt: Date.now() + 240_000,
    });
  }
  return res;
}

export const AttachmentPreviewModal: React.FC<{
  preview: PreviewAttachmentState | null;
  onClose: () => void;
}> = ({ preview, onClose }) => {
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    setZoom(1);
  }, [preview?.url]);

  if (!preview) return null;

  const isImage = preview.mimeType.startsWith('image/');

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4">
      <div className="w-full max-w-5xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h4 className="text-sm font-semibold truncate">{preview.title}</h4>
            <p className="text-[11px] text-slate-400 truncate">
              {preview.fileName}
              {preview.fileSizeBytes ? ` · ${formatAttachmentFileSize(preview.fileSizeBytes)}` : ''}
              {preview.isLocalDraft
                ? ' · Pré-visualização local (rascunho)'
                : ' · Acesso temporário protegido (URL assinada)'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isImage && (
              <div className="flex items-center gap-1 bg-slate-800 rounded-lg px-1.5 py-1 border border-slate-700">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="p-1 text-slate-300 hover:text-white rounded"
                  title="Reduzir zoom"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono text-slate-200 px-1.5 tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="p-1 text-slate-300 hover:text-white rounded"
                  title="Ampliar zoom"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="p-1 text-slate-300 hover:text-white rounded"
                  title="Zoom padrão"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <a
              href={preview.url}
              download={preview.fileName}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-amber-300 hover:bg-amber-200 rounded-lg inline-flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar</span>
            </a>

            <a
              href={preview.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg inline-flex items-center gap-1 transition"
              title="Abrir em nova guia"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg transition"
              title="Fechar visualização"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 overflow-auto p-4 flex items-center justify-center min-h-[60vh]">
          {isImage ? (
            <img
              src={preview.url}
              alt={preview.title}
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
              className="max-w-full max-h-[76vh] object-contain rounded-lg shadow-sm transition-transform duration-150"
            />
          ) : (
            <iframe
              src={preview.url}
              title={preview.title}
              className="w-full h-[76vh] bg-white rounded-lg border border-slate-200"
            />
          )}
        </div>
      </div>
    </div>
  );
};

const SavedImageThumbnail: React.FC<{
  attachment: MedicalRecordFieldAttachment;
  onClick: () => void;
}> = ({ attachment, onClick }) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(attachment.signedUrl || null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (attachment.signedUrl) {
      setThumbUrl(attachment.signedUrl);
      return;
    }
    void resolveCachedSignedUrl(attachment).then((res) => {
      if (cancelled) return;
      if (res.url) {
        setThumbUrl(res.url);
      } else {
        setFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [attachment.id, attachment.storageBucket, attachment.storagePath, attachment.signedUrl]);

  if (failed || !thumbUrl) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center text-slate-400 shrink-0 hover:border-sky-300 transition"
        title="Visualizar imagem"
      >
        {!failed && !thumbUrl ? (
          <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
        ) : (
          <ImageIcon className="w-4 h-4" />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-12 h-12 rounded-lg border border-slate-200 overflow-hidden bg-slate-100 shrink-0 hover:ring-2 hover:ring-sky-500 transition"
      title={`Ampliar ${attachment.fileName}`}
    >
      <img
        src={thumbUrl}
        alt={attachment.fileName}
        className="w-full h-full object-cover"
      />
    </button>
  );
};

interface EvolutionFieldAttachmentsProps {
  fieldKey: EvolutionFieldKey;
  fieldLabel?: string;
  readOnly?: boolean;
  isSignedRecord?: boolean;
  savedAttachments?: MedicalRecordFieldAttachment[];
  pendingAttachments?: PendingEvolutionAttachment[];
  onAddPendingFiles?: (items: PendingEvolutionAttachment[]) => void;
  onRemovePendingFile?: (localId: string) => void;
  onRemoveSavedAttachment?: (attachment: MedicalRecordFieldAttachment) => void;
  onPreviewAttachment?: (preview: PreviewAttachmentState) => void;
  compact?: boolean;
}

export const EvolutionFieldAttachments: React.FC<EvolutionFieldAttachmentsProps> = ({
  fieldKey,
  fieldLabel,
  readOnly = false,
  isSignedRecord = false,
  savedAttachments = [],
  pendingAttachments = [],
  onAddPendingFiles,
  onRemovePendingFile,
  onRemoveSavedAttachment,
  onPreviewAttachment,
  compact = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [loadingAttachmentId, setLoadingAttachmentId] = useState<string | null>(null);
  const [internalPreview, setInternalPreview] = useState<PreviewAttachmentState | null>(null);

  const totalCount = savedAttachments.length + pendingAttachments.length;

  if (readOnly && totalCount === 0) {
    return null;
  }

  const openPreview = (preview: PreviewAttachmentState) => {
    if (onPreviewAttachment) {
      onPreviewAttachment(preview);
    } else {
      setInternalPreview(preview);
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || readOnly || !onAddPendingFiles) return;
    setValidationError('');

    const accepted: PendingEvolutionAttachment[] = [];
    const errors: string[] = [];

    for (const file of Array.from(fileList)) {
      try {
        const headerBytes = await readFileHeaderBytes(file);
        const validation = validateEvolutionAttachmentFile({
          fileName: file.name,
          sizeBytes: file.size,
          headerBytes,
          declaredMimeType: file.type,
        });

        if (!validation.valid) {
          errors.push(validation.error);
          continue;
        }

        accepted.push({
          localId: `pending_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          fieldKey,
          file,
          mimeType: validation.mimeType,
          objectUrl: URL.createObjectURL(file),
        });
      } catch {
        errors.push(`Não foi possível ler o arquivo "${file.name}".`);
      }
    }

    if (accepted.length > 0) {
      onAddPendingFiles(accepted);
    }
    if (errors.length > 0) {
      setValidationError(errors.join(' '));
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleOpenSaved = async (att: MedicalRecordFieldAttachment, downloadOnly = false) => {
    setValidationError('');
    setLoadingAttachmentId(att.id);
    try {
      const res = await resolveCachedSignedUrl(
        att,
        `${downloadOnly ? 'Download' : 'Visualização'} anexo ${att.fileName} (campo ${att.fieldKey})`
      );
      if (!res.url) {
        setValidationError(res.error || 'Não foi possível gerar link seguro para o anexo.');
        return;
      }

      if (downloadOnly) {
        const link = document.createElement('a');
        link.href = res.url;
        link.download = att.fileName;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        openPreview({
          title: fieldLabel ? `${fieldLabel} · ${att.fileName}` : att.fileName,
          url: res.url,
          mimeType: att.mimeType,
          fileName: att.fileName,
          fileSizeBytes: att.fileSizeBytes,
          isLocalDraft: false,
        });
      }
    } finally {
      setLoadingAttachmentId(null);
    }
  };

  return (
    <div
      className={`rounded-xl border transition ${
        isDragging
          ? 'border-sky-400 bg-sky-50/70'
          : readOnly
            ? 'border-slate-200/80 bg-white/80'
            : 'border-slate-200 bg-slate-50/70'
      } ${compact ? 'p-2.5' : 'p-3'} space-y-2`}
      onDragOver={(e) => {
        if (readOnly) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => {
        if (isDragging) setIsDragging(false);
      }}
      onDrop={(e) => {
        if (readOnly) return;
        e.preventDefault();
        setIsDragging(false);
        void handleFilesSelected(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
          <Paperclip className="w-3.5 h-3.5 text-slate-500" />
          <span>
            Anexos deste campo {totalCount > 0 ? `(${totalCount})` : ''}
          </span>
          {isSignedRecord && totalCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 ml-1">
              <Lock className="w-3 h-3" />
              Imutáveis (CFM)
            </span>
          )}
        </div>

        {!readOnly && (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={EVOLUTION_ATTACHMENT_ACCEPT}
              onChange={(e) => void handleFilesSelected(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1 text-[11px] font-semibold text-sky-700 bg-white hover:bg-sky-50 border border-sky-200 rounded-lg transition inline-flex items-center gap-1.5"
            >
              <Paperclip className="w-3 h-3" />
              <span>Anexar imagem ou PDF</span>
            </button>
            <span className="hidden sm:inline text-[10px] text-slate-400">
              JPG, PNG, WEBP ou PDF · máx. 15 MB
            </span>
          </div>
        )}
      </div>

      {validationError && (
        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
          <span>{validationError}</span>
        </div>
      )}

      {totalCount > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {savedAttachments.map((att) => {
            const isImage = att.mimeType.startsWith('image/');
            const isBusy = loadingAttachmentId === att.id;
            return (
              <div
                key={att.id}
                className="flex items-center justify-between gap-2.5 p-2 rounded-lg border border-slate-200 bg-white"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isImage ? (
                    <SavedImageThumbnail
                      attachment={att}
                      onClick={() => void handleOpenSaved(att, false)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleOpenSaved(att, false)}
                      className="w-12 h-12 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 flex flex-col items-center justify-center shrink-0 hover:bg-rose-100 transition"
                      title={`Visualizar PDF ${att.fileName}`}
                    >
                      <FileText className="w-4 h-4" />
                      <span className="text-[9px] font-bold mt-0.5">PDF</span>
                    </button>
                  )}

                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-800 truncate" title={att.fileName}>
                      {att.fileName}
                    </p>
                    <p className="text-[10px] text-slate-500 tabular-nums truncate">
                      {formatAttachmentFileSize(att.fileSizeBytes)} ·{' '}
                      {isImage ? att.mimeType.replace('image/', '').toUpperCase() : 'PDF'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleOpenSaved(att, false)}
                    className="p-1.5 text-sky-700 hover:bg-sky-50 rounded-md transition disabled:opacity-50"
                    title="Visualizar arquivo"
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleOpenSaved(att, true)}
                    className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md transition disabled:opacity-50"
                    title="Baixar arquivo"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  {!readOnly && !isSignedRecord && !att.addendumId && onRemoveSavedAttachment && (
                    <button
                      type="button"
                      onClick={() => onRemoveSavedAttachment(att)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition"
                      title="Remover anexo do rascunho"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {pendingAttachments.map((item) => {
            const isImage = item.mimeType.startsWith('image/');
            return (
              <div
                key={item.localId}
                className="flex items-center justify-between gap-2.5 p-2 rounded-lg border border-sky-200 bg-sky-50/40"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isImage ? (
                    <button
                      type="button"
                      onClick={() =>
                        openPreview({
                          title: fieldLabel ? `${fieldLabel} · ${item.file.name}` : item.file.name,
                          url: item.objectUrl,
                          mimeType: item.mimeType,
                          fileName: item.file.name,
                          fileSizeBytes: item.file.size,
                          isLocalDraft: true,
                        })
                      }
                      className="w-12 h-12 rounded-lg border border-sky-200 overflow-hidden bg-white shrink-0 hover:ring-2 hover:ring-sky-500 transition"
                      title={`Ampliar ${item.file.name}`}
                    >
                      <img
                        src={item.objectUrl}
                        alt={item.file.name}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        openPreview({
                          title: fieldLabel ? `${fieldLabel} · ${item.file.name}` : item.file.name,
                          url: item.objectUrl,
                          mimeType: item.mimeType,
                          fileName: item.file.name,
                          fileSizeBytes: item.file.size,
                          isLocalDraft: true,
                        })
                      }
                      className="w-12 h-12 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 flex flex-col items-center justify-center shrink-0 hover:bg-rose-100 transition"
                      title={`Visualizar PDF ${item.file.name}`}
                    >
                      <FileText className="w-4 h-4" />
                      <span className="text-[9px] font-bold mt-0.5">PDF</span>
                    </button>
                  )}

                  <div className="min-w-0">
                    <p
                      className="text-[11px] font-semibold text-slate-800 truncate"
                      title={item.file.name}
                    >
                      {item.file.name}
                    </p>
                    <p className="text-[10px] text-sky-700 tabular-nums truncate">
                      {formatAttachmentFileSize(item.file.size)} · Aguardando salvamento
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      openPreview({
                        title: fieldLabel ? `${fieldLabel} · ${item.file.name}` : item.file.name,
                        url: item.objectUrl,
                        mimeType: item.mimeType,
                        fileName: item.file.name,
                        fileSizeBytes: item.file.size,
                        isLocalDraft: true,
                      })
                    }
                    className="p-1.5 text-sky-700 hover:bg-sky-100 rounded-md transition"
                    title="Pré-visualizar"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  {!readOnly && onRemovePendingFile && (
                    <button
                      type="button"
                      onClick={() => onRemovePendingFile(item.localId)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition"
                      title="Remover anexo pendente"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!onPreviewAttachment && (
        <AttachmentPreviewModal
          preview={internalPreview}
          onClose={() => setInternalPreview(null)}
        />
      )}
    </div>
  );
};
