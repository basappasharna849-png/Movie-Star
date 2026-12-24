import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  Bell,
  Check,
  Database,
  Edit3,
  ImagePlus,
  Loader2,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError } from '../firebase';
import {
  ADMIN_EMAIL,
  ActivityLog,
  Movie,
  OperationType,
  PaymentRecord,
  PaymentSettings,
  PaymentStatus,
  PublicStats,
  VALIDATION_LIMITS,
} from '../types';
import { SHOWCASE_MOVIES } from '../data/showcaseMovies';
import {
  buildUpiLink,
  compressImageFile,
  formatDuration,
  formatINR,
  formatTimestamp,
  isToday,
  playNotificationChime,
  sanitizeMediaUrl,
} from '../utils/helpers';
import { MovieUploadModal } from './MovieUploadModal';

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
  firestoreMovies: Movie[];
  paymentSettings: PaymentSettings;
  publicStats: PublicStats;
  activeUsersCount: number;
  onExitAdmin: () => void;
}

type AdminTab = 'overview' | 'payments' | 'catalog' | 'settings' | 'activity';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  authReady,
  firestoreMovies,
  paymentSettings,
  publicStats,
  activeUsersCount,
  onExitAdmin,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);

  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [toast, setToast] = useState<{ id: string; title: string; detail: string; paymentId?: string } | null>(null);
  const seenPaymentIdsRef = useRef<Set<string>>(new Set());
  const paymentsLoadedRef = useRef(false);

  // Payment settings form
  const [upiId, setUpiId] = useState(paymentSettings.upiId);
  const [merchantName, setMerchantName] = useState(paymentSettings.merchantName);
  const [qrCodeUrl, setQrCodeUrl] = useState(paymentSettings.qrCodeUrl);
  const [previewQr, setPreviewQr] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Upload / Edit modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [editingMovie, setEditingMovie] = useState<Movie | null>(null);
  const [activityFilter, setActivityFilter] = useState<string>('all');

  const showToast = (title: string, detail: string, paymentId?: string) => {
    setToast({ id: `${Date.now()}`, title, detail, paymentId });
    window.setTimeout(() => {
      setToast((prev) => (prev && prev.detail === detail ? null : prev));
    }, 6000);
  };

  // Sync payment settings props into form when loaded
  useEffect(() => {
    setUpiId(paymentSettings.upiId);
    setMerchantName(paymentSettings.merchantName);
    setQrCodeUrl(paymentSettings.qrCodeUrl);
  }, [paymentSettings]);

  // Generate dynamic QR preview
  useEffect(() => {
    const uri = buildUpiLink('upi', upiId || 'moviestar@upi', merchantName || 'Movie Star', 120, 'Movie Star Demo');
    QRCode.toDataURL(uri, { width: 220, margin: 2 })
      .then(setPreviewQr)
      .catch(() => setPreviewQr(''));
  }, [upiId, merchantName]);

  // Verify admin membership via verified email or /admins/{uid}
  useEffect(() => {
    let active = true;
    if (!authReady) return;
    if (!user) {
      setIsAdminUser(false);
      return;
    }
    if (user.email === ADMIN_EMAIL && user.emailVerified) {
      setIsAdminUser(true);
      return;
    }
    setCheckingRole(true);
    getDoc(doc(db, 'admins', user.uid))
      .then((snap) => {
        if (active) setIsAdminUser(snap.exists());
      })
      .catch(() => {
        if (active) setIsAdminUser(false);
      })
      .finally(() => {
        if (active) setCheckingRole(false);
      });
    return () => {
      active = false;
    };
  }, [user, authReady]);

  // Live payments subscription (triggers instant sound + toast notifications)
  useEffect(() => {
    if (!isAdminUser) return;
    paymentsLoadedRef.current = false;
    const q = query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const rows: PaymentRecord[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PaymentRecord, 'id'>),
        }));

        if (paymentsLoadedRef.current) {
          rows.forEach((row) => {
            if (!seenPaymentIdsRef.current.has(row.id) && row.status === 'pending') {
              if (soundEnabled) playNotificationChime();
              showToast(
                'New Payment Submitted',
                `${row.buyerName} · ${row.movieTitle} · ${formatINR(row.amount)}`,
                row.id,
              );
            }
          });
        }
        seenPaymentIdsRef.current = new Set(rows.map((r) => r.id));
        paymentsLoadedRef.current = true;
        setPayments(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'payments');
      },
    );
    return unsubscribe;
  }, [isAdminUser, soundEnabled]);

  // Live activity logs subscription
  useEffect(() => {
    if (!isAdminUser) return;
    const q = query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setActivityLogs(
          snapshot.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ActivityLog, 'id'>),
          })),
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'activityLogs');
      },
    );
    return unsubscribe;
  }, [isAdminUser]);

  const metrics = useMemo(() => {
    const approved = payments.filter((p) => p.status === 'approved');
    const pending = payments.filter((p) => p.status === 'pending');
    const todayRevenue = approved
      .filter((p) => isToday(p.createdAt))
      .reduce((sum, p) => sum + (p.amount || 0), 0);
    const totalRevenue = approved.reduce((sum, p) => sum + (p.amount || 0), 0);
    const uniqueBuyers = new Set(approved.map((p) => p.buyerSessionId)).size;
    return {
      todayRevenue,
      totalRevenue,
      pendingCount: pending.length,
      approvedCount: approved.length,
      uniqueBuyers,
    };
  }, [payments]);

  const filteredLogs = useMemo(() => {
    if (activityFilter === 'all') return activityLogs;
    return activityLogs.filter((l) => l.eventType === activityFilter);
  }, [activityLogs, activityFilter]);

  const handleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      setAuthError('Sign-in was cancelled or blocked. Please try again.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setIsAdminUser(false);
  };

  const handleUpdatePaymentStatus = async (payment: PaymentRecord, status: PaymentStatus) => {
    try {
      await updateDoc(doc(db, 'payments', payment.id), {
        status,
        updatedAt: serverTimestamp(),
      });

      // Keep aggregate public counter synchronized on approval
      if (status === 'approved' && payment.status !== 'approved') {
        const statsRef = doc(db, 'stats', 'public');
        const snap = await getDoc(statsRef);
        if (snap.exists()) {
          const data = snap.data() as PublicStats;
          await updateDoc(statsRef, {
            totalMoviesBought: (data.totalMoviesBought || 0) + 1,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(statsRef, {
            totalAppDownloads: 0,
            totalMoviesBought: 1,
            totalVideoDownloads: 0,
            updatedAt: serverTimestamp(),
          });
        }
      }
      showToast(
        status === 'approved' ? 'Payment Approved' : 'Payment Rejected',
        `${payment.movieTitle} for ${payment.buyerName}`,
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payments/${payment.id}`);
    }
  };

  const handleQrFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 480, 0.78);
      if (compressed.length > VALIDATION_LIMITS.QR_URL_MAX) {
        const smaller = await compressImageFile(file, 320, 0.65);
        setQrCodeUrl(smaller);
      } else {
        setQrCodeUrl(compressed);
      }
    } catch {
      showToast('Upload Failed', 'Could not read QR code image file.');
    }
  };

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUpi = upiId.trim().slice(0, VALIDATION_LIMITS.UPI_ID_MAX);
    const cleanName = merchantName.trim().slice(0, VALIDATION_LIMITS.MERCHANT_NAME_MAX);
    const cleanQr = qrCodeUrl.trim() ? sanitizeMediaUrl(qrCodeUrl, true) : '';

    if (cleanUpi.length < 3) {
      showToast('Invalid UPI ID', 'Please enter a valid UPI ID.');
      return;
    }

    setSavingSettings(true);
    try {
      await setDoc(doc(db, 'settings', 'payment'), {
        upiId: cleanUpi,
        merchantName: cleanName || 'Movie Star Cinema',
        qrCodeUrl: cleanQr,
        updatedAt: serverTimestamp(),
      });
      showToast('Payment Settings Saved', `UPI ID updated to ${cleanUpi}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/payment');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteMovie = async (movie: Movie) => {
    if (movie.isShowcase) return;
    try {
      await deleteDoc(doc(db, 'movies', movie.id));
      showToast('Movie Deleted', `Removed "${movie.title}" from catalog.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `movies/${movie.id}`);
    }
  };

  const handleSeedShowcase = async () => {
    setSeeding(true);
    try {
      for (const m of SHOWCASE_MOVIES) {
        await setDoc(doc(db, 'movies', m.id), {
          title: m.title,
          description: m.description,
          genre: m.genre,
          category: m.category,
          thumbnailUrl: m.thumbnailUrl,
          aspectRatio: m.aspectRatio,
          durationHours: m.durationHours,
          durationMinutes: m.durationMinutes,
          qualityOptions: m.qualityOptions,
          defaultQuality: m.defaultQuality,
          isFree: m.isFree,
          price: m.price,
          allowDownload: m.allowDownload,
          videoUrl: m.videoUrl,
          ...(m.videoUrl720p ? { videoUrl720p: m.videoUrl720p } : {}),
          ...(m.videoUrl480p ? { videoUrl480p: m.videoUrl480p } : {}),
          isFeatured: m.isFeatured,
          releaseYear: m.releaseYear,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      showToast('Catalog Synced', `Saved ${SHOWCASE_MOVIES.length} showcase titles to Firestore.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'movies');
    } finally {
      setSeeding(false);
    }
  };

  // Unauthenticated or non-admin guard
  if (!authReady || checkingRole) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-blue-500" />
      </div>
    );
  }

  if (!user || !isAdminUser) {
    return (
      <div className="mx-auto flex min-h-[72vh] max-w-md flex-col items-center justify-center px-4 text-center">
        <div className="w-full rounded-2xl border border-slate-800 bg-[#0D1424] p-7">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/15 text-blue-400">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Admin Console</h1>
          <p className="mt-2 text-sm text-slate-400">
            Sign in with the verified owner Google account to manage movies, UPI QR settings, payment approvals, and live analytics.
          </p>

          {user && !isAdminUser && (
            <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              Signed in as <span className="font-mono">{user.email}</span>, which does not have admin access.
            </div>
          )}

          {authError && (
            <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {authError}
            </div>
          )}

          <div className="mt-6 flex flex-col gap-2.5">
            {!user ? (
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
              >
                {signingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Sign in with Google
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignOut}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-800 text-sm font-medium text-white transition hover:bg-slate-700"
              >
                <LogOut className="h-4 w-4" />
                Switch Account
              </button>
            )}
            <button
              type="button"
              onClick={onExitAdmin}
              className="h-11 w-full rounded-xl border border-slate-800 text-sm font-medium text-slate-300 transition hover:bg-slate-900"
            >
              Back to Streaming
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6">
      {/* Live Toast Notification */}
      {toast && (
        <div
          role="alert"
          className="animate-toast fixed right-4 top-20 z-50 w-full max-w-xs rounded-xl border border-blue-500/40 bg-[#0D1424]/95 p-4 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="text-xs font-semibold text-white">{toast.title}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-300">{toast.detail}</p>
          {toast.paymentId && (
            <button
              type="button"
              onClick={() => {
                setTab('payments');
                setToast(null);
              }}
              className="mt-2.5 text-xs font-semibold text-blue-400 hover:text-blue-300"
            >
              Review in Payments
            </button>
          )}
        </div>
      )}

      {/* Admin Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
            Movie Star Admin
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Signed in as {user.email}
            {metrics.pendingCount > 0 && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="font-medium text-amber-300">
                  {metrics.pendingCount} pending payment{metrics.pendingCount > 1 ? 's' : ''}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 transition hover:bg-slate-800 whitespace-nowrap"
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-blue-400" /> : <VolumeX className="h-3.5 w-3.5 text-slate-500" />}
            Alerts {soundEnabled ? 'On' : 'Muted'}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-300 transition hover:bg-slate-800 whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* KPI Analytics Strip */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4">
          <div className="text-xs text-slate-400">Today&apos;s Earning</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
            {formatINR(metrics.todayRevenue)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4">
          <div className="text-xs text-slate-400">All-Time Revenue</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-amber-300">
            {formatINR(metrics.totalRevenue)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
            Active Users
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
            {activeUsersCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4">
          <div className="text-xs text-slate-400">Total Buyers</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
            {metrics.uniqueBuyers}
          </div>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-800 bg-[#0D1424] p-4 sm:col-span-1">
          <div className="text-xs text-slate-400">App / Video Downloads</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
            {publicStats.totalAppDownloads}
            <span className="mx-1 text-slate-600">/</span>
            {publicStats.totalVideoDownloads}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="mt-6 flex gap-1 overflow-x-auto border-b border-slate-800 no-scrollbar">
        {([
          { id: 'overview', label: 'Overview' },
          { id: 'payments', label: `Payments (${metrics.pendingCount})` },
          { id: 'catalog', label: `Movies (${firestoreMovies.length})` },
          { id: 'settings', label: 'Payment & QR Setup' },
          { id: 'activity', label: 'User Activity Log' },
        ] as { id: AdminTab; label: string }[]).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`border-b-2 px-4 py-3 text-sm font-medium whitespace-nowrap shrink-0 transition ${
              tab === item.id
                ? 'border-blue-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="mt-6">
        {tab === 'overview' && (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Pending Payments Queue */}
            <section className="rounded-xl border border-slate-800 bg-[#0D1424] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-white">
                  Pending Approvals
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs font-medium text-blue-400 hover:text-blue-300"
                >
                  View all
                </button>
              </div>
              {payments.filter((p) => p.status === 'pending').length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  No pending payment submissions right now.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {payments
                    .filter((p) => p.status === 'pending')
                    .slice(0, 5)
                    .map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">{p.movieTitle}</div>
                          <div className="mt-0.5 text-xs text-slate-400">
                            {p.buyerName} · <span className="font-mono tabular-nums text-slate-300">UTR {p.utr}</span> ·{' '}
                            <span className="font-mono tabular-nums text-amber-300">{formatINR(p.amount)}</span>
                          </div>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleUpdatePaymentStatus(p, 'approved')}
                            className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-600/20 px-3 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-600/35"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdatePaymentStatus(p, 'rejected')}
                            className="inline-flex h-9 items-center gap-1 rounded-lg bg-rose-600/20 px-3 text-xs font-semibold text-rose-300 transition hover:bg-rose-600/35"
                          >
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </section>

            {/* Quick Actions */}
            <section className="rounded-xl border border-slate-800 bg-[#0D1424] p-5">
              <h2 className="font-display text-base font-semibold text-white">Catalog &amp; Setup</h2>
              <p className="mt-1 text-sm text-slate-400">
                Upload new videos, manage your UPI QR code, or sync the 6 built-in showcase films to your editable database.
              </p>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingMovie(null);
                    setUploadModalOpen(true);
                  }}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-500"
                >
                  <Plus className="h-4 w-4" />
                  Add New Movie
                </button>
                <button
                  type="button"
                  onClick={handleSeedShowcase}
                  disabled={seeding}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 text-sm font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {seeding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4 text-blue-400" />}
                  Sync Showcase Movies
                </button>
              </div>
              <div className="mt-5 border-t border-slate-800 pt-4 text-xs text-slate-400">
                Current UPI ID: <span className="font-mono text-slate-200">{paymentSettings.upiId}</span> · Merchant:{' '}
                <span className="text-slate-200">{paymentSettings.merchantName}</span>
              </div>
            </section>
          </div>
        )}

        {tab === 'payments' && (
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0D1424]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="border-b border-slate-800 bg-[#0A101E] text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Date &amp; Time</th>
                    <th className="px-4 py-3 font-medium">Buyer</th>
                    <th className="px-4 py-3 font-medium">Movie</th>
                    <th className="px-4 py-3 font-medium">UTR Number</th>
                    <th className="px-4 py-3 font-medium text-right">Amount</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {payments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                        No payment submissions yet.
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {formatTimestamp(p.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-slate-200">
                          <div>{p.buyerName}</div>
                          <div className="text-[11px] text-slate-500">{p.buyerCity}</div>
                        </td>
                        <td className="px-4 py-3 font-medium text-white">{p.movieTitle}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-300">{p.utr}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-300">
                          {formatINR(p.amount)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-medium capitalize ${
                              p.status === 'approved'
                                ? 'text-emerald-400'
                                : p.status === 'rejected'
                                ? 'text-rose-400'
                                : 'text-blue-400'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex gap-1.5">
                            {p.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleUpdatePaymentStatus(p, 'approved')}
                                className="rounded-md bg-emerald-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600/35"
                              >
                                Approve
                              </button>
                            )}
                            {p.status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleUpdatePaymentStatus(p, 'rejected')}
                                className="rounded-md bg-rose-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-600/35"
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'catalog' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-400">
                {firestoreMovies.length === 0
                  ? 'No custom movies in Firestore yet. Add a movie or sync the showcase titles.'
                  : `Managing ${firestoreMovies.length} saved title${firestoreMovies.length > 1 ? 's' : ''}.`}
              </p>
              <button
                type="button"
                onClick={handleSeedShowcase}
                disabled={seeding}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
              >
                {seeding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Database className="h-3.5 w-3.5 text-blue-400" />}
                Sync 6 Showcase Movies
              </button>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0D1424]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-slate-800 bg-[#0A101E] text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">Title</th>
                      <th className="px-4 py-3 font-medium">Ratio</th>
                      <th className="px-4 py-3 font-medium">Duration</th>
                      <th className="px-4 py-3 font-medium">Price</th>
                      <th className="px-4 py-3 font-medium">Download</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {firestoreMovies.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                          Click &quot;+&quot; below or &quot;Sync 6 Showcase Movies&quot; to add editable videos.
                        </td>
                      </tr>
                    ) : (
                      firestoreMovies.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-800/30">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <img
                                src={sanitizeMediaUrl(m.thumbnailUrl, true)}
                                alt={m.title}
                                className="h-9 w-16 rounded object-cover bg-slate-900"
                              />
                              <div>
                                <div className="font-medium text-white">{m.title}</div>
                                <div className="text-[11px] text-slate-500">
                                  {m.genre} · {m.defaultQuality}
                                  {m.isFeatured ? ' · Featured' : ''}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-300">{m.aspectRatio}</td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-300">
                            {formatDuration(m.durationHours, m.durationMinutes)}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-amber-300">
                            {m.isFree ? 'Free' : formatINR(m.price)}
                          </td>
                          <td className="px-4 py-3 text-slate-300">
                            {m.allowDownload ? 'Enabled' : 'Disabled'}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMovie(m);
                                setUploadModalOpen(true);
                              }}
                              aria-label={`Edit ${m.title}`}
                              className="mr-1.5 inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMovie(m)}
                              aria-label={`Delete ${m.title}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 text-rose-400 hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <form
            onSubmit={handleSavePaymentSettings}
            className="grid gap-6 rounded-xl border border-slate-800 bg-[#0D1424] p-6 lg:grid-cols-3"
          >
            <div className="space-y-4 lg:col-span-2">
              <h2 className="font-display text-lg font-semibold text-white">
                UPI Payment &amp; QR Setup
              </h2>
              <p className="text-xs text-slate-400">
                Upload your personal or merchant UPI QR Code image, or enter your UPI ID to automatically generate exact-amount scannable QR codes.
              </p>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">UPI ID *</label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.UPI_ID_MAX}
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@okaxis"
                  className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 font-mono text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Merchant / Display Name *</label>
                <input
                  type="text"
                  required
                  maxLength={VALIDATION_LIMITS.MERCHANT_NAME_MAX}
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder="Movie Star Cinema"
                  className="h-11 w-full rounded-lg border border-slate-700 bg-slate-900/80 px-3.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Uploaded UPI QR Code Image (optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={qrCodeUrl}
                    onChange={(e) => setQrCodeUrl(e.target.value)}
                    placeholder="Paste image URL or upload QR PNG/JPG"
                    className="h-11 min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900/80 px-3 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                  <label className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 text-xs font-medium text-slate-200 hover:bg-slate-700">
                    <ImagePlus className="h-4 w-4" />
                    Upload QR
                    <input type="file" accept="image/*" onChange={handleQrFileUpload} className="hidden" />
                  </label>
                </div>
                {qrCodeUrl && (
                  <button
                    type="button"
                    onClick={() => setQrCodeUrl('')}
                    className="mt-2 text-xs text-slate-400 hover:text-rose-400"
                  >
                    Clear uploaded QR (use dynamic exact-amount QR)
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
              >
                {savingSettings && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Payment Settings
              </button>
            </div>

            {/* Live QR Preview */}
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#090F1C] p-5 text-center">
              <div className="mb-3 text-xs font-medium text-slate-400">
                {qrCodeUrl ? 'Uploaded QR Preview' : 'Auto Exact-Amount QR Preview'}
              </div>
              <div className="flex h-44 w-44 items-center justify-center overflow-hidden rounded-xl bg-white p-2">
                {qrCodeUrl ? (
                  <img
                    src={sanitizeMediaUrl(qrCodeUrl, true)}
                    alt="QR Code Preview"
                    className="h-full w-full object-contain"
                  />
                ) : previewQr ? (
                  <img src={previewQr} alt="Generated UPI QR" className="h-full w-full object-contain" />
                ) : null}
              </div>
              <div className="mt-3 text-xs font-semibold text-white">{merchantName || 'Movie Star'}</div>
              <div className="font-mono text-[11px] text-slate-400">{upiId || 'moviestar@upi'}</div>
            </div>
          </form>
        )}

        {tab === 'activity' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { id: 'all', label: 'All Events' },
                { id: 'visit', label: 'Visits' },
                { id: 'app_install', label: 'App Installs' },
                { id: 'purchase_submitted', label: 'Purchases' },
                { id: 'video_download', label: 'Downloads' },
              ]).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActivityFilter(f.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    activityFilter === f.id
                      ? 'border-blue-500 bg-blue-600/20 text-blue-200'
                      : 'border-slate-800 bg-[#0D1424] text-slate-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0D1424]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead className="border-b border-slate-800 bg-[#0A101E] text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">Date &amp; Exact Time</th>
                      <th className="px-4 py-3 font-medium">Event</th>
                      <th className="px-4 py-3 font-medium">City / Region</th>
                      <th className="px-4 py-3 font-medium">Device</th>
                      <th className="px-4 py-3 font-medium">Title</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                          No user activity recorded yet.
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                            {formatTimestamp(log.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-slate-200 capitalize">
                            {log.eventType.replace(/_/g, ' ')}
                          </td>
                          <td className="px-4 py-3 text-slate-300">{log.cityRegion}</td>
                          <td className="px-4 py-3 text-slate-400">{log.deviceType}</td>
                          <td className="px-4 py-3 text-white">{log.movieTitle || '—'}</td>
                          <td className="px-4 py-3 capitalize text-slate-300">{log.purchaseStatus}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-300">
                            {log.amount > 0 ? formatINR(log.amount) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Floating '+' Add Movie Button */}
      <button
        type="button"
        onClick={() => {
          setEditingMovie(null);
          setUploadModalOpen(true);
        }}
        aria-label="Add new movie"
        title="Add New Movie"
        className="fixed bottom-20 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-blue-600 text-white shadow-xl shadow-blue-950/60 transition hover:scale-105 hover:bg-blue-500 active:scale-95 md:bottom-7 md:right-7"
      >
        <Plus className="h-6 w-6" />
      </button>

      {uploadModalOpen && (
        <MovieUploadModal
          existingMovie={editingMovie}
          onClose={() => {
            setUploadModalOpen(false);
            setEditingMovie(null);
          }}
          onSaved={(msg) => showToast('Catalog Updated', msg)}
        />
      )}
    </div>
  );
};
