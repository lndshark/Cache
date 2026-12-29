import { useEffect, useMemo, useState } from 'react';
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
import { TrendingDown, TrendingUp } from 'lucide-react';
import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CURRENCY_SYMBOLS,
  CurrencyCode,
  formatMoney,
} from '../types';
import {
  AppreciationGranularity,
  AppreciationPoint,
  AppreciationRange,
  buildAppreciationSeries,
  suggestGranularity,
} from '../lib/appreciationSeries';

interface AppreciationChartProps {
  items: CollectionItem[];
  currency: CurrencyCode;
}

type ChartMetric = 'value_vs_cost' | 'net_gain';

function formatCompactMoney(value: number, currency: CurrencyCode): string {
  const sym = CURRENCY_SYMBOLS[currency] || '$';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${sym}${Math.round(abs)}`;
}

interface TooltipPayloadEntry {
  payload?: AppreciationPoint;
}

function CustomTooltip({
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

  const positive = pt.netGain >= 0;

  return (
    <div className="rounded-lg bg-[#0D0F12] border border-[#2C3340] px-3.5 py-2.5 text-xs shadow-xl space-y-1.5 min-w-[190px]">
      <div className="flex items-center justify-between gap-4 border-b border-[#252B36] pb-1.5">
        <span className="font-semibold text-[#F1F3F5]">{pt.label}</span>
        {pt.addedUnits > 0 && (
          <span className="font-mono tabular-nums text-[10px] text-[#98A2B3]">
            +{pt.addedUnits.toLocaleString()} item{pt.addedUnits === 1 ? '' : 's'}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#98A2B3]">Est. Value</span>
        <span className="font-mono tabular-nums font-semibold text-[#D99B26]">
          {formatMoney(pt.estimatedValue, currency)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#98A2B3]">Cost Basis</span>
        <span className="font-mono tabular-nums text-[#F1F3F5]">
          {formatMoney(pt.costBasis, currency)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#1E232C]">
        <span className="text-[#98A2B3]">Net Gain</span>
        <span
          className={`font-mono tabular-nums font-semibold ${
            positive ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {positive ? '+' : ''}
          {formatMoney(pt.netGain, currency)}
          {pt.costBasis > 0 ? ` (${pt.roiPct}%)` : ''}
        </span>
      </div>
    </div>
  );
}

export function AppreciationChart({ items, currency }: AppreciationChartProps) {
  const [collectionFilter, setCollectionFilter] = useState<'all' | CollectionType>('all');
  const [range, setRange] = useState<AppreciationRange>('all');
  const [metric, setMetric] = useState<ChartMetric>('value_vs_cost');
  const [granularity, setGranularity] = useState<AppreciationGranularity>(() =>
    suggestGranularity(items, 'all')
  );
  const [granularityLocked, setGranularityLocked] = useState(false);

  useEffect(() => {
    if (!granularityLocked) {
      setGranularity(suggestGranularity(items, collectionFilter));
    }
  }, [items, collectionFilter, granularityLocked]);

  const series = useMemo(
    () => buildAppreciationSeries(items, collectionFilter, granularity, range),
    [items, collectionFilter, granularity, range]
  );

  const isPositive = series.endGain >= 0;
  const gainColor = isPositive ? '#34D399' : '#FB7185';

  return (
    <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5">
      {/* Header + Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Price Appreciation Over Time
          </h2>
          {series.points.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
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
                {formatMoney(series.endGain, currency)}
                {series.endCost > 0 ? ` (${series.endRoiPct}% return)` : ''}
              </span>
              <span className="text-[#667085]">
                {formatMoney(series.endCost, currency)} cost →{' '}
                {formatMoney(series.endValue, currency)} est. value
              </span>
            </div>
          ) : (
            <p className="text-xs text-[#98A2B3]">
              Cumulative cost basis versus estimated value based on acquisition dates.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {/* Metric toggle */}
          <div
            className="inline-flex items-center p-0.5 bg-[#0D0F12] border border-[#252B36] rounded-lg"
            role="group"
            aria-label="Chart metric"
          >
            {(
              [
                { id: 'value_vs_cost', label: 'Value vs. Cost' },
                { id: 'net_gain', label: 'Net Gain' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  metric === opt.id
                    ? 'bg-[#D99B26] text-[#0D0F12]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Time range toggle */}
          <div
            className="inline-flex items-center p-0.5 bg-[#0D0F12] border border-[#252B36] rounded-lg"
            role="group"
            aria-label="Time range"
          >
            {(
              [
                { id: '1y', label: '1Y' },
                { id: '3y', label: '3Y' },
                { id: '5y', label: '5Y' },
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

          {/* Granularity toggle */}
          <div
            className="inline-flex items-center p-0.5 bg-[#0D0F12] border border-[#252B36] rounded-lg"
            role="group"
            aria-label="Time grouping"
          >
            {(
              [
                { id: 'year', label: 'Year' },
                { id: 'month', label: 'Month' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setGranularity(opt.id);
                  setGranularityLocked(true);
                }}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                  granularity === opt.id
                    ? 'bg-[#1C212A] text-[#F1F3F5]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Collection selector */}
          <select
            value={collectionFilter}
            aria-label="Filter appreciation chart by collection"
            onChange={(e) => setCollectionFilter(e.target.value as 'all' | CollectionType)}
            className="px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-[11px] font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
          >
            <option value="all" className="bg-[#151920]">All Collections</option>
            {(['books', 'movies', 'comics', 'cards', 'music', 'games'] as CollectionType[]).map((t) => (
              <option key={t} value={t} className="bg-[#151920]">
                {COLLECTION_META[t].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Chart Canvas */}
      {series.points.length === 0 ? (
        <div className="h-[260px] flex flex-col items-center justify-center text-center rounded-lg bg-[#0D0F12]/60 border border-dashed border-[#252B36] px-6">
          <p className="text-sm font-medium text-[#F1F3F5]">No dated holdings yet</p>
          <p className="text-xs text-[#98A2B3] mt-1 max-w-md">
            Add owned items with purchase prices, current values, or purchase dates to track appreciation over time.
          </p>
        </div>
      ) : (
        <>
          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series.points} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="cacheValueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D99B26" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#D99B26" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="cacheGainFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={gainColor} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={gainColor} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#252B36" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#98A2B3"
                  tick={{ fill: '#98A2B3', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  stroke="#98A2B3"
                  tick={{ fill: '#98A2B3', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                  tickFormatter={(v) => formatCompactMoney(Number(v || 0), currency)}
                />
                <Tooltip content={<CustomTooltip currency={currency} />} />
                {metric === 'value_vs_cost' ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="estimatedValue"
                      name="Est. Value"
                      stroke="#D99B26"
                      strokeWidth={2.2}
                      fill="url(#cacheValueFill)"
                      activeDot={{ r: 5, fill: '#D99B26', stroke: '#0D0F12', strokeWidth: 2 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="costBasis"
                      name="Cost Basis"
                      stroke="#98A2B3"
                      strokeWidth={1.75}
                      strokeDasharray="5 4"
                      fill="transparent"
                      activeDot={{ r: 4, fill: '#98A2B3', stroke: '#0D0F12', strokeWidth: 2 }}
                    />
                  </>
                ) : (
                  <>
                    <ReferenceLine y={0} stroke="#475467" strokeDasharray="3 3" />
                    <Area
                      type="monotone"
                      dataKey="netGain"
                      name="Net Gain"
                      stroke={gainColor}
                      strokeWidth={2.2}
                      fill="url(#cacheGainFill)"
                      activeDot={{ r: 5, fill: gainColor, stroke: '#0D0F12', strokeWidth: 2 }}
                    />
                  </>
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#667085] pt-1 border-t border-[#1E232C]">
            <div className="flex flex-wrap items-center gap-4">
              {metric === 'value_vs_cost' ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-[#D99B26] rounded" />
                    Estimated Value
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 border-t border-dashed border-[#98A2B3]" />
                    Cumulative Cost Basis
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 rounded" style={{ backgroundColor: gainColor }} />
                  Cumulative Unrealized Gain / Loss
                </span>
              )}
            </div>
            <span>
              {series.usedFallbackDates
                ? 'Uses purchase dates (or date added / release year when missing).'
                : 'Based on recorded purchase dates across owned holdings.'}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
