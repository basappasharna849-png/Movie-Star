import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  BookmarkCheck,
  Compass,
  Download,
  Home,
  Lock,
  Play,
  Search,
  Share,
  Shield,
  Smartphone,
  Star,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError } from './firebase';
import {
  LocalPurchaseMap,
  Movie,
  OperationType,
  PaymentSettings,
  PaymentStatus,
  PublicStats,
  QualityOption,
  VALIDATION_LIMITS,
} from './types';
import { DEFAULT_PAYMENT_SETTINGS, SHOWCASE_MOVIES } from './data/showcaseMovies';
import {
  formatDuration,
  formatINR,
  getApproxCityRegion,
  getDeviceType,
  getOrCreateSessionId,
  sanitizeMediaUrl,
} from './utils/helpers';
import { usePWAInstall } from './hooks/usePWAInstall';
import { MovieCard } from './components/MovieCard';
import { MovieDetailModal } from './components/MovieDetailModal';
import { UPIPaymentModal } from './components/UPIPaymentModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { AdminDashboard } from './components/AdminDashboard';
import { OfflineIndicator } from './components/OfflineIndicator';

type ActiveRoute = 'home' | 'movies' | 'series' | 'library' | 'admin';
type RatioFilter = 'auto' | '16:9' | '9:16';

const PURCHASES_STORAGE_KEY = 'moviestar_purchases_v1';
const VISIT_LOGGED_KEY = 'moviestar_visit_logged';

function loadSavedPurchases(): LocalPurchaseMap {
  try {
    const raw = localStorage.getItem(PURCHASES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as LocalPurchaseMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>('home');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [sessionId] = useState(() => getOrCreateSessionId());

  const [firestoreMovies, setFirestoreMovies] = useState<Movie[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>(DEFAULT_PAYMENT_SETTINGS);
  const [publicStats, setPublicStats] = useState<PublicStats>({
    totalAppDownloads: 0,
    totalMoviesBought: 0,
    totalVideoDownloads: 0,
  });
  const [activeUsersCount, setActiveUsersCount] = useState<number>(1);
  const [purchases, setPurchases] = useState<LocalPurchaseMap>(loadSavedPurchases);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [genreFilter, setGenreFilter] = useState('All');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [ratioFilter, setRatioFilter] = useState<RatioFilter>('auto');

  // Modals
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null);
  const [payingMovie, setPayingMovie] = useState<Movie | null>(null);
  const [playingMovie, setPlayingMovie] = useState<{ movie: Movie; quality: QualityOption } | null>(null);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  // Track PWA install event in Firestore
  const handleAppInstalled = useCallback(async () => {
    try {
      const statsRef = doc(db, 'stats', 'public');
      const snap = await getDoc(statsRef);
      if (snap.exists()) {
        const data = snap.data() as PublicStats;
        await updateDoc(statsRef, {
          totalAppDownloads: (data.totalAppDownloads || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(statsRef, {
          totalAppDownloads: 1,
          totalMoviesBought: 0,
          totalVideoDownloads: 0,
          updatedAt: serverTimestamp(),
        });
      }

      await addDoc(collection(db, 'activityLogs'), {
        sessionId: sessionId.slice(0, VALIDATION_LIMITS.ID_MAX),
        eventType: 'app_install',
        cityRegion: getApproxCityRegion().slice(0, VALIDATION_LIMITS.CITY_MAX),
        deviceType: getDeviceType(),
        movieTitle: 'Movie Star App',
        purchaseStatus: 'installed',
        amount: 0,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking analytics update
    }
  }, [sessionId]);

  const { isInstallable, isInstalled, isIOS, install, markInstalledManually } =
    usePWAInstall(handleAppInstalled);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Live Movies catalog subscription
  useEffect(() => {
    const q = query(collection(db, 'movies'), limit(50));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const loaded: Movie[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Movie, 'id'>),
          isShowcase: false,
        }));
        setFirestoreMovies(loaded);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'movies');
      },
    );
    return unsub;
  }, []);

  // Live Payment Settings subscription
  useEffect(() => {
    const ref = doc(db, 'settings', 'payment');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setPaymentSettings(snap.data() as PaymentSettings);
        }
      },
      (err) => {
        console.warn('Payment settings listener warning:', err);
      },
    );
    return unsub;
  }, []);

  // Live Public Stats subscription
  useEffect(() => {
    const ref = doc(db, 'stats', 'public');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as PublicStats;
          setPublicStats({
            totalAppDownloads: Number(data.totalAppDownloads) || 0,
            totalMoviesBought: Number(data.totalMoviesBought) || 0,
            totalVideoDownloads: Number(data.totalVideoDownloads) || 0,
          });
        }
      },
      (err) => {
        console.warn('Public stats listener warning:', err);
      },
    );
    return unsub;
  }, []);

  // Real active viewer presence heartbeat + count
  useEffect(() => {
    const sendHeartbeat = () => {
      if (document.visibilityState === 'hidden') return;
      void setDoc(doc(db, 'presence', sessionId), {
        sessionId: sessionId.slice(0, VALIDATION_LIMITS.ID_MAX),
        isWatching: Boolean(playingMovie),
        movieTitle: (playingMovie?.movie.title || 'Browsing Home').slice(0, VALIDATION_LIMITS.MOVIE_TITLE_MAX),
        lastSeen: serverTimestamp(),
      }).catch(() => {});
    };

    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 45000);
    document.addEventListener('visibilitychange', sendHeartbeat);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', sendHeartbeat);
    };
  }, [sessionId, playingMovie]);

  // Listen to active presence count
  useEffect(() => {
    const q = query(collection(db, 'presence'), limit(100));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const cutoff = Date.now() - 2 * 60 * 1000;
        let count = 0;
        snapshot.docs.forEach((d) => {
          const data = d.data() as { lastSeen?: { toMillis?: () => number } };
          const ms = data.lastSeen && typeof data.lastSeen.toMillis === 'function' ? data.lastSeen.toMillis() : Date.now();
          if (ms >= cutoff) count += 1;
        });
        setActiveUsersCount(Math.max(1, count));
      },
      () => {},
    );
    return unsub;
  }, []);

  // Log session visit once per browser tab session
  useEffect(() => {
    try {
      if (sessionStorage.getItem(VISIT_LOGGED_KEY)) return;
      sessionStorage.setItem(VISIT_LOGGED_KEY, '1');
    } catch {
      // Ignore storage error
    }
    void addDoc(collection(db, 'activityLogs'), {
      sessionId: sessionId.slice(0, VALIDATION_LIMITS.ID_MAX),
      eventType: 'visit',
      cityRegion: getApproxCityRegion().slice(0, VALIDATION_LIMITS.CITY_MAX),
      deviceType: getDeviceType(),
      movieTitle: 'Home',
      purchaseStatus: 'browsing',
      amount: 0,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }, [sessionId]);

  // Sync saved purchase statuses with Firestore in real time
  useEffect(() => {
    const entries = Object.entries(purchases);
    if (entries.length === 0) return;

    const unsubs = entries.map(([movieId, record]) =>
      onSnapshot(
        doc(db, 'payments', record.paymentId),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as { status?: PaymentStatus };
          if (data.status && data.status !== record.status) {
            setPurchases((prev) => {
              const next: LocalPurchaseMap = {
                ...prev,
                [movieId]: { ...prev[movieId], status: data.status! },
              };
              try {
                localStorage.setItem(PURCHASES_STORAGE_KEY, JSON.stringify(next));
              } catch {
                // Ignore storage error
              }
              return next;
            });
          }
        },
        () => {},
      ),
    );
    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [Object.keys(purchases).join(',')]);

  const handlePaymentSubmitted = useCallback(
    (movieId: string, paymentId: string, utr: string, status: PaymentStatus) => {
      setPurchases((prev) => {
        const next: LocalPurchaseMap = {
          ...prev,
          [movieId]: { paymentId, status, utr, submittedAt: Date.now() },
        };
        try {
          localStorage.setItem(PURCHASES_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage error
        }
        return next;
      });
    },
    [],
  );

  // Merge Firestore movies with showcase catalog seamlessly
  const allMovies = useMemo(() => {
    if (firestoreMovies.length === 0) return SHOWCASE_MOVIES;
    const savedIds = new Set(firestoreMovies.map((m) => m.id));
    const missingShowcase = SHOWCASE_MOVIES.filter((m) => !savedIds.has(m.id));
    return [...firestoreMovies, ...missingShowcase];
  }, [firestoreMovies]);

  const featuredMovie = useMemo(
    () => allMovies.find((m) => m.isFeatured) || allMovies[0],
    [allMovies],
  );

  const genres = useMemo(() => {
    const set = new Set<string>(['All']);
    allMovies.forEach((m) => {
      if (m.genre) set.add(m.genre);
    });
    return Array.from(set);
  }, [allMovies]);

  const filteredMovies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allMovies.filter((m) => {
      if (route === 'movies' && m.category !== 'movie') return false;
      if (route === 'series' && m.category !== 'series') return false;
      if (route === 'library') {
        const st = purchases[m.id]?.status;
        if (!m.isFree && st !== 'approved' && st !== 'pending') return false;
      }
      if (genreFilter !== 'All' && m.genre !== genreFilter) return false;
      if (priceFilter === 'free' && !m.isFree) return false;
      if (priceFilter === 'paid' && m.isFree) return false;
      if (q && !`${m.title} ${m.genre} ${m.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allMovies, route, purchases, genreFilter, priceFilter, searchQuery]);

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowInstallGuide(true);
  };

  const featuredStatus = featuredMovie ? purchases[featuredMovie.id]?.status : undefined;
  const featuredUnlocked =
    featuredMovie && (featuredMovie.isFree || featuredStatus === 'approved' || featuredStatus === 'pending');

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 pb-20 md:pb-12">
      {/* Clean 3-Zone Top Bar (<= 56px height to satisfy 15% mobile sticky cap) */}
      <header className="sticky top-0 z-40 h-14 border-b border-slate-800/70 bg-[#070B14]/90 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setRoute('home')}
            className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-amber-300 to-amber-500 text-[#070B14]">
              <Star className="h-4 w-4 fill-current" />
            </span>
            Movie Star
          </button>

          {/* Zone 2: 4 Single-line Navigation Links */}
          <nav className="hidden items-center gap-7 text-sm font-medium md:flex" aria-label="Main navigation">
            {([
              { id: 'home', label: 'Home' },
              { id: 'movies', label: 'Movies' },
              { id: 'series', label: 'Series' },
              { id: 'library', label: 'My Library' },
            ] as { id: ActiveRoute; label: string }[]).map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => setRoute(link.id)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                  route === link.id
                    ? 'border-blue-500 text-white'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <button
            type="button"
            onClick={() => setRoute(route === 'admin' ? 'home' : 'admin')}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 transition ${
              route === 'admin'
                ? 'bg-slate-800 text-white border border-slate-700'
                : 'bg-blue-600 text-white hover:bg-blue-500'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            {route === 'admin' ? 'Exit Admin' : 'Admin'}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main>
        {route === 'admin' ? (
          <AdminDashboard
            user={user}
            authReady={authReady}
            firestoreMovies={firestoreMovies}
            paymentSettings={paymentSettings}
            publicStats={publicStats}
            activeUsersCount={activeUsersCount}
            onExitAdmin={() => setRoute('home')}
          />
        ) : (
          <>
            {/* First-time PWA Download Banner (auto-hides permanently once installed / standalone) */}
            {!isInstalled && (
              <div className="border-b border-blue-500/20 bg-gradient-to-r from-[#0C1830] via-[#102042] to-[#0C1830]">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Smartphone className="h-4 w-4 shrink-0 text-amber-400" />
                    <span className="text-xs font-medium text-slate-200 truncate sm:text-sm">
                      Install Movie Star on your home screen for fast app-style streaming
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-500 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Movie Star App
                  </button>
                </div>
              </div>
            )}

            {/* Featured Hero Banner (Home view only) */}
            {route === 'home' && featuredMovie && (
              <section className="relative overflow-hidden bg-[#070B14]">
                <div className="relative h-[420px] w-full sm:h-[490px] lg:h-[540px]">
                  <img
                    src={sanitizeMediaUrl(featuredMovie.thumbnailUrl, true)}
                    alt={featuredMovie.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-center"
                  />
                  {/* Measured gradient scrims for crisp contrast */}
                  <div className="absolute inset-0 bg-gradient-to-r from-[#070B14] via-[#070B14]/70 to-transparent" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070B14] via-transparent to-[#070B14]/35" />

                  <div className="absolute inset-0 mx-auto flex max-w-7xl items-end px-4 pb-10 sm:items-center sm:px-6 sm:pb-0">
                    <div className="max-w-xl">
                      <div className="mb-2.5 text-xs font-semibold tracking-wider text-amber-400">
                        Featured Premiere
                      </div>
                      <h1 className="font-display text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-6xl [text-wrap:balance]">
                        {featuredMovie.title}
                      </h1>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-300 sm:text-sm">
                        <span className="font-mono tabular-nums">{featuredMovie.releaseYear}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatDuration(featuredMovie.durationHours, featuredMovie.durationMinutes)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{featuredMovie.genre}</span>
                        <span aria-hidden="true">·</span>
                        <span>{featuredMovie.defaultQuality}</span>
                      </div>
                      <p className="mt-3.5 text-sm leading-relaxed text-slate-300 line-clamp-3 sm:text-[15px]">
                        {featuredMovie.description}
                      </p>

                      <div className="mt-6 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (featuredUnlocked) {
                              setPlayingMovie({ movie: featuredMovie, quality: featuredMovie.defaultQuality });
                            } else {
                              setPayingMovie(featuredMovie);
                            }
                          }}
                          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white shadow-lg shadow-blue-950/50 transition hover:bg-blue-500 active:scale-[0.98] whitespace-nowrap"
                        >
                          {featuredUnlocked ? (
                            <>
                              <Play className="h-4 w-4 fill-current" />
                              Watch Now
                            </>
                          ) : (
                            <>
                              <Lock className="h-4 w-4" />
                              Buy &amp; Watch Now · {formatINR(featuredMovie.price)}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedMovie(featuredMovie)}
                          className="inline-flex h-12 items-center justify-center rounded-xl border border-slate-700 bg-[#0D1424]/80 px-5 text-sm font-medium text-slate-200 backdrop-blur-md transition hover:border-slate-500 hover:text-white whitespace-nowrap"
                        >
                          More Info
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Live Public Counter Bar (visible to all users and admin) */}
            <section className="border-y border-slate-800/80 bg-[#0A101E]">
              <div className="mx-auto grid max-w-7xl grid-cols-3 divide-x divide-slate-800/80 px-2 py-3.5 sm:px-6">
                <div className="px-2 text-center sm:flex sm:items-center sm:justify-center sm:gap-2.5 sm:text-left">
                  <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 animate-pulse mr-1.5 sm:mr-0" aria-hidden="true" />
                  <span className="font-mono text-base font-semibold tabular-nums text-white sm:text-lg">
                    {activeUsersCount}
                  </span>
                  <span className="block text-[11px] text-slate-400 sm:inline sm:text-xs">
                    Watching Now
                  </span>
                </div>
                <div className="px-2 text-center sm:flex sm:items-center sm:justify-center sm:gap-2.5 sm:text-left">
                  <span className="font-mono text-base font-semibold tabular-nums text-white sm:text-lg">
                    {publicStats.totalAppDownloads}
                  </span>
                  <span className="block text-[11px] text-slate-400 sm:inline sm:text-xs">
                    App Downloads
                  </span>
                </div>
                <div className="px-2 text-center sm:flex sm:items-center sm:justify-center sm:gap-2.5 sm:text-left">
                  <span className="font-mono text-base font-semibold tabular-nums text-amber-300 sm:text-lg">
                    {publicStats.totalMoviesBought}
                  </span>
                  <span className="block text-[11px] text-slate-400 sm:inline sm:text-xs">
                    Movies Bought
                  </span>
                </div>
              </div>
            </section>

            {/* Browse Toolbar & Catalog Grid */}
            <section className="mx-auto max-w-7xl px-4 pt-8 sm:px-6">
              <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    {route === 'movies'
                      ? 'Movies'
                      : route === 'series'
                      ? 'Original Series'
                      : route === 'library'
                      ? 'My Unlocked Library'
                      : 'Now Streaming'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    {filteredMovies.length} title{filteredMovies.length === 1 ? '' : 's'} available
                  </p>
                </div>

                {/* Search + Ratio Toggle */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 sm:flex-none">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search titles or genre..."
                      className="h-10 w-full rounded-lg border border-slate-800 bg-[#0D1424] pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none sm:w-60"
                    />
                  </div>

                  {/* Selectable Aspect Ratio view toggle (16:9 / 9:16 / Auto) */}
                  <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0D1424] p-0.5">
                    {(['auto', '16:9', '9:16'] as RatioFilter[]).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setRatioFilter(ratio)}
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                          ratioFilter === ratio
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {ratio === 'auto' ? 'Auto' : ratio}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Filter Tabs (Genre + Free/Paid) */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {genres.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGenreFilter(g)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition ${
                        genreFilter === g
                          ? 'border-blue-500 bg-blue-600/20 text-blue-200'
                          : 'border-slate-800 bg-[#0D1424] text-slate-400 hover:text-white'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0D1424] p-0.5">
                  {(['all', 'free', 'paid'] as const).map((pf) => (
                    <button
                      key={pf}
                      type="button"
                      onClick={() => setPriceFilter(pf)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition ${
                        priceFilter === pf
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {pf}
                    </button>
                  ))}
                </div>
              </div>

              {/* Video Grid */}
              {filteredMovies.length === 0 ? (
                <div className="mt-10 rounded-2xl border border-slate-800 bg-[#0D1424] px-6 py-16 text-center">
                  <p className="font-display text-lg font-semibold text-white">No titles match your filter</p>
                  <p className="mt-1 text-sm text-slate-400">
                    {route === 'library'
                      ? 'Unlock a movie using UPI or stream any free title to see it here.'
                      : 'Try clearing your search or switching category filters.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setGenreFilter('All');
                      setPriceFilter('all');
                      if (route === 'library') setRoute('home');
                    }}
                    className="mt-5 h-10 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    Browse All Titles
                  </button>
                </div>
              ) : (
                <div
                  className={`mt-6 grid gap-4 sm:gap-5 ${
                    ratioFilter === '9:16'
                      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {filteredMovies.map((movie) => (
                    <MovieCard
                      key={movie.id}
                      movie={movie}
                      purchaseStatus={purchases[movie.id]?.status}
                      forceRatio={ratioFilter}
                      onSelect={(m) => setSelectedMovie(m)}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Quiet Footer */}
      {route !== 'admin' && (
        <footer className="mx-auto mt-16 max-w-7xl border-t border-slate-800/80 px-4 pt-6 text-xs text-slate-500 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span>© {new Date().getFullYear()} Movie Star. All rights reserved.</span>
            <span>HD Streaming · Instant UPI Unlock · PWA Ready</span>
          </div>
        </footer>
      )}

      {/* Mobile Bottom Tab Bar (56px height) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-4 border-t border-slate-800/80 bg-[#070B14]/95 backdrop-blur-md pb-safe md:hidden"
      >
        {([
          { id: 'home', label: 'Home', icon: Home },
          { id: 'movies', label: 'Browse', icon: Compass },
          { id: 'library', label: 'Library', icon: BookmarkCheck },
          { id: 'admin', label: 'Admin', icon: Shield },
        ] as { id: ActiveRoute; label: string; icon: typeof Home }[]).map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setRoute(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition ${
                active ? 'text-blue-400' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          purchaseStatus={purchases[selectedMovie.id]?.status}
          onClose={() => setSelectedMovie(null)}
          onBuyClick={(m) => {
            setSelectedMovie(null);
            setPayingMovie(m);
          }}
          onWatchClick={(m, q) => {
            setSelectedMovie(null);
            setPlayingMovie({ movie: m, quality: q });
          }}
        />
      )}

      {payingMovie && (
        <UPIPaymentModal
          movie={payingMovie}
          settings={paymentSettings}
          sessionId={sessionId}
          onClose={() => setPayingMovie(null)}
          onPaymentSubmitted={handlePaymentSubmitted}
          onWatchNow={(m) => {
            setPayingMovie(null);
            setPlayingMovie({ movie: m, quality: m.defaultQuality });
          }}
        />
      )}

      {playingMovie && (
        <VideoPlayerModal
          movie={playingMovie.movie}
          initialQuality={playingMovie.quality}
          sessionId={sessionId}
          onClose={() => setPlayingMovie(null)}
        />
      )}

      {/* Install Guide Modal (for iOS Safari or browsers without native prompt event) */}
      {showInstallGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Install Movie Star App"
          onClick={() => setShowInstallGuide(false)}
        >
          <div
            className="animate-fade-slide w-full max-w-sm rounded-2xl border border-slate-800 bg-[#0D1424] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-lg font-bold text-white">Install Movie Star App</h3>
              <button
                type="button"
                onClick={() => setShowInstallGuide(false)}
                aria-label="Close install guide"
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-3 space-y-2.5 text-sm text-slate-300">
                <li className="flex items-center gap-2">
                  <span className="font-mono text-xs text-blue-400">1.</span>
                  Tap the <Share className="h-4 w-4 text-blue-400" /> <strong>Share</strong> button in Safari.
                </li>
                <li>
                  <span className="font-mono text-xs text-blue-400 mr-2">2.</span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  <span className="font-mono text-xs text-blue-400 mr-2">3.</span>
                  Launch <strong>Movie Star</strong> directly from your home screen.
                </li>
              </ol>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Open your browser menu (three dots) and tap <strong>Install app</strong> or{' '}
                <strong>Add to Home Screen</strong> to install Movie Star.
              </p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  markInstalledManually();
                  setShowInstallGuide(false);
                }}
                className="h-10 flex-1 rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-500"
              >
                I Installed It
              </button>
              <button
                type="button"
                onClick={() => setShowInstallGuide(false)}
                className="h-10 rounded-lg border border-slate-700 px-4 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
