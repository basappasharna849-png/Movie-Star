import React, { useState } from 'react';
import { CheckCircle2, Film, Play, Lock } from 'lucide-react';
import { Movie, PaymentStatus } from '../types';
import { formatDuration, formatINR, sanitizeMediaUrl } from '../utils/helpers';

interface MovieCardProps {
  movie: Movie;
  purchaseStatus?: PaymentStatus;
  onSelect: (movie: Movie) => void;
  forceRatio?: 'auto' | '16:9' | '9:16';
}

export const MovieCard: React.FC<MovieCardProps> = ({
  movie,
  purchaseStatus,
  onSelect,
  forceRatio = 'auto',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const ratio = forceRatio === 'auto' ? movie.aspectRatio : forceRatio;
  const aspectClass = ratio === '9:16' ? 'aspect-[9/16]' : 'aspect-video';
  const safeThumb = sanitizeMediaUrl(movie.thumbnailUrl, true);
  const isUnlocked = movie.isFree || purchaseStatus === 'approved' || purchaseStatus === 'pending';

  return (
    <button
      type="button"
      onClick={() => onSelect(movie)}
      className="group flex w-full flex-col overflow-hidden rounded-xl border border-slate-800/80 bg-[#0D1424] text-left transition duration-200 hover:border-blue-500/50 hover:bg-[#111A2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <div className={`relative w-full overflow-hidden bg-slate-900 ${aspectClass}`}>
        {safeThumb && !imgFailed ? (
          <img
            src={safeThumb}
            alt={movie.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-[#0F1B33] to-slate-950 p-4 text-center">
            <Film className="mb-2 h-8 w-8 text-blue-400/70" />
            <span className="font-display text-sm font-semibold text-slate-200 line-clamp-2">
              {movie.title}
            </span>
          </div>
        )}

        {/* Measured bottom scrim for legibility */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070B14]/85 via-transparent to-[#070B14]/25" />

        {/* Subtle play hover affordance */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-600/95 text-white shadow-lg">
            {isUnlocked ? <Play className="ml-0.5 h-5 w-5 fill-current" /> : <Lock className="h-4 w-4" />}
          </div>
        </div>

        {/* Single quiet price / unlock indicator in top-right */}
        <div className="absolute right-2.5 top-2.5">
          {purchaseStatus === 'approved' ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600/90 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
              <CheckCircle2 className="h-3 w-3" />
              Unlocked
            </span>
          ) : purchaseStatus === 'pending' ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-blue-600/90 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
              Watch Ready
            </span>
          ) : movie.isFree ? (
            <span className="rounded-md bg-emerald-600/90 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
              Free
            </span>
          ) : (
            <span className="rounded-md bg-[#070B14]/85 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-300 backdrop-blur-sm border border-amber-400/25">
              {formatINR(movie.price)}
            </span>
          )}
        </div>

        {/* Subtle quality label bottom-left */}
        <div className="absolute bottom-2.5 left-2.5">
          <span className="rounded bg-[#070B14]/80 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-slate-200 backdrop-blur-sm">
            {movie.defaultQuality}
          </span>
        </div>
      </div>

      {/* Zero-pill clean typography metadata below thumbnail */}
      <div className="flex flex-1 flex-col justify-between p-3.5">
        <h3 className="font-display text-[15px] font-semibold leading-snug text-white line-clamp-1 group-hover:text-blue-300 transition-colors">
          {movie.title}
        </h3>
        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-400 truncate">
          <span className="font-mono tabular-nums text-slate-300">
            {formatDuration(movie.durationHours, movie.durationMinutes)}
          </span>
          <span aria-hidden="true">·</span>
          <span>{movie.genre}</span>
          <span aria-hidden="true">·</span>
          <span>{movie.releaseYear}</span>
        </div>
      </div>
    </button>
  );
};
