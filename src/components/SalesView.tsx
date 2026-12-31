import { useMemo, useState } from 'react';
import {
  BadgeDollarSign,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  Minus,
  Package,
  Plus,
  Search,
  Store,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
} from 'lucide-react';
import {
  COLLECTION_META,
  CONDITION_LABELS,
  CurrencyCode,
  SaleRecord,
  formatMoney,
} from '../types';
import { exportSalesToCsv, summarizeSales } from '../lib/sales';
import { CoverArtwork } from './CoverArtwork';
import { ConfirmActionModal } from './ConfirmActionModal';

interface SalesViewProps {
  sales: SaleRecord[];
  currency: CurrencyCode;
  canEdit: boolean;
  onStartSale: () => void;
  onDeleteSale: (saleId: string) => Promise<void>;
}

type SaleTypeFilter = 'all' | 'single' | 'lot';

export function SalesView({
  sales,
  currency,
  canEdit,
  onStartSale,
  onDeleteSale,
}: SalesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<SaleTypeFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [pendingDelete, setPendingDelete] = useState<SaleRecord | null>(null);

  const summary = useMemo(() => summarizeSales(sales), [sales]);

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sales
      .filter((sale) => {
        if (typeFilter !== 'all' && sale.saleType !== typeFilter) return false;
        if (!q) return true;
        if (sale.lotTitle.toLowerCase().includes(q)) return true;
        if ((sale.buyer || '').toLowerCase().includes(q)) return true;
        if ((sale.platform || '').toLowerCase().includes(q)) return true;
        if ((sale.notes || '').toLowerCase().includes(q)) return true;
        if (
          sale.items.some(
            (it) =>
              it.title.toLowerCase().includes(q) ||
              (it.creator || '').toLowerCase().includes(q) ||
              (it.barcode || '').toLowerCase().includes(q)
          )
        ) {
          return true;
        }
        return false;
      })
      .sort((a, b) => {
        const d = (b.saleDate || '').localeCompare(a.saleDate || '');
        if (d !== 0) return d;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [sales, searchQuery, typeFilter]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const singleCount = sales.filter((s) => s.saleType === 'single').length;
  const lotCount = sales.filter((s) => s.saleType === 'lot').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#F1F3F5]">Sales</h1>
          <p className="mt-1 text-sm text-[#9AA4B2]">
            Completed single-item and lot sales preserved after removal from your active collection.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sales.length > 0 && (
            <button
              type="button"
              onClick={() => exportSalesToCsv(filteredSales.length > 0 ? filteredSales : sales)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#252B36] bg-[#1C212A] px-3 py-2 text-xs font-medium text-[#E5E9F0] transition-colors hover:border-[#D99B26]/50 hover:text-[#F1F3F5]"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onStartSale}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#D99B26] px-3.5 py-2 text-xs font-semibold text-[#0D0F12] transition-colors hover:bg-[#E5AA38]"
            >
              <Plus className="h-3.5 w-3.5" />
              Record Sale / Lot
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#252B36] bg-[#151920] p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-[#9AA4B2]">Total Sales</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#F1F3F5] tabular-nums">
            {summary.count}
          </p>
          <p className="mt-1 text-xs text-[#6B7280] tabular-nums">
            {summary.totalItemsSold} item{summary.totalItemsSold === 1 ? '' : 's'} sold
            {summary.lotSalesCount > 0 ? ` · ${summary.lotSalesCount} lot${summary.lotSalesCount === 1 ? '' : 's'}` : ''}
          </p>
        </div>

        <div className="rounded-lg border border-[#252B36] bg-[#151920] p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-[#9AA4B2]">Gross Revenue</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#F1F3F5] tabular-nums">
            {formatMoney(summary.grossRevenue, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7280] tabular-nums">
            Cost basis {formatMoney(summary.totalCostBasis, currency)}
          </p>
        </div>

        <div className="rounded-lg border border-[#252B36] bg-[#151920] p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-[#9AA4B2]">Net Proceeds</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#D99B26] tabular-nums">
            {formatMoney(summary.netProceeds, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7280] tabular-nums">
            Fees {formatMoney(summary.totalFees, currency)} · Ship {formatMoney(summary.totalShipping, currency)}
          </p>
        </div>

        <div className="rounded-lg border border-[#252B36] bg-[#151920] p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-[#9AA4B2]">
            Realized Profit / Loss
          </p>
          <p
            className={`mt-1.5 inline-flex items-center gap-1.5 text-2xl font-semibold tabular-nums ${
              summary.totalProfit > 0
                ? 'text-emerald-400'
                : summary.totalProfit < 0
                ? 'text-red-400'
                : 'text-[#9AA4B2]'
            }`}
          >
            {summary.totalProfit > 0 ? (
              <TrendingUp className="h-5 w-5" />
            ) : summary.totalProfit < 0 ? (
              <TrendingDown className="h-5 w-5" />
            ) : (
              <Minus className="h-5 w-5" />
            )}
            {summary.totalProfit > 0 ? '+' : ''}
            {formatMoney(summary.totalProfit, currency)}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">After fees & shipping</p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg border border-[#252B36] bg-[#151920] p-1">
          {(
            [
              { id: 'all', label: `All (${sales.length})` },
              { id: 'single', label: `Single (${singleCount})` },
              { id: 'lot', label: `Lots (${lotCount})` },
            ] as Array<{ id: SaleTypeFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors tabular-nums ${
                typeFilter === tab.id
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#9AA4B2] hover:text-[#F1F3F5]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search sales, buyers, platforms..."
            className="w-full rounded-md border border-[#252B36] bg-[#151920] py-2 pl-9 pr-3 text-sm text-[#F1F3F5] placeholder-[#6B7280] focus:border-[#D99B26] focus:outline-none"
          />
        </div>
      </div>

      {/* Sales List */}
      {filteredSales.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#252B36] bg-[#151920]/60 px-6 py-14 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#252B36] bg-[#1C212A] text-[#D99B26]">
            <BadgeDollarSign className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-sm font-semibold text-[#F1F3F5]">
            {sales.length === 0 ? 'No sales recorded yet' : 'No matching sales'}
          </h3>
          <p className="mt-1 max-w-md text-xs text-[#9AA4B2]">
            {sales.length === 0
              ? 'Sell any individual item from its detail drawer, select multiple items in a collection to sell as a lot, or record a sale here.'
              : 'Try clearing your search or switching the sale type filter.'}
          </p>
          {sales.length === 0 && canEdit && (
            <button
              type="button"
              onClick={onStartSale}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#D99B26] px-3.5 py-2 text-xs font-semibold text-[#0D0F12] transition-colors hover:bg-[#E5AA38]"
            >
              <Plus className="h-3.5 w-3.5" />
              Record Sale / Lot
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSales.map((sale) => {
            const expanded = expandedIds.has(sale.id);
            const isLot = sale.saleType === 'lot';
            const totalUnits = sale.items.reduce((s, it) => s + Math.max(1, it.quantity || 1), 0);

            return (
              <div
                key={sale.id}
                className="overflow-hidden rounded-lg border border-[#252B36] bg-[#151920] transition-colors hover:border-[#343C4A]"
              >
                <button
                  type="button"
                  onClick={() => toggleExpand(sale.id)}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
                >
                  <div className="text-[#6B7280]">
                    {expanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </div>

                  {/* Thumbnail */}
                  <div className="h-12 w-9 shrink-0 overflow-hidden rounded border border-[#252B36] bg-[#0D0F12]">
                    {sale.items[0] ? (
                      <CoverArtwork
                        title={sale.items[0].title}
                        creator={sale.items[0].creator}
                        collectionType={sale.items[0].collectionType}
                        coverUrl={sale.items[0].coverUrl}
                        className="h-full w-full"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#6B7280]">
                        <BadgeDollarSign className="h-4 w-4" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[#F1F3F5]">
                        {sale.lotTitle}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded border border-[#252B36] bg-[#1C212A] px-1.5 py-0.5 text-[11px] font-medium text-[#D99B26]">
                        {isLot ? (
                          <>
                            <Package className="h-3 w-3" />
                            Lot · {sale.items.length} items
                            {totalUnits !== sale.items.length ? ` (${totalUnits} units)` : ''}
                          </>
                        ) : (
                          <>
                            <Tag className="h-3 w-3" />
                            Single
                          </>
                        )}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9AA4B2]">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar className="h-3 w-3 text-[#6B7280]" />
                        {sale.saleDate}
                      </span>
                      {sale.platform && (
                        <span className="inline-flex items-center gap-1">
                          <Store className="h-3 w-3 text-[#6B7280]" />
                          {sale.platform}
                        </span>
                      )}
                      {sale.buyer && (
                        <span className="inline-flex items-center gap-1">
                          <User className="h-3 w-3 text-[#6B7280]" />
                          {sale.buyer}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-sm font-semibold text-[#F1F3F5]">
                      {formatMoney(sale.salePrice, currency)}
                    </p>
                    <p
                      className={`mt-0.5 inline-flex items-center gap-1 text-xs font-medium ${
                        sale.profit > 0
                          ? 'text-emerald-400'
                          : sale.profit < 0
                          ? 'text-red-400'
                          : 'text-[#9AA4B2]'
                      }`}
                    >
                      {sale.profit > 0 ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : sale.profit < 0 ? (
                        <TrendingDown className="h-3 w-3" />
                      ) : (
                        <Minus className="h-3 w-3" />
                      )}
                      {sale.profit > 0 ? '+' : ''}
                      {formatMoney(sale.profit, currency)}
                    </p>
                  </div>
                </button>

                {expanded && (
                  <div className="space-y-4 border-t border-[#252B36] bg-[#11151B] px-4 py-4">
                    {/* Breakdown strip */}
                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#252B36] bg-[#0D0F12] p-3 text-xs sm:grid-cols-6">
                      <div>
                        <p className="text-[#6B7280]">Gross Price</p>
                        <p className="mt-0.5 font-medium text-[#F1F3F5] tabular-nums">
                          {formatMoney(sale.salePrice, currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#6B7280]">Fees</p>
                        <p className="mt-0.5 font-medium text-[#E5E9F0] tabular-nums">
                          {formatMoney(sale.fees, currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#6B7280]">Shipping</p>
                        <p className="mt-0.5 font-medium text-[#E5E9F0] tabular-nums">
                          {formatMoney(sale.shippingCost, currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#6B7280]">Net Proceeds</p>
                        <p className="mt-0.5 font-semibold text-[#D99B26] tabular-nums">
                          {formatMoney(sale.netProceeds, currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#6B7280]">Cost Basis</p>
                        <p className="mt-0.5 font-medium text-[#E5E9F0] tabular-nums">
                          {formatMoney(sale.totalCostBasis, currency)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#6B7280]">Profit / Loss</p>
                        <p
                          className={`mt-0.5 font-semibold tabular-nums ${
                            sale.profit > 0
                              ? 'text-emerald-400'
                              : sale.profit < 0
                              ? 'text-red-400'
                              : 'text-[#9AA4B2]'
                          }`}
                        >
                          {sale.profit > 0 ? '+' : ''}
                          {formatMoney(sale.profit, currency)}
                        </p>
                      </div>
                    </div>

                    {/* Itemized Snapshot List */}
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#9AA4B2]">
                        Sold Item Snapshot{sale.items.length === 1 ? '' : `s (${sale.items.length})`}
                      </p>
                      <div className="divide-y divide-[#252B36] overflow-hidden rounded-lg border border-[#252B36] bg-[#151920]">
                        {sale.items.map((it) => (
                          <div key={it.id} className="flex items-center gap-3 px-3 py-2.5">
                            <div className="h-11 w-8 shrink-0 overflow-hidden rounded border border-[#252B36] bg-[#0D0F12]">
                              <CoverArtwork
                                title={it.title}
                                creator={it.creator}
                                collectionType={it.collectionType}
                                coverUrl={it.coverUrl}
                                className="h-full w-full"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-sm font-medium text-[#F1F3F5]">
                                  {it.title}
                                </p>
                                {it.quantity > 1 && (
                                  <span className="shrink-0 text-[11px] text-[#9AA4B2] tabular-nums">
                                    ×{it.quantity}
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-xs text-[#9AA4B2]">
                                {COLLECTION_META[it.collectionType]?.singular || it.collectionType}
                                {it.creator ? ` · ${it.creator}` : ''}
                                {it.format ? ` · ${it.format}` : ''}
                                {it.condition ? ` · ${CONDITION_LABELS[it.condition] || it.condition}` : ''}
                                {it.barcode ? ` · ${it.barcode}` : ''}
                              </p>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <p className="text-xs font-semibold text-[#D99B26]">
                                {formatMoney(it.allocatedSalePrice, currency)}
                              </p>
                              <p className="text-[11px] text-[#6B7280]">
                                cost {formatMoney(it.purchasePrice * Math.max(1, it.quantity || 1), currency)}
                                {it.estimatedValue > 0
                                  ? ` · est ${formatMoney(it.estimatedValue * Math.max(1, it.quantity || 1), currency)}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {sale.notes && (
                      <div className="rounded-md border border-[#252B36] bg-[#151920] px-3 py-2 text-xs text-[#CBD5E1]">
                        <span className="font-medium text-[#9AA4B2]">Notes: </span>
                        {sale.notes}
                      </div>
                    )}

                    {canEdit && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setPendingDelete(sale)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Sale Record
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(pendingDelete)}
        title="Delete Sale Record"
        description={
          pendingDelete
            ? `Permanently delete the sale record for "${pendingDelete.lotTitle}" (${formatMoney(
                pendingDelete.salePrice,
                currency
              )})? This does not restore the sold item(s) to your collection.`
            : ''
        }
        confirmLabel="Delete Record"
        onCancel={() => setPendingDelete(null)}
        onConfirm={async () => {
          if (!pendingDelete) return;
          await onDeleteSale(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
