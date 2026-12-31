import { CollectionItem, makeSafeId, ValuationHistoryEntry } from '../types';

const STORAGE_KEY = 'cache_valuation_history_v1';
const MAX_POINTS_PER_ITEM = 60;

export type ValuationTrendRange = '6m' | '1y' | 'all';

export interface ValuationTrendPoint {
  id: string;
  recordedAt: string;
  timestamp: number;
  axisLabel: string;
  fullDateLabel: string;
  value: number;
  source: string;
  deltaFromPrev: number | null;
  deltaFromPrevPct: number | null;
  isBaseline: boolean;
}

export interface ValuationTrendSummary {
  points: ValuationTrendPoint[];
  hasRealHistory: boolean;
  isBaselineOnly: boolean;
  spanMonths: number;
  low: number;
  high: number;
  startValue: number;
  endValue: number;
  delta: number;
  deltaPct: number | null;
  recordCount: number;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function safeParseDate(raw?: string): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  const yOnly = s.match(/^(\d{4})$/);
  if (yOnly) return new Date(Date.UTC(Number(yOnly[1]), 0, 1));
  const ym = s.match(/^(\d{4})-(\d{1,2})$/);
  if (ym) return new Date(Date.UTC(Number(ym[1]), Math.max(0, Number(ym[2]) - 1), 1));
  const ymd = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) {
    return new Date(Date.UTC(Number(ymd[1]), Math.max(0, Number(ymd[2]) - 1), Math.max(1, Number(ymd[3]))));
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatAxisDate(d: Date, spanMonths: number): string {
  const m = MONTH_SHORT[d.getUTCMonth()];
  const day = d.getUTCDate();
  const yr = String(d.getUTCFullYear()).slice(-2);
  if (spanMonths < 3) {
    return `${m} ${day}`;
  }
  return `${m} '${yr}`;
}

function formatFullDate(d: Date): string {
  const m = MONTH_SHORT[d.getUTCMonth()];
  const day = d.getUTCDate();
  const yr = d.getUTCFullYear();
  return `${m} ${day}, ${yr}`;
}

function normalizePrice(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

// ---- Browser Offline Vault Storage Helpers ----

type LocalHistoryMap = Record<string, ValuationHistoryEntry[]>;

function readLocalHistoryMap(): LocalHistoryMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as LocalHistoryMap;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function writeLocalHistoryMap(map: LocalHistoryMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function getLocalValuationHistory(itemId: string): ValuationHistoryEntry[] {
  const map = readLocalHistoryMap();
  const list = map[itemId];
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
}

export function getAllLocalValuationHistory(): ValuationHistoryEntry[] {
  const map = readLocalHistoryMap();
  const all: ValuationHistoryEntry[] = [];
  for (const list of Object.values(map)) {
    if (Array.isArray(list)) {
      all.push(...list);
    }
  }
  return all.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
}

export function recordLocalValuationEntry(
  itemId: string,
  prevValue: number | null,
  prevDate: string | undefined,
  prevSource: string | undefined,
  nextValue: number,
  nextSource: string,
  nowIso: string = new Date().toISOString()
): void {
  const safeNext = normalizePrice(nextValue);
  const map = readLocalHistoryMap();
  const list = Array.isArray(map[itemId]) ? [...map[itemId]] : [];

  if (prevValue === null) {
    if (safeNext <= 0) return;
    list.push({
      id: makeSafeId('vh'),
      itemId,
      value: safeNext,
      source: nextSource || 'Initial Entry',
      recordedAt: nowIso,
    });
  } else {
    const safePrev = normalizePrice(prevValue);
    if (Math.abs(safeNext - safePrev) <= 0.001) return;
    if (list.length === 0 && safePrev > 0) {
      const baselineDate =
        prevDate && prevDate < nowIso ? prevDate : new Date(Date.now() - 1000).toISOString();
      list.push({
        id: makeSafeId('vh'),
        itemId,
        value: safePrev,
        source: prevSource || 'Prior Value',
        recordedAt: baselineDate,
      });
    }
    list.push({
      id: makeSafeId('vh'),
      itemId,
      value: safeNext,
      source: nextSource || 'Manual Edit',
      recordedAt: nowIso,
    });
  }

  map[itemId] = list.slice(-MAX_POINTS_PER_ITEM);
  writeLocalHistoryMap(map);
}

export function recordLocalBulkValuationEntries(
  changes: Array<{
    itemId: string;
    prevValue: number | null;
    prevDate?: string;
    prevSource?: string;
    nextValue: number;
    nextSource: string;
  }>
): void {
  if (changes.length === 0) return;
  const nowIso = new Date().toISOString();
  const map = readLocalHistoryMap();
  let mutated = false;

  for (const ch of changes) {
    const safeNext = normalizePrice(ch.nextValue);
    const list = Array.isArray(map[ch.itemId]) ? [...map[ch.itemId]] : [];
    if (ch.prevValue === null) {
      if (safeNext <= 0) continue;
      list.push({
        id: makeSafeId('vh'),
        itemId: ch.itemId,
        value: safeNext,
        source: ch.nextSource || 'CSV Import',
        recordedAt: nowIso,
      });
      map[ch.itemId] = list.slice(-MAX_POINTS_PER_ITEM);
      mutated = true;
    } else {
      const safePrev = normalizePrice(ch.prevValue);
      if (Math.abs(safeNext - safePrev) <= 0.001) continue;
      if (list.length === 0 && safePrev > 0) {
        const baselineDate =
          ch.prevDate && ch.prevDate < nowIso
            ? ch.prevDate
            : new Date(Date.now() - 1000).toISOString();
        list.push({
          id: makeSafeId('vh'),
          itemId: ch.itemId,
          value: safePrev,
          source: ch.prevSource || 'Prior Value',
          recordedAt: baselineDate,
        });
      }
      list.push({
        id: makeSafeId('vh'),
        itemId: ch.itemId,
        value: safeNext,
        source: ch.nextSource || 'CSV Import',
        recordedAt: nowIso,
      });
      map[ch.itemId] = list.slice(-MAX_POINTS_PER_ITEM);
      mutated = true;
    }
  }

  if (mutated) writeLocalHistoryMap(map);
}

export function deleteLocalValuationHistory(itemIds: string[]): void {
  if (itemIds.length === 0) return;
  const map = readLocalHistoryMap();
  let mutated = false;
  for (const id of itemIds) {
    if (id in map) {
      delete map[id];
      mutated = true;
    }
  }
  if (mutated) writeLocalHistoryMap(map);
}

export function clearLocalValuationHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ---- Trend Series Builder ----

export function buildItemValuationTrend(
  item: CollectionItem,
  recordedHistory: ValuationHistoryEntry[],
  range: ValuationTrendRange = 'all'
): ValuationTrendSummary {
  const sortedRecorded = [...recordedHistory]
    .filter((e) => Number.isFinite(e.value) && e.value >= 0)
    .map((e) => {
      const d = safeParseDate(e.recordedAt) || new Date();
      return {
        id: e.id,
        date: d,
        recordedAt: e.recordedAt || d.toISOString(),
        value: normalizePrice(e.value),
        source: e.source || 'Recorded',
        isBaseline: false,
      };
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const currentVal = normalizePrice(item.currentValue);
  const purchaseVal = normalizePrice(item.purchasePrice);
  const hasRealHistory = sortedRecorded.length >= 2;

  let working = sortedRecorded;
  let isBaselineOnly = false;

  if (working.length === 0) {
    if (purchaseVal <= 0 && currentVal <= 0) {
      return {
        points: [],
        hasRealHistory: false,
        isBaselineOnly: false,
        spanMonths: 0,
        low: 0,
        high: 0,
        startValue: 0,
        endValue: 0,
        delta: 0,
        deltaPct: null,
        recordCount: 0,
      };
    }

    const nowDate = safeParseDate(item.updatedAt || item.createdAt) || new Date();
    const addedDateStr =
      typeof item.customFields?.addedDate === 'string' ? item.customFields.addedDate : undefined;
    const rawReleaseYear =
      item.releaseYear && item.releaseYear >= 1900 && item.releaseYear <= nowDate.getUTCFullYear()
        ? `${item.releaseYear}-01-01`
        : undefined;
    const startDateCandidate =
      safeParseDate(item.purchaseDate) ||
      safeParseDate(addedDateStr) ||
      safeParseDate(item.createdAt) ||
      safeParseDate(rawReleaseYear);

    const startDate =
      startDateCandidate && startDateCandidate.getTime() < nowDate.getTime()
        ? startDateCandidate
        : new Date(nowDate.getTime() - 24 * 60 * 60 * 1000);

    if (purchaseVal > 0 && currentVal > 0) {
      isBaselineOnly = true;
      working = [
        {
          id: 'baseline_purchase',
          date: startDate,
          recordedAt: startDate.toISOString(),
          value: purchaseVal,
          source: item.collectionType === 'comics' ? 'Cover / Purchase' : 'Purchase Price',
          isBaseline: true,
        },
        {
          id: 'baseline_current',
          date: nowDate,
          recordedAt: nowDate.toISOString(),
          value: currentVal,
          source: item.metadataSource || 'Current Value',
          isBaseline: true,
        },
      ];
    } else if (currentVal > 0) {
      isBaselineOnly = true;
      working = [
        {
          id: 'baseline_current',
          date: nowDate,
          recordedAt: nowDate.toISOString(),
          value: currentVal,
          source: item.metadataSource || 'Current Value',
          isBaseline: true,
        },
      ];
    } else {
      isBaselineOnly = true;
      working = [
        {
          id: 'baseline_purchase',
          date: startDate,
          recordedAt: startDate.toISOString(),
          value: purchaseVal,
          source: 'Purchase Price',
          isBaseline: true,
        },
      ];
    }
  } else if (working.length === 1) {
    // Only one recorded snapshot exists: prepend purchase price as baseline if available and different in time/value
    const single = working[0];
    if (purchaseVal > 0 && Math.abs(single.value - purchaseVal) > 0.001) {
      const startDateCandidate =
        safeParseDate(item.purchaseDate) ||
        safeParseDate(
          item.releaseYear && item.releaseYear >= 1900 && item.releaseYear <= single.date.getUTCFullYear()
            ? `${item.releaseYear}-01-01`
            : undefined
        );
      const startDate =
        startDateCandidate && startDateCandidate.getTime() < single.date.getTime()
          ? startDateCandidate
          : new Date(single.date.getTime() - 24 * 60 * 60 * 1000);
      working = [
        {
          id: 'baseline_purchase',
          date: startDate,
          recordedAt: startDate.toISOString(),
          value: purchaseVal,
          source: item.collectionType === 'comics' ? 'Cover / Purchase' : 'Purchase Price',
          isBaseline: true,
        },
        single,
      ];
      isBaselineOnly = true;
    }
  }

  // Ensure the latest live currentValue is represented if user updated item value without a matching row
  if (
    sortedRecorded.length >= 1 &&
    currentVal > 0 &&
    Math.abs(sortedRecorded[sortedRecorded.length - 1].value - currentVal) > 0.001
  ) {
    const nowDate = safeParseDate(item.updatedAt) || new Date();
    working = [
      ...working,
      {
        id: 'live_current',
        date: nowDate,
        recordedAt: nowDate.toISOString(),
        value: currentVal,
        source: 'Current Value',
        isBaseline: true,
      },
    ];
  }

  const fullMinTs = working[0]?.date.getTime() ?? 0;
  const fullMaxTs = working[working.length - 1]?.date.getTime() ?? 0;
  const spanMonths = Math.max(0, Math.round((fullMaxTs - fullMinTs) / (1000 * 60 * 60 * 24 * 30.4375)));

  // Apply range filter when we have points spanning beyond the cutoff
  let filtered = working;
  if (range !== 'all' && working.length >= 2) {
    const nowTs = Date.now();
    const monthsBack = range === '6m' ? 6 : 12;
    const cutoffTs = nowTs - monthsBack * 30.4375 * 24 * 60 * 60 * 1000;
    const inRange = working.filter((p) => p.date.getTime() >= cutoffTs);
    if (inRange.length >= 2) {
      filtered = inRange;
    }
  }

  const visSpanMonths =
    filtered.length >= 2
      ? Math.max(
          0,
          Math.round(
            (filtered[filtered.length - 1].date.getTime() - filtered[0].date.getTime()) /
              (1000 * 60 * 60 * 24 * 30.4375)
          )
        )
      : 0;

  let low = Infinity;
  let high = -Infinity;
  const points: ValuationTrendPoint[] = filtered.map((entry, idx) => {
    if (entry.value < low) low = entry.value;
    if (entry.value > high) high = entry.value;
    const prev = idx > 0 ? filtered[idx - 1].value : null;
    const deltaFromPrev = prev !== null ? Math.round((entry.value - prev) * 100) / 100 : null;
    const deltaFromPrevPct =
      prev !== null && prev > 0 ? Math.round(((entry.value - prev) / prev) * 1000) / 10 : null;

    return {
      id: entry.id,
      recordedAt: entry.recordedAt,
      timestamp: entry.date.getTime(),
      axisLabel: formatAxisDate(entry.date, visSpanMonths),
      fullDateLabel: formatFullDate(entry.date),
      value: entry.value,
      source: entry.source,
      deltaFromPrev,
      deltaFromPrevPct,
      isBaseline: entry.isBaseline,
    };
  });

  const startValue = points[0]?.value ?? 0;
  const endValue = points[points.length - 1]?.value ?? 0;
  const delta = Math.round((endValue - startValue) * 100) / 100;
  const deltaPct = startValue > 0 ? Math.round((delta / startValue) * 1000) / 10 : null;

  return {
    points,
    hasRealHistory,
    isBaselineOnly,
    spanMonths,
    low: Number.isFinite(low) ? low : 0,
    high: Number.isFinite(high) ? high : 0,
    startValue,
    endValue,
    delta,
    deltaPct,
    recordCount: sortedRecorded.length,
  };
}
