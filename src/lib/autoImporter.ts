import {
  ALL_COLLECTION_TYPES,
  CollectionItem,
  CollectionType,
  isValidCoverUrl,
  matchGamePlatform,
} from '../types';
import { normalizeBarcodeKey } from './batchAdd';
import { extractComicIssue, extractComicSeries } from './comicGrouping';
import { COVRPRICE_ID_KEY } from './metadataSync';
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
  | 'igdb'
  | 'covrprice';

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
    id: 'covrprice',
    label: 'CovrPrice',
    domain: 'covrprice.com',
    defaultCollection: 'comics',
    collectionLabel: 'Comics',
    directUrlSupported: false,
    hint: 'Issue pages (/issue/...)',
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
      h === 'www.igdb.com' ||
      h === 'covrprice.com' ||
      h === 'www.covrprice.com'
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
  'covrprice',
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
  covrprice: 'CovrPrice',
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
  covrprice: 'comics',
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

    const rawSubtitle = cleanStr(rawItem.subtitle, 240);
    const cleanedSubtitle =
      provider === 'covrprice' &&
      rawSubtitle &&
      /^(?:s\s*(?:\(\d+\))?|\(\d+\)|variants?\s*(?:\(\d+\)|\d+)?|none|n\/a|na|unknown)$/i.test(
        rawSubtitle
      )
        ? ''
        : rawSubtitle;

    let cleanedIssueNumber = cleanStr(rawItem.issueNumber, 40);
    if (provider === 'covrprice' && cleanedIssueNumber) {
      const strippedIssue = cleanedIssueNumber.replace(/^#\s*/, '').trim();
      const validIssue =
        /^(?:-?\d+(?:\.\d+|\/\d+)?[A-Za-z]{0,4}|½|\.\d+[A-Za-z]{0,3}|annual\s*\d+[A-Za-z]{0,3}|special\s*\d+[A-Za-z]{0,3})$/i.test(
          strippedIssue
        );
      cleanedIssueNumber = validIssue ? strippedIssue : '';
    }
    const safeSourceUrl = cleanSourceUrl(rawItem.sourceUrl);
    if (provider === 'covrprice' && !cleanedIssueNumber) {
      const fromTitle = title.match(
        /#\s*(-?\d+(?:\.\d+|\/\d+)?[A-Za-z]{0,4}|½|\.\d+[A-Za-z]{0,3})/
      );
      if (fromTitle) {
        cleanedIssueNumber = fromTitle[1];
      } else {
        const slugForIssue = extractCovrPriceSlugFromUrl(safeSourceUrl) || cleanStr(rawItem.externalId, 120);
        if (slugForIssue) {
          const volMatch = slugForIssue.match(/-vol-\d+-(\d+(?:-5)?[a-z]?)(?:-|$)/i);
          if (volMatch) {
            cleanedIssueNumber = volMatch[1].replace(/-5$/, '.5');
          } else {
            const parts = slugForIssue.split('-');
            for (let i = 1; i < parts.length; i++) {
              const tok = parts[i];
              if (!/^\d+[a-z]?$/i.test(tok)) continue;
              if (
                /^(?:19|20)\d{2}$/.test(tok) &&
                i + 1 < parts.length &&
                /^\d{1,4}[a-z]?$/i.test(parts[i + 1]) &&
                !/^(?:19|20)\d{2}$/.test(parts[i + 1])
              ) {
                continue;
              }
              cleanedIssueNumber = tok;
              break;
            }
          }
        }
      }
    }

    const providerLabel = PROVIDER_LABELS[provider];
    const item: ImportedUniversalItem = {
      provider,
      collectionType,
      title,
      subtitle: cleanedSubtitle || undefined,
      creator: cleanStr(rawItem.creator, 240) || undefined,
      publisher: cleanStr(rawItem.publisher, 180) || undefined,
      releaseYear: cleanYear(rawItem.releaseYear),
      barcode: cleanStr(rawItem.barcode, 64).replace(/[^A-Za-z0-9\-]/g, '') || undefined,
      format: cleanStr(rawItem.format, 120) || undefined,
      genre: cleanStr(rawItem.genre, 180) || undefined,
      style: cleanStr(rawItem.style, 180) || undefined,
      series: cleanStr(rawItem.series, 200) || undefined,
      platform: cleanStr(rawItem.platform, 100) || undefined,
      issueNumber: cleanedIssueNumber || undefined,
      volume: cleanStr(rawItem.volume, 40) || undefined,
      rating: cleanRating(rawItem.rating),
      estimatedValue: cleanMoney(rawItem.estimatedValue),
      coverUrl: cleanCoverUrl(rawItem.coverUrl),
      notes: cleanMultiline(rawItem.notes, 2000) || undefined,
      sourceUrl: safeSourceUrl,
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

export interface ImportMatchCandidate {
  item: CollectionItem;
  score: number;
  tier: 'exact' | 'probable';
  reasons: string[];
}

export interface ImportMatchEvaluation {
  confidence: 'exact' | 'ambiguous' | 'none';
  bestMatch: CollectionItem | null;
  candidates: ImportMatchCandidate[];
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'vol', 'volume', 'edition',
]);

function normalizeCoreTitle(raw?: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\([^)]*(?:edition|remaster|remastered|blu-ray|4k|uhd|dvd|director's cut|extended|deluxe|collectors?|anniversary|unabridged|hardcover|paperback|ps[1-5]|xbox|switch|pc)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s[-–—:]\s*(?:the\s+)?(?:complete|definitive|ultimate|deluxe|collector'?s?|special|limited|anniversary|remastered|extended|director'?s?\s+cut|game\s+of\s+the\s+year|goty)\b.*$/i, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^(?:the|a|an)\s+/, '')
    .trim();
}

function titleTokens(core: string): string[] {
  return core
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function normalizeCreatorTokens(raw?: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function creatorsOverlap(a?: string, b?: string): boolean {
  const ta = normalizeCreatorTokens(a);
  const tb = normalizeCreatorTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;
  const setB = new Set(tb);
  return ta.some((t) => setB.has(t));
}

function normalizeFormatToken(raw?: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function formatsClearlyConflict(existingFormat?: string, incomingFormat?: string): boolean {
  const a = normalizeFormatToken(existingFormat);
  const b = normalizeFormatToken(incomingFormat);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return false;
  const buckets = [
    ['hardcover', 'hardback', 'hb'],
    ['paperback', 'trade paperback', 'tpb', 'softcover', 'mass market'],
    ['audiobook', 'audio cd', 'audible'],
    ['ebook', 'kindle', 'digital'],
    ['4k', 'uhd', 'ultra hd'],
    ['blu ray', 'bluray', 'bd'],
    ['dvd'],
    ['vhs'],
    ['vinyl', 'lp', '12', '7 single', '10 vinyl'],
    ['cd', 'compact disc'],
    ['cassette', 'tape'],
  ];
  const bucketOf = (s: string) =>
    buckets.findIndex((keys) => keys.some((k) => s.includes(k)));
  const ba = bucketOf(a);
  const bb = bucketOf(b);
  return ba !== -1 && bb !== -1 && ba !== bb;
}

function extractCanonicalProviderKey(rawUrl?: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return '';
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.replace(/\/+$/, '');

  if (host === 'themoviedb.org' || host === 'tmdb.org') {
    const m = path.match(/^\/(movie|tv)\/(\d+)/i);
    if (m) return `tmdb:${m[1].toLowerCase()}:${m[2]}`;
  }
  if (host === 'imdb.com' || host === 'm.imdb.com') {
    const m = path.match(/\/title\/(tt\d+)/i);
    if (m) return `imdb:${m[1].toLowerCase()}`;
  }
  if (host.startsWith('amazon.') || host === 'smile.amazon.com') {
    const m = path.match(/\/(?:dp|gp\/product|product)\/([A-Z0-9]{10})/i);
    if (m) return `amazon:${m[1].toUpperCase()}`;
  }
  if (host === 'discogs.com') {
    const m = path.match(/\/(release|master)\/(\d+)/i);
    if (m) return `discogs:${m[1].toLowerCase()}:${m[2]}`;
  }
  if (host === 'books.google.com' || host === 'play.google.com') {
    const id = u.searchParams.get('id');
    if (id) return `googlebooks:${id.toLowerCase()}`;
  }
  if (host === 'comicvine.gamespot.com') {
    const m = path.match(/\b((?:4000|4050)-\d+)\b/);
    if (m) return `comicvine:${m[1]}`;
  }
  if (host === 'openlibrary.org') {
    const m = path.match(/\/(?:books|works)\/(OL\d+[MW])/i);
    if (m) return `openlibrary:${m[1].toUpperCase()}`;
    const isbn = path.match(/\/isbn\/([0-9Xx\-]+)/i);
    if (isbn) {
      const k = normalizeBarcodeKey(isbn[1]);
      if (k) return `openlibrary-isbn:${k}`;
    }
  }
  if (host === 'igdb.com') {
    const m = path.match(/^\/games\/([a-z0-9-]+)/i);
    if (m) return `igdb:${m[1].toLowerCase()}`;
  }
  if (host === 'covrprice.com') {
    const m = path.match(/^\/issue\/([a-z0-9-]+)/i);
    if (m) return `covrprice:${m[1].toLowerCase()}`;
  }
  return `url:${host}${path.toLowerCase()}`;
}

interface ParsedComicIssue {
  raw: string;
  base: string;
  variant: string;
  isAnnual: boolean;
}

function parseComicIssueToken(raw?: string): ParsedComicIssue {
  const original = String(raw || '').trim();
  if (!original) return { raw: '', base: '', variant: '', isAnnual: false };

  let s = original
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const isAnnual = /\bannual\b/i.test(s);
  if (isAnnual) {
    s = s.replace(/\bannual\s*(?:#\s*)?/i, '').trim();
  }

  let variant = '';
  const parenVar = s.match(/\(([^)]+)\)/);
  if (parenVar) {
    const inside = parenVar[1].toLowerCase().trim();
    const coverLetter = inside.match(/^(?:cover|cov|var(?:iant)?)\s*([a-z0-9]{1,3})$/i);
    if (coverLetter) {
      variant = coverLetter[1].toLowerCase();
    } else if (/newsstand|direct|foil|virgin|facsimile|incentive|ratio|sketch|incent/.test(inside)) {
      variant = inside.replace(/[^a-z0-9]+/g, '');
    }
    s = s.replace(/\([^)]*\)/g, '').trim();
  }

  // Strip trailing " - Story Title" / subtitle
  s = s.replace(/\s+[-–—:]\s+.+$/, '').trim();

  // Match formats like "001A", "1-A", "1.1", "-1", "1/2", "300 Newsstand"
  const m = s.match(/^(-?\d+(?:[./]\d+)?)\s*[-–]?\s*([A-Za-z][A-Za-z0-9]*)?$/);
  if (m) {
    let base = m[1];
    if (/^-?\d+$/.test(base)) {
      base = base.replace(/^(-?)0+(?=\d)/, '$1');
    }
    const suffix = (m[2] || '').toLowerCase();
    if (suffix && !variant) variant = suffix;
    return { raw: original, base, variant, isAnnual };
  }

  // Trailing word after number like "300 Newsstand"
  const m2 = s.match(/^(-?\d+(?:[./]\d+)?)\s+(.+)$/);
  if (m2) {
    let base = m2[1];
    if (/^-?\d+$/.test(base)) {
      base = base.replace(/^(-?)0+(?=\d)/, '$1');
    }
    if (!variant) {
      variant = m2[2].toLowerCase().replace(/[^a-z0-9]+/g, '');
    }
    return { raw: original, base, variant, isAnnual };
  }

  const fallback = s.toLowerCase().replace(/[^a-z0-9./-]+/g, '');
  return { raw: original, base: fallback, variant, isAnnual };
}

function normIssueToken(raw?: string): string {
  const parsed = parseComicIssueToken(raw);
  return `${parsed.isAnnual ? 'annual:' : ''}${parsed.base}${parsed.variant ? `:${parsed.variant}` : ''}`;
}

function extractComicSeriesInfo(raw?: string): { token: string; volume: string; startYear: number } {
  let s = String(raw || '').trim();
  let volume = '';
  let startYear = 0;

  const volMatch = s.match(/\b(?:vol\.?|volume)\s*(\d+)\b/i);
  if (volMatch) {
    volume = volMatch[1];
    s = s.replace(/[,\s]*\(?\b(?:vol\.?|volume)\s*\d+\b\)?/gi, ' ');
  }

  const yearMatch = s.match(/\(((?:19|20)\d{2})(?:\s*[-–]\s*(?:(?:19|20)\d{2}|present)?)?\)/i);
  if (yearMatch) {
    startYear = parseInt(yearMatch[1], 10) || 0;
    s = s.replace(yearMatch[0], ' ');
  }

  const token = s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^(?:the|a|an)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { token, volume, startYear };
}

function normalizeComicPublisherKey(raw?: string): string {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!s) return '';
  if (s.includes('marvel')) return 'marvel';
  if (s === 'dc' || s.startsWith('dc comics') || s.includes('detective comics')) return 'dc';
  if (s.startsWith('image')) return 'image';
  if (s.startsWith('dark horse')) return 'darkhorse';
  if (s.startsWith('idw')) return 'idw';
  if (s.startsWith('boom')) return 'boom';
  if (s.startsWith('dynamite')) return 'dynamite';
  if (s.startsWith('valiant')) return 'valiant';
  if (s.startsWith('archie')) return 'archie';
  return s;
}

function normalizeSeriesToken(raw?: string): string {
  return extractComicSeriesInfo(raw).token;
}

function extractComicVineIdFromText(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/\b((?:4000|4050)-\d+)\b/);
  return m ? m[1].toLowerCase() : '';
}

function extractCovrPriceSlugFromUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/covrprice\.com\/issue\/([a-z0-9-]+)/i);
  return m ? m[1].toLowerCase() : '';
}

function compareTitleSimilarity(
  incomingCore: string,
  existingCore: string
): { exact: boolean; score: number; reason?: string } {
  if (!incomingCore || !existingCore) return { exact: false, score: 0 };
  if (incomingCore === existingCore) {
    return { exact: true, score: 1, reason: 'Same title' };
  }
  const ta = titleTokens(incomingCore);
  const tb = titleTokens(existingCore);
  if (ta.length === 0 || tb.length === 0) return { exact: false, score: 0 };
  const setA = new Set(ta);
  const setB = new Set(tb);
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared += 1;
  }
  if (shared === 0) return { exact: false, score: 0 };

  const union = new Set([...ta, ...tb]).size;
  const jaccard = shared / union;
  const shorterLen = Math.min(setA.size, setB.size);
  const containment = shared / shorterLen;

  if (jaccard >= 0.72 && shared >= 2) {
    return { exact: false, score: jaccard, reason: 'Very similar title' };
  }
  if (
    containment === 1 &&
    shorterLen >= 2 &&
    Math.min(incomingCore.length, existingCore.length) >= 8
  ) {
    return { exact: false, score: 0.78, reason: 'Similar title' };
  }
  if (
    incomingCore.length >= 10 &&
    existingCore.length >= 10 &&
    (incomingCore.includes(existingCore) || existingCore.includes(incomingCore))
  ) {
    return { exact: false, score: 0.72, reason: 'Similar title' };
  }
  return { exact: false, score: 0 };
}

/**
 * Evaluates all items in the user's vault against an incoming Auto-Importer item.
 * - Returns `confidence: 'exact'` ONLY when there is a single unambiguous strong match
 *   with no conflicting edition/year signals.
 * - Returns `confidence: 'ambiguous'` whenever there are multiple matches or probable
 *   (title/year/platform/format/barcode) matches so the UI can ask the user instead of
 *   guessing or duplicating.
 */
export function evaluateImportMatches(
  existingItems: CollectionItem[],
  incoming: ImportedUniversalItem
): ImportMatchEvaluation {
  const incomingUrlKey = extractCanonicalProviderKey(incoming.sourceUrl);
  const incomingNormUrl = (incoming.sourceUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  const incomingExtId = (incoming.externalId || '').trim().toLowerCase();
  const incomingExtSrc = (incoming.externalIdSource || PROVIDER_LABELS[incoming.provider] || '').trim().toLowerCase();
  const incomingBarcode = normalizeBarcodeKey(incoming.barcode);
  const incomingAsin = (incoming.asin || '').trim().toUpperCase();
  const incomingCoreTitle = normalizeCoreTitle(incoming.title);
  const incomingYear = incoming.releaseYear ? Number(incoming.releaseYear) : 0;
  const incomingPlatform =
    incoming.collectionType === 'games' && incoming.platform
      ? matchGamePlatform(incoming.platform) || incoming.platform.trim()
      : '';
  const incomingComicSeriesInfo =
    incoming.collectionType === 'comics'
      ? extractComicSeriesInfo(
          incoming.series ||
            incoming.title.replace(/\s*#[A-Za-z0-9./()-]+.*$/, '')
        )
      : { token: '', volume: '', startYear: 0 };
  const incomingComicSeries = incomingComicSeriesInfo.token;
  const incomingComicVolume = String(incoming.volume || incomingComicSeriesInfo.volume || '').replace(/\D+/g, '');
  const incomingComicIssueParsed =
    incoming.collectionType === 'comics'
      ? parseComicIssueToken(
          incoming.issueNumber ||
            (incoming.title.match(/\s+#\s*([A-Za-z0-9./()-]+(?:\s*\([^)]+\))?)/)?.[1] || '')
        )
      : { raw: '', base: '', variant: '', isAnnual: false };
  const incomingComicIssue = normIssueToken(incomingComicIssueParsed.raw);
  const incomingPublisherKey =
    incoming.collectionType === 'comics' ? normalizeComicPublisherKey(incoming.publisher) : '';
  const incomingCvId =
    incoming.provider === 'comicvine'
      ? extractComicVineIdFromText(incoming.externalId) || extractComicVineIdFromText(incoming.sourceUrl)
      : '';
  const incomingCpSlug =
    incoming.provider === 'covrprice'
      ? (incomingExtId || extractCovrPriceSlugFromUrl(incoming.sourceUrl))
      : '';

  const candidates: ImportMatchCandidate[] = [];

  for (const item of existingItems) {
    const cf = item.customFields || {};
    const reasons: string[] = [];
    let score = 0;
    let strongMatch = false;
    let hasConflict = false;

    const sameCollection = item.collectionType === incoming.collectionType;
    const existingBarcode = normalizeBarcodeKey(item.barcode);
    const existingYear = item.releaseYear ? Number(item.releaseYear) : 0;
    const existingCoreTitle = normalizeCoreTitle(item.title);
    const existingPlatform =
      item.collectionType === 'games' && typeof cf.platform === 'string' && cf.platform.trim()
        ? matchGamePlatform(cf.platform) || cf.platform.trim()
        : '';

    // 1. Canonical source URL / extracted provider URL ID
    const rawExistingUrl = String(cf.sourceUrl || '').trim();
    const existingUrlKey = extractCanonicalProviderKey(rawExistingUrl);
    const existingNormUrl = rawExistingUrl.toLowerCase().replace(/\/+$/, '');
    if (
      (incomingUrlKey && existingUrlKey && incomingUrlKey === existingUrlKey) ||
      (incomingNormUrl && existingNormUrl && incomingNormUrl === existingNormUrl)
    ) {
      score = Math.max(score, 100);
      strongMatch = true;
      reasons.push('Same source link');
    }

    // 2. Provider External ID / Comic Vine ID / CovrPrice ID (checks dedicated fields, externalId, and sourceUrl)
    const existingCv =
      extractComicVineIdFromText(String(cf.comicVineId || '')) ||
      (String(cf.externalIdSource || '').toLowerCase().includes('comic vine')
        ? extractComicVineIdFromText(String(cf.externalId || ''))
        : '') ||
      extractComicVineIdFromText(rawExistingUrl);
    const existingCp =
      String(cf[COVRPRICE_ID_KEY] || '').trim().toLowerCase() ||
      (String(cf.externalIdSource || '').toLowerCase().includes('covrprice')
        ? String(cf.externalId || '').trim().toLowerCase()
        : '') ||
      extractCovrPriceSlugFromUrl(rawExistingUrl);

    if (incomingCvId && existingCv && existingCv === incomingCvId) {
      score = Math.max(score, 98);
      strongMatch = true;
      reasons.push('Same Comic Vine ID');
    } else if (incomingCpSlug && existingCp && existingCp === incomingCpSlug) {
      score = Math.max(score, 98);
      strongMatch = true;
      reasons.push('Same CovrPrice ID');
    } else if (incomingExtId) {
      const existingExt = String(cf.externalId || '').trim().toLowerCase();
      const existingExtSrc = String(cf.externalIdSource || '').trim().toLowerCase();
      if (
        existingExt &&
        existingExt === incomingExtId &&
        (!existingExtSrc || !incomingExtSrc || existingExtSrc === incomingExtSrc)
      ) {
        score = Math.max(score, 98);
        strongMatch = true;
        reasons.push(`Same ${PROVIDER_LABELS[incoming.provider]} ID`);
      }
    }

    // 3. Amazon ASIN
    const existingAsin = String(cf.asin || '').trim().toUpperCase();
    if (incomingAsin && existingAsin && incomingAsin === existingAsin) {
      score = Math.max(score, 96);
      strongMatch = true;
      reasons.push('Same ASIN');
    }

    // 4. Normalized Barcode (ISBN-10 ≡ ISBN-13, UPC-A ≡ EAN-13)
    if (incomingBarcode && existingBarcode && incomingBarcode === existingBarcode) {
      if (sameCollection) {
        score = Math.max(score, 94);
        strongMatch = true;
        reasons.push('Same ISBN/UPC');
      } else {
        score = Math.max(score, 74);
        reasons.push(`Same ISBN/UPC (in ${item.collectionType})`);
      }
    } else if (
      incomingBarcode &&
      existingBarcode &&
      incomingBarcode !== existingBarcode &&
      sameCollection
    ) {
      // Different edition barcode — never silently overwrite without asking
      hasConflict = true;
    }

    // 5. Comics: structured series + issue + variant + volume + year + publisher match
    if (
      incoming.collectionType === 'comics' &&
      item.collectionType === 'comics' &&
      incomingComicSeries &&
      incomingComicIssueParsed.base
    ) {
      const existingSeriesInfo = extractComicSeriesInfo(extractComicSeries(item));
      const existingSeries = existingSeriesInfo.token;
      const existingVolume = String(cf.volume || existingSeriesInfo.volume || '').replace(/\D+/g, '');
      const existingIssueParsed = parseComicIssueToken(extractComicIssue(item));
      const existingPubKey = normalizeComicPublisherKey(item.publisher);

      if (
        existingSeries &&
        existingIssueParsed.base &&
        existingSeries === incomingComicSeries &&
        existingIssueParsed.base === incomingComicIssueParsed.base &&
        existingIssueParsed.isAnnual === incomingComicIssueParsed.isAnnual
      ) {
        const displayIssue = `${incomingComicIssueParsed.isAnnual ? 'Annual ' : '#'}${incomingComicIssueParsed.base}`;
        const sameYear = incomingYear > 0 && existingYear > 0 && incomingYear === existingYear;
        const offByOneYear = incomingYear > 0 && existingYear > 0 && Math.abs(incomingYear - existingYear) === 1;
        const majorYearDiff = incomingYear > 0 && existingYear > 0 && Math.abs(incomingYear - existingYear) >= 2;
        const volConflicts = Boolean(incomingComicVolume && existingVolume && incomingComicVolume !== existingVolume);
        const pubMatches = Boolean(incomingPublisherKey && existingPubKey && incomingPublisherKey === existingPubKey);
        const pubConflicts = Boolean(incomingPublisherKey && existingPubKey && incomingPublisherKey !== existingPubKey);

        const bothVariants = Boolean(incomingComicIssueParsed.variant && existingIssueParsed.variant);
        const oneVariant = Boolean(incomingComicIssueParsed.variant) !== Boolean(existingIssueParsed.variant);
        const variantDiffers = bothVariants && incomingComicIssueParsed.variant !== existingIssueParsed.variant;

        if (variantDiffers) {
          hasConflict = true;
          score = Math.max(score, 76);
          reasons.push(`Different variant (${existingIssueParsed.variant} vs ${incomingComicIssueParsed.variant})`);
        } else if (oneVariant) {
          hasConflict = true;
          score = Math.max(score, 82);
          reasons.push(`Same series & issue ${displayIssue} (check variant)`);
        } else {
          score = Math.max(score, 90);
          if (!hasConflict && !volConflicts && !offByOneYear && !majorYearDiff && !pubConflicts) {
            strongMatch = true;
          }
          reasons.push(`Same series & issue ${displayIssue}`);
        }

        if (sameYear) {
          score = Math.max(score, variantDiffers ? 78 : oneVariant ? 84 : 93);
          reasons.push('Same year');
        } else if (offByOneYear) {
          hasConflict = true;
          reasons.push(`Year differs slightly (${existingYear} vs ${incomingYear})`);
        } else if (majorYearDiff) {
          hasConflict = true;
          reasons.push(`Year differs (${existingYear} vs ${incomingYear})`);
        }
        if (volConflicts) {
          hasConflict = true;
          reasons.push(`Volume differs (Vol. ${existingVolume} vs Vol. ${incomingComicVolume})`);
        }
        if (pubMatches) {
          score += 2;
          reasons.push('Same publisher');
        } else if (pubConflicts) {
          hasConflict = true;
          reasons.push(`Publisher differs (${item.publisher} vs ${incoming.publisher})`);
        }
        if (hasConflict && !reasons.includes('Different barcode/edition') && incomingBarcode && existingBarcode && incomingBarcode !== existingBarcode) {
          reasons.push('Different barcode/edition');
        }
      }
    }

    // 6. Title similarity & metadata corroboration
    if (sameCollection) {
      const sim = compareTitleSimilarity(incomingCoreTitle, existingCoreTitle);
      const yearMatches = incomingYear > 0 && existingYear > 0 && incomingYear === existingYear;
      const yearConflicts =
        incomingYear > 0 && existingYear > 0 && Math.abs(incomingYear - existingYear) > 0;
      const platformMatches =
        Boolean(incomingPlatform && existingPlatform) &&
        incomingPlatform.toLowerCase() === existingPlatform.toLowerCase();
      const platformConflicts =
        Boolean(incomingPlatform && existingPlatform) &&
        incomingPlatform.toLowerCase() !== existingPlatform.toLowerCase();
      const formatConflicts =
        incoming.collectionType !== 'games' &&
        formatsClearlyConflict(item.format, incoming.format);
      const creatorMatch = creatorsOverlap(item.creator, incoming.creator);

      if (sim.exact) {
        if (incoming.collectionType === 'comics') {
          const existingIssue = normIssueToken(extractComicIssue(item));
          // Avoid false positives between different issues sharing a series title
          if (incomingComicIssue && existingIssue && incomingComicIssue !== existingIssue) {
            // Skip — clearly a different issue
          } else if (!strongMatch && score < 76) {
            score = Math.max(score, 82);
            reasons.push('Same title');
            if (yearMatches) {
              score = Math.max(score, 88);
              strongMatch = !hasConflict;
              reasons.push('Same year');
            } else if (yearConflicts) {
              hasConflict = true;
              reasons.push(`Year differs (${existingYear} vs ${incomingYear})`);
            }
          }
        } else {
          if (!reasons.includes('Same title')) reasons.push('Same title');
          if (yearMatches && !platformConflicts && !formatConflicts && !hasConflict) {
            score = Math.max(score, 88);
            strongMatch = true;
            if (!reasons.includes('Same year')) reasons.push('Same year');
            if (platformMatches) reasons.push(`Same platform (${existingPlatform})`);
          } else {
            score = Math.max(score, yearMatches ? 72 : 66);
            if (yearMatches && !reasons.includes('Same year')) reasons.push('Same year');
            if (yearConflicts) {
              hasConflict = true;
              reasons.push(`Year differs (${existingYear} vs ${incomingYear})`);
            }
            if (platformConflicts) {
              hasConflict = true;
              reasons.push(`Platform differs (${existingPlatform} vs ${incomingPlatform})`);
            }
            if (formatConflicts) {
              hasConflict = true;
              reasons.push(`Format differs (${item.format} vs ${incoming.format})`);
            }
            if (creatorMatch) {
              score = Math.max(score, 76);
              reasons.push('Same creator');
            }
          }
        }
      } else if (sim.score >= 0.72) {
        // Don't suggest different comic issue numbers as probable matches
        const existingComicIssue =
          incoming.collectionType === 'comics' ? normIssueToken(extractComicIssue(item)) : '';
        const differentComicIssue =
          incoming.collectionType === 'comics' &&
          incomingComicIssue &&
          existingComicIssue &&
          incomingComicIssue !== existingComicIssue;

        if (!differentComicIssue && score < 70) {
          let probScore = Math.round(50 + sim.score * 16);
          if (yearMatches) {
            probScore += 8;
            reasons.push('Same year');
          }
          if (creatorMatch) {
            probScore += 7;
            reasons.push('Same creator');
          }
          if (platformConflicts) {
            reasons.push(`Platform differs (${existingPlatform} vs ${incomingPlatform})`);
          }
          if (yearConflicts) {
            reasons.push(`Year differs (${existingYear} vs ${incomingYear})`);
          }
          if (sim.reason) reasons.unshift(sim.reason);
          // Only keep fuzzy match if corroborated by year/creator or very high similarity
          if (yearMatches || creatorMatch || sim.score >= 0.78) {
            score = Math.max(score, probScore);
          }
        }
      }

      // If a strong match had conflicting platform/format/year (outside exact URL/provider ID/ASIN/barcode), downgrade to probable
      if (
        strongMatch &&
        score < 94 &&
        (platformConflicts || formatConflicts || yearConflicts || hasConflict)
      ) {
        strongMatch = false;
        if (platformConflicts && !reasons.some((r) => r.includes('Platform differs'))) {
          reasons.push(`Platform differs (${existingPlatform} vs ${incomingPlatform})`);
        }
        if (formatConflicts && !reasons.some((r) => r.includes('Format differs'))) {
          reasons.push(`Format differs (${item.format} vs ${incoming.format})`);
        }
        if (yearConflicts && !reasons.some((r) => r.includes('Year differs'))) {
          reasons.push(`Year differs (${existingYear} vs ${incomingYear})`);
        }
      }
    }

    if (score >= 55 && reasons.length > 0) {
      candidates.push({
        item,
        score,
        tier: strongMatch && !hasConflict ? 'exact' : 'probable',
        reasons: Array.from(new Set(reasons)),
      });
    }
  }

  // Sort by tier (exact first), score desc, owned before wishlist, updatedAt desc
  candidates.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier === 'exact' ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    const ownedA = a.item.status === 'owned' ? 1 : 0;
    const ownedB = b.item.status === 'owned' ? 1 : 0;
    if (ownedB !== ownedA) return ownedB - ownedA;
    return String(b.item.updatedAt || '').localeCompare(String(a.item.updatedAt || ''));
  });

  if (candidates.length === 0) {
    return { confidence: 'none', bestMatch: null, candidates: [] };
  }

  const exactCandidates = candidates.filter((c) => c.tier === 'exact');
  if (exactCandidates.length === 1) {
    return {
      confidence: 'exact',
      bestMatch: exactCandidates[0].item,
      candidates: candidates.slice(0, 6),
    };
  }

  // Multiple exact matches (e.g. two copies of the same ISBN) or probable match(es) -> ask the user!
  return {
    confidence: 'ambiguous',
    bestMatch: null,
    candidates: candidates.slice(0, 6),
  };
}

/**
 * Checks whether an incoming imported item unambiguously matches a single record in the user's vault.
 * Returns null when no match exists OR when the match is ambiguous (call evaluateImportMatches to prompt the user).
 */
export function findMatchingVaultItemForImport(
  existingItems: CollectionItem[],
  incoming: ImportedUniversalItem
): CollectionItem | null {
  const result = evaluateImportMatches(existingItems, incoming);
  return result.confidence === 'exact' ? result.bestMatch : null;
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
  if (incoming.provider === 'covrprice' && incoming.estimatedValue && incoming.estimatedValue > 0) {
    baseCf.covrPriceValue = incoming.estimatedValue;
  }
  if (incoming.externalId) {
    baseCf.externalId = incoming.externalId;
    baseCf.externalIdSource = incoming.externalIdSource || PROVIDER_LABELS[incoming.provider];
    if (
      incoming.provider === 'comicvine' &&
      /^(4000|4050)-\d+$/.test(incoming.externalId)
    ) {
      baseCf.comicVineId = incoming.externalId;
    } else if (incoming.provider === 'covrprice') {
      baseCf[COVRPRICE_ID_KEY] = incoming.externalId.trim().toLowerCase();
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
