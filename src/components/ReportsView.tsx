import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Printer, QrCode } from 'lucide-react';
import {
  ALL_COLLECTION_TYPES,
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CONDITION_LABELS,
  ConditionGrade,
  CurrencyCode,
  formatMoney,
} from '../types';
import { AppreciationChart } from './AppreciationChart';
import { PortfolioValuationTrendChart } from './PortfolioValuationTrendChart';

interface ReportsViewProps {
  items: CollectionItem[];
  enabledCollections?: CollectionType[];
  currency: CurrencyCode;
  isSqlMode?: boolean;
  onExportCsv: () => void;
  onExportCollectionClzCsv?: (type: CollectionType) => void;
  onExportJson: () => void;
  onViewLocation?: (location: string) => void;
  onOpenLocationQr?: (location: string) => void;
}

export function ReportsView({
  items,
  enabledCollections = ALL_COLLECTION_TYPES,
  currency,
  isSqlMode = false,
  onExportCsv,
  onExportCollectionClzCsv,
  onExportJson,
  onViewLocation,
  onOpenLocationQr,
}: ReportsViewProps) {
  const populatedTypes = useMemo(() => {
    const types: Array<{ type: CollectionType; label: string; count: number }> = [
      { type: 'comics', label: 'Comics', count: 0 },
      { type: 'cards', label: 'Cards', count: 0 },
      { type: 'music', label: 'Albums', count: 0 },
      { type: 'books', label: 'Books', count: 0 },
      { type: 'games', label: 'Games', count: 0 },
      { type: 'movies', label: 'Movies', count: 0 },
    ];
    for (const item of items) {
      const entry = types.find((t) => t.type === item.collectionType);
      if (entry) entry.count++;
    }
    return types.filter((t) => t.count > 0);
  }, [items]);
  const owned = useMemo(() => items.filter((i) => i.status !== 'wishlist' && i.status !== 'sold'), [items]);

  const totals = useMemo(() => {
    const units = owned.reduce((s, i) => s + (i.quantity || 1), 0);
    const cost = owned.reduce((s, i) => s + i.purchasePrice * (i.quantity || 1), 0);
    const value = owned.reduce((s, i) => s + i.currentValue * (i.quantity || 1), 0);
    const gain = value - cost;
    const roi = cost > 0 ? Math.round((gain / cost) * 1000) / 10 : 0;
    const wishlistValue = items
      .filter((i) => i.status === 'wishlist')
      .reduce((s, i) => s + i.currentValue, 0);
    return { units, cost, value, gain, roi, wishlistValue };
  }, [owned, items]);

  const byCollection = useMemo(() => {
    return enabledCollections.map((t) => {
      const subset = owned.filter((i) => i.collectionType === t);
      return {
        key: t,
        name: COLLECTION_META[t].label,
        color: COLLECTION_META[t].accentHex,
        count: subset.reduce((s, i) => s + (i.quantity || 1), 0),
        cost: Math.round(subset.reduce((s, i) => s + i.purchasePrice * (i.quantity || 1), 0)),
        value: Math.round(subset.reduce((s, i) => s + i.currentValue * (i.quantity || 1), 0)),
      };
    });
  }, [owned, enabledCollections]);

  const byCondition = useMemo(() => {
    const grades: ConditionGrade[] = ['mint', 'near_mint', 'very_good', 'good', 'fair', 'poor'];
    const total = owned.length || 1;
    return grades
      .map((g) => {
        const count = owned.filter((i) => i.condition === g).length;
        return {
          grade: g,
          label: CONDITION_LABELS[g],
          count,
          pct: Math.round((count / total) * 100),
        };
      })
      .filter((x) => x.count > 0);
  }, [owned]);

  const byLocation = useMemo(() => {
    const map = new Map<string, { count: number; value: number }>();
    owned.forEach((i) => {
      const key = i.location?.trim() || 'Unassigned';
      const cur = map.get(key) || { count: 0, value: 0 };
      cur.count += i.quantity || 1;
      cur.value += i.currentValue * (i.quantity || 1);
      map.set(key, cur);
    });
    return Array.from(map.entries())
      .map(([location, stat]) => ({ location, ...stat }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [owned]);

  const topItems = useMemo(
    () => [...owned].sort((a, b) => b.currentValue - a.currentValue).slice(0, 6),
    [owned]
  );

  return (
    <div className="space-y-8">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-[#98A2B3]">
          Insurance valuation summary, condition distribution, and storage allocation across your vault.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {onExportCollectionClzCsv && populatedTypes.length > 0 && (
            <select
              defaultValue=""
              aria-label="Export CLZ CSV by collection"
              onChange={(e) => {
                const value = e.target.value as CollectionType | '';
                if (!value) return;
                onExportCollectionClzCsv(value);
                e.target.value = '';
              }}
              className="px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
            >
              <option value="" className="bg-[#151920]">Export CLZ CSV…</option>
              {populatedTypes.map(({ type, label, count }) => (
                <option key={type} value={type} className="bg-[#151920]">
                  {label} ({count.toLocaleString()})
                </option>
              ))}
            </select>
          )}
          <button
            onClick={onExportJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Backup JSON
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#252B36] border border-[#252B36] rounded-xl bg-[#151920]">
        <div className="p-5">
          <p className="text-xs text-[#98A2B3]">Total Cost Basis</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
            {formatMoney(totals.cost, currency)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#98A2B3]">Estimated Vault Value</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#D99B26] mt-1">
            {formatMoney(totals.value, currency)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#98A2B3]">Unrealized Return</p>
          <p
            className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${
              totals.gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {totals.gain >= 0 ? '+' : ''}
            {formatMoney(totals.gain, currency)}
            <span className="text-xs text-[#98A2B3] font-normal ml-1.5">({totals.roi}%)</span>
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#98A2B3]">Wishlist Target Value</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
            {formatMoney(totals.wishlistValue, currency)}
          </p>
        </div>
      </div>

      {/* Historical Portfolio Valuation Trend */}
      <PortfolioValuationTrendChart
        items={items}
        enabledCollections={enabledCollections}
        currency={currency}
        isSqlMode={isSqlMode}
      />

      {/* Price Appreciation Over Time */}
      <AppreciationChart items={items} currency={currency} />

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Valuation by Collection Type
          </h2>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byCollection} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#252B36" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke="#98A2B3"
                  tick={{ fill: '#98A2B3', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  stroke="#98A2B3"
                  tick={{ fill: '#98A2B3', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#1C212A' }}
                  contentStyle={{
                    backgroundColor: '#0D0F12',
                    borderColor: '#252B36',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F1F3F5',
                  }}
                  formatter={(value: unknown) => [formatMoney(Number(value || 0), currency), 'Est. Value']}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={52}>
                  {byCollection.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Condition Breakdown
          </h2>
          {byCondition.length === 0 ? (
            <p className="text-sm text-[#98A2B3] py-10 text-center">No owned items yet.</p>
          ) : (
            <div className="space-y-4 pt-2">
              {byCondition.map((row) => (
                <div key={row.grade} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#F1F3F5] font-medium">{row.label}</span>
                    <span className="font-mono tabular-nums text-[#98A2B3]">
                      {row.count} ({row.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#0D0F12] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#D99B26]"
                      style={{ width: `${Math.max(4, row.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl bg-[#151920] border border-[#252B36] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#252B36]">
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              Highest Value Holdings
            </h2>
          </div>
          {topItems.length === 0 ? (
            <p className="p-6 text-sm text-[#98A2B3]">Add items to view top holdings.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <tbody className="divide-y divide-[#1E232C]">
                {topItems.map((i) => (
                  <tr key={i.id}>
                    <td className="py-3 px-5">
                      <p className="font-medium text-[#F1F3F5] line-clamp-1">{i.title}</p>
                      <p className="text-xs text-[#98A2B3]">
                        {COLLECTION_META[i.collectionType].singular} · {CONDITION_LABELS[i.condition]}
                      </p>
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-medium text-[#D99B26] whitespace-nowrap">
                      {formatMoney(i.currentValue, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="rounded-xl bg-[#151920] border border-[#252B36] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#252B36]">
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              Value by Storage Location
            </h2>
          </div>
          {byLocation.length === 0 ? (
            <p className="p-6 text-sm text-[#98A2B3]">Assign locations to track shelf valuations.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <tbody className="divide-y divide-[#1E232C]">
                {byLocation.map((row) => {
                  const isRealLoc = row.location !== 'Unassigned';
                  return (
                    <tr key={row.location}>
                      <td className="py-3 px-5">
                        {isRealLoc && onViewLocation ? (
                          <button
                            type="button"
                            onClick={() => onViewLocation(row.location)}
                            className="text-left font-medium text-[#F1F3F5] hover:text-[#D99B26] transition-colors cursor-pointer"
                          >
                            {row.location}
                          </button>
                        ) : (
                          <p className="font-medium text-[#F1F3F5]">{row.location}</p>
                        )}
                        <p className="text-xs text-[#98A2B3] font-mono tabular-nums">
                          {row.count} item{row.count === 1 ? '' : 's'}
                        </p>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <span className="font-mono tabular-nums font-medium text-[#F1F3F5]">
                            {formatMoney(row.value, currency)}
                          </span>
                          {isRealLoc && onOpenLocationQr && (
                            <button
                              type="button"
                              onClick={() => onOpenLocationQr(row.location)}
                              title={`Show QR label for ${row.location}`}
                              aria-label={`Show QR label for ${row.location}`}
                              className="p-1.5 rounded-md text-[#98A2B3] hover:text-[#D99B26] hover:bg-[#1C212A] transition-colors cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
