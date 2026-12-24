import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Play,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError } from '../firebase';
import {
  Movie,
  OperationType,
  PaymentSettings,
  PaymentStatus,
  VALIDATION_LIMITS,
} from '../types';
import {
  buildUpiLink,
  formatINR,
  generateSafeId,
  getApproxCityRegion,
  getDeviceType,
  sanitizeMediaUrl,
} from '../utils/helpers';

interface UPIPaymentModalProps {
  movie: Movie;
  settings: PaymentSettings;
  sessionId: string;
  onClose: () => void;
  onPaymentSubmitted: (movieId: string, paymentId: string, utr: string, status: PaymentStatus) => void;
  onWatchNow: (movie: Movie) => void;
}

export const UPIPaymentModal: React.FC<UPIPaymentModalProps> = ({
  movie,
  settings,
  sessionId,
  onClose,
  onPaymentSubmitted,
  onWatchNow,
}) => {
  const [step, setStep] = useState<'pay' | 'done'>('pay');
  const [qrMode, setQrMode] = useState<'uploaded' | 'dynamic'>(
    settings.qrCodeUrl ? 'uploaded' : 'dynamic',
  );
  const [dynamicQrDataUrl, setDynamicQrDataUrl] = useState<string>('');
  const [utr, setUtr] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [submittedPaymentId, setSubmittedPaymentId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<PaymentStatus>('pending');

  const safeUploadedQr = sanitizeMediaUrl(settings.qrCodeUrl, true);
  const upiId = settings.upiId.trim() || 'moviestar@upi';
  const merchantName = settings.merchantName.trim() || 'Movie Star Cinema';
  const paymentNote = `MovieStar ${movie.title}`;

  const upiLinks = useMemo(
    () => ({
      generic: buildUpiLink('upi', upiId, merchantName, movie.price, paymentNote),
      phonepe: buildUpiLink('phonepe', upiId, merchantName, movie.price, paymentNote),
      gpay: buildUpiLink('gpay', upiId, merchantName, movie.price, paymentNote),
      paytm: buildUpiLink('paytm', upiId, merchantName, movie.price, paymentNote),
    }),
    [upiId, merchantName, movie.price, paymentNote],
  );

  // Generate real scannable QR code matching the exact amount & UPI ID
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(upiLinks.generic, {
      width: 280,
      margin: 2,
      color: { dark: '#070B14', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDynamicQrDataUrl(url);
      })
      .catch(() => {
        if (active) setDynamicQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiLinks.generic]);

  // Listen to submitted payment doc in real time so Admin approve/reject reflects immediately
  useEffect(() => {
    if (!submittedPaymentId) return;
    const paymentRef = doc(db, 'payments', submittedPaymentId);
    const unsubscribe = onSnapshot(
      paymentRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { status?: PaymentStatus };
          if (data.status) {
            setLiveStatus(data.status);
            onPaymentSubmitted(movie.id, submittedPaymentId, utr, data.status);
          }
        }
      },
      (err) => {
        console.warn('Payment status subscription warning:', err);
      },
    );
    return unsubscribe;
  }, [submittedPaymentId, movie.id, utr, onPaymentSubmitted]);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Please copy the UPI ID manually.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUtr = utr.replace(/\D/g, '');
    if (!VALIDATION_LIMITS.UTR_PATTERN.test(cleanUtr)) {
      setError('Enter a valid 12-digit numeric UTR / Transaction ID from your UPI app.');
      return;
    }

    const cleanName = buyerName.trim().slice(0, VALIDATION_LIMITS.BUYER_NAME_MAX) || 'Movie Star Viewer';
    const city = getApproxCityRegion().slice(0, VALIDATION_LIMITS.CITY_MAX);
    const paymentId = generateSafeId('pay');
    setSubmitting(true);

    try {
      await setDoc(doc(db, 'payments', paymentId), {
        movieId: movie.id.slice(0, VALIDATION_LIMITS.ID_MAX),
        movieTitle: movie.title.slice(0, VALIDATION_LIMITS.MOVIE_TITLE_MAX),
        amount: Math.max(1, Math.min(VALIDATION_LIMITS.MAX_PRICE, Math.round(movie.price))),
        utr: cleanUtr,
        buyerSessionId: sessionId.slice(0, VALIDATION_LIMITS.ID_MAX),
        buyerName: cleanName,
        buyerCity: city,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Log purchase submission for Admin activity table
      try {
        await addDoc(collection(db, 'activityLogs'), {
          sessionId: sessionId.slice(0, VALIDATION_LIMITS.ID_MAX),
          eventType: 'purchase_submitted',
          cityRegion: city,
          deviceType: getDeviceType(),
          movieTitle: movie.title.slice(0, VALIDATION_LIMITS.MOVIE_TITLE_MAX),
          purchaseStatus: 'pending',
          amount: Math.max(1, Math.round(movie.price)),
          createdAt: serverTimestamp(),
        });
      } catch (logErr) {
        console.warn('Activity log write skipped:', logErr);
      }

      setSubmittedPaymentId(paymentId);
      setLiveStatus('pending');
      onPaymentSubmitted(movie.id, paymentId, cleanUtr, 'pending');
      setStep('done');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `payments/${paymentId}`);
      } catch {
        setError('Could not submit payment right now. Please check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showingUploaded = qrMode === 'uploaded' && Boolean(safeUploadedQr);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="UPI Payment"
      onClick={onClose}
    >
      <div
        className="animate-fade-slide relative flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-800 bg-[#0D1424] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-white truncate">
              {step === 'pay' ? 'Complete UPI Payment' : 'Payment Done'}
            </h2>
            <p className="text-xs text-slate-400 truncate">
              {movie.title} · <span className="font-mono tabular-nums text-amber-300">{formatINR(movie.price)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-5">
          {step === 'pay' ? (
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Amount & QR Section */}
              <div className="flex flex-col items-center rounded-xl border border-slate-800 bg-[#090F1C] p-4 text-center">
                <div className="mb-1 text-xs text-slate-400">Pay exact amount to {merchantName}</div>
                <div className="font-mono text-3xl font-semibold tabular-nums text-white">
                  {formatINR(movie.price)}
                </div>

                {safeUploadedQr && (
                  <div className="mt-3 flex items-center gap-1 rounded-lg bg-slate-900 p-1">
                    <button
                      type="button"
                      onClick={() => setQrMode('uploaded')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                        qrMode === 'uploaded' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Admin QR
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrMode('dynamic')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                        qrMode === 'dynamic' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Exact-Amount QR
                    </button>
                  </div>
                )}

                <div className="mt-4 flex h-48 w-48 items-center justify-center overflow-hidden rounded-xl bg-white p-2.5 shadow-inner">
                  {showingUploaded ? (
                    <img
                      src={safeUploadedQr}
                      alt="Admin UPI QR Code"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  ) : dynamicQrDataUrl ? (
                    <img
                      src={dynamicQrDataUrl}
                      alt={`UPI QR Code for ${formatINR(movie.price)}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <QrCode className="h-20 w-20 text-slate-400" />
                  )}
                </div>

                {/* UPI ID copy row */}
                <div className="mt-4 flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2">
                  <div className="min-w-0 text-left">
                    <div className="text-[11px] text-slate-400">UPI ID</div>
                    <div className="font-mono text-xs font-medium text-slate-100 truncate">
                      {upiId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-slate-800 px-3 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Direct Mobile UPI Deep Links */}
              <div>
                <div className="mb-2 text-xs font-medium text-slate-400">
                  Pay via UPI App on Mobile
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <a
                    href={upiLinks.phonepe}
                    className="flex h-11 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/80 px-2 text-xs font-semibold text-white transition hover:border-blue-500/60 hover:bg-slate-800 whitespace-nowrap"
                  >
                    PhonePe
                  </a>
                  <a
                    href={upiLinks.gpay}
                    className="flex h-11 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/80 px-2 text-xs font-semibold text-white transition hover:border-blue-500/60 hover:bg-slate-800 whitespace-nowrap"
                  >
                    Google Pay
                  </a>
                  <a
                    href={upiLinks.paytm}
                    className="flex h-11 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/80 px-2 text-xs font-semibold text-white transition hover:border-blue-500/60 hover:bg-slate-800 whitespace-nowrap"
                  >
                    Paytm
                  </a>
                  <a
                    href={upiLinks.generic}
                    className="inline-flex h-11 items-center justify-center gap-1 rounded-lg border border-blue-500/40 bg-blue-600/15 px-2 text-xs font-semibold text-blue-200 transition hover:bg-blue-600/25 whitespace-nowrap"
                  >
                    Other UPI
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {/* UTR Input Form */}
              <div className="space-y-3 border-t border-slate-800/80 pt-4">
                <div>
                  <label htmlFor="buyer-name" className="mb-1.5 block text-xs font-medium text-slate-300">
                    Your Name (optional)
                  </label>
                  <input
                    id="buyer-name"
                    type="text"
                    maxLength={VALIDATION_LIMITS.BUYER_NAME_MAX}
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="e.g. Rohan Sharma"
                    className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="utr-input" className="mb-1.5 block text-xs font-medium text-slate-300">
                    12-Digit UTR / Transaction ID <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id="utr-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    required
                    value={utr}
                    onChange={(e) => {
                      setUtr(e.target.value.replace(/\D/g, '').slice(0, 12));
                      setError('');
                    }}
                    placeholder="Enter 12-digit UTR number"
                    className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 font-mono text-sm tracking-widest text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                    <span>Find this in your UPI payment receipt</span>
                    <span className="font-mono tabular-nums">{utr.length}/12</span>
                  </div>
                </div>

                {error && (
                  <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || utr.length !== 12}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {submitting ? 'Submitting Payment...' : 'Done / Submit Payment'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col items-center py-6 text-center">
              <div
                className={`mb-4 flex h-16 w-16 items-center justify-center rounded-full ${
                  liveStatus === 'rejected'
                    ? 'bg-rose-500/15 text-rose-400'
                    : 'bg-emerald-500/15 text-emerald-400'
                }`}
              >
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h3 className="font-display text-2xl font-bold text-white">
                {liveStatus === 'rejected'
                  ? 'Payment Rejected'
                  : liveStatus === 'approved'
                  ? 'Payment Verified — Watch Now'
                  : 'Payment Done — Watch Now'}
              </h3>
              <p className="mt-2 max-w-sm text-sm text-slate-400">
                {liveStatus === 'rejected'
                  ? 'The admin could not verify this UTR. Please retry with a valid 12-digit transaction ID.'
                  : liveStatus === 'approved'
                  ? `Your purchase of ${movie.title} has been confirmed by the admin.`
                  : `Your UTR has been sent to the admin dashboard for verification. You can start streaming ${movie.title} right away.`}
              </p>

              <div className="mt-5 w-full rounded-xl border border-slate-800 bg-[#090F1C] p-4 text-left text-xs">
                <div className="flex justify-between py-1">
                  <span className="text-slate-400">Movie</span>
                  <span className="font-medium text-white">{movie.title}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-400">Amount</span>
                  <span className="font-mono tabular-nums text-amber-300">{formatINR(movie.price)}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-400">UTR / Reference</span>
                  <span className="font-mono tabular-nums text-slate-200">{utr}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-400">Status</span>
                  <span
                    className={`font-medium capitalize ${
                      liveStatus === 'approved'
                        ? 'text-emerald-400'
                        : liveStatus === 'rejected'
                        ? 'text-rose-400'
                        : 'text-blue-400'
                    }`}
                  >
                    {liveStatus === 'pending' ? 'Submitted · Pending Verification' : liveStatus}
                  </span>
                </div>
              </div>

              {liveStatus === 'rejected' ? (
                <button
                  type="button"
                  onClick={() => setStep('pay')}
                  className="mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-slate-800 text-sm font-semibold text-white transition hover:bg-slate-700"
                >
                  Re-enter UTR / Try Again
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onWatchNow(movie)}
                  className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-semibold text-white transition hover:bg-blue-500"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Watch Now
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
