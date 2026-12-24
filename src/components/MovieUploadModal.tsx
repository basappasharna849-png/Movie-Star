import React, { useState } from 'react';
import { ImagePlus, Loader2, Upload, X } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import {
  ALL_QUALITIES,
  AspectRatioOption,
  Movie,
  MovieCategory,
  OperationType,
  QualityOption,
  VALIDATION_LIMITS,
} from '../types';
import { compressImageFile, generateSafeId, sanitizeMediaUrl } from '../utils/helpers';

interface MovieUploadModalProps {
  existingMovie?: Movie | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export const MovieUploadModal: React.FC<MovieUploadModalProps> = ({
  existingMovie,
  onClose,
  onSaved,
}) => {
  const [title, setTitle] = useState(existingMovie?.title || '');
  const [description, setDescription] = useState(existingMovie?.description || '');
  const [genre, setGenre] = useState(existingMovie?.genre || 'Action');
  const [category, setCategory] = useState<MovieCategory>(existingMovie?.category || 'movie');
  const [thumbnailUrl, setThumbnailUrl] = useState(existingMovie?.thumbnailUrl || '');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>(existingMovie?.aspectRatio || '16:9');
  const [durationHours, setDurationHours] = useState<number>(existingMovie?.durationHours ?? 1);
  const [durationMinutes, setDurationMinutes] = useState<number>(existingMovie?.durationMinutes ?? 45);
  const [qualityOptions, setQualityOptions] = useState<QualityOption[]>(
    existingMovie?.qualityOptions?.length ? existingMovie.qualityOptions : ['1080p Full HD', '720p HD'],
  );
  const [defaultQuality, setDefaultQuality] = useState<QualityOption>(
    existingMovie?.defaultQuality || '1080p Full HD',
  );
  const [isFree, setIsFree] = useState<boolean>(existingMovie?.isFree ?? false);
  const [price, setPrice] = useState<number>(existingMovie?.price ?? 120);
  const [allowDownload, setAllowDownload] = useState<boolean>(existingMovie?.allowDownload ?? true);
  const [isFeatured, setIsFeatured] = useState<boolean>(existingMovie?.isFeatured ?? false);
  const [releaseYear, setReleaseYear] = useState<number>(existingMovie?.releaseYear ?? 2026);
  const [videoUrl, setVideoUrl] = useState(existingMovie?.videoUrl || '');
  const [videoUrl720p, setVideoUrl720p] = useState(existingMovie?.videoUrl720p || '');
  const [videoUrl480p, setVideoUrl480p] = useState(existingMovie?.videoUrl480p || '');
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleThumbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const dataUrl = await compressImageFile(file, 640, 0.72);
      if (dataUrl.length > VALIDATION_LIMITS.THUMBNAIL_URL_MAX) {
        const smaller = await compressImageFile(file, 420, 0.58);
        setThumbnailUrl(smaller);
      } else {
        setThumbnailUrl(dataUrl);
      }
    } catch {
      setError('Could not process thumbnail image. Try a smaller JPG/PNG or paste an image URL.');
    } finally {
      setCompressing(false);
    }
  };

  const toggleQuality = (opt: QualityOption) => {
    setQualityOptions((prev) => {
      const exists = prev.includes(opt);
      if (exists) {
        if (prev.length === 1) return prev;
        const next = prev.filter((item) => item !== opt);
        if (defaultQuality === opt) setDefaultQuality(next[0]);
        return next;
      }
      return [...prev, opt];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanTitle = title.trim().slice(0, VALIDATION_LIMITS.MOVIE_TITLE_MAX);
    const cleanDesc = description.trim().slice(0, VALIDATION_LIMITS.MOVIE_DESC_MAX);
    const cleanGenre = genre.trim().slice(0, VALIDATION_LIMITS.MOVIE_GENRE_MAX) || 'Drama';
    const cleanThumb = sanitizeMediaUrl(thumbnailUrl, true);
    const cleanVideo = sanitizeMediaUrl(videoUrl);
    const clean720 = sanitizeMediaUrl(videoUrl720p);
    const clean480 = sanitizeMediaUrl(videoUrl480p);

    if (!cleanTitle) {
      setError('Please enter a video title.');
      return;
    }
    if (!cleanThumb) {
      setError('Please upload a thumbnail image or provide a valid https:// image URL.');
      return;
    }
    if (cleanThumb.length > VALIDATION_LIMITS.THUMBNAIL_URL_MAX) {
      setError('Thumbnail image is too large. Please upload a smaller image or use an external URL.');
      return;
    }
    if (!cleanVideo) {
      setError('Please provide a valid MP4/WebM streaming URL (https://...).');
      return;
    }

    const safeQualities = qualityOptions.length ? qualityOptions : (['1080p Full HD'] as QualityOption[]);
    const safeDefault = safeQualities.includes(defaultQuality) ? defaultQuality : safeQualities[0];
    const safePrice = isFree ? 0 : Math.max(1, Math.min(VALIDATION_LIMITS.MAX_PRICE, Math.round(Number(price) || 0)));

    const payload: Record<string, unknown> = {
      title: cleanTitle,
      description: cleanDesc,
      genre: cleanGenre,
      category,
      thumbnailUrl: cleanThumb,
      aspectRatio,
      durationHours: Math.max(0, Math.min(99, Math.floor(Number(durationHours) || 0))),
      durationMinutes: Math.max(0, Math.min(59, Math.floor(Number(durationMinutes) || 0))),
      qualityOptions: safeQualities.slice(0, 4),
      defaultQuality: safeDefault,
      isFree,
      price: safePrice,
      allowDownload,
      videoUrl: cleanVideo.slice(0, VALIDATION_LIMITS.VIDEO_URL_MAX),
      isFeatured,
      releaseYear: Math.max(1900, Math.min(2100, Math.floor(Number(releaseYear) || 2026))),
      updatedAt: serverTimestamp(),
    };

    if (clean720) payload.videoUrl720p = clean720.slice(0, VALIDATION_LIMITS.VIDEO_URL_MAX);
    if (clean480) payload.videoUrl480p = clean480.slice(0, VALIDATION_LIMITS.VIDEO_URL_MAX);

    setSaving(true);
    const docId = existingMovie && !existingMovie.isShowcase ? existingMovie.id : generateSafeId('mov');

    try {
      if (existingMovie && !existingMovie.isShowcase) {
        await updateDoc(doc(db, 'movies', docId), payload);
        onSaved(`Updated "${cleanTitle}" successfully.`);
      } else {
        await setDoc(doc(db, 'movies', docId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        onSaved(`Published "${cleanTitle}" to Movie Star.`);
      }
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, existingMovie && !existingMovie.isShowcase ? OperationType.UPDATE : OperationType.CREATE, `movies/${docId}`);
      } catch {
        setError('Failed to save video. Make sure you are signed in as the verified Admin.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={existingMovie ? 'Edit Video' : 'Add New Video'}
      onClick={onClose}
    >
      <div
        className="animate-fade-slide flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-800 bg-[#0D1424] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="font-display text-lg font-bold text-white">
            {existingMovie && !existingMovie.isShowcase ? 'Edit Video' : 'Add New Movie / Video'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close form"
            className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-5 space-y-5">
          {/* Title & Category */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Video Title *</label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.MOVIE_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Midnight Express"
                className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MovieCategory)}
                className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="movie">Movie</option>
                <option value="series">Series</option>
                <option value="short">Short Film</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Synopsis / Description</label>
            <textarea
              rows={2}
              maxLength={VALIDATION_LIMITS.MOVIE_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short storyline shown on the detail page..."
              className="w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Thumbnail Upload & Aspect Ratio */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Thumbnail Image *</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={thumbnailUrl}
                  onChange={(e) => setThumbnailUrl(e.target.value)}
                  placeholder="Paste image URL or upload file"
                  className="h-11 min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900/80 px-3 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
                <label className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 transition hover:bg-slate-700">
                  {compressing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                  Upload
                  <input type="file" accept="image/*" onChange={handleThumbUpload} className="hidden" />
                </label>
              </div>
              {thumbnailUrl && (
                <div className={`mt-2.5 overflow-hidden rounded-lg border border-slate-700 bg-slate-950 ${aspectRatio === '9:16' ? 'aspect-[9/16] w-24' : 'aspect-video w-44'}`}>
                  <img
                    src={sanitizeMediaUrl(thumbnailUrl, true)}
                    alt="Thumbnail preview"
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Aspect Ratio</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['16:9', '9:16'] as AspectRatioOption[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`h-11 rounded-lg border text-xs font-semibold transition ${
                        aspectRatio === ratio
                          ? 'border-blue-500 bg-blue-600/20 text-blue-200'
                          : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:text-white'
                      }`}
                    >
                      {ratio === '16:9' ? '16:9 Landscape' : '9:16 Vertical'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Genre</label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.MOVIE_GENRE_MAX}
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    placeholder="Thriller"
                    className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Year</label>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    value={releaseYear}
                    onChange={(e) => setReleaseYear(Number(e.target.value))}
                    className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 font-mono text-sm tabular-nums text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Duration & Pricing */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Hours</label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={durationHours}
                  onChange={(e) => setDurationHours(Number(e.target.value))}
                  className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 font-mono text-sm tabular-nums text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Minutes</label>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 font-mono text-sm tabular-nums text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Pricing</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsFree(true)}
                  className={`h-11 rounded-lg border px-4 text-xs font-semibold transition ${
                    isFree
                      ? 'border-emerald-500 bg-emerald-600/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-900/80 text-slate-400'
                  }`}
                >
                  Free
                </button>
                <button
                  type="button"
                  onClick={() => setIsFree(false)}
                  className={`h-11 rounded-lg border px-4 text-xs font-semibold transition ${
                    !isFree
                      ? 'border-amber-500 bg-amber-600/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900/80 text-slate-400'
                  }`}
                >
                  Paid
                </button>
                {!isFree && (
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-400">₹</span>
                    <input
                      type="number"
                      min={1}
                      max={VALIDATION_LIMITS.MAX_PRICE}
                      value={price}
                      onChange={(e) => setPrice(Number(e.target.value))}
                      className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 pl-7 pr-3 font-mono text-sm tabular-nums text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Quality Options */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Quality Options</label>
            <div className="flex flex-wrap gap-2">
              {ALL_QUALITIES.map((q) => {
                const selected = qualityOptions.includes(q);
                return (
                  <button
                    key={q}
                    type="button"
                    onClick={() => toggleQuality(q)}
                    className={`h-10 rounded-lg border px-3.5 text-xs font-medium transition ${
                      selected
                        ? 'border-blue-500 bg-blue-600/20 text-blue-200'
                        : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:text-white'
                    }`}
                  >
                    {q}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Video URLs */}
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Primary Video Stream URL (MP4 / WebM) *
              </label>
              <input
                type="url"
                required
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://example.com/movie-1080p.mp4"
                className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">720p Stream URL (optional)</label>
                <input
                  type="url"
                  value={videoUrl720p}
                  onChange={(e) => setVideoUrl720p(e.target.value)}
                  placeholder="https://..."
                  className="h-10 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">480p Stream URL (optional)</label>
                <input
                  type="url"
                  value={videoUrl480p}
                  onChange={(e) => setVideoUrl480p(e.target.value)}
                  placeholder="https://..."
                  className="h-10 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap gap-6 border-t border-slate-800 pt-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={allowDownload}
                onChange={(e) => setAllowDownload(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-blue-600"
              />
              Allow Download Button
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-blue-600"
              />
              Feature on Home Banner
            </label>
          </div>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2.5 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-lg border border-slate-700 px-5 text-sm font-medium text-slate-300 transition hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || compressing}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-blue-600 px-6 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {existingMovie && !existingMovie.isShowcase ? 'Save Changes' : 'Publish Movie'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
