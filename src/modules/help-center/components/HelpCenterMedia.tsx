import React, { useState } from 'react';
import { Camera, Maximize2, Play, X } from 'lucide-react';
import { HelpImageMedia, HelpMediaItem, HelpVideoMedia } from '../types';

function isValidVideoId(provider: 'youtube' | 'vimeo', videoId: string): boolean {
  const trimmed = (videoId || '').trim();
  if (!trimmed) return false;
  if (provider === 'youtube') {
    return /^[a-zA-Z0-9_-]{11}$/.test(trimmed);
  }
  return /^\d{6,12}$/.test(trimmed);
}

function buildEmbedUrl(video: HelpVideoMedia): string | null {
  if (!isValidVideoId(video.provider, video.videoId)) return null;
  if (video.provider === 'youtube') {
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.videoId)}?rel=0&modestbranding=1`;
  }
  return `https://player.vimeo.com/video/${encodeURIComponent(video.videoId)}?dnt=1`;
}

const HelpCenterImageFigure: React.FC<{ media: HelpImageMedia }> = ({ media }) => {
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [imgError, setImgError] = useState(false);
  const hasRealImage = Boolean(media.src) && !imgError;

  return (
    <>
      <figure className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
        {hasRealImage ? (
          <button
            type="button"
            onClick={() => setIsZoomOpen(true)}
            className="group relative block w-full text-left focus:outline-none focus:ring-2 focus:ring-sky-600 focus:ring-inset"
            aria-label={`Ampliar imagem: ${media.alt}`}
          >
            <img
              src={media.src}
              alt={media.alt}
              loading="lazy"
              onError={() => setImgError(true)}
              className="w-full h-auto max-h-[460px] object-contain bg-white"
            />
            {media.annotations?.map((pin) => (
              <span
                key={pin.number}
                title={pin.label}
                style={{ left: `${pin.xPercent}%`, top: `${pin.yPercent}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-sky-700 text-white text-xs font-bold flex items-center justify-center border-2 border-white shadow-sm tabular-nums"
              >
                {pin.number}
              </span>
            ))}
            <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/80 text-white text-[11px] font-medium opacity-0 group-hover:opacity-100 transition-opacity">
              <Maximize2 className="w-3.5 h-3.5" />
              Ampliar captura
            </span>
          </button>
        ) : (
          <div className="p-6 sm:p-8 flex flex-col items-center justify-center text-center bg-slate-50 border-b border-slate-200">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-500 flex items-center justify-center mb-3">
              <Camera className="w-5 h-5" />
            </div>
            <p className="text-xs font-semibold text-slate-800">
              Espaço reservado para captura de tela oficial
            </p>
            <p className="text-xs text-slate-600 mt-1 max-w-md leading-relaxed">
              {media.captureGuide}
            </p>
          </div>
        )}

        <figcaption className="px-4 py-3 text-xs text-slate-600 bg-white flex flex-col gap-1.5">
          <span>{media.caption}</span>
          {media.annotations && media.annotations.length > 0 && (
            <ol className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
              {media.annotations.map((pin) => (
                <li key={pin.number} className="tabular-nums">
                  <strong className="text-slate-800">{pin.number}.</strong> {pin.label}
                </li>
              ))}
            </ol>
          )}
        </figcaption>
      </figure>

      {isZoomOpen && hasRealImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={media.alt}
          onClick={() => setIsZoomOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs p-4 sm:p-8 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl w-full bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-slate-200 bg-white">
              <p className="text-xs font-semibold text-slate-800 truncate">{media.caption}</p>
              <button
                type="button"
                onClick={() => setIsZoomOpen(false)}
                aria-label="Fechar ampliação"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 overflow-auto max-h-[80vh]">
              <img
                src={media.src}
                alt={media.alt}
                className="w-full h-auto object-contain rounded-lg bg-white border border-slate-200"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const HelpCenterVideoFigure: React.FC<{ media: HelpVideoMedia }> = ({ media }) => {
  const [isLoaded, setIsLoaded] = useState(false);
  const embedUrl = buildEmbedUrl(media);

  if (!embedUrl) return null;

  return (
    <figure className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="relative aspect-video w-full bg-slate-900">
        {isLoaded ? (
          <iframe
            src={embedUrl}
            title={media.title}
            loading="lazy"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 w-full h-full border-0"
          />
        ) : (
          <button
            type="button"
            onClick={() => setIsLoaded(true)}
            className="absolute inset-0 w-full h-full flex flex-col items-center justify-center gap-3 text-white bg-slate-900 hover:bg-slate-800 transition-colors p-6 text-center"
            aria-label={`Carregar vídeo tutorial: ${media.title}`}
          >
            <span className="w-14 h-14 rounded-full bg-sky-700 hover:bg-sky-600 flex items-center justify-center transition-colors">
              <Play className="w-6 h-6 ml-0.5 fill-current" />
            </span>
            <div className="space-y-1 max-w-md">
              <p className="text-sm font-semibold">{media.title}</p>
              <p className="text-xs text-slate-300">
                Clique para carregar o vídeo ({media.provider === 'youtube' ? 'YouTube' : 'Vimeo'}
                {media.duration ? ` · ${media.duration}` : ''})
              </p>
            </div>
          </button>
        )}
      </div>
      {media.caption && (
        <figcaption className="px-4 py-3 text-xs text-slate-600 border-t border-slate-200">
          {media.caption}
        </figcaption>
      )}
    </figure>
  );
};

export const HelpCenterMedia: React.FC<{ media: HelpMediaItem }> = ({ media }) => {
  if (media.type === 'video') {
    return <HelpCenterVideoFigure media={media} />;
  }
  return <HelpCenterImageFigure media={media} />;
};
