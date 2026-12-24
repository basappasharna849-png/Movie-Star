import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { Movie, QualityOption, VALIDATION_LIMITS } from '../types';
import { getApproxCityRegion, getDeviceType, sanitizeMediaUrl } from '../utils/helpers';

interface VideoPlayerModalProps {
  movie: Movie;
  initialQuality?: QualityOption;
  sessionId: string;
  onClose: () => void;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  movie,
  initialQuality,
  sessionId,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [quality, setQuality] = useState<QualityOption>(initialQuality || movie.defaultQuality);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState('');

  const activeSource = (() => {
    if (quality === '720p HD' && movie.videoUrl720p) return sanitizeMediaUrl(movie.videoUrl720p);
    if (quality === '480p SD' && movie.videoUrl480p) return sanitizeMediaUrl(movie.videoUrl480p);
    return sanitizeMediaUrl(movie.videoUrl);
  })();

  const safePoster = sanitizeMediaUrl(movie.thumbnailUrl, true);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Preserve timestamp on quality switch
  const handleQualityChange = (next: QualityOption) => {
    const v = videoRef.current;
    const savedTime = v ? v.currentTime : 0;
    const wasPlaying = v ? !v.paused : false;
    setQuality(next);
    setShowQualityMenu(false);
    setVideoError(false);

    window.setTimeout(() => {
      const target = videoRef.current;
      if (!target) return;
      target.currentTime = savedTime;
      if (wasPlaying) {
        void target.play().catch(() => {});
      }
    }, 80);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => setVideoError(true));
    } else {
      v.pause();
    }
  };

  const seekBy = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    const v = videoRef.current;
    if (v && Number.isFinite(next)) {
      v.currentTime = next;
      setCurrentTime(next);
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const handleDownload = async () => {
    if (!movie.allowDownload || !activeSource) return;
    setDownloadNotice('Starting download...');

    // Increment public video download counter safely
    try {
      const statsRef = doc(db, 'stats', 'public');
      const snap = await getDoc(statsRef);
      if (snap.exists()) {
        const data = snap.data() as { totalVideoDownloads?: number };
        await updateDoc(statsRef, {
          totalVideoDownloads: (data.totalVideoDownloads || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(statsRef, {
          totalAppDownloads: 0,
          totalMoviesBought: 0,
          totalVideoDownloads: 1,
          updatedAt: serverTimestamp(),
        });
      }
      await addDoc(collection(db, 'activityLogs'), {
        sessionId: sessionId.slice(0, VALIDATION_LIMITS.ID_MAX),
        eventType: 'video_download',
        cityRegion: getApproxCityRegion().slice(0, VALIDATION_LIMITS.CITY_MAX),
        deviceType: getDeviceType(),
        movieTitle: movie.title.slice(0, VALIDATION_LIMITS.MOVIE_TITLE_MAX),
        purchaseStatus: 'downloaded',
        amount: 0,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking stat update
    }

    const a = document.createElement('a');
    a.href = activeSource;
    a.download = `${movie.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'movie-star'}.mp4`;
    a.rel = 'noopener noreferrer';
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    a.remove();

    window.setTimeout(() => setDownloadNotice(''), 2500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${movie.title}`}
    >
      <div
        ref={containerRef}
        className="relative flex h-full w-full max-w-5xl flex-col overflow-hidden bg-[#070B14] sm:h-auto sm:rounded-2xl sm:border sm:border-slate-800"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 bg-[#070B14]/95 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-white truncate sm:text-lg">
              {movie.title}
            </h2>
            <p className="text-xs text-slate-400">
              {quality} · {movie.genre}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {movie.allowDownload ? (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3.5 text-xs font-medium text-blue-200 transition hover:bg-blue-600/25 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Download Video</span>
                <span className="sm:hidden">Save</span>
              </button>
            ) : (
              <span className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-800 px-3 text-xs text-slate-500 whitespace-nowrap">
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Downloads disabled</span>
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close player"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Video viewport */}
        <div className="relative flex flex-1 items-center justify-center bg-black sm:aspect-video">
          {!videoError && activeSource ? (
            <video
              ref={videoRef}
              key={activeSource}
              src={activeSource}
              poster={safePoster || undefined}
              playsInline
              onClick={togglePlay}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
              onError={() => setVideoError(true)}
              className="max-h-full w-full cursor-pointer object-contain"
            />
          ) : (
            <div className="relative flex h-full min-h-[260px] w-full flex-col items-center justify-center overflow-hidden p-6 text-center">
              {safePoster && (
                <img
                  src={safePoster}
                  alt={movie.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover opacity-25 blur-sm"
                />
              )}
              <div className="relative z-10 max-w-md">
                <AlertCircle className="mx-auto mb-3 h-10 w-10 text-amber-400" />
                <h3 className="font-display text-lg font-semibold text-white">
                  Stream Unavailable in Browser
                </h3>
                <p className="mt-1.5 text-sm text-slate-300">
                  This video source could not be decoded directly. Make sure the admin configured a valid MP4/WebM streaming URL.
                </p>
                {activeSource && (
                  <a
                    href={activeSource}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    Open Video Link
                  </a>
                )}
              </div>
            </div>
          )}

          {downloadNotice && (
            <div className="absolute right-4 top-4 rounded-lg bg-emerald-600/90 px-3 py-1.5 text-xs font-medium text-white shadow">
              {downloadNotice}
            </div>
          )}
        </div>

        {/* Custom control bar */}
        <div className="border-t border-slate-800/80 bg-[#0A101E] px-4 py-3 sm:px-5">
          {/* Scrubber */}
          <div className="flex items-center gap-3">
            <span className="w-12 font-mono text-[11px] tabular-nums text-slate-400">
              {formatClock(currentTime)}
            </span>
            <input
              type="range"
              aria-label="Seek video"
              min={0}
              max={duration || 100}
              step={0.5}
              value={currentTime}
              onChange={handleScrub}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-700 accent-blue-500"
            />
            <span className="w-12 text-right font-mono text-[11px] tabular-nums text-slate-400">
              {formatClock(duration)}
            </span>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600 text-white transition hover:bg-blue-500"
              >
                {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
              </button>
              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Rewind 10 seconds"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Forward 10 seconds"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                <RotateCw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>

            <div className="relative flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowQualityMenu((v) => !v)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 transition hover:border-slate-500 whitespace-nowrap"
              >
                <Settings2 className="h-3.5 w-3.5 text-blue-400" />
                {quality}
              </button>

              {showQualityMenu && (
                <div className="absolute bottom-12 right-12 z-20 min-w-[150px] overflow-hidden rounded-xl border border-slate-700 bg-[#0D1424] py-1 shadow-xl">
                  {movie.qualityOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleQualityChange(opt)}
                      className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-xs transition ${
                        opt === quality
                          ? 'bg-blue-600/20 font-semibold text-blue-300'
                          : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <span>{opt}</span>
                      {opt === quality && <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
