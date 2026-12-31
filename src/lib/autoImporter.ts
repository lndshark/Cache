import {
  ALL_COLLECTION_TYPES,
  CollectionItem,
  CollectionType,
  isValidCoverUrl,
} from '../types';
import {
  ImportedCardData,
  ImportedChecklistData,
  parseBookmarkletJson,
} from './cardImport';

export type AutoImportProviderId =
  | 'tcdb'
  | 'tmdb'
  | 'imdb'
  | 'amazon'
  | 'discogs'
  | 'googlebooks'
  | 'comicvine'
  | 'openlibrary'
  | 'igdb';

export interface AutoImportProviderInfo {
  id: AutoImportProviderId;
  label: string;
  domain: string;
  defaultCollection: CollectionType | 'multi';
  collectionLabel: string;
  directUrlSupported: boolean;
  hint: string;
}

export const AUTO_IMPORT_PROVIDERS: readonly AutoImportProviderInfo[] = [
  {
    id: 'tmdb',
    label: 'TMDB',
    domain: 'themoviedb.org',
    defaultCollection: 'movies',
    collectionLabel: 'Movies & TV',
    directUrlSupported: true,
    hint: 'Movie & TV pages (/movie/..., /tv/...)',
  },
  {
    id: 'imdb',
    label: 'IMDb',
    domain: 'imdb.com',
    defaultCollection: 'movies',
    collectionLabel: 'Movies & TV',
    directUrlSupported: false,
    hint: 'Title pages (/title/tt...)',
  },
  {
    id: 'amazon',
    label: 'Amazon',
    domain: 'amazon.*',
    defaultCollection: 'multi',
    collectionLabel: 'Auto-Detect',
    directUrlSupported: false,
    hint: 'Product pages (/dp/..., /gp/product/...)',
  },
  {
    id: 'discogs',
    label: 'Discogs',
    domain: 'discogs.com',
    defaultCollection: 'music',
    collectionLabel: 'Music',
    directUrlSupported: true,
    hint: 'Release & Master pages (/release/..., /master/...)',
  },
  {
    id: 'googlebooks',
    label: 'Google Books',
    domain: 'books.google.*',
    defaultCollection: 'books',
    collectionLabel: 'Books',
    directUrlSupported: true,
    hint: 'Book & Google Play Books pages',
  },
  {
    id: 'comicvine',
    label: 'Comic Vine',
    domain: 'comicvine.gamespot.com',
    defaultCollection: 'comics',
    collectionLabel: 'Comics',
    directUrlSupported: true,
    hint: 'Issue (4000-...) & Volume (4050-...) pages',
  },
  {
    id: 'openlibrary',
    label: 'Open Library',
    domain: 'openlibrary.org',
    defaultCollection: 'books',
    collectionLabel: 'Books',
    directUrlSupported: true,
    hint: 'Edition (/books/OL...), Work, & ISBN pages',
  },
  {
    id: 'igdb',
    label: 'IGDB',
    domain: 'igdb.com',
    defaultCollection: 'games',
    collectionLabel: 'Video Games',
    directUrlSupported: true,
    hint: 'Game pages (/games/...)',
  },
  {
    id: 'tcdb',
    label: 'TCDB',
    domain: 'tcdb.com',
    defaultCollection: 'cards',
    collectionLabel: 'Trading Cards',
    directUrlSupported: true,
    hint: 'Card (ViewCard.cfm) & Checklist pages',
  },
];

export const AMAZON_HOST_RE = /^(?:www\.|smile\.)?amazon\.(?:com|co\.uk|ca|de|fr|co\.jp|com\.au|es|it|com\.mx|in)$/i;
export const GOOGLE_BOOKS_HOST_RE = /^(?:books\.google\.(?:com|co\.uk|ca|com\.au|de|fr|es|it|co\.jp)|play\.google\.com)$/i;

export function isAllowedImporterOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'tcdb.com' ||
      h === 'www.tcdb.com' ||
      h === 'themoviedb.org' ||
      h === 'www.themoviedb.org' ||
      h === 'imdb.com' ||
      h === 'www.imdb.com' ||
      h === 'm.imdb.com' ||
      h === 'discogs.com' ||
      h === 'www.discogs.com' ||
      h === 'comicvine.gamespot.com' ||
      h === 'openlibrary.org' ||
      h === 'www.openlibrary.org' ||
      h === 'igdb.com' ||
      h === 'www.igdb.com'
    ) {
      return true;
    }
    if (AMAZON_HOST_RE.test(h)) return true;
    if (GOOGLE_BOOKS_HOST_RE.test(h)) return true;
    return false;
  } catch {
    return false;
  }
}

export interface ImportedUniversalItem {
  provider: Exclude<AutoImportProviderId, 'tcdb'>;
  collectionType: CollectionType;
  title: string;
  subtitle?: string;
  creator?: string;
  publisher?: string;
  releaseYear?: number;
  barcode?: string;
  format?: string;
  genre?: string;
  style?: string;
  series?: string;
  platform?: string;
  issueNumber?: string;
  volume?: string;
  rating?: number;
  estimatedValue?: number;
  coverUrl?: string;
  notes?: string;
  sourceUrl?: string;
  externalId?: string;
  externalIdSource?: string;
  metadataSource: string;
  asin?: string;
}

export type ParsedAutoImportPayload =
  | { kind: 'card'; card: ImportedCardData }
  | { kind: 'checklist'; checklist: ImportedChecklistData }
  | { kind: 'item'; item: ImportedUniversalItem };

const VALID_PROVIDER_SET = new Set<string>([
  'tmdb',
  'imdb',
  'amazon',
  'discogs',
  'googlebooks',
  'comicvine',
  'openlibrary',
  'igdb',
]);

const VALID_COLLECTION_SET = new Set<string>(ALL_COLLECTION_TYPES);

const PROVIDER_LABELS: Record<Exclude<AutoImportProviderId, 'tcdb'>, string> = {
  tmdb: 'TMDB',
  imdb: 'IMDb',
  amazon: 'Amazon',
  discogs: 'Discogs',
  googlebooks: 'Google Books',
  comicvine: 'Comic Vine',
  openlibrary: 'Open Library',
  igdb: 'IGDB',
};

const PROVIDER_DEFAULT_COLLECTION: Record<Exclude<AutoImportProviderId, 'tcdb'>, CollectionType> = {
  tmdb: 'movies',
  imdb: 'movies',
  amazon: 'books',
  discogs: 'music',
  googlebooks: 'books',
  comicvine: 'comics',
  openlibrary: 'books',
  igdb: 'games',
};

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanMultiline(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function cleanYear(val: unknown): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  const y = Math.round(n);
  return y >= 1800 && y <= 2100 ? y : undefined;
}

function cleanMoney(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(10_000_000, Math.round(n * 100) / 100);
}

function cleanRating(val: unknown): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  // Normalize 0–10 scales automatically down to 0–5
  const scaled = n > 5 ? n / 2 : n;
  return Math.min(5, Math.max(0.5, Math.round(scaled * 2) / 2));
}

function cleanSourceUrl(val: unknown): string | undefined {
  const s = cleanStr(val, 580);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    if (u.username || u.password) return undefined;
    if (!isAllowedImporterOrigin(u.origin)) return undefined;
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return undefined;
  }
}

function cleanCoverUrl(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const s = val.trim();
  if (!s) return undefined;
  if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s)) {
    return s.length <= 950_000 ? s : undefined;
  }
  if (isValidCoverUrl(s)) {
    return s.slice(0, 580);
  }
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      u.protocol = 'https:';
      const out = u.toString();
      return out.length <= 580 ? out : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Validates and normalizes JSON from either the TCDB bookmarklet/companion
 * or the universal Cache Auto-Importer (TMDB, IMDb, Amazon, Discogs, Google Books,
 * Comic Vine, Open Library).
 */
export function parseAutoImportJson(raw: string): ParsedAutoImportPayload {
  const cleaned = String(raw || '').replace(/^\uFEFF/, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Delegate error formatting for URLs / bookmarklet text / truncated JSON
    return parseBookmarkletJson(cleaned);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Unrecognized Auto-Importer payload.');
  }
  const obj = parsed as Record<string, unknown>;

  if (obj.kind === 'card' || obj.kind === 'checklist') {
    return parseBookmarkletJson(cleaned);
  }

  if (obj.kind === 'item' && obj.item && typeof obj.item === 'object') {
    const rawItem = obj.item as Record<string, unknown>;
    const rawProvider = cleanStr(obj.provider || rawItem.provider, 32).toLowerCase();
    const provider = (VALID_PROVIDER_SET.has(rawProvider)
      ? rawProvider
      : 'amazon') as Exclude<AutoImportProviderId, 'tcdb'>;

    const rawCol = cleanStr(rawItem.collectionType, 32).toLowerCase();
    const collectionType: CollectionType = VALID_COLLECTION_SET.has(rawCol)
      ? (rawCol as CollectionType)
      : PROVIDER_DEFAULT_COLLECTION[provider];

    const title = cleanStr(rawItem.title, 240);
    if (!title) {
      throw new Error('Imported item payload is missing a title.');
    }

    const providerLabel = PROVIDER_LABELS[provider];
    const item: ImportedUniversalItem = {
      provider,
      collectionType,
      title,
      subtitle: cleanStr(rawItem.subtitle, 240) || undefined,
      creator: cleanStr(rawItem.creator, 240) || undefined,
      publisher: cleanStr(rawItem.publisher, 180) || undefined,
      releaseYear: cleanYear(rawItem.releaseYear),
      barcode: cleanStr(rawItem.barcode, 64).replace(/[^A-Za-z0-9\-]/g, '') || undefined,
      format: cleanStr(rawItem.format, 120) || undefined,
      genre: cleanStr(rawItem.genre, 180) || undefined,
      style: cleanStr(rawItem.style, 180) || undefined,
      series: cleanStr(rawItem.series, 200) || undefined,
      platform: cleanStr(rawItem.platform, 100) || undefined,
      issueNumber: cleanStr(rawItem.issueNumber, 40) || undefined,
      volume: cleanStr(rawItem.volume, 40) || undefined,
      rating: cleanRating(rawItem.rating),
      estimatedValue: cleanMoney(rawItem.estimatedValue),
      coverUrl: cleanCoverUrl(rawItem.coverUrl),
      notes: cleanMultiline(rawItem.notes, 2000) || undefined,
      sourceUrl: cleanSourceUrl(rawItem.sourceUrl),
      externalId: cleanStr(rawItem.externalId, 120) || undefined,
      externalIdSource: cleanStr(rawItem.externalIdSource, 80) || providerLabel,
      metadataSource: cleanStr(rawItem.metadataSource, 80) || `${providerLabel} Auto-Importer`,
      asin: cleanStr(rawItem.asin, 24) || undefined,
    };
    return { kind: 'item', item };
  }

  throw new Error(
    'Unrecognized Auto-Importer JSON. Click "Send to Cache" or "Copy JSON" on a supported page first.'
  );
}

/**
 * Checks whether an incoming imported item already matches a record in the user's vault
 * (by canonical source URL, provider external ID / Comic Vine ID, or barcode/ISBN/UPC).
 */
export function findMatchingVaultItemForImport(
  existingItems: CollectionItem[],
  incoming: ImportedUniversalItem
): CollectionItem | null {
  const normUrl = (incoming.sourceUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  const normExtId = (incoming.externalId || '').trim().toLowerCase();
  const normBarcode = (incoming.barcode || '').replace(/[^0-9Xx]/g, '').toUpperCase();

  for (const item of existingItems) {
    const cf = item.customFields || {};
    if (normUrl) {
      const existingUrl = String(cf.sourceUrl || '').trim().toLowerCase().replace(/\/+$/, '');
      if (existingUrl && existingUrl === normUrl) return item;
    }
    if (normExtId) {
      const existingCv = String(cf.comicVineId || '').trim().toLowerCase();
      const existingExt = String(cf.externalId || '').trim().toLowerCase();
      const existingExtSrc = String(cf.externalIdSource || '').trim().toLowerCase();
      if (incoming.provider === 'comicvine' && existingCv && existingCv === normExtId) {
        return item;
      }
      if (
        existingExt &&
        existingExt === normExtId &&
        (!existingExtSrc || !incoming.externalIdSource || existingExtSrc === incoming.externalIdSource.toLowerCase())
      ) {
        return item;
      }
    }
    if (normBarcode && normBarcode.length >= 8 && item.collectionType === incoming.collectionType) {
      const existingBarcode = (item.barcode || '').replace(/[^0-9Xx]/g, '').toUpperCase();
      if (existingBarcode && existingBarcode === normBarcode) return item;
    }
  }
  return null;
}

/**
 * Builds a Partial<CollectionItem> from an ImportedUniversalItem so App.tsx can open
 * ItemFormModal pre-filled with the exact imported data (without erasing an existing item's
 * personal ownership, condition, price paid, or storage location when updating).
 */
export function buildPartialItemFromImport(
  incoming: ImportedUniversalItem,
  existing?: CollectionItem | null
): Partial<CollectionItem> {
  const baseCf: Record<string, string | number | boolean> = {
    ...(existing?.customFields || {}),
  };
  if (incoming.sourceUrl) baseCf.sourceUrl = incoming.sourceUrl;
  if (incoming.series) baseCf.series = incoming.series;
  if (incoming.style) baseCf.style = incoming.style;
  if (incoming.issueNumber) baseCf.issueNumber = incoming.issueNumber;
  if (incoming.volume) baseCf.volume = incoming.volume;
  if (incoming.asin) baseCf.asin = incoming.asin;
  if (incoming.externalId) {
    baseCf.externalId = incoming.externalId;
    baseCf.externalIdSource = incoming.externalIdSource || PROVIDER_LABELS[incoming.provider];
    if (
      incoming.provider === 'comicvine' &&
      /^(4000|4050)-\d+$/.test(incoming.externalId)
    ) {
      baseCf.comicVineId = incoming.externalId;
    }
  }

  if (existing) {
    return {
      ...existing,
      customFields: baseCf,
    };
  }

  return {
    collectionType: incoming.collectionType,
    status: 'owned',
    condition: 'near_mint',
    quantity: 1,
    title: incoming.title,
    subtitle: incoming.subtitle || '',
    creator: incoming.creator || '',
    publisher: incoming.publisher || '',
    releaseYear: incoming.releaseYear || 0,
    barcode: incoming.barcode || '',
    format: incoming.format || '',
    genre: incoming.genre || '',
    rating: incoming.rating || 0,
    currentValue: incoming.estimatedValue || 0,
    coverUrl: incoming.coverUrl || '',
    notes: incoming.notes || '',
    metadataSource: incoming.metadataSource,
    customFields: baseCf,
  };
}
