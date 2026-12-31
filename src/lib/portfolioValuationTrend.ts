import { CollectionItem, CollectionType, ValuationHistoryEntry } from '../types';

export type PortfolioTrendRange = '3m' | '6m' | '1y' | 'all';

export interface PortfolioTrendPoint {
  key: string;
  label: string;
  fullDateLabel: string;
  timestamp: number;
  portfolioValue: number;
  costBasis: number;
  netGain: number;
  snapshotUpdates: number;
  deltaFromPrev: number | null;
  deltaFromPrevPct: number | null;
  itemCount: number;
}

export interface PortfolioTrendSummary {
  points: PortfolioTrendPoint[];
  startValue: number;
  endValue: number;
  endCost: number;
  delta: number;
  deltaPct: number | null;
  low: number;
  high: number;
  snapshotCount: number;
  trackedItemsCount: number;
  totalItemsCount: number;
  hasRecordedSnapshots: boolean;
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
    return new Date(
      Date.UTC(Number(ymd[1]), Math.max(0, Number(ymd[2]) - 1), Math.max(1, Number(ymd[3])))
    );
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function toDayKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toMonthKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatAxisLabel(d: Date, bucketByDay: boolean): string {
  const m = MONTH_SHORT[d.getUTCMonth()];
  if (bucketByDay) {
    return `${m} ${d.getUTCDate()}`;
  }
  return `${m} '${String(d.getUTCFullYear()).slice(-2)}`;
}

function formatFullLabel(d: Date, bucketByDay: boolean, isToday: boolean): string {
  if (isToday) return `Today (${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()})`;
  if (bucketByDay) {
    return `${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  }
  return `${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Reconstructs historical portfolio valuation over time by combining recorded
 * `item_valuation_history` snapshots with item acquisition baselines.
 * Ensures the final point ("Today") matches the live portfolio valuation KPI.
 */
export function buildPortfolioValuationSeries(
  items: CollectionItem[],
  history: ValuationHistoryEntry[],
  options?: {
    collectionType?: 'all' | CollectionType;
    range?: PortfolioTrendRange;
    now?: Date;
  }
): PortfolioTrendSummary {
  const collectionType = options?.collectionType ?? 'all';
  const range = options?.range ?? 'all';
  const now = options?.now ?? new Date();
  const nowEndTs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    23,
    59,
    59,
    999
  );
  const nowDayKey = toDayKey(now);

  const owned = items.filter((i) => {
    if (i.status === 'wishlist' || i.status === 'sold') return false;
    if (collectionType !== 'all' && i.collectionType !== collectionType) return false;
    return true;
  });

  if (owned.length === 0) {
    return {
      points: [],
      startValue: 0,
      endValue: 0,
      endCost: 0,
      delta: 0,
      deltaPct: null,
      low: 0,
      high: 0,
      snapshotCount: 0,
      trackedItemsCount: 0,
      totalItemsCount: 0,
      hasRecordedSnapshots: false,
    };
  }

  const ownedIds = new Set(owned.map((i) => i.id));
  const historyByItem = new Map<string, Array<{ ts: number; date: Date; value: number }>>();
  let snapshotCount = 0;

  for (const entry of history) {
    if (!ownedIds.has(entry.itemId)) continue;
    if (!Number.isFinite(entry.value) || entry.value < 0) continue;
    const d = safeParseDate(entry.recordedAt);
    if (!d) continue;
    const ts = Math.min(d.getTime(), nowEndTs);
    let list = historyByItem.get(entry.itemId);
    if (!list) {
      list = [];
      historyByItem.set(entry.itemId, list);
    }
    list.push({ ts, date: new Date(ts), value: roundMoney(entry.value) });
    snapshotCount += 1;
  }

  for (const list of historyByItem.values()) {
    list.sort((a, b) => a.ts - b.ts);
  }

  const trackedItemsCount = historyByItem.size;
  const hasRecordedSnapshots = snapshotCount > 0;

  // Prepare each owned item's acquisition timestamp and baseline values
  interface ItemMeta {
    qty: number;
    purchasePrice: number;
    currentValue: number;
    acquiredTs: number;
    snapshots: Array<{ ts: number; date: Date; value: number }>;
  }

  const metas: ItemMeta[] = owned.map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const snapshots = historyByItem.get(item.id) || [];
    const addedDateStr =
      typeof item.customFields?.addedDate === 'string' ? item.customFields.addedDate : undefined;
    const acquiredDate =
      safeParseDate(item.purchaseDate) ||
      safeParseDate(addedDateStr) ||
      safeParseDate(item.createdAt) ||
      (snapshots.length > 0 ? snapshots[0].date : now);
    const earliestSnapTs = snapshots.length > 0 ? snapshots[0].ts : Infinity;
    const acquiredTs = Math.min(acquiredDate.getTime(), earliestSnapTs, nowEndTs);
    return {
      qty,
      purchasePrice: Math.max(0, roundMoney(Number(item.purchasePrice) || 0)),
      currentValue: Math.max(0, roundMoney(Number(item.currentValue) || 0)),
      acquiredTs,
      snapshots,
    };
  });

  // Determine overall timeline bounds
  let minTs = nowEndTs;
  for (const m of metas) {
    if (m.acquiredTs < minTs) minTs = m.acquiredTs;
    if (m.snapshots.length > 0 && m.snapshots[0].ts < minTs) {
      minTs = m.snapshots[0].ts;
    }
  }

  // Apply range cutoff if requested
  const rangeDays =
    range === '3m' ? 92 : range === '6m' ? 183 : range === '1y' ? 366 : null;
  const cutoffTs = rangeDays !== null ? nowEndTs - rangeDays * 86_400_000 : minTs;
  const startTs = Math.max(minTs, cutoffTs);
  const spanDays = Math.max(0, Math.round((nowEndTs - startTs) / 86_400_000));
  const bucketByDay = spanDays <= 185;

  // Build ordered bucket timestamps (at least 2 points when possible so a trend line renders)
  const bucketMap = new Map<string, { ts: number; date: Date; updates: number }>();

  const registerBucket = (d: Date, isUpdate: boolean) => {
    const key = bucketByDay ? toDayKey(d) : toMonthKey(d);
    const endOfBucket = bucketByDay
      ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999))
      : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59, 999));
    const cappedTs = Math.min(endOfBucket.getTime(), nowEndTs);
    const existing = bucketMap.get(key);
    if (existing) {
      if (isUpdate) existing.updates += 1;
      if (cappedTs > existing.ts) {
        existing.ts = cappedTs;
        existing.date = new Date(cappedTs);
      }
    } else {
      bucketMap.set(key, {
        ts: cappedTs,
        date: new Date(cappedTs),
        updates: isUpdate ? 1 : 0,
      });
    }
  };

  // Seed starting bucket
  registerBucket(new Date(startTs), false);

  // Register buckets from acquisition dates and recorded valuation snapshots inside the window
  for (const m of metas) {
    if (m.acquiredTs >= startTs && m.acquiredTs <= nowEndTs) {
      registerBucket(new Date(m.acquiredTs), false);
    }
    for (const snap of m.snapshots) {
      if (snap.ts >= startTs && snap.ts <= nowEndTs) {
        registerBucket(snap.date, true);
      }
    }
  }

  // Always include today's bucket so the live total anchors the right edge
  registerBucket(now, false);

  // If bucketing by month produced too many sparse gaps between two updates, fill clean intermediate
  // monthly buckets up to a reasonable cap (max 48) so the curve looks evenly paced.
  if (!bucketByDay) {
    const cur = new Date(Date.UTC(new Date(startTs).getUTCFullYear(), new Date(startTs).getUTCMonth(), 1));
    const endMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthsDiff =
      (endMonth.getUTCFullYear() - cur.getUTCFullYear()) * 12 +
      (endMonth.getUTCMonth() - cur.getUTCMonth());
    if (monthsDiff <= 48) {
      while (cur.getTime() <= endMonth.getTime()) {
        registerBucket(cur, false);
        cur.setUTCMonth(cur.getUTCMonth() + 1);
      }
    }
  }

  const orderedBuckets = Array.from(bucketMap.entries())
    .map(([key, info]) => ({ key, ...info }))
    .sort((a, b) => a.ts - b.ts);

  // Compute portfolio value & cost basis at each bucket
  const points: PortfolioTrendPoint[] = [];
  let prevValue: number | null = null;
  let low = Infinity;
  let high = -Infinity;

  for (let bIdx = 0; bIdx < orderedBuckets.length; bIdx += 1) {
    const bucket = orderedBuckets[bIdx];
    const isFinalBucket = bIdx === orderedBuckets.length - 1;
    const isToday = isFinalBucket && (toDayKey(bucket.date) === nowDayKey || !bucketByDay);

    let portfolioValue = 0;
    let costBasis = 0;
    let itemCount = 0;

    for (const m of metas) {
      if (!isFinalBucket && m.acquiredTs > bucket.ts) continue;
      itemCount += m.qty;
      costBasis += m.purchasePrice * m.qty;

      if (isFinalBucket) {
        portfolioValue += m.currentValue * m.qty;
        continue;
      }

      // Find the latest recorded valuation snapshot on or before this bucket
      let latestSnapVal: number | null = null;
      for (let s = m.snapshots.length - 1; s >= 0; s -= 1) {
        if (m.snapshots[s].ts <= bucket.ts) {
          latestSnapVal = m.snapshots[s].value;
          break;
        }
      }

      if (latestSnapVal !== null) {
        portfolioValue += latestSnapVal * m.qty;
      } else if (m.purchasePrice > 0) {
        portfolioValue += m.purchasePrice * m.qty;
      } else {
        portfolioValue += m.currentValue * m.qty;
      }
    }

    const roundedVal = roundMoney(portfolioValue);
    const roundedCost = roundMoney(costBasis);
    const netGain = roundMoney(roundedVal - roundedCost);
    const deltaFromPrev = prevValue !== null ? roundMoney(roundedVal - prevValue) : null;
    const deltaFromPrevPct =
      prevValue !== null && prevValue > 0
        ? Math.round(((roundedVal - prevValue) / prevValue) * 1000) / 10
        : null;

    if (roundedVal < low) low = roundedVal;
    if (roundedVal > high) high = roundedVal;

    points.push({
      key: bucket.key,
      label: isToday && bucketByDay ? 'Today' : formatAxisLabel(bucket.date, bucketByDay),
      fullDateLabel: formatFullLabel(bucket.date, bucketByDay, isToday),
      timestamp: bucket.ts,
      portfolioValue: roundedVal,
      costBasis: roundedCost,
      netGain,
      snapshotUpdates: bucket.updates,
      deltaFromPrev,
      deltaFromPrevPct,
      itemCount,
    });

    prevValue = roundedVal;
  }

  const startValue = points[0]?.portfolioValue ?? 0;
  const endValue = points[points.length - 1]?.portfolioValue ?? 0;
  const endCost = points[points.length - 1]?.costBasis ?? 0;
  const delta = roundMoney(endValue - startValue);
  const deltaPct = startValue > 0 ? Math.round((delta / startValue) * 1000) / 10 : null;

  return {
    points,
    startValue,
    endValue,
    endCost,
    delta,
    deltaPct,
    low: Number.isFinite(low) ? low : 0,
    high: Number.isFinite(high) ? high : 0,
    snapshotCount,
    trackedItemsCount,
    totalItemsCount: owned.length,
    hasRecordedSnapshots,
  };
}
