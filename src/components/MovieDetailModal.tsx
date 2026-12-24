import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Film,
  Lock,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Movie, PaymentStatus, QualityOption } from '../types';
import { formatDuration, formatINR, sanitizeMediaUrl } from '../utils/helpers';

interface MovieDetailModalProps {
  movie: Movie;
  purchaseStatus?: PaymentStatus;
  onClose: () => void;
  onBuyClick: (movie: Movie) => void;
  onWatchClick: (movie: Movie, quality: QualityOption) => void;
}

export const MovieDetailModal: React.FC<MovieDetailModalProps> = ({
  movie,
  purchaseStatus,
  onClose,
  onBuyClick,
  onWatchClick,
}) => {
  const [selectedQuality, setSelectedQuality] = useState<QualityOption>(movie.defaultQuality);
  const [imgFailed, setImgFailed] = useState(false);

  const safeThumb = sanitizeMediaUrl(movie.thumbnailUrl, true);
  const isApproved = purchaseStatus === 'approved';
  const isSubmitted = purchaseStatus === 'pending';
  const isRejected = purchaseStatus === 'rejected';
  const canWatch = movie.isFree || isApproved || isSubmitted;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={movie.title}
      onClick={onClose}
    >
      <div
        className="animate-fade-slide relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-800 bg-[#0D1424] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-[#070B14]/80 text-slate-200 backdrop-blur-md transition hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Backdrop header */}
        <div className="relative h-56 w-full shrink-0 overflow-hidden bg-slate-900 sm:h-72">
          {safeThumb && !imgFailed ? (
            <img
              src={safeThumb}
              alt={movie.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950/30 to-slate-950">
              <Film className="h-14 w-14 text-blue-400/50" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D1424] via-[#0D1424]/45 to-transparent" />
          <div className="absolute bottom-4 left-5 right-5 sm:left-6 sm:right-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
              {movie.title}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300 sm:text-sm">
              <span className="font-mono tabular-nums">{movie.releaseYear}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {formatDuration(movie.durationHours, movie.durationMinutes)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{movie.genre}</span>
              <span aria-hidden="true">·</span>
              <span>{movie.aspectRatio} Format</span>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-5 pb-6 pt-3 sm:px-6">
          {/* Status notice for submitted/approved/rejected payments */}
          {isApproved && (
            <div className="mb-4 flex items-center gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>Purchase verified. This title is permanently unlocked for your device.</span>
            </div>
          )}
          {isSubmitted && (
            <div className="mb-4 flex items-center gap-2.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3.5 py-2.5 text-sm text-blue-200">
              <ShieldCheck className="h-4 w-4 shrink-0 text-blue-400" />
              <span>Payment submitted — instant playback unlocked while admin verifies your UTR.</span>
            </div>
          )}
          {isRejected && (
            <div className="mb-4 flex items-center gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
              <Lock className="h-4 w-4 shrink-0 text-rose-400" />
              <span>Your previous UTR submission was rejected. Please submit a valid transaction ID to unlock.</span>
            </div>
          )}

          <p className="text-sm leading-relaxed text-slate-300 sm:text-[15px]">
            {movie.description || 'Stream this title in crisp HD directly inside Movie Star.'}
          </p>

          {/* Quality Selector */}
          <div className="mt-5">
            <div className="mb-2 text-xs font-medium text-slate-400">Available Video Quality</div>
            <div className="flex flex-wrap gap-2">
              {movie.qualityOptions.map((q) => {
                const active = selectedQuality === q;
                return (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setSelectedQuality(q)}
                    className={`rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition ${
                      active
                        ? 'border-blue-500 bg-blue-600/20 text-blue-200'
                        : 'border-slate-700/80 bg-slate-900/60 text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {q}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Info strip */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-5">
            <div className="space-y-1">
              <div className="text-xs text-slate-400">Access &amp; Offline</div>
              <div className="flex items-center gap-2 text-sm text-slate-200">
                <span className="font-mono font-semibold tabular-nums text-white">
                  {movie.isFree ? 'Free to Watch' : formatINR(movie.price)}
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-300">
                  <Download className="h-3.5 w-3.5 text-slate-400" />
                  {movie.allowDownload ? 'Offline download enabled' : 'Streaming only'}
                </span>
              </div>
            </div>

            {canWatch ? (
              <button
                type="button"
                onClick={() => onWatchClick(movie, selectedQuality)}
                className="inline-flex h-12 min-w-[200px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white transition hover:bg-blue-500 active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                <Play className="h-4 w-4 fill-current" />
                {movie.isFree ? 'Watch Free Now' : 'Watch Now'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onBuyClick(movie)}
                className="inline-flex h-12 min-w-[220px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white transition hover:bg-blue-500 active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                <Lock className="h-4 w-4" />
                Buy &amp; Watch Now · {formatINR(movie.price)}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
