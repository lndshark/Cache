import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  GalleryVerticalEnd,
  LayoutGrid,
  List,
  Plus,
  ScanBarcode,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CONDITION_LABELS,
  ConditionGrade,
  CurrencyCode,
  ItemStatus,
  STATUS_LABELS,
  ViewLayout,
  formatMoney,
} from '../types';
import { CoverArtwork } from './CoverArtwork';

interface CollectionBrowserProps {
  items: CollectionItem[];
  activeCollection: 'all' | CollectionType;
  currency: CurrencyCode;
  viewLayout: ViewLayout;
  canEdit: boolean;
  isSeeding: boolean;
  onViewLayoutChange: (layout: ViewLayout) => void;
  onSelectItem: (item: CollectionItem) => void;
  onOpenAdd: () => void;
  onOpenScanner: () => void;
  onLoadSamples: () => void;
}

type SortKey = 'newest' | 'title' | 'year_desc' | 'value_desc' | 'purchase_desc' | 'rating_desc';

export function CollectionBrowser({
  items,
  activeCollection,
  currency,
  viewLayout,
  canEdit,
  isSeeding,
  onViewLayoutChange,
  onSelectItem,
  onOpenAdd,
  onOpenScanner,
  onLoadSamples,
}: CollectionBrowserProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ItemStatus | 'loaned'>('all');
  const [conditionFilter, setConditionFilter] = useState<'all' | ConditionGrade>('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const PAGE_SIZE = 120;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeCollection, search, statusFilter, conditionFilter, locationFilter, sortBy, viewLayout]);

  const scopedItems = useMemo(() => {
    if (activeCollection === 'all') return items;
    return items.filter((i) => i.collectionType === activeCollection);
  }, [items, activeCollection]);

  const locations = useMemo(() => {
    const set = new Set<string>();
    scopedItems.forEach((i) => {
      if (i.location) set.add(i.location);
    });
    return Array.from(set).sort();
  }, [scopedItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedItems.filter((item) => {
      if (statusFilter === 'loaned' && !item.loanedTo) return false;
      if (statusFilter !== 'all' && statusFilter !== 'loaned' && item.status !== statusFilter) return false;
      if (conditionFilter !== 'all' && item.condition !== conditionFilter) return false;
      if (locationFilter !== 'all' && item.location !== locationFilter) return false;
      if (q) {
        const hay = [
          item.title,
          item.subtitle,
          item.creator,
          item.publisher,
          item.barcode,
          item.genre,
          item.location,
          ...(item.tags || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'year_desc') return (b.releaseYear || 0) - (a.releaseYear || 0);
      if (sortBy === 'value_desc') return b.currentValue - a.currentValue;
      if (sortBy === 'purchase_desc') return b.purchasePrice - a.purchasePrice;
      if (sortBy === 'rating_desc') return b.rating - a.rating;
      return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
    });
  }, [scopedItems, search, statusFilter, conditionFilter, locationFilter, sortBy]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

  const metrics = useMemo(() => {
    const owned = scopedItems.filter((i) => i.status !== 'wishlist' && i.status !== 'sold');
    const totalCount = owned.reduce((acc, i) => acc + (i.quantity || 1), 0);
    const totalValue = owned.reduce((acc, i) => acc + i.currentValue * (i.quantity || 1), 0);
    const totalCost = owned.reduce((acc, i) => acc + i.purchasePrice * (i.quantity || 1), 0);
    const loanedCount = scopedItems.filter((i) => Boolean(i.loanedTo)).length;
    return {
      totalCount,
      totalValue,
      gain: totalValue - totalCost,
      loanedCount,
    };
  }, [scopedItems]);

  const headingLabel =
    activeCollection === 'all' ? 'All Collections' : COLLECTION_META[activeCollection].label;

  return (
    <div className="space-y-6">
      {/* Top KPI Strip (single hairline surface, zero nested cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#252B36] border border-[#252B36] rounded-xl bg-[#151920]">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#98A2B3]">Cataloged Units</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
            {metrics.totalCount.toLocaleString()}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#98A2B3]">Estimated Value</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#D99B26] mt-1">
            {formatMoney(metrics.totalValue, currency)}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#98A2B3]">Net Gain / Loss</p>
          <p
            className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${
              metrics.gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {metrics.gain >= 0 ? '+' : ''}
            {formatMoney(metrics.gain, currency)}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#98A2B3]">Currently Loaned</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
            {metrics.loanedCount}
          </p>
        </div>
      </div>

      {/* Filter & View Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${headingLabel.toLowerCase()}, creator, barcode…`}
              className="w-full pl-9 pr-3.5 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ItemStatus | 'loaned')}
            aria-label="Filter by status"
            className="px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
          >
            <option value="all">All Statuses</option>
            <option value="owned">Owned</option>
            <option value="wishlist">Wishlist</option>
            <option value="ordered">Ordered</option>
            <option value="sold">Sold</option>
            <option value="loaned">Loaned Out</option>
          </select>

          <select
            value={conditionFilter}
            onChange={(e) => setConditionFilter(e.target.value as 'all' | ConditionGrade)}
            aria-label="Filter by condition"
            className="px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
          >
            <option value="all">Any Condition</option>
            {(Object.keys(CONDITION_LABELS) as ConditionGrade[]).map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABELS[c]}
              </option>
            ))}
          </select>

          {locations.length > 0 && (
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              aria-label="Filter by location"
              className="px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              <option value="all">All Locations</option>
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36]">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#98A2B3]" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort collection"
              className="bg-transparent text-xs font-medium text-[#F1F3F5] focus:outline-none"
            >
              <option value="newest" className="bg-[#151920]">Recently Updated</option>
              <option value="title" className="bg-[#151920]">Title A–Z</option>
              <option value="year_desc" className="bg-[#151920]">Release Year</option>
              <option value="value_desc" className="bg-[#151920]">Highest Value</option>
              <option value="purchase_desc" className="bg-[#151920]">Purchase Price</option>
              <option value="rating_desc" className="bg-[#151920]">Highest Rated</option>
            </select>
          </div>

          <div
            className="inline-flex items-center p-1 bg-[#151920] border border-[#252B36] rounded-lg"
            role="group"
            aria-label="View layout"
          >
            {(
              [
                { id: 'grid', icon: LayoutGrid, label: 'Grid' },
                { id: 'list', icon: List, label: 'List' },
                { id: 'gallery', icon: GalleryVerticalEnd, label: 'Gallery' },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                onClick={() => onViewLayoutChange(id)}
                title={`${label} view`}
                aria-label={`${label} view`}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  viewLayout === id
                    ? 'bg-[#D99B26] text-[#0D0F12]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {scopedItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-16 px-6 text-center space-y-5">
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">
              Your {activeCollection === 'all' ? 'vault' : COLLECTION_META[activeCollection].label.toLowerCase()} shelf is empty
            </h3>
            <p className="text-sm text-[#98A2B3] leading-relaxed">
              Add your first item manually, scan a barcode to fetch metadata automatically, or load an archival sample set to explore all views and reports.
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={onOpenAdd}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Item
              </button>
              <button
                onClick={onOpenScanner}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer"
              >
                <ScanBarcode className="w-4 h-4 text-[#D99B26]" />
                Scan Barcode
              </button>
              {activeCollection === 'all' && (
                <button
                  onClick={onLoadSamples}
                  disabled={isSeeding}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-transparent border border-[#2C3340] text-sm font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#667085] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  {isSeeding ? 'Loading samples…' : 'Load Sample Catalog'}
                </button>
              )}
            </div>
          )}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-[#252B36] bg-[#151920] py-12 px-6 text-center space-y-2">
          <p className="text-sm font-medium text-[#F1F3F5]">No matching items</p>
          <p className="text-xs text-[#98A2B3]">
            Adjust your search terms or clear active status, condition, and location filters.
          </p>
        </div>
      ) : viewLayout === 'grid' ? (
        /* Grid View */
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
          {visibleItems.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelectItem(item)}
              className="group text-left flex flex-col bg-[#151920] border border-[#252B36] rounded-xl overflow-hidden hover:border-[#D99B26]/70 transition-colors cursor-pointer"
            >
              <CoverArtwork
                title={item.title}
                creator={item.creator}
                collectionType={item.collectionType}
                coverUrl={item.coverUrl}
                aspect="portrait"
              />
              <div className="p-3.5 space-y-1 flex-1 flex flex-col justify-between">
                <div className="space-y-0.5">
                  <p className="text-[11px] text-[#98A2B3] truncate">
                    {COLLECTION_META[item.collectionType].singular}
                    {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                    {item.loanedTo ? ' · Loaned' : ''}
                  </p>
                  <h3 className="font-display text-sm font-semibold text-[#F1F3F5] line-clamp-1 group-hover:text-[#E6AC3C] transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-xs text-[#98A2B3] line-clamp-1">
                    {item.creator || item.publisher || '—'}
                  </p>
                </div>
                <div className="pt-2 flex items-center justify-between text-xs border-t border-[#1E232C] mt-2">
                  <span className="text-[#667085] truncate">{CONDITION_LABELS[item.condition]}</span>
                  <span className="font-mono tabular-nums font-medium text-[#F1F3F5] shrink-0">
                    {formatMoney(item.currentValue, currency)}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : viewLayout === 'gallery' ? (
        /* Gallery View — large cover-forward wall */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {visibleItems.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelectItem(item)}
              className="group relative text-left rounded-xl overflow-hidden border border-[#252B36] hover:border-[#D99B26]/70 transition-colors cursor-pointer bg-[#151920]"
            >
              <CoverArtwork
                title={item.title}
                creator={item.creator}
                collectionType={item.collectionType}
                coverUrl={item.coverUrl}
                aspect="portrait"
              />
              <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/90 via-black/60 to-transparent">
                <p className="text-xs text-[#D99B26] font-medium">
                  {COLLECTION_META[item.collectionType].singular}
                  {item.format ? ` · ${item.format}` : ''}
                </p>
                <h3 className="font-display text-lg font-semibold text-white mt-0.5 line-clamp-1">
                  {item.title}
                </h3>
                <div className="flex items-center justify-between text-xs text-[#D0D5DD] mt-1">
                  <span className="truncate">{item.creator || '—'}</span>
                  <span className="font-mono tabular-nums shrink-0 ml-3">
                    {formatMoney(item.currentValue, currency)}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        /* High-Density List View */
        <div className="overflow-x-auto border border-[#252B36] rounded-xl bg-[#151920]">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-[#252B36] text-xs font-medium text-[#98A2B3]">
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Year</th>
                <th className="py-3 px-3">Condition</th>
                <th className="py-3 px-3">Location</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E232C] text-sm">
              {visibleItems.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => onSelectItem(item)}
                  className="hover:bg-[#1C212A] transition-colors cursor-pointer"
                >
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 shrink-0 rounded overflow-hidden">
                        <CoverArtwork
                          title={item.title}
                          collectionType={item.collectionType}
                          coverUrl={item.coverUrl}
                          aspect="portrait"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-[#F1F3F5] truncate">{item.title}</p>
                        <p className="text-xs text-[#98A2B3] truncate">{item.creator || '—'}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-xs text-[#98A2B3] whitespace-nowrap">
                    {COLLECTION_META[item.collectionType].singular}
                  </td>
                  <td className="py-2.5 px-3 text-xs font-mono tabular-nums text-[#98A2B3] whitespace-nowrap">
                    {item.releaseYear || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-[#F1F3F5] whitespace-nowrap">
                    {CONDITION_LABELS[item.condition]}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-[#98A2B3] truncate max-w-[160px]">
                    {item.location || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                    <span className={item.loanedTo ? 'text-[#E6AC3C]' : 'text-[#98A2B3]'}>
                      {item.loanedTo ? `Loaned (${item.loanedTo})` : STATUS_LABELS[item.status]}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#F1F3F5] whitespace-nowrap">
                    {formatMoney(item.currentValue, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {remainingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#252B36]">
          <p className="text-xs text-[#98A2B3] font-mono tabular-nums">
            Showing {visibleItems.length.toLocaleString()} of {filteredItems.length.toLocaleString()} items
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="px-4 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
            >
              Show {Math.min(PAGE_SIZE, remainingCount)} more
            </button>
            {remainingCount > PAGE_SIZE && remainingCount <= 600 && (
              <button
                onClick={() => setVisibleCount(filteredItems.length)}
                className="px-4 py-2 rounded-lg bg-transparent border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
              >
                Show all
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
