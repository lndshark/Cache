import {
  CollectionItem,
  CollectionType,
  FIELD_LIMITS,
  MetadataCandidate,
  getSafeExternalSourceHref,
  getSafeTcdbHref,
  matchGamePlatform,
} from '../types';

export type SyncScope = 'missing_any' | 'missing_cover' | 'all';
export type SyncMergeMode = 'fill_missing' | 'overwrite';
export type SyncPacing = 'conservative' | 'balanced' | 'fast';
export type BookCoverSource = 'auto' | 'amazon' | 'googlebooks' | 'openlibrary';

export const BOOK_COVER_SOURCE_LABELS: Record<BookCoverSource, string> = {
  auto: 'All Sources',
  amazon: 'Amazon',
  googlebooks: 'Google Books',
  openlibrary: 'Open Library',
};

export const METADATA_SYNCED_AT_KEY = 'metadataSyncedAt';
export const COMIC_VINE_ID_KEY = 'comicVineId';
export const COVRPRICE_ID_KEY = 'covrPriceId';
export const SOURCE_URL_KEY = 'sourceUrl';

export function getItemSyncedAt(item: CollectionItem): string {
  const raw = item.customFields?.[METADATA_SYNCED_AT_KEY];
  return typeof raw === 'string' ? raw.trim() : '';
}

export function isItemMetadataSynced(item: CollectionItem): boolean {
  return Boolean(getItemSyncedAt(item));
}

/**
 * Parses either a raw Comic Vine identifier (`4000-12345` issue / `4050-6789` volume)
 * or a pasted Comic Vine web URL (e.g. `https://comicvine.gamespot.com/.../4000-12345/`).
 */
export function parseComicVineIdInput(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const direct = s.match(/^(4000|4050)-(\d{1,12})$/);
  if (direct) return `${direct[1]}-${direct[2]}`;
  try {
    const parsed = new URL(s);
    if (/(^|\.)comicvine\.gamespot\.com$/i.test(parsed.hostname)) {
      const urlMatch = parsed.pathname.match(/(?:^|\/)(4000|4050)-(\d{1,12})(?:\/|$)/);
      if (urlMatch) return `${urlMatch[1]}-${urlMatch[2]}`;
    }
  } catch {
    // Allow forgiving inline copy-paste like "comicvine.gamespot.com/.../4000-12345"
    const embedded = s.match(/comicvine\.gamespot\.com\/[^\s]*?(?:^|\/)(4000|4050)-(\d{1,12})(?:\/|$|\?|#)/i);
    if (embedded) return `${embedded[1]}-${embedded[2]}`;
  }
  return '';
}

export function getItemComicVineId(item: CollectionItem): string {
  const raw = item.customFields?.[COMIC_VINE_ID_KEY];
  if (typeof raw !== 'string') return '';
  const match = raw.trim().match(/^(4000|4050)-(\d{1,12})$/);
  return match ? `${match[1]}-${match[2]}` : '';
}

export function getComicVineUrl(comicVineId: string): string | undefined {
  const match = String(comicVineId || '').trim().match(/^(4000|4050)-(\d{1,12})$/);
  return match ? `https://comicvine.gamespot.com/c/${match[1]}-${match[2]}/` : undefined;
}

export function getItemCovrPriceId(item: CollectionItem): string {
  const raw = item.customFields?.[COVRPRICE_ID_KEY];
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,199}$/.test(cleaned) ? cleaned : '';
}

export function getCovrPriceUrl(covrPriceId: string): string | undefined {
  const cleaned = String(covrPriceId || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,199}$/.test(cleaned)
    ? `https://covrprice.com/issue/${encodeURIComponent(cleaned)}/`
    : undefined;
}

/**
 * Parses either a raw CovrPrice issue slug (e.g. `the-amazing-spider-man-300-regular-marvel-1988`)
 * or a pasted CovrPrice issue URL (e.g. `https://covrprice.com/issue/.../`).
 */
export function parseCovrPriceIdInput(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^[a-z0-9][a-z0-9-]{0,199}$/i.test(s)) {
    return s.toLowerCase();
  }
  try {
    const parsed = new URL(s);
    if (/(^|\.)covrprice\.com$/i.test(parsed.hostname)) {
      const m = parsed.pathname.match(/^\/issue\/([a-z0-9][a-z0-9-]{0,199})(?:\/|$)/i);
      if (m) return m[1].toLowerCase();
    }
  } catch {
    // Allow forgiving copy-paste without protocol, e.g. "covrprice.com/issue/some-slug/"
    const embedded = s.match(
      /^(?:www\.)?covrprice\.com\/issue\/([a-z0-9][a-z0-9-]{0,199})(?:\/|$|\?|#)/i
    );
    if (embedded) return embedded[1].toLowerCase();
  }
  return '';
}

export function getItemSourceUrl(item: CollectionItem): string | undefined {
  const raw = item.customFields?.[SOURCE_URL_KEY];
  return typeof raw === 'string' ? getSafeExternalSourceHref(raw) : undefined;
}

function isbn13ToIsbn10Local(raw: string): string {
  const clean = String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(clean)) return clean;
  if (!/^978\d{10}$/.test(clean)) return '';
  const body = clean.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(body[i]) * (10 - i);
  }
  const rem = 11 - (sum % 11);
  const check = rem === 10 ? 'X' : rem === 11 ? '0' : String(rem);
  return body + check;
}

function labelFromSourceHost(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (host.includes('tcdb.com')) return 'TCDB Source';
    if (host.includes('comicvine.gamespot.com')) return 'Comic Vine Source';
    if (host.includes('covrprice.com')) return 'CovrPrice Source';
    if (host.includes('amazon.')) return 'Amazon Source';
    if (host.includes('books.google.')) return 'Google Books Source';
    if (host.includes('openlibrary.org')) return 'Open Library Source';
    if (host.includes('themoviedb.org')) return 'TMDB Source';
    if (host.includes('discogs.com')) return 'Discogs Source';
    if (host.includes('musicbrainz.org')) return 'MusicBrainz Source';
    if (host.includes('igdb.com')) return 'IGDB Source';
    if (host.includes('rawg.io')) return 'RAWG Source';
    if (host.includes('scryfall.com')) return 'Scryfall Source';
    if (host.includes('ygoprodeck.com')) return 'YGOPRODeck Source';
    if (host.includes('tcgplayer.com')) return 'TCGplayer Source';
    if (host.includes('cardmarket.com')) return 'Cardmarket Source';
    if (host.includes('pokemontcg.io')) return 'Pokémon TCG Source';
    if (host.includes('apple.com')) return 'iTunes Source';
    return 'External Source';
  } catch {
    return 'External Source';
  }
}

export interface ResolvedSourceLink {
  href: string;
  label: string;
}

/**
 * Resolves the best verified external source page link for an item's detail header,
 * covering TCDB cards, explicitly saved `customFields.sourceUrl`, Comic Vine IDs,
 * and canonical ISBN book pages for previously synced items.
 */
export function resolveItemSourceLink(item: CollectionItem): ResolvedSourceLink | null {
  if (item.collectionType === 'cards') {
    const tcdbHref =
      typeof item.customFields?.tcdbUrl === 'string'
        ? getSafeTcdbHref(item.customFields.tcdbUrl)
        : undefined;
    if (tcdbHref) return { href: tcdbHref, label: 'TCDB Source' };
  }

  const savedSourceHref = getItemSourceUrl(item);
  if (savedSourceHref) {
    const hostLabel = labelFromSourceHost(savedSourceHref);
    if (hostLabel !== 'External Source') {
      return { href: savedSourceHref, label: hostLabel };
    }
    const metaLabel = (item.metadataSource || '').trim();
    const isGeneric =
      !metaLabel ||
      /^(manual|manual entry|metadata sync|ai photo match|checklist)$/i.test(metaLabel);
    const label = isGeneric
      ? hostLabel
      : /source$/i.test(metaLabel)
        ? metaLabel
        : `${metaLabel} Source`;
    return { href: savedSourceHref, label };
  }

  const comicVineId = getItemComicVineId(item);
  if (comicVineId) {
    const cvUrl = getComicVineUrl(comicVineId);
    if (cvUrl) return { href: cvUrl, label: 'Comic Vine Source' };
  }

  if (item.collectionType === 'books' && item.barcode) {
    const cleanIsbn = item.barcode.replace(/[^0-9Xx]/g, '').toUpperCase();
    const isValidIsbn = /^\d{9}[\dX]$/.test(cleanIsbn) || /^97[89]\d{10}$/.test(cleanIsbn);
    if (isValidIsbn) {
      const src = (item.metadataSource || '').toLowerCase();
      if (src.includes('amazon')) {
        const isbn10 = isbn13ToIsbn10Local(cleanIsbn);
        if (isbn10) {
          return {
            href: `https://www.amazon.com/dp/${encodeURIComponent(isbn10)}`,
            label: 'Amazon Source',
          };
        }
      }
      if (src.includes('open library')) {
        return {
          href: `https://openlibrary.org/isbn/${encodeURIComponent(cleanIsbn)}`,
          label: 'Open Library Source',
        };
      }
      if (src.includes('google')) {
        return {
          href: `https://books.google.com/books?vid=ISBN${encodeURIComponent(cleanIsbn)}`,
          label: 'Google Books Source',
        };
      }
    }
  }

  return null;
}

export function stampItemSynced(
  item: CollectionItem,
  candidate?: MetadataCandidate | null
): CollectionItem {
  const nowIso = new Date().toISOString();
  const nextFields: Record<string, string | number | boolean> = {
    ...(item.customFields || {}),
  };
  if (METADATA_SYNCED_AT_KEY in nextFields || Object.keys(nextFields).length < FIELD_LIMITS.customFieldsMax) {
    nextFields[METADATA_SYNCED_AT_KEY] = nowIso;
  }
  const extId =
    candidate?.externalIdSource === 'Comic Vine' &&
    typeof candidate?.externalId === 'string' &&
    /^(4000|4050)-(\d{1,12})$/.test(candidate.externalId.trim())
      ? candidate.externalId.trim()
      : '';
  if (extId && (COMIC_VINE_ID_KEY in nextFields || Object.keys(nextFields).length < FIELD_LIMITS.customFieldsMax)) {
    nextFields[COMIC_VINE_ID_KEY] = extId;
  }
  const safeSourceUrl = getSafeExternalSourceHref(candidate?.sourceUrl);
  if (
    safeSourceUrl &&
    (SOURCE_URL_KEY in nextFields || Object.keys(nextFields).length < FIELD_LIMITS.customFieldsMax)
  ) {
    nextFields[SOURCE_URL_KEY] = safeSourceUrl;
  }
  return {
    ...item,
    customFields: nextFields,
    updatedAt: nowIso,
  };
}

export function clearItemSyncFlag(item: CollectionItem): CollectionItem {
  const nextFields: Record<string, string | number | boolean> = {
    ...(item.customFields || {}),
  };
  delete nextFields[METADATA_SYNCED_AT_KEY];
  return {
    ...item,
    customFields: nextFields,
    updatedAt: new Date().toISOString(),
  };
}

export const SYNC_PACING_MS: Record<SyncPacing, number> = {
  conservative: 1500,
  balanced: 1000,
  fast: 500,
};

export const SYNC_PACING_LABELS: Record<SyncPacing, string> = {
  conservative: 'Conservative (1.5s / item)',
  balanced: 'Balanced (1.0s / item)',
  fast: 'Fast (0.5s / item)',
};

export interface ResourceQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  resetInSeconds: number;
}

export interface ComicVineQuotaSnapshot {
  configured?: boolean;
  resources: Record<'volumes' | 'issues' | 'volume' | 'issue' | 'search', ResourceQuotaStatus>;
  cooldownSeconds: number;
  cooldownUntilMs?: number | null;
  cache: {
    volumeSearches: number;
    volumeIssues: number;
    directEntities: number;
    cacheHits: number;
    apiCalls: number;
  };
}

export interface SyncLookupResult {
  status: 'ok' | 'rate_limited' | 'error';
  candidates: MetadataCandidate[];
  retryAfterSeconds?: number;
  provider?: string;
  comicVineQuota?: ComicVineQuotaSnapshot;
  error?: string;
}

export function formatWaitDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const remSec = s % 60;
  if (mins < 60) {
    return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
}

export interface MergeOutcome {
  updatedItem: CollectionItem;
  changedFields: string[];
}

const LOCAL_UPLOAD_COVER_RE = /^\/api\/uploads\/cover_[a-f0-9]{24,64}\.(?:jpg|jpeg|png|webp|gif)$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function cleanCoverUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/src/assets/') || s.startsWith('/assets/')) return s;
  if (LOCAL_UPLOAD_COVER_RE.test(s)) return s;
  if (s.startsWith('data:image/')) {
    return s.length <= 3_000_000 && SAFE_DATA_IMAGE_RE.test(s) ? s : '';
  }
  const capped = s.slice(0, 580);
  try {
    const u = new URL(capped);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

export interface SyncQuerySpec {
  query: string;
  barcode: string;
  series?: string;
  issue?: string;
  year?: number;
  publisher?: string;
  platform?: string;
  comicVineId?: string;
}

function normalizeComicText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bvol(?:ume)?\.?\s*\d+\b/g, ' ')
    .replace(/\(\s*(?:18|19|20)\d{2}\s*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeIssueNum(raw: string | number | undefined | null): string {
  if (raw === undefined || raw === null) return '';
  let s = String(raw).trim().toLowerCase().replace(/^#/, '').trim();
  if (/^\d+$/.test(s)) return String(parseInt(s, 10));
  const m = s.match(/^0*(\d+)([a-z]+)$/);
  if (m) return `${parseInt(m[1], 10)}${m[2]}`;
  return s;
}

function baseIssueNum(raw: string | number | undefined | null): string {
  const norm = normalizeIssueNum(raw);
  const m = norm.match(/^(-?\d+)[a-z]+$/);
  return m ? m[1] : norm;
}

export function buildSyncQuery(item: CollectionItem): SyncQuerySpec {
  const barcode = (item.barcode || '').trim();
  const rawTitle = (item.title || '').trim();
  const creator = (item.creator || '').trim();

  if (item.collectionType === 'comics') {
    const cf = item.customFields || {};
    const series =
      typeof cf.series === 'string' && cf.series.trim()
        ? cf.series.trim()
        : rawTitle.replace(/\s+#.*$/, '').trim();
    const issueRaw =
      cf.issue !== undefined && cf.issue !== null && String(cf.issue).trim() !== ''
        ? String(cf.issue).trim()
        : (rawTitle.match(/#([A-Za-z0-9\-./()½]+)$/)?.[1] || '').trim();

    // Strip ", Vol. 1" noise and variant trailing cover letters (e.g. 684A -> 684) for better hit rates
    const cleanSeries = series
      .replace(/,\s*vol(?:ume)?\.?\s*\d+/i, '')
      .replace(/\(\s*(?:18|19|20)\d{2}\s*\)/g, '')
      .trim();
    const cleanIssue = baseIssueNum(issueRaw);
    const query = [cleanSeries, cleanIssue].filter(Boolean).join(' ').slice(0, 120);
    const comicVineId = getItemComicVineId(item);
    return {
      query,
      barcode,
      series: cleanSeries || undefined,
      issue: issueRaw || undefined,
      year: item.releaseYear && item.releaseYear >= 1900 ? item.releaseYear : undefined,
      publisher: item.publisher?.trim() || undefined,
      comicVineId: comicVineId || undefined,
    };
  }

  if (item.collectionType === 'books') {
    // Prefer exact ISBN barcode lookup when available
    if (barcode && /^[0-9Xx\-]{10,17}$/.test(barcode)) {
      return { query: '', barcode };
    }
    const query = [rawTitle, creator].filter(Boolean).join(' ').slice(0, 120);
    return { query, barcode };
  }

  if (item.collectionType === 'music') {
    if (barcode && /^[0-9\-]{8,16}$/.test(barcode)) {
      return { query: '', barcode };
    }
    const query = [creator, rawTitle].filter(Boolean).join(' ').slice(0, 120);
    return { query, barcode };
  }

  if (item.collectionType === 'movies') {
    const query = [rawTitle, item.releaseYear || ''].filter(Boolean).join(' ').slice(0, 120);
    return { query, barcode };
  }

  if (item.collectionType === 'games') {
    const rawPlatform = item.customFields?.platform;
    const platform = typeof rawPlatform === 'string' && rawPlatform.trim() ? rawPlatform.trim() : undefined;
    return { query: rawTitle.slice(0, 120), barcode, platform };
  }

  return { query: rawTitle.slice(0, 120), barcode };
}

export function canQueryForSync(item: CollectionItem): boolean {
  const { query, barcode, comicVineId } = buildSyncQuery(item);
  return Boolean(query || barcode || comicVineId);
}

export function needsMetadataSync(
  item: CollectionItem,
  scope: SyncScope,
  mergeMode: SyncMergeMode = 'fill_missing',
  excludeSynced = true
): boolean {
  if (excludeSynced && isItemMetadataSynced(item)) {
    return false;
  }
  if (scope === 'all') {
    if (mergeMode === 'overwrite') return true;
    // In fill_missing mode, skip items that already have cover and core metadata
    return (
      !item.coverUrl?.trim() ||
      !item.creator?.trim() ||
      !item.publisher?.trim() ||
      !item.releaseYear ||
      !item.genre?.trim()
    );
  }
  if (scope === 'missing_cover') return !item.coverUrl?.trim();
  return (
    !item.coverUrl?.trim() ||
    !item.creator?.trim() ||
    !item.publisher?.trim() ||
    !item.releaseYear ||
    !item.genre?.trim()
  );
}

export interface SyncCandidatePartition {
  eligible: CollectionItem[];
  skipped: CollectionItem[];
  queued: CollectionItem[];
}

/**
 * Groups comic items by normalized series name so all issues of the same series
 * execute consecutively and maximize server-side volume/issue-page cache hits.
 * Non-comic items retain their original order.
 */
export function sortSyncQueueForApiEfficiency(items: CollectionItem[]): CollectionItem[] {
  const nonComics: CollectionItem[] = [];
  const comics: Array<{ item: CollectionItem; seriesKey: string; issueKey: string; index: number }> = [];

  items.forEach((item, index) => {
    if (item.collectionType === 'comics') {
      const spec = buildSyncQuery(item);
      const seriesKey = normalizeComicText(spec.series || item.title);
      const issueKey = normalizeIssueNum(spec.issue);
      comics.push({ item, seriesKey, issueKey, index });
    } else {
      nonComics.push(item);
    }
  });

  if (comics.length <= 1) return items;

  comics.sort((a, b) => {
    if (a.seriesKey !== b.seriesKey) return a.seriesKey.localeCompare(b.seriesKey);
    const aNum = /^\d+$/.test(a.issueKey) ? Number(a.issueKey) : Number.NaN;
    const bNum = /^\d+$/.test(b.issueKey) ? Number(b.issueKey) : Number.NaN;
    if (!Number.isNaN(aNum) && !Number.isNaN(bNum) && aNum !== bNum) return aNum - bNum;
    return a.index - b.index;
  });

  return [...nonComics, ...comics.map((c) => c.item)];
}

export function partitionSyncCandidates(
  items: CollectionItem[],
  collectionFilter: 'all' | CollectionType,
  scope: SyncScope,
  mergeMode: SyncMergeMode = 'fill_missing',
  limitCount: number | null = null,
  onlyIds?: Set<string> | null,
  excludeSynced = true
): SyncCandidatePartition {
  const rawEligible: CollectionItem[] = [];
  const skipped: CollectionItem[] = [];

  for (const item of items) {
    if (onlyIds && !onlyIds.has(item.id)) continue;
    if (collectionFilter !== 'all' && item.collectionType !== collectionFilter) continue;

    if (!needsMetadataSync(item, scope, mergeMode, excludeSynced) || !canQueryForSync(item)) {
      skipped.push(item);
    } else {
      rawEligible.push(item);
    }
  }

  const eligible = sortSyncQueueForApiEfficiency(rawEligible);
  const queued = limitCount && limitCount > 0 ? eligible.slice(0, limitCount) : eligible;
  return { eligible, skipped, queued };
}

export function filterSyncCandidates(
  items: CollectionItem[],
  collectionFilter: 'all' | CollectionType,
  scope: SyncScope,
  limitCount: number | null,
  onlyIds?: Set<string> | null,
  mergeMode: SyncMergeMode = 'fill_missing',
  excludeSynced = true
): CollectionItem[] {
  return partitionSyncCandidates(
    items,
    collectionFilter,
    scope,
    mergeMode,
    limitCount,
    onlyIds,
    excludeSynced
  ).queued;
}

export function mergeCandidateIntoItem(
  item: CollectionItem,
  candidate: MetadataCandidate,
  mode: SyncMergeMode
): MergeOutcome {
  const changed: string[] = [];
  const next: CollectionItem = { ...item };

  const applyStr = (
    key: 'subtitle' | 'creator' | 'publisher' | 'barcode' | 'format' | 'genre',
    incoming: string | undefined,
    maxLen: number,
    label: string
  ) => {
    const clean = String(incoming || '').trim().slice(0, maxLen);
    if (!clean) return;
    const current = String(item[key] || '').trim();
    if (mode === 'overwrite' ? clean !== current : !current) {
      next[key] = clean;
      changed.push(label);
    }
  };

  const incomingCover = cleanCoverUrl(candidate.coverUrl);
  if (incomingCover && (mode === 'overwrite' ? incomingCover !== item.coverUrl : !item.coverUrl?.trim())) {
    next.coverUrl = incomingCover;
    changed.push('cover');
  }

  applyStr('creator', candidate.creator, FIELD_LIMITS.creator, 'creator');
  applyStr('publisher', candidate.publisher, FIELD_LIMITS.publisher, 'publisher');
  applyStr('barcode', candidate.barcode, FIELD_LIMITS.barcode, 'barcode');
  applyStr('format', candidate.format, FIELD_LIMITS.format, 'format');
  applyStr('genre', candidate.genre, FIELD_LIMITS.genre, 'genre');
  applyStr('subtitle', candidate.subtitle, FIELD_LIMITS.subtitle, 'subtitle');

  if (
    typeof candidate.releaseYear === 'number' &&
    candidate.releaseYear >= 1800 &&
    candidate.releaseYear <= 2100
  ) {
    const yr = Math.round(candidate.releaseYear);
    if (mode === 'overwrite' ? yr !== item.releaseYear : !item.releaseYear) {
      next.releaseYear = yr;
      changed.push('year');
    }
  }

  if (
    typeof candidate.estimatedValue === 'number' &&
    Number.isFinite(candidate.estimatedValue) &&
    candidate.estimatedValue > 0
  ) {
    const val = Math.min(10000000, Math.round(candidate.estimatedValue * 100) / 100);
    if (mode === 'overwrite' ? val !== item.currentValue : !item.currentValue) {
      next.currentValue = val;
      changed.push('value');
    }
  }

  if (candidate.notes?.trim() && !item.notes?.trim()) {
    next.notes = candidate.notes.trim().slice(0, FIELD_LIMITS.notes);
    changed.push('notes');
  }

  const incomingComicVineId =
    candidate.externalIdSource === 'Comic Vine' &&
    typeof candidate.externalId === 'string' &&
    /^(4000|4050)-(\d{1,12})$/.test(candidate.externalId.trim())
      ? candidate.externalId.trim()
      : '';

  const currentComicVineId = getItemComicVineId(item);
  if (incomingComicVineId && incomingComicVineId !== currentComicVineId) {
    const cf: Record<string, string | number | boolean> = { ...(next.customFields || {}) };
    if (COMIC_VINE_ID_KEY in cf || Object.keys(cf).length < FIELD_LIMITS.customFieldsMax) {
      cf[COMIC_VINE_ID_KEY] = incomingComicVineId;
      next.customFields = cf;
      changed.push('Comic Vine ID');
    }
  }

  const incomingSourceUrl = getSafeExternalSourceHref(candidate.sourceUrl);
  const currentSourceUrl = getItemSourceUrl(item) || '';
  if (
    incomingSourceUrl &&
    (mode === 'overwrite' ? incomingSourceUrl !== currentSourceUrl : !currentSourceUrl)
  ) {
    const cf: Record<string, string | number | boolean> = { ...(next.customFields || {}) };
    if (SOURCE_URL_KEY in cf || Object.keys(cf).length < FIELD_LIMITS.customFieldsMax) {
      cf[SOURCE_URL_KEY] = incomingSourceUrl;
      next.customFields = cf;
      changed.push('source link');
    }
  }

  if (item.collectionType === 'games' && (candidate.platform || candidate.platforms?.length)) {
    const incomingPlatform = matchGamePlatform(candidate.platform || candidate.platforms?.[0]).slice(0, 80);
    const currentPlatform =
      typeof item.customFields?.platform === 'string' ? item.customFields.platform.trim() : '';
    if (incomingPlatform && (mode === 'overwrite' ? incomingPlatform !== currentPlatform : !currentPlatform)) {
      const cf: Record<string, string | number | boolean> = { ...(next.customFields || {}) };
      if ('platform' in cf || Object.keys(cf).length < FIELD_LIMITS.customFieldsMax) {
        cf.platform = incomingPlatform;
        next.customFields = cf;
        changed.push('platform');
      }
    }
  }

  if (
    (item.collectionType === 'games' ||
      item.collectionType === 'books' ||
      item.collectionType === 'movies') &&
    candidate.series?.trim()
  ) {
    const incomingSeries = candidate.series.trim().slice(0, 140);
    const currentSeries =
      typeof item.customFields?.series === 'string' ? item.customFields.series.trim() : '';
    if (incomingSeries && (mode === 'overwrite' ? incomingSeries !== currentSeries : !currentSeries)) {
      const cf: Record<string, string | number | boolean> = { ...(next.customFields || {}) };
      if ('series' in cf || Object.keys(cf).length < FIELD_LIMITS.customFieldsMax) {
        cf.series = incomingSeries;
        next.customFields = cf;
        changed.push('series');
      }
    }
  }

  if (item.collectionType === 'music' && candidate.style?.trim()) {
    const incomingStyle = candidate.style.trim().slice(0, 140);
    const currentStyle =
      typeof item.customFields?.style === 'string' ? item.customFields.style.trim() : '';
    if (incomingStyle && (mode === 'overwrite' ? incomingStyle !== currentStyle : !currentStyle)) {
      const cf: Record<string, string | number | boolean> = { ...(next.customFields || {}) };
      if ('style' in cf || Object.keys(cf).length < FIELD_LIMITS.customFieldsMax) {
        cf.style = incomingStyle;
        next.customFields = cf;
        changed.push('style');
      }
    }
  }

  if (changed.length > 0) {
    next.metadataSource = (candidate.metadataSource || item.metadataSource || 'Metadata Sync').slice(
      0,
      FIELD_LIMITS.metadataSource
    );
    const synced = stampItemSynced(next, candidate);
    next.customFields = synced.customFields;
    next.updatedAt = synced.updatedAt;
  }

  return { updatedItem: next, changedFields: changed };
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted || ms <= 0) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Pick the highest-confidence metadata candidate for automatic sync.
 * For comics, strictly requires a matching series name AND exact issue number (when present)
 * so mismatched covers from search fallbacks are never applied automatically.
 */
export function pickBestSyncCandidate(
  item: CollectionItem,
  candidates: MetadataCandidate[]
): MetadataCandidate | null {
  if (candidates.length === 0) return null;

  if (item.collectionType !== 'comics') {
    return (
      (!item.coverUrl?.trim() && candidates.find((c) => Boolean(c.coverUrl?.trim()))) ||
      candidates[0]
    );
  }

  const spec = buildSyncQuery(item);
  const expectedSeries = normalizeComicText(spec.series || item.title);
  const expectedIssueBase = baseIssueNum(spec.issue);
  const expectedYear = spec.year;

  let best: MetadataCandidate | null = null;
  let bestScore = -1;

  for (const cand of candidates) {
    const candTitle = String(cand.title || '').trim();
    const hashMatch = candTitle.match(/^(.+?)\s+#([A-Za-z0-9\-./½]+)$/);
    const candSeriesRaw = hashMatch ? hashMatch[1] : candTitle;
    const candIssueRaw = hashMatch
      ? hashMatch[2]
      : (cand.subtitle?.match(/#\s*([A-Za-z0-9\-./½]+)/)?.[1] || '');

    const candSeries = normalizeComicText(candSeriesRaw);
    const candIssueBase = baseIssueNum(candIssueRaw);

    if (!expectedSeries || !candSeries) continue;
    const seriesMatches =
      candSeries === expectedSeries ||
      (expectedSeries.split(' ').length >= 2 &&
        expectedSeries.split(' ').every((t) => candSeries.split(' ').includes(t)));
    if (!seriesMatches) continue;

    if (expectedIssueBase && candIssueBase !== expectedIssueBase) {
      continue;
    }

    let score = candSeries === expectedSeries ? 100 : 60;
    if (cand.metadataSource === 'Comic Vine') score += 30;
    if (cand.coverUrl?.trim()) score += 15;
    if (expectedYear && cand.releaseYear) {
      const diff = Math.abs(cand.releaseYear - expectedYear);
      if (diff === 0) score += 50;
      else if (diff === 1) score += 25;
      else if (diff > 3) score -= 40;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

export async function lookupMetadataWithBackoff(
  item: CollectionItem,
  signal?: AbortSignal,
  onWait?: (seconds: number, reason: string) => void,
  options?: { source?: BookCoverSource }
): Promise<SyncLookupResult> {
  const { query, barcode, series, issue, year, publisher, platform, comicVineId } = buildSyncQuery(item);
  if (!query && !barcode && !series && !comicVineId) {
    return { status: 'ok', candidates: [] };
  }

  const params = new URLSearchParams({ type: item.collectionType });
  if (query) params.set('q', query);
  if (barcode) params.set('barcode', barcode);
  if (series) params.set('series', series);
  if (issue) params.set('issue', issue);
  if (year) params.set('year', String(year));
  if (publisher) params.set('publisher', publisher);
  if (platform) params.set('platform', platform);
  if (comicVineId) params.set('comicVineId', comicVineId);
  if (item.collectionType === 'books' && options?.source && options.source !== 'auto') {
    params.set('source', options.source);
  }

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) return { status: 'ok', candidates: [] };
    try {
      const res = await fetch(`/api/metadata/lookup?${params.toString()}`, { signal });
      if (res.status === 429) {
        const retryHeader = Number(res.headers.get('Retry-After'));
        const body = await res.json().catch(() => ({}));
        const provider = typeof body?.provider === 'string' ? body.provider : undefined;
        const comicVineQuota = body?.comicVineQuota as ComicVineQuotaSnapshot | undefined;
        const maxWait = provider === 'comicvine' ? 3600 : 120;
        const waitSec =
          Number.isFinite(retryHeader) && retryHeader > 0
            ? Math.min(maxWait, Math.ceil(retryHeader))
            : Number.isFinite(Number(body?.retryAfterSeconds))
              ? Math.min(maxWait, Math.ceil(Number(body.retryAfterSeconds)))
              : Math.min(20, 3 * Math.pow(2, attempt - 1));

        // Return immediately on Comic Vine hourly limits or long waits so the background loop
        // runs a pausable, stoppable countdown without wasting extra inner retries.
        if (provider === 'comicvine' || waitSec > 30 || attempt >= maxAttempts) {
          return {
            status: 'rate_limited',
            candidates: [],
            retryAfterSeconds: waitSec,
            provider,
            comicVineQuota,
            error:
              typeof body?.error === 'string' && body.error
                ? body.error
                : 'Provider rate limit reached. Waiting to resume automatically.',
          };
        }

        onWait?.(waitSec, `Rate limit hit — pausing ${formatWaitDuration(waitSec)} before retrying…`);
        await sleepAbortable(waitSec * 1000, signal);
        continue;
      }

      if (res.status >= 500 && attempt < maxAttempts) {
        const waitSec = 2 * attempt;
        onWait?.(waitSec, `Provider busy — retrying in ${waitSec}s…`);
        await sleepAbortable(waitSec * 1000, signal);
        continue;
      }

      if (!res.ok) {
        return { status: 'error', candidates: [], error: `Lookup failed (${res.status})` };
      }

      const data = await res.json();
      const candidates: MetadataCandidate[] = Array.isArray(data?.results) ? data.results : [];
      const comicVineQuota = data?.comicVineQuota as ComicVineQuotaSnapshot | undefined;
      return { status: 'ok', candidates, comicVineQuota };
    } catch {
      if (signal?.aborted) return { status: 'ok', candidates: [] };
      if (attempt < maxAttempts) {
        const waitSec = 2;
        onWait?.(waitSec, `Network hiccup — retrying in ${waitSec}s…`);
        await sleepAbortable(waitSec * 1000, signal);
        continue;
      }
      return { status: 'error', candidates: [], error: 'Unable to reach metadata proxy.' };
    }
  }

  return { status: 'error', candidates: [], error: 'Lookup retries exhausted.' };
}

/**
 * Fetches a specific Comic Vine issue (`4000-...`) or volume (`4050-...`) directly
 * using either a raw ID or a pasted Comic Vine URL.
 */
export async function lookupByComicVineId(
  rawInput: string,
  signal?: AbortSignal
): Promise<SyncLookupResult & { normalizedId?: string }> {
  const normalizedId = parseComicVineIdInput(rawInput);
  if (!normalizedId) {
    return {
      status: 'error',
      candidates: [],
      error: 'Enter a valid Comic Vine ID (e.g. 4000-12345 or 4050-6789) or paste a Comic Vine URL.',
    };
  }
  const params = new URLSearchParams({
    type: 'comics',
    comicVineId: normalizedId,
  });
  try {
    const res = await fetch(`/api/metadata/lookup?${params.toString()}`, { signal });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) {
      const retryHeader = Number(res.headers.get('Retry-After'));
      const retryAfterSeconds =
        Number.isFinite(retryHeader) && retryHeader > 0
          ? Math.ceil(retryHeader)
          : Number.isFinite(Number(body?.retryAfterSeconds))
            ? Math.ceil(Number(body.retryAfterSeconds))
            : undefined;
      return {
        status: 'rate_limited',
        candidates: [],
        normalizedId,
        retryAfterSeconds,
        provider: typeof body?.provider === 'string' ? body.provider : 'comicvine',
        comicVineQuota: body?.comicVineQuota as ComicVineQuotaSnapshot | undefined,
        error:
          typeof body?.error === 'string' && body.error
            ? body.error
            : 'Comic Vine rate limit reached. Please try again shortly.',
      };
    }
    if (!res.ok) {
      return {
        status: 'error',
        candidates: [],
        normalizedId,
        error:
          typeof body?.error === 'string' && body.error
            ? body.error
            : `Lookup failed (${res.status}).`,
      };
    }
    const candidates: MetadataCandidate[] = Array.isArray(body?.results) ? body.results : [];
    const exact = candidates.filter(
      (c) =>
        c.externalIdSource === 'Comic Vine' &&
        typeof c.externalId === 'string' &&
        c.externalId.trim() === normalizedId
    );
    return {
      status: 'ok',
      normalizedId,
      candidates: exact.length > 0 ? exact : candidates,
      comicVineQuota: body?.comicVineQuota as ComicVineQuotaSnapshot | undefined,
    };
  } catch {
    return {
      status: 'error',
      candidates: [],
      normalizedId,
      error: 'Unable to reach metadata proxy.',
    };
  }
}
