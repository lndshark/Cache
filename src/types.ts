export type CollectionType = 'books' | 'movies' | 'comics' | 'cards' | 'music' | 'games';
export const ALL_COLLECTION_TYPES: CollectionType[] = ['books', 'movies', 'comics', 'cards', 'music', 'games'];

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
  | 'cards'
  | 'music'
  | 'games'
  | 'wishlist'
  | 'loans'
  | 'sales'
  | 'reports'
  | 'locations'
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

export interface SaleItemSnapshot {
  id: string;
  itemId: string;
  collectionType: CollectionType;
  title: string;
  subtitle?: string;
  creator?: string;
  barcode?: string;
  format?: string;
  condition: ConditionGrade;
  quantity: number;
  purchasePrice: number;
  estimatedValue: number;
  coverUrl?: string;
  allocatedSalePrice: number;
}

export interface SaleRecord {
  id: string;
  familyId: string;
  ownerId: string;
  saleType: 'single' | 'lot';
  lotTitle: string;
  salePrice: number;
  fees: number;
  shippingCost: number;
  netProceeds: number;
  totalCostBasis: number;
  profit: number;
  saleDate: string;
  buyer?: string;
  platform?: string;
  notes?: string;
  items: SaleItemSnapshot[];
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
  style?: string;
  platform?: string;
  platforms?: string[];
  coverUrl?: string;
  backCoverUrl?: string;
  series?: string;
  cardNumber?: string;
  estimatedValue?: number;
  metadataSource: string;
  externalId?: string;
  externalIdSource?: string;
  sourceUrl?: string;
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
  cards: {
    label: 'Cards',
    singular: 'Card',
    creatorLabel: 'Player / Subject',
    publisherLabel: 'Manufacturer',
    defaultFormat: 'Base Card',
    formats: [
      'Base Card',
      'Rookie Card',
      'Insert',
      'Parallel',
      'Autograph',
      'Relic / Memorabilia',
      'Graded Slab (PSA)',
      'Graded Slab (BGS)',
      'Graded Slab (SGC)',
      'Vintage',
      'Lot / Set',
    ],
    accentHex: '#F472B6',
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
    creatorLabel: 'Studio',
    publisherLabel: 'Publisher',
    defaultFormat: 'Physical Cartridge',
    formats: ['Physical Cartridge', 'Disc (PS5)', 'Disc (Xbox)', 'Collector Edition', 'Retro CIB', 'Digital Key'],
    accentHex: '#34D399',
  },
};

export const GAME_PLATFORMS = [
  'Nintendo Switch 2',
  'Nintendo Switch',
  'PlayStation 5',
  'PlayStation 4',
  'PlayStation 3',
  'PlayStation 2',
  'PlayStation (PS1)',
  'PlayStation Vita',
  'PlayStation Portable (PSP)',
  'Xbox Series X/S',
  'Xbox One',
  'Xbox 360',
  'Xbox',
  'PC (Windows)',
  'Steam Deck',
  'macOS',
  'Linux',
  'Nintendo 3DS',
  'Nintendo DS',
  'Game Boy Advance',
  'Game Boy Color',
  'Game Boy',
  'Wii U',
  'Wii',
  'Nintendo GameCube',
  'Nintendo 64',
  'Super Nintendo (SNES)',
  'Nintendo Entertainment System (NES)',
  'Sega Dreamcast',
  'Sega Saturn',
  'Sega Genesis / Mega Drive',
  'Sega Game Gear',
  'Sega Master System',
  'Atari 2600',
  'Atari 7800',
  'Neo Geo',
  'TurboGrafx-16 / PC Engine',
  'VR / Meta Quest',
  'iOS',
  'Android',
  'Other',
] as const;

const PLATFORM_ALIASES: Array<[RegExp, (typeof GAME_PLATFORMS)[number]]> = [
  [/switch\s*2/i, 'Nintendo Switch 2'],
  [/\bnintendo\s*switch\b|\bswitch\b/i, 'Nintendo Switch'],
  [/\bps\s*5\b|playstation\s*5/i, 'PlayStation 5'],
  [/\bps\s*4\b|playstation\s*4/i, 'PlayStation 4'],
  [/\bps\s*3\b|playstation\s*3/i, 'PlayStation 3'],
  [/\bps\s*2\b|playstation\s*2/i, 'PlayStation 2'],
  [/\bps\s*1\b|\bpsx\b|playstation\s*\(ps1\)|^playstation$/i, 'PlayStation (PS1)'],
  [/ps\s*vita|playstation\s*vita/i, 'PlayStation Vita'],
  [/\bpsp\b|playstation\s*portable/i, 'PlayStation Portable (PSP)'],
  [/xbox\s*series/i, 'Xbox Series X/S'],
  [/xbox\s*one/i, 'Xbox One'],
  [/xbox\s*360/i, 'Xbox 360'],
  [/^xbox$/i, 'Xbox'],
  [/steam\s*deck/i, 'Steam Deck'],
  [/\bpc\b|microsoft\s*windows|\bwindows\b/i, 'PC (Windows)'],
  [/\bmac\b|macos|os\s*x/i, 'macOS'],
  [/\blinux\b/i, 'Linux'],
  [/\b3ds\b|nintendo\s*3ds/i, 'Nintendo 3DS'],
  [/\bnds\b|nintendo\s*ds\b/i, 'Nintendo DS'],
  [/game\s*boy\s*advance|\bgba\b/i, 'Game Boy Advance'],
  [/game\s*boy\s*color|\bgbc\b/i, 'Game Boy Color'],
  [/^game\s*boy$/i, 'Game Boy'],
  [/wii\s*u/i, 'Wii U'],
  [/\bwii\b/i, 'Wii'],
  [/gamecube/i, 'Nintendo GameCube'],
  [/nintendo\s*64|\bn64\b/i, 'Nintendo 64'],
  [/super\s*nintendo|\bsnes\b|super\s*famicom/i, 'Super Nintendo (SNES)'],
  [/nintendo\s*entertainment\s*system|\bnes\b|famicom/i, 'Nintendo Entertainment System (NES)'],
  [/dreamcast/i, 'Sega Dreamcast'],
  [/sega\s*saturn|\bsaturn\b/i, 'Sega Saturn'],
  [/genesis|mega\s*drive/i, 'Sega Genesis / Mega Drive'],
  [/game\s*gear/i, 'Sega Game Gear'],
  [/master\s*system/i, 'Sega Master System'],
  [/atari\s*2600/i, 'Atari 2600'],
  [/atari\s*7800/i, 'Atari 7800'],
  [/neo\s*geo/i, 'Neo Geo'],
  [/turbografx|pc\s*engine/i, 'TurboGrafx-16 / PC Engine'],
  [/meta\s*quest|oculus|\bvr\b|psvr/i, 'VR / Meta Quest'],
  [/\bios\b|iphone|ipad/i, 'iOS'],
  [/\bandroid\b/i, 'Android'],
];

/**
 * Normalizes an external provider platform name (e.g. from IGDB or RAWG) to a canonical
 * entry in GAME_PLATFORMS when recognized, or preserves the cleaned raw label otherwise.
 */
export function matchGamePlatform(raw?: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const exact = GAME_PLATFORMS.find((p) => p.toLowerCase() === cleaned.toLowerCase());
  if (exact) return exact;
  for (const [pattern, canonical] of PLATFORM_ALIASES) {
    if (pattern.test(cleaned)) return canonical;
  }
  return cleaned;
}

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

export interface CardChecklistEntry {
  id: string;
  checklistId: string;
  cardNumber: string;
  title: string;
  player: string;
  team: string;
  notes: string;
  tcdbUrl: string;
  frontImageUrl: string;
  backImageUrl: string;
  estimatedValue: number;
  owned: boolean;
  itemId: string;
  sortOrder: number;
}

export interface CardChecklist {
  id: string;
  familyId: string;
  ownerId: string;
  title: string;
  seriesUrl: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  totalCards: number;
  ownedCount: number;
  createdAt?: string;
  updatedAt?: string;
  entries: CardChecklistEntry[];
}

export function isValidTcdbUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'tcdb.com' || host === 'www.tcdb.com';
  } catch {
    return false;
  }
}

export function getSafeTcdbHref(raw?: string): string | undefined {
  if (!isValidTcdbUrl(raw)) return undefined;
  try {
    const parsed = new URL(raw!.trim());
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return undefined;
  }
}

const SAFE_CARD_SOURCE_HOSTS = new Set([
  'tcdb.com',
  'www.tcdb.com',
  'scryfall.com',
  'www.scryfall.com',
  'pokemontcg.io',
  'www.pokemontcg.io',
  'ygoprodeck.com',
  'db.ygoprodeck.com',
]);

export function getSafeCardSourceHref(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (!SAFE_CARD_SOURCE_HOSTS.has(parsed.hostname.toLowerCase())) return undefined;
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function getSafeExternalSourceHref(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 580) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return undefined;
  }
}

