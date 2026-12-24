export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export type QualityOption = '1080p Full HD' | '720p HD' | '480p SD';
export type AspectRatioOption = '16:9' | '9:16';
export type MovieCategory = 'movie' | 'series' | 'short';
export type PaymentStatus = 'pending' | 'approved' | 'rejected';

export interface Movie {
  id: string;
  title: string;
  description: string;
  genre: string;
  category: MovieCategory;
  thumbnailUrl: string;
  aspectRatio: AspectRatioOption;
  durationHours: number;
  durationMinutes: number;
  qualityOptions: QualityOption[];
  defaultQuality: QualityOption;
  isFree: boolean;
  price: number;
  allowDownload: boolean;
  videoUrl: string;
  videoUrl720p?: string;
  videoUrl480p?: string;
  isFeatured: boolean;
  releaseYear: number;
  isShowcase?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentSettings {
  upiId: string;
  merchantName: string;
  qrCodeUrl: string;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  movieId: string;
  movieTitle: string;
  amount: number;
  utr: string;
  buyerSessionId: string;
  buyerName: string;
  buyerCity: string;
  status: PaymentStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicStats {
  totalAppDownloads: number;
  totalMoviesBought: number;
  totalVideoDownloads: number;
  updatedAt?: unknown;
}

export interface PresenceRecord {
  sessionId: string;
  isWatching: boolean;
  movieTitle: string;
  lastSeen?: unknown;
}

export type ActivityEventType = 'visit' | 'app_install' | 'purchase_submitted' | 'video_download';
export type ActivityPurchaseStatus = 'browsing' | 'installed' | 'pending' | 'approved' | 'rejected' | 'downloaded';

export interface ActivityLog {
  id: string;
  sessionId: string;
  eventType: ActivityEventType;
  cityRegion: string;
  deviceType: string;
  movieTitle: string;
  purchaseStatus: ActivityPurchaseStatus;
  amount: number;
  createdAt?: unknown;
}

export interface LocalPurchaseMap {
  [movieId: string]: {
    paymentId: string;
    status: PaymentStatus;
    utr: string;
    submittedAt: number;
  };
}

// Validation constants synchronized verbatim with firebase-blueprint.json
export const VALIDATION_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  UTR_PATTERN: /^[0-9]{12}$/,
  MOVIE_TITLE_MAX: 120,
  MOVIE_DESC_MAX: 1000,
  MOVIE_GENRE_MAX: 40,
  THUMBNAIL_URL_MAX: 200000,
  VIDEO_URL_MAX: 2048,
  UPI_ID_MAX: 100,
  MERCHANT_NAME_MAX: 80,
  QR_URL_MAX: 300000,
  BUYER_NAME_MAX: 80,
  CITY_MAX: 80,
  MAX_PRICE: 100000,
} as const;

export const ADMIN_EMAIL = 'basappasharna849@gmail.com';
export const ALL_QUALITIES: QualityOption[] = ['1080p Full HD', '720p HD', '480p SD'];
