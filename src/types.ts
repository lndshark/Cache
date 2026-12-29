export type CollectionType = 'books' | 'movies' | 'comics' | 'music' | 'games';
export const ALL_COLLECTION_TYPES: CollectionType[] = ['books', 'movies', 'comics', 'music', 'games'];

export function normalizeEnabledCollections(raw?: unknown): CollectionType[] {
  if (!Array.isArray(raw)) return [...ALL_COLLECTION_TYPES];
  const allowed = new Set<string>(ALL_COLLECTION_TYPES);
  const picked = new Set<CollectionType>();
  for (const entry of raw) {
    if (typeof entry === 'string' && allowed.has(entry)) {
      picked.add(entry as CollectionType);
    }
  }
  if (picked.size === 0) return [...ALL_COLLECTION_TYPES];
  return ALL_COLLECTION_TYPES.filter((t) => picked.has(t));
}

export type ConditionGrade = 'mint' | 'near_mint' | 'very_good' | 'good' | 'fair' | 'poor';
export type ItemStatus = 'owned' | 'wishlist' | 'ordered' | 'sold';
export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'JPY';
export type BackupSchedule = 'realtime' | 'daily' | 'weekly' | 'manual';
export type ViewLayout = 'grid' | 'list' | 'gallery';
export type FamilyRole = 'owner' | 'editor' | 'viewer';
export type CustomFieldType = 'text' | 'number' | 'date' | 'select' | 'boolean';
export type AppSection =
  | 'all'
  | 'books'
  | 'movies'
  | 'comics'
  | 'music'
  | 'games'
  | 'wishlist'
  | 'loans'
  | 'reports'
  | 'family'
  | 'settings';

export interface CollectionItem {
  id: string;
  familyId: string;
  ownerId: string;
  collectionType: CollectionType;
  title: string;
  subtitle?: string;
  creator?: string;
  publisher?: string;
  releaseYear?: number;
  barcode?: string;
  format?: string;
  genre?: string;
  condition: ConditionGrade;
  status: ItemStatus;
  location?: string;
  purchasePrice: number;
  currentValue: number;
  purchaseDate?: string;
  rating: number;
  coverUrl?: string;
  notes?: string;
  quantity: number;
  tags?: string[];
  customFields?: Record<string, string | number | boolean>;
  loanedTo?: string;
  loanDate?: string;
  loanDueDate?: string;
  metadataSource?: string;
  encryptedPrivateNotes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomFieldDef {
  id: string;
  familyId: string;
  ownerId: string;
  collectionType: 'all' | CollectionType;
  label: string;
  fieldKey: string;
  fieldType: CustomFieldType;
  options?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface LoanRecord {
  id: string;
  familyId: string;
  ownerId: string;
  itemId: string;
  itemTitle: string;
  collectionType: CollectionType;
  borrowerName: string;
  borrowerContact?: string;
  loanDate: string;
  dueDate?: string;
  returnedDate?: string;
  status: 'active' | 'returned';
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ValuationHistoryEntry {
  id: string;
  itemId: string;
  value: number;
  source: string;
  recordedAt: string;
}

export interface FamilyMember {
  uid: string;
  displayName: string;
  role: FamilyRole;
  inviteId?: string;
  joinedAt?: string;
  updatedAt?: string;
}

export interface FamilyInvite {
  id: string;
  familyId: string;
  familyName: string;
  invitedEmail: string;
  role: 'editor' | 'viewer';
  invitedByUid: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  familyId: string;
  currency: CurrencyCode;
  backupSchedule: BackupSchedule;
  lastBackupAt?: string;
  encryptionEnabled: boolean;
  defaultView: ViewLayout;
  preferredMetadataProviders?: string[];
  enabledCollections?: CollectionType[];
  createdAt?: string;
  updatedAt?: string;
}

export interface MetadataCandidate {
  title: string;
  subtitle?: string;
  creator?: string;
  publisher?: string;
  releaseYear?: number;
  barcode?: string;
  format?: string;
  genre?: string;
  coverUrl?: string;
  estimatedValue?: number;
  metadataSource: string;
  externalId?: string;
  externalIdSource?: string;
  notes?: string;
}

export interface ProviderStatus {
  id: string;
  name: string;
  collections: CollectionType[];
  requiresKey: boolean;
  configured: boolean;
  enhancedKeyConfigured?: boolean;
  keySource?: 'env' | 'settings' | 'none';
  maskedHint?: string | null;
  envVar: string | null;
  description: string;
}

export const COLLECTION_META: Record<
  CollectionType,
  {
    label: string;
    singular: string;
    creatorLabel: string;
    publisherLabel: string;
    defaultFormat: string;
    formats: string[];
    accentHex: string;
  }
> = {
  books: {
    label: 'Books',
    singular: 'Book',
    creatorLabel: 'Author',
    publisherLabel: 'Publisher',
    defaultFormat: 'Hardcover',
    formats: ['Hardcover', 'Paperback', 'First Edition', 'Trade Paperback', 'Audiobook', 'E-Book', 'Box Set'],
    accentHex: '#D99B26',
  },
  movies: {
    label: 'Movies',
    singular: 'Movie',
    creatorLabel: 'Director',
    publisherLabel: 'Studio',
    defaultFormat: '4K UHD Blu-ray',
    formats: ['4K UHD Blu-ray', 'Blu-ray', 'Steelbook', 'Criterion Edition', 'DVD', 'VHS', 'Digital'],
    accentHex: '#60A5FA',
  },
  comics: {
    label: 'Comics',
    singular: 'Comic',
    creatorLabel: 'Writer / Artist',
    publisherLabel: 'Publisher',
    defaultFormat: 'Single Issue',
    formats: ['Single Issue', 'Trade Paperback', 'Hardcover Omnibus', 'Graded Slab (CGC)', 'Graphic Novel', 'Variant Cover'],
    accentHex: '#F97316',
  },
  music: {
    label: 'Music',
    singular: 'Album',
    creatorLabel: 'Artist',
    publisherLabel: 'Label',
    defaultFormat: 'Vinyl LP',
    formats: ['Vinyl LP', '2xLP Gatefold', '12" Single', 'CD', 'SACD', 'Cassette', 'Box Set'],
    accentHex: '#A78BFA',
  },
  games: {
    label: 'Video Games',
    singular: 'Game',
    creatorLabel: 'Platform / Studio',
    publisherLabel: 'Publisher',
    defaultFormat: 'Physical Cartridge',
    formats: ['Physical Cartridge', 'Disc (PS5)', 'Disc (Xbox)', 'Collector Edition', 'Retro CIB', 'Digital Key'],
    accentHex: '#34D399',
  },
};

export const CONDITION_LABELS: Record<ConditionGrade, string> = {
  mint: 'Mint',
  near_mint: 'Near Mint',
  very_good: 'Very Good',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
};

export const STATUS_LABELS: Record<ItemStatus, string> = {
  owned: 'Owned',
  wishlist: 'Wishlist',
  ordered: 'Ordered',
  sold: 'Sold',
};

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
  JPY: '¥',
};

export function formatMoney(value: number, currency: CurrencyCode = 'USD'): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'JPY' ? 0 : 2,
  }).format(safeVal);
}

export function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'id';
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${cleanPrefix}_${Date.now().toString(36)}_${rand}`.slice(0, 120);
}

export function sanitizeFieldKey(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

const LOCAL_UPLOAD_COVER_RE = /^\/api\/uploads\/cover_[a-f0-9]{24,64}\.(?:jpg|jpeg|png|webp|gif)$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_DATA_IMAGE_LEN = 3_000_000;

export function isValidCoverUrl(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/src/assets/') || url.startsWith('/assets/')) return true;
  if (LOCAL_UPLOAD_COVER_RE.test(url)) return true;
  if (url.startsWith('data:image/')) {
    return url.length <= MAX_DATA_IMAGE_LEN && SAFE_DATA_IMAGE_RE.test(url);
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const FIELD_LIMITS = {
  title: 240,
  subtitle: 240,
  creator: 200,
  publisher: 160,
  barcode: 64,
  format: 80,
  genre: 100,
  location: 120,
  notes: 2000,
  loanedTo: 120,
  metadataSource: 80,
  encryptedPrivateNotes: 12000,
  tagsMax: 10,
  customFieldsMax: 20,
} as const;
