import { CollectionItem, CollectionType } from '../types';

export type AppreciationGranularity = 'month' | 'year';
export type AppreciationRange = 'all' | '5y' | '3y' | '1y';

export interface AppreciationPoint {
  periodKey: string;
  label: string;
  costBasis: number;
  estimatedValue: number;
  netGain: number;
  roiPct: number;
  addedUnits: number;
}

export interface AppreciationSummary {
  points: AppreciationPoint[];
  usedFallbackDates: boolean;
  startCost: number;
  endCost: number;
  endValue: number;
  endGain: number;
  endRoiPct: number;
  spanMonths: number;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseItemDate(item: CollectionItem): { date: Date; isFallback: boolean } | null {
  const raw = (item.purchaseDate || '').trim();
  if (raw) {
    // Support YYYY, YYYY-MM, YYYY-MM-DD safely in UTC to avoid TZ shifts
    const yOnly = raw.match(/^(\d{4})$/);
    if (yOnly) return { date: new Date(Date.UTC(Number(yOnly[1]), 0, 1)), isFallback: false };
    const ym = raw.match(/^(\d{4})-(\d{1,2})$/);
    if (ym) return { date: new Date(Date.UTC(Number(ym[1]), Math.max(0, Number(ym[2]) - 1), 1)), isFallback: false };
    const ymd = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ymd) {
      return {
        date: new Date(Date.UTC(Number(ymd[1]), Math.max(0, Number(ymd[2]) - 1), Math.max(1, Number(ymd[3])))),
        isFallback: false,
      };
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return { date: parsed, isFallback: false };
  }

  const created = (item.createdAt || '').trim();
  if (created) {
    const parsed = new Date(created);
    if (!Number.isNaN(parsed.getTime())) return { date: parsed, isFallback: true };
  }

  // Use releaseYear only if no purchase/created date exists
  if (item.releaseYear && item.releaseYear >= 1950 && item.releaseYear <= new Date().getUTCFullYear()) {
    return { date: new Date(Date.UTC(item.releaseYear, 0, 1)), isFallback: true };
  }

  return null;
}

function makePeriodKey(date: Date, granularity: AppreciationGranularity): string {
  const y = date.getUTCFullYear();
  if (granularity === 'year') return String(y);
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatPeriodLabel(periodKey: string, granularity: AppreciationGranularity): string {
  if (granularity === 'year') return periodKey;
  const [y, m] = periodKey.split('-');
  const mIdx = Math.max(0, Math.min(11, Number(m) - 1));
  return `${MONTH_SHORT[mIdx]} '${y.slice(-2)}`;
}

export function suggestGranularity(
  items: CollectionItem[],
  collectionFilter: 'all' | CollectionType
): AppreciationGranularity {
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const item of items) {
    if (item.status === 'wishlist' || item.status === 'sold') continue;
    if (collectionFilter !== 'all' && item.collectionType !== collectionFilter) continue;
    const parsed = parseItemDate(item);
    if (!parsed) continue;
    const ts = parsed.date.getTime();
    if (ts < minTs) minTs = ts;
    if (ts > maxTs) maxTs = ts;
  }
  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs)) return 'month';
  const spanMonths = (maxTs - minTs) / (1000 * 60 * 60 * 24 * 30.4375);
  return spanMonths > 20 ? 'year' : 'month';
}

export function buildAppreciationSeries(
  items: CollectionItem[],
  collectionFilter: 'all' | CollectionType,
  granularity: AppreciationGranularity,
  range: AppreciationRange
): AppreciationSummary {
  const buckets = new Map<string, { cost: number; value: number; units: number }>();
  let usedFallbackDates = false;
  let minTs = Infinity;
  let maxTs = -Infinity;

  for (const item of items) {
    if (item.status === 'wishlist' || item.status === 'sold') continue;
    if (collectionFilter !== 'all' && item.collectionType !== collectionFilter) continue;

    const parsed = parseItemDate(item);
    if (!parsed) continue;
    if (parsed.isFallback) usedFallbackDates = true;

    const ts = parsed.date.getTime();
    if (ts < minTs) minTs = ts;
    if (ts > maxTs) maxTs = ts;

    const qty = Math.max(1, item.quantity || 1);
    const key = makePeriodKey(parsed.date, granularity);
    const cur = buckets.get(key) || { cost: 0, value: 0, units: 0 };
    cur.cost += Math.max(0, item.purchasePrice || 0) * qty;
    cur.value += Math.max(0, item.currentValue || 0) * qty;
    cur.units += qty;
    buckets.set(key, cur);
  }

  const sortedKeys = Array.from(buckets.keys()).sort();
  if (sortedKeys.length === 0) {
    return {
      points: [],
      usedFallbackDates,
      startCost: 0,
      endCost: 0,
      endValue: 0,
      endGain: 0,
      endRoiPct: 0,
      spanMonths: 0,
    };
  }

  let runningCost = 0;
  let runningValue = 0;
  const allPoints: AppreciationPoint[] = sortedKeys.map((key) => {
    const b = buckets.get(key)!;
    runningCost += b.cost;
    runningValue += b.value;
    const costBasis = Math.round(runningCost * 100) / 100;
    const estimatedValue = Math.round(runningValue * 100) / 100;
    const netGain = Math.round((estimatedValue - costBasis) * 100) / 100;
    const roiPct = costBasis > 0 ? Math.round((netGain / costBasis) * 1000) / 10 : 0;
    return {
      periodKey: key,
      label: formatPeriodLabel(key, granularity),
      costBasis,
      estimatedValue,
      netGain,
      roiPct,
      addedUnits: b.units,
    };
  });

  // Apply range cutoff while preserving cumulative cost/value totals up to that cutoff
  let filtered = allPoints;
  if (range !== 'all') {
    const yearsBack = range === '5y' ? 5 : range === '3y' ? 3 : 1;
    const now = new Date();
    const cutoff = new Date(Date.UTC(now.getUTCFullYear() - yearsBack, now.getUTCMonth(), 1));
    const cutoffKey = makePeriodKey(cutoff, granularity);
    const sliced = allPoints.filter((p) => p.periodKey >= cutoffKey);
    if (sliced.length > 0) {
      filtered = sliced;
    }
  }

  // Ensure area chart always renders a readable ramp when all items share one period
  const finalPoints =
    filtered.length === 1
      ? [
          {
            periodKey: 'start',
            label: 'Start',
            costBasis: 0,
            estimatedValue: 0,
            netGain: 0,
            roiPct: 0,
            addedUnits: 0,
          },
          filtered[0],
        ]
      : filtered;

  const first = finalPoints[0];
  const last = finalPoints[finalPoints.length - 1];
  const spanMonths =
    Number.isFinite(minTs) && Number.isFinite(maxTs)
      ? Math.max(0, Math.round((maxTs - minTs) / (1000 * 60 * 60 * 24 * 30.4375)))
      : 0;

  return {
    points: finalPoints,
    usedFallbackDates,
    startCost: first.costBasis,
    endCost: last.costBasis,
    endValue: last.estimatedValue,
    endGain: last.netGain,
    endRoiPct: last.roiPct,
    spanMonths,
  };
}
