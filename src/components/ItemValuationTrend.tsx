import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronRight, Loader2, TrendingDown, TrendingUp } from 'lucide-react';
import {
  CollectionItem,
  CURRENCY_SYMBOLS,
  CurrencyCode,
  formatMoney,
  ValuationHistoryEntry,
} from '../types';
import {
  buildItemValuationTrend,
  ValuationTrendPoint,
  ValuationTrendRange,
} from '../lib/valuationHistory';

interface ItemValuationTrendProps {
  item: CollectionItem;
  history: ValuationHistoryEntry[];
  loading?: boolean;
  currency: CurrencyCode;
}

function formatCompactMoney(value: number, currency: CurrencyCode): string {
  const sym = CURRENCY_SYMBOLS[currency] || '$';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${sym}${Math.round(abs)}`;
}

interface TooltipPayloadEntry {
  payload?: ValuationTrendPoint;
}

function TrendTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  currency: CurrencyCode;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-lg bg-[#0D0F12] border border-[#2C3340] px-3 py-2 text-[11px] shadow-xl space-y-1 min-w-[165px]">
      <div className="flex items-center justify-between gap-3 border-b border-[#1E232C] pb-1">
        <span className="font-medium text-[#F1F3F5]">{pt.fullDateLabel}</span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[#98A2B3]">Value</span>
        <span className="font-mono tabular-nums font-semibold text-[#D99B26]">
          {formatMoney(pt.value, currency)}
        </span>
      </div>
      {pt.deltaFromPrev !== null && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#98A2B3]">Change</span>
          <span
            className={`font-mono tabular-nums font-medium ${
              pt.deltaFromPrev >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {pt.deltaFromPrev >= 0 ? '+' : ''}
            {formatMoney(pt.deltaFromPrev, currency)}
            {pt.deltaFromPrevPct !== null ? ` (${pt.deltaFromPrevPct}%)` : ''}
          </span>
        </div>
      )}
      <p className="text-[10px] text-[#667085] pt-0.5 truncate max-w-[190px]">{pt.source}</p>
    </div>
  );
}

export function ItemValuationTrend({
  item,
  history,
  loading = false,
  currency,
}: ItemValuationTrendProps) {
  const [range, setRange] = useState<ValuationTrendRange>('all');
  const [showHistory, setShowHistory] = useState(false);

  const summary = useMemo(
    () => buildItemValuationTrend(item, history, range),
    [item, history, range]
  );

  const isNegative = summary.delta < 0;
  const strokeColor = isNegative ? '#FB7185' : '#D99B26';
  const gradId = `itemValTrend_${isNegative ? 'neg' : 'pos'}_${item.id.replace(/[^a-zA-Z0-9]/g, '').slice(-8)}`;
  const showRangeControls = summary.spanMonths >= 6 && summary.points.length >= 2;
  const showPurchaseLine =
    item.purchasePrice > 0 &&
    summary.points.length >= 2 &&
    (summary.low <= item.purchasePrice * 1.1 && summary.high >= item.purchasePrice * 0.5);

  const yDomain = useMemo<[number, number]>(() => {
    if (summary.points.length === 0) return [0, 100];
    let min = summary.low;
    let max = summary.high;
    if (showPurchaseLine && item.purchasePrice > 0) {
      min = Math.min(min, item.purchasePrice);
      max = Math.max(max, item.purchasePrice);
    }
    if (min === max) {
      const pad = Math.max(1, max * 0.2);
      return [Math.max(0, Math.floor(min - pad)), Math.ceil(max + pad)];
    }
    const pad = (max - min) * 0.14;
    return [Math.max(0, min - pad), max + pad];
  }, [summary.points.length, summary.low, summary.high, showPurchaseLine, item.purchasePrice]);

  const historyNewestFirst = useMemo(
    () => [...summary.points].reverse(),
    [summary.points]
  );

  if (loading && summary.points.length === 0) {
    return (
      <div className="rounded-lg bg-[#0D0F12]/60 border border-[#252B36] px-3 py-4 flex items-center justify-center gap-2 text-xs text-[#98A2B3]">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
        Loading valuation trend…
      </div>
    );
  }

  if (summary.points.length === 0) {
    return (
      <div className="rounded-lg bg-[#0D0F12]/60 border border-dashed border-[#252B36] px-3 py-3 text-center">
        <p className="text-[11px] text-[#667085]">
          No valuation trend data yet. Add a purchase price, edit value, or run a market check to start tracking.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-[#0D0F12]/80 border border-[#252B36] p-3.5 space-y-2.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-xs font-semibold text-[#F1F3F5]">Valuation Trend</p>
          {summary.points.length >= 2 && (
            <span
              className={`inline-flex items-center gap-1 font-mono tabular-nums text-[11px] font-medium ${
                summary.delta > 0
                  ? 'text-emerald-400'
                  : summary.delta < 0
                    ? 'text-rose-400'
                    : 'text-[#98A2B3]'
              }`}
            >
              {summary.delta > 0 ? (
                <TrendingUp className="w-3 h-3 shrink-0" />
              ) : summary.delta < 0 ? (
                <TrendingDown className="w-3 h-3 shrink-0" />
              ) : null}
              {summary.delta > 0 ? '+' : ''}
              {formatMoney(summary.delta, currency)}
              {summary.deltaPct !== null ? ` (${summary.deltaPct}%)` : ''}
            </span>
          )}
        </div>

        {showRangeControls && (
          <div
            className="inline-flex items-center p-0.5 bg-[#151920] border border-[#252B36] rounded-md"
            role="group"
            aria-label="Valuation trend range"
          >
            {(
              [
                { id: '6m', label: '6M' },
                { id: '1y', label: '1Y' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-1.5 py-0.5 text-[10px] font-mono rounded transition-colors cursor-pointer ${
                  range === opt.id
                    ? 'bg-[#252B36] text-[#F1F3F5]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Chart */}
      {summary.points.length >= 2 ? (
        <div className="h-[138px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={summary.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1E232C" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="axisLabel"
                stroke="#667085"
                tick={{ fill: '#98A2B3', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                minTickGap={20}
              />
              <YAxis
                domain={yDomain}
                stroke="#667085"
                tick={{ fill: '#98A2B3', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={48}
                tickFormatter={(v) => formatCompactMoney(Number(v || 0), currency)}
              />
              <Tooltip content={<TrendTooltip currency={currency} />} />
              {showPurchaseLine && (
                <ReferenceLine
                  y={item.purchasePrice}
                  stroke="#667085"
                  strokeDasharray="4 3"
                />
              )}
              <Area
                type="monotone"
                dataKey="value"
                stroke={strokeColor}
                strokeWidth={2}
                fill={`url(#${gradId})`}
                dot={
                  summary.points.length <= 12
                    ? { r: 3, fill: strokeColor, stroke: '#0D0F12', strokeWidth: 1.5 }
                    : false
                }
                activeDot={{ r: 4.5, fill: strokeColor, stroke: '#0D0F12', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="flex items-center justify-between text-xs py-1">
          <span className="text-[#98A2B3]">
            Current snapshot recorded {summary.points[0].fullDateLabel}
          </span>
          <span className="font-mono tabular-nums font-medium text-[#D99B26]">
            {formatMoney(summary.points[0].value, currency)}
          </span>
        </div>
      )}

      {/* Footer stats + expandable history */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#1E232C] text-[11px] text-[#98A2B3]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
          <span>Low {formatMoney(summary.low, currency)}</span>
          <span className="text-[#3A4352]">·</span>
          <span>High {formatMoney(summary.high, currency)}</span>
        </div>
        <button
          type="button"
          onClick={() => setShowHistory((s) => !s)}
          className="inline-flex items-center gap-1 text-[11px] text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
        >
          {showHistory ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          {summary.isBaselineOnly
            ? `Baseline (${summary.points.length})`
            : `History (${summary.points.length})`}
        </button>
      </div>

      {summary.isBaselineOnly && !showHistory && (
        <p className="text-[10px] text-[#667085] leading-relaxed">
          {summary.points.length >= 2
            ? 'Baseline from purchase price to current value. Future edits, CSV re-imports, and market quotes add dated points.'
            : 'Single valuation snapshot recorded. Future edits, CSV re-imports, and market quotes will build a trend line.'}
        </p>
      )}

      {showHistory && (
        <div className="max-h-40 overflow-y-auto divide-y divide-[#1E232C] border-t border-[#1E232C] pt-1">
          {historyNewestFirst.map((pt) => (
            <div
              key={pt.id}
              className="flex items-center justify-between gap-3 py-1.5 text-[11px]"
            >
              <div className="min-w-0">
                <p className="font-mono tabular-nums text-[#F1F3F5]">{pt.fullDateLabel}</p>
                <p className="text-[10px] text-[#667085] truncate">{pt.source}</p>
              </div>
              <div className="text-right shrink-0 font-mono tabular-nums">
                <p className="font-medium text-[#F1F3F5]">{formatMoney(pt.value, currency)}</p>
                {pt.deltaFromPrev !== null && (
                  <p
                    className={`text-[10px] ${
                      pt.deltaFromPrev > 0
                        ? 'text-emerald-400'
                        : pt.deltaFromPrev < 0
                          ? 'text-rose-400'
                          : 'text-[#667085]'
                    }`}
                  >
                    {pt.deltaFromPrev > 0 ? '+' : ''}
                    {formatMoney(pt.deltaFromPrev, currency)}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
