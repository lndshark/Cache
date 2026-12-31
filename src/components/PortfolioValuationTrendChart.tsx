import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Loader2, TrendingDown, TrendingUp } from 'lucide-react';
import {
  ALL_COLLECTION_TYPES,
  COLLECTION_META,
  CURRENCY_SYMBOLS,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  ValuationHistoryEntry,
  formatMoney,
} from '../types';
import { fetchLocalPortfolioValuationHistory } from '../lib/localSqlClient';
import { getAllLocalValuationHistory } from '../lib/valuationHistory';
import {
  PortfolioTrendPoint,
  PortfolioTrendRange,
  buildPortfolioValuationSeries,
} from '../lib/portfolioValuationTrend';

interface PortfolioValuationTrendChartProps {
  items: CollectionItem[];
  enabledCollections?: CollectionType[];
  currency: CurrencyCode;
  isSqlMode?: boolean;
}

function formatCompactMoney(value: number, currency: CurrencyCode): string {
  const sym = CURRENCY_SYMBOLS[currency] || '$';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${sym}${Math.round(abs)}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: PortfolioTrendPoint }>;
  currency: CurrencyCode;
  showCostBasis: boolean;
}

function PortfolioTooltip({ active, payload, currency, showCostBasis }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const gainPositive = pt.netGain >= 0;
  const deltaPositive = (pt.deltaFromPrev ?? 0) >= 0;

  return (
    <div className="rounded-lg bg-[#0D0F12] border border-[#2C3340] px-3.5 py-2.5 text-xs shadow-xl space-y-1.5 min-w-[210px]">
      <div className="flex items-center justify-between gap-4 border-b border-[#252B36] pb-1.5">
        <span className="font-semibold text-[#F1F3F5]">{pt.fullDateLabel}</span>
        {pt.snapshotUpdates > 0 && (
          <span className="font-mono tabular-nums text-[10px] text-[#D99B26]">
            {pt.snapshotUpdates} update{pt.snapshotUpdates === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[#98A2B3]">Portfolio Value</span>
        <span className="font-mono tabular-nums font-semibold text-[#D99B26]">
          {formatMoney(pt.portfolioValue, currency)}
        </span>
      </div>

      {showCostBasis && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#98A2B3]">Cost Basis</span>
          <span className="font-mono tabular-nums text-[#F1F3F5]">
            {formatMoney(pt.costBasis, currency)}
          </span>
        </div>
      )}

      {showCostBasis && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#98A2B3]">Net Gain</span>
          <span
            className={`font-mono tabular-nums font-medium ${
              gainPositive ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {gainPositive ? '+' : ''}
            {formatMoney(pt.netGain, currency)}
          </span>
        </div>
      )}

      {pt.deltaFromPrev !== null && (
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#1E232C]">
          <span className="text-[#98A2B3]">vs. Previous</span>
          <span
            className={`font-mono tabular-nums font-medium ${
              deltaPositive ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {deltaPositive ? '+' : ''}
            {formatMoney(pt.deltaFromPrev, currency)}
            {pt.deltaFromPrevPct !== null ? ` (${deltaPositive ? '+' : ''}${pt.deltaFromPrevPct}%)` : ''}
          </span>
        </div>
      )}

      <div className="flex items-center justify-between gap-4 text-[10px] text-[#667085] pt-0.5">
        <span>Holdings counted</span>
        <span className="font-mono tabular-nums">{pt.itemCount.toLocaleString()}</span>
      </div>
    </div>
  );
}

export function PortfolioValuationTrendChart({
  items,
  enabledCollections = ALL_COLLECTION_TYPES,
  currency,
  isSqlMode = false,
}: PortfolioValuationTrendChartProps) {
  const [history, setHistory] = useState<ValuationHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [range, setRange] = useState<PortfolioTrendRange>('all');
  const [collectionFilter, setCollectionFilter] = useState<'all' | CollectionType>('all');
  const [showCostBasis, setShowCostBasis] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (isSqlMode) {
      setLoading(true);
      setLoadError('');
      fetchLocalPortfolioValuationHistory()
        .then((rows) => {
          if (!cancelled) setHistory(rows);
        })
        .catch(() => {
          if (!cancelled) {
            setHistory([]);
            setLoadError('Unable to load recorded valuation history right now.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      setLoading(false);
      setLoadError('');
      setHistory(getAllLocalValuationHistory());
    }
    return () => {
      cancelled = true;
    };
  }, [isSqlMode, items.length]);

  const series = useMemo(
    () =>
      buildPortfolioValuationSeries(items, history, {
        collectionType: collectionFilter,
        range,
      }),
    [items, history, collectionFilter, range]
  );

  const isPositive = series.delta >= 0;

  return (
    <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Historical Portfolio Valuation
          </h2>
          {series.points.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs">
              <span
                className={`inline-flex items-center gap-1 font-mono tabular-nums font-semibold ${
                  isPositive ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isPositive ? (
                  <TrendingUp className="w-3.5 h-3.5" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5" />
                )}
                {isPositive ? '+' : ''}
                {formatMoney(series.delta, currency)}
                {series.deltaPct !== null ? ` (${isPositive ? '+' : ''}${series.deltaPct}%)` : ''}
              </span>
              <span className="font-mono tabular-nums text-[#98A2B3]">
                High {formatMoney(series.high, currency)} · Low {formatMoney(series.low, currency)}
              </span>
              {series.hasRecordedSnapshots && (
                <span className="font-mono tabular-nums text-[#667085]">
                  {series.snapshotCount.toLocaleString()} snapshot{series.snapshotCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#98A2B3]">
              Tracks your total vault value over time using recorded valuation snapshots and acquisition dates.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div
            className="inline-flex items-center p-0.5 bg-[#0D0F12] border border-[#252B36] rounded-lg"
            role="group"
            aria-label="Portfolio trend series"
          >
            <button
              type="button"
              onClick={() => setShowCostBasis(true)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                showCostBasis
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              Value + Cost
            </button>
            <button
              type="button"
              onClick={() => setShowCostBasis(false)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !showCostBasis
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              Value Only
            </button>
          </div>

          <div
            className="inline-flex items-center p-0.5 bg-[#0D0F12] border border-[#252B36] rounded-lg"
            role="group"
            aria-label="Historical valuation range"
          >
            {(
              [
                { id: '3m', label: '3M' },
                { id: '6m', label: '6M' },
                { id: '1y', label: '1Y' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-2 py-1 text-[11px] font-mono font-medium rounded-md transition-colors cursor-pointer ${
                  range === opt.id
                    ? 'bg-[#1C212A] text-[#F1F3F5]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={collectionFilter}
            aria-label="Filter historical valuation by collection"
            onChange={(e) => setCollectionFilter(e.target.value as 'all' | CollectionType)}
            className="px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-[11px] font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
          >
            <option value="all" className="bg-[#151920]">
              All Collections
            </option>
            {enabledCollections.map((t) => (
              <option key={t} value={t} className="bg-[#151920]">
                {COLLECTION_META[t].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadError && (
        <p className="text-xs text-[#E6AC3C] bg-[#D99B26]/10 border border-[#D99B26]/30 rounded-lg px-3 py-2">
          {loadError}
        </p>
      )}

      {/* Chart Area */}
      {loading ? (
        <div className="h-[290px] flex items-center justify-center gap-2 text-xs text-[#98A2B3] rounded-lg bg-[#0D0F12]/60 border border-[#252B36]">
          <Loader2 className="w-4 h-4 animate-spin text-[#D99B26]" />
          Loading portfolio valuation history…
        </div>
      ) : series.points.length === 0 ? (
        <div className="h-[260px] flex flex-col items-center justify-center text-center rounded-lg bg-[#0D0F12]/60 border border-dashed border-[#252B36] px-6">
          <p className="text-sm font-medium text-[#F1F3F5]">No portfolio history yet</p>
          <p className="text-xs text-[#98A2B3] mt-1 max-w-md">
            Add owned items and update or sync their valuations to build a historical trend of your collection value over time.
          </p>
        </div>
      ) : (
        <>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series.points} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="portfolioValFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D99B26" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#D99B26" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#252B36" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#98A2B3"
                  tick={{ fill: '#98A2B3', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={26}
                />
                <YAxis
                  stroke="#98A2B3"
                  tick={{ fill: '#98A2B3', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                  tickFormatter={(v) => formatCompactMoney(Number(v || 0), currency)}
                />
                <Tooltip
                  content={
                    <PortfolioTooltip currency={currency} showCostBasis={showCostBasis} />
                  }
                />
                <Area
                  type="monotone"
                  dataKey="portfolioValue"
                  name="Portfolio Value"
                  stroke="#D99B26"
                  strokeWidth={2.25}
                  fill="url(#portfolioValFill)"
                  dot={series.points.length <= 16 ? { r: 3, fill: '#D99B26', stroke: '#0D0F12', strokeWidth: 1.5 } : false}
                  activeDot={{ r: 5, fill: '#D99B26', stroke: '#0D0F12', strokeWidth: 2 }}
                />
                {showCostBasis && (
                  <Line
                    type="monotone"
                    dataKey="costBasis"
                    name="Cost Basis"
                    stroke="#98A2B3"
                    strokeWidth={1.75}
                    strokeDasharray="5 4"
                    dot={false}
                    activeDot={{ r: 4, fill: '#98A2B3', stroke: '#0D0F12', strokeWidth: 2 }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#667085] pt-1 border-t border-[#1E232C]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#D99B26] rounded" />
                Portfolio Value
              </span>
              {showCostBasis && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t border-dashed border-[#98A2B3]" />
                  Cost Basis
                </span>
              )}
            </div>
            <span className="tabular-nums">
              {series.hasRecordedSnapshots
                ? `Combines ${series.trackedItemsCount.toLocaleString()} of ${series.totalItemsCount.toLocaleString()} holdings with recorded valuation snapshots plus acquisition baselines.`
                : 'Built from acquisition dates and current values. Valuation snapshots are recorded automatically as you update or sync prices.'}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
