import {
  CollectionItem,
  CollectionType,
  FIELD_LIMITS,
  MetadataCandidate,
} from '../types';

export type SyncScope = 'missing_any' | 'missing_cover' | 'all';
export type SyncMergeMode = 'fill_missing' | 'overwrite';
export type SyncPacing = 'conservative' | 'balanced' | 'fast';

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

export interface SyncLookupResult {
  status: 'ok' | 'rate_limited' | 'error';
  candidates: MetadataCandidate[];
  retryAfterSeconds?: number;
  error?: string;
}

export interface MergeOutcome {
  updatedItem: CollectionItem;
  changedFields: string[];
}

function cleanCoverUrl(raw?: string): string {
  const s = String(raw || '').trim().slice(0, 580);
  if (!s) return '';
  if (s.startsWith('/src/assets/') || s.startsWith('/assets/')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

export function buildSyncQuery(item: CollectionItem): { query: string; barcode: string } {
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
        : (rawTitle.match(/#([A-Za-z0-9\-./()]+)$/)?.[1] || '').trim();

    // Strip ", Vol. 1" noise and variant trailing cover letters (e.g. 684A -> 684) for better hit rates
    const cleanSeries = series.replace(/,\s*Vol\.\s*\d+/i, '').trim();
    const cleanIssue = issueRaw.replace(/^(-?\d+)[A-Za-z]+$/, '$1');
    const query = [cleanSeries, cleanIssue].filter(Boolean).join(' ').slice(0, 120);
    return { query, barcode };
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

  return { query: rawTitle.slice(0, 120), barcode };
}

export function needsMetadataSync(item: CollectionItem, scope: SyncScope): boolean {
  if (scope === 'all') return true;
  if (scope === 'missing_cover') return !item.coverUrl?.trim();
  return (
    !item.coverUrl?.trim() ||
    !item.creator?.trim() ||
    !item.publisher?.trim() ||
    !item.releaseYear ||
    !item.genre?.trim()
  );
}

export function filterSyncCandidates(
  items: CollectionItem[],
  collectionFilter: 'all' | CollectionType,
  scope: SyncScope,
  limitCount: number | null,
  onlyIds?: Set<string> | null
): CollectionItem[] {
  const filtered = items.filter((item) => {
    if (onlyIds && !onlyIds.has(item.id)) return false;
    if (collectionFilter !== 'all' && item.collectionType !== collectionFilter) return false;
    return needsMetadataSync(item, scope);
  });
  return limitCount && limitCount > 0 ? filtered.slice(0, limitCount) : filtered;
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

  if (changed.length > 0) {
    next.metadataSource = (candidate.metadataSource || item.metadataSource || 'Metadata Sync').slice(
      0,
      FIELD_LIMITS.metadataSource
    );
    next.updatedAt = new Date().toISOString();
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

export async function lookupMetadataWithBackoff(
  item: CollectionItem,
  signal?: AbortSignal,
  onWait?: (seconds: number, reason: string) => void
): Promise<SyncLookupResult> {
  const { query, barcode } = buildSyncQuery(item);
  if (!query && !barcode) {
    return { status: 'ok', candidates: [] };
  }

  const params = new URLSearchParams({ type: item.collectionType });
  if (query) params.set('q', query);
  if (barcode) params.set('barcode', barcode);

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) return { status: 'ok', candidates: [] };
    try {
      const res = await fetch(`/api/metadata/lookup?${params.toString()}`, { signal });
      if (res.status === 429) {
        const retryHeader = Number(res.headers.get('Retry-After'));
        const body = await res.json().catch(() => ({}));
        const waitSec =
          Number.isFinite(retryHeader) && retryHeader > 0
            ? Math.min(30, Math.ceil(retryHeader))
            : Number.isFinite(Number(body?.retryAfterSeconds))
              ? Math.min(30, Math.ceil(Number(body.retryAfterSeconds)))
              : Math.min(20, 3 * Math.pow(2, attempt - 1));

        if (attempt < maxAttempts) {
          onWait?.(waitSec, `Rate limit hit — pausing ${waitSec}s before retrying…`);
          await sleepAbortable(waitSec * 1000, signal);
          continue;
        }
        return {
          status: 'rate_limited',
          candidates: [],
          retryAfterSeconds: waitSec,
          error: 'Provider rate limit reached. Try a slower pacing setting or resume shortly.',
        };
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
      return { status: 'ok', candidates };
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
