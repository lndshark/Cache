import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeDollarSign,
  Loader2,
  Minus,
  Package,
  Plus,
  Search,
  Tag,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  COLLECTION_META,
  CONDITION_LABELS,
  CollectionItem,
  CurrencyCode,
  formatMoney,
} from '../types';
import {
  COMMON_SALE_PLATFORMS,
  allocateLotSalePrices,
  defaultLotTitle,
} from '../lib/sales';
import { AutocompleteInput } from './AutocompleteInput';
import { CoverArtwork } from './CoverArtwork';

export interface SellSubmissionPayload {
  itemIds: string[];
  lotTitle?: string;
  salePrice: number;
  fees: number;
  shippingCost: number;
  saleDate: string;
  buyer?: string;
  platform?: string;
  notes?: string;
}

interface SellItemsModalProps {
  open: boolean;
  initialItems: CollectionItem[];
  allItems: CollectionItem[];
  existingPlatforms?: string[];
  currency: CurrencyCode;
  onClose: () => void;
  onConfirmSale: (payload: SellSubmissionPayload) => Promise<void>;
}

function parseNonNegMoney(raw: string): number {
  const cleaned = raw.replace(/[^0-9.\-]/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

export function SellItemsModal({
  open,
  initialItems,
  allItems,
  existingPlatforms = [],
  currency,
  onClose,
  onConfirmSale,
}: SellItemsModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lotTitle, setLotTitle] = useState('');
  const [salePriceInput, setSalePriceInput] = useState('');
  const [feesInput, setFeesInput] = useState('');
  const [shippingInput, setShippingInput] = useState('');
  const [saleDate, setSaleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [platform, setPlatform] = useState('');
  const [buyer, setBuyer] = useState('');
  const [notes, setNotes] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const initialKey = useMemo(
    () => initialItems.map((i) => i.id).sort().join('|'),
    [initialItems]
  );

  useEffect(() => {
    if (!open) return;
    const ids = initialItems.map((i) => i.id);
    setSelectedIds(ids);
    setLotTitle(initialItems.length > 1 ? defaultLotTitle(initialItems) : '');
    const suggestedTotal = initialItems.reduce(
      (sum, item) => sum + (item.currentValue || 0) * Math.max(1, item.quantity || 1),
      0
    );
    setSalePriceInput(suggestedTotal > 0 ? suggestedTotal.toFixed(2) : '');
    setFeesInput('');
    setShippingInput('');
    setSaleDate(new Date().toISOString().slice(0, 10));
    setPlatform('');
    setBuyer('');
    setNotes('');
    setPickerOpen(initialItems.length === 0);
    setPickerQuery('');
    setError('');
    setSubmitting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialKey]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, submitting, onClose]);

  const itemById = useMemo(() => {
    const map = new Map<string, CollectionItem>();
    for (const item of allItems) map.set(item.id, item);
    return map;
  }, [allItems]);

  const selectedItems = useMemo(
    () => selectedIds.map((id) => itemById.get(id)).filter((i): i is CollectionItem => Boolean(i)),
    [selectedIds, itemById]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const isLot = selectedItems.length > 1;

  const platformOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const opt of [...existingPlatforms, ...COMMON_SALE_PLATFORMS]) {
      const trimmed = opt.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
    return out;
  }, [existingPlatforms]);

  const pickerResults = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return allItems
      .filter((item) => !selectedSet.has(item.id))
      .filter((item) => {
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          (item.creator || '').toLowerCase().includes(q) ||
          (item.barcode || '').toLowerCase().includes(q) ||
          COLLECTION_META[item.collectionType].label.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [allItems, pickerQuery, selectedSet]);

  const salePrice = parseNonNegMoney(salePriceInput);
  const fees = parseNonNegMoney(feesInput);
  const shippingCost = parseNonNegMoney(shippingInput);
  const netProceeds = Math.round((salePrice - fees - shippingCost) * 100) / 100;

  const totalCostBasis = useMemo(
    () =>
      Math.round(
        selectedItems.reduce(
          (sum, item) => sum + Math.max(0, item.purchasePrice || 0) * Math.max(1, item.quantity || 1),
          0
        ) * 100
      ) / 100,
    [selectedItems]
  );

  const totalEstimatedValue = useMemo(
    () =>
      Math.round(
        selectedItems.reduce(
          (sum, item) => sum + Math.max(0, item.currentValue || 0) * Math.max(1, item.quantity || 1),
          0
        ) * 100
      ) / 100,
    [selectedItems]
  );

  const profit = Math.round((netProceeds - totalCostBasis) * 100) / 100;
  const allocations = useMemo(
    () => allocateLotSalePrices(selectedItems, salePrice),
    [selectedItems, salePrice]
  );

  const loanedItems = useMemo(
    () => selectedItems.filter((item) => Boolean(item.loanedTo?.trim())),
    [selectedItems]
  );

  if (!open) return null;

  const addItemToSale = (item: CollectionItem) => {
    setSelectedIds((prev) => {
      if (prev.includes(item.id)) return prev;
      const next = [...prev, item.id];
      const nextItems = next.map((id) => itemById.get(id)).filter((i): i is CollectionItem => Boolean(i));
      if (nextItems.length > 1 && !lotTitle.trim()) {
        setLotTitle(defaultLotTitle(nextItems));
      }
      return next;
    });
    setError('');
  };

  const removeItemFromSale = (id: string) => {
    setSelectedIds((prev) => prev.filter((x) => x !== id));
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedItems.length === 0) {
      setError('Select at least one item to sell.');
      return;
    }
    const rawTrimmed = salePriceInput.trim();
    const parsedPrice = Number(rawTrimmed.replace(/[^0-9.\-]/g, ''));
    if (!rawTrimmed || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setError('Enter a valid gross sale price (0 or greater).');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      await onConfirmSale({
        itemIds: selectedItems.map((i) => i.id),
        lotTitle: isLot ? lotTitle.trim() || defaultLotTitle(selectedItems) : undefined,
        salePrice: Math.round(parsedPrice * 100) / 100,
        fees,
        shippingCost,
        saleDate: saleDate || new Date().toISOString().slice(0, 10),
        buyer: buyer.trim() || undefined,
        platform: platform.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record sale.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sell-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#252B36] bg-[#151920] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#252B36] bg-[#11151B] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D99B26]/35 bg-[#D99B26]/12 text-[#D99B26]">
              {isLot ? <Package className="h-4.5 w-4.5" /> : <BadgeDollarSign className="h-4.5 w-4.5" />}
            </div>
            <div>
              <h2 id="sell-modal-title" className="text-base font-semibold text-[#F1F3F5]">
                {isLot
                  ? `Sell Lot (${selectedItems.length} Items)`
                  : selectedItems.length === 1
                  ? 'Sell Item'
                  : 'Record Sale / Lot'}
              </h2>
              <p className="text-xs text-[#9AA4B2]">
                {isLot
                  ? 'Bundle multiple items under one sale price with proportional cost & price allocation.'
                  : 'Removes the sold item from your collection while preserving the full sale record.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md p-1.5 text-[#9AA4B2] transition-colors hover:bg-[#1C212A] hover:text-[#F1F3F5] disabled:opacity-50"
            aria-label="Close sell dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {/* Removal Notice */}
            <div className="flex items-start gap-2.5 rounded-lg border border-[#D99B26]/30 bg-[#D99B26]/8 px-3.5 py-2.5 text-xs text-[#E5C98B]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D99B26]" />
              <span>
                Confirming this sale removes{' '}
                <strong className="font-semibold text-[#F1F3F5]">
                  {selectedItems.length === 1 ? 'this item' : `${selectedItems.length} items`}
                </strong>{' '}
                from your active collection and archives the sale details permanently in{' '}
                <strong className="font-semibold text-[#F1F3F5]">Sales</strong>.
              </span>
            </div>

            {loanedItems.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                <span>
                  {loanedItems.length === 1
                    ? `"${loanedItems[0].title}" is currently loaned to ${loanedItems[0].loanedTo}. Selling it will remove the item and its active loan.`
                    : `${loanedItems.length} selected items are currently on loan. Selling them will remove those items and their active loans.`}
                </span>
              </div>
            )}

            {/* Items in Sale / Lot */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium uppercase tracking-wider text-[#9AA4B2]">
                  {isLot ? `Items in Lot (${selectedItems.length})` : 'Item to Sell'}
                </label>
                <button
                  type="button"
                  onClick={() => setPickerOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#252B36] bg-[#1C212A] px-2.5 py-1 text-xs font-medium text-[#E5E9F0] transition-colors hover:border-[#D99B26]/60 hover:text-[#D99B26]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {selectedItems.length === 0 ? 'Add Item' : 'Add to Lot'}
                </button>
              </div>

              {pickerOpen && (
                <div className="rounded-lg border border-[#252B36] bg-[#0D0F12] p-2.5">
                  <div className="relative mb-2">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
                    <input
                      type="text"
                      value={pickerQuery}
                      onChange={(e) => setPickerQuery(e.target.value)}
                      placeholder="Search your collection to add items..."
                      className="w-full rounded-md border border-[#252B36] bg-[#151920] py-1.5 pl-8 pr-3 text-xs text-[#F1F3F5] placeholder-[#6B7280] focus:border-[#D99B26] focus:outline-none"
                    />
                  </div>
                  <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                    {pickerResults.length === 0 ? (
                      <p className="py-3 text-center text-xs text-[#6B7280]">
                        No matching items available.
                      </p>
                    ) : (
                      pickerResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => addItemToSale(item)}
                          className="flex w-full items-center gap-2.5 rounded-md border border-transparent bg-[#151920] px-2 py-1.5 text-left transition-colors hover:border-[#D99B26]/40 hover:bg-[#1C212A]"
                        >
                          <div className="h-9 w-7 shrink-0 overflow-hidden rounded border border-[#252B36] bg-[#0D0F12]">
                            <CoverArtwork
                              title={item.title}
                              creator={item.creator}
                              collectionType={item.collectionType}
                              coverUrl={item.coverUrl}
                              className="h-full w-full"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-[#F1F3F5]">{item.title}</p>
                            <p className="truncate text-[11px] text-[#9AA4B2]">
                              {COLLECTION_META[item.collectionType].singular}
                              {item.creator ? ` · ${item.creator}` : ''}
                            </p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="text-xs font-medium text-[#D99B26]">
                              {formatMoney(item.currentValue || 0, currency)}
                            </p>
                            <p className="text-[10px] text-[#6B7280]">est.</p>
                          </div>
                          <Plus className="h-3.5 w-3.5 shrink-0 text-[#9AA4B2]" />
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {selectedItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#252B36] bg-[#0D0F12] px-4 py-6 text-center text-xs text-[#9AA4B2]">
                  Add one item for a single sale, or multiple items to sell together as a lot.
                </div>
              ) : (
                <div className="divide-y divide-[#252B36] overflow-hidden rounded-lg border border-[#252B36] bg-[#0D0F12]">
                  {selectedItems.map((item) => {
                    const qty = Math.max(1, item.quantity || 1);
                    const cost = (item.purchasePrice || 0) * qty;
                    const allocated = allocations.get(item.id) ?? 0;
                    return (
                      <div key={item.id} className="flex items-center gap-3 px-3 py-2.5">
                        <div className="h-11 w-8 shrink-0 overflow-hidden rounded border border-[#252B36] bg-[#151920]">
                          <CoverArtwork
                            title={item.title}
                            creator={item.creator}
                            collectionType={item.collectionType}
                            coverUrl={item.coverUrl}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-medium text-[#F1F3F5]">{item.title}</p>
                            {qty > 1 && (
                              <span className="shrink-0 text-[11px] font-medium text-[#9AA4B2] tabular-nums">
                                ×{qty}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-[#9AA4B2]">
                            {COLLECTION_META[item.collectionType].singular}
                            {item.format ? ` · ${item.format}` : ''}
                            {` · ${CONDITION_LABELS[item.condition] || item.condition}`}
                          </p>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          {isLot ? (
                            <>
                              <p className="text-xs font-medium text-[#D99B26]">
                                {formatMoney(allocated, currency)}
                              </p>
                              <p className="text-[10px] text-[#6B7280]">
                                cost {formatMoney(cost, currency)}
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="text-xs font-medium text-[#E5E9F0]">
                                {formatMoney(item.currentValue * qty, currency)}
                              </p>
                              <p className="text-[10px] text-[#6B7280]">
                                cost {formatMoney(cost, currency)}
                              </p>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItemFromSale(item.id)}
                          className="rounded p-1 text-[#6B7280] transition-colors hover:bg-[#1C212A] hover:text-red-400"
                          title="Remove from sale"
                          aria-label={`Remove ${item.title} from sale`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Lot Title (only for multi-item lots) */}
            {isLot && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9AA4B2]">
                  Lot Title
                </label>
                <input
                  type="text"
                  value={lotTitle}
                  onChange={(e) => setLotTitle(e.target.value)}
                  maxLength={240}
                  placeholder={defaultLotTitle(selectedItems)}
                  className="w-full rounded-md border border-[#252B36] bg-[#0D0F12] px-3 py-2 text-sm text-[#F1F3F5] placeholder-[#6B7280] focus:border-[#D99B26] focus:outline-none"
                />
              </div>
            )}

            {/* Pricing Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#F1F3F5]">
                  {isLot ? 'Total Lot Sale Price *' : 'Sale Price *'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={salePriceInput}
                  onChange={(e) => setSalePriceInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-md border border-[#252B36] bg-[#0D0F12] px-3 py-2 text-sm font-medium text-[#F1F3F5] placeholder-[#6B7280] tabular-nums focus:border-[#D99B26] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9AA4B2]">
                  Platform / Listing Fees
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={feesInput}
                  onChange={(e) => setFeesInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-md border border-[#252B36] bg-[#0D0F12] px-3 py-2 text-sm text-[#F1F3F5] placeholder-[#6B7280] tabular-nums focus:border-[#D99B26] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9AA4B2]">
                  Shipping Cost
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={shippingInput}
                  onChange={(e) => setShippingInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-md border border-[#252B36] bg-[#0D0F12] px-3 py-2 text-sm text-[#F1F3F5] placeholder-[#6B7280] tabular-nums focus:border-[#D99B26] focus:outline-none"
                />
              </div>
            </div>

            {/* Live Financial Summary Strip */}
            <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-[#252B36] bg-[#0D0F12] p-3 sm:grid-cols-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Cost Basis</p>
                <p className="mt-0.5 text-sm font-medium text-[#E5E9F0] tabular-nums">
                  {formatMoney(totalCostBasis, currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Est. Value</p>
                <p className="mt-0.5 text-sm font-medium text-[#E5E9F0] tabular-nums">
                  {formatMoney(totalEstimatedValue, currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Net Proceeds</p>
                <p className="mt-0.5 text-sm font-semibold text-[#D99B26] tabular-nums">
                  {formatMoney(netProceeds, currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Realized P/L</p>
                <p
                  className={`mt-0.5 inline-flex items-center gap-1 text-sm font-semibold tabular-nums ${
                    profit > 0
                      ? 'text-emerald-400'
                      : profit < 0
                      ? 'text-red-400'
                      : 'text-[#9AA4B2]'
                  }`}
                >
                  {profit > 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : profit < 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : (
                    <Minus className="h-3.5 w-3.5" />
                  )}
                  {profit > 0 ? '+' : ''}
                  {formatMoney(profit, currency)}
                </p>
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9AA4B2]">
                  Sale Date
                </label>
                <input
                  type="date"
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  className="w-full rounded-md border border-[#252B36] bg-[#0D0F12] px-3 py-2 text-sm text-[#F1F3F5] tabular-nums focus:border-[#D99B26] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9AA4B2]">
                  Platform / Channel
                </label>
                <AutocompleteInput
                  value={platform}
                  onChange={setPlatform}
                  options={platformOptions}
                  placeholder="e.g. eBay, Local / Cash"
                  ariaLabel="Sale platform or channel"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9AA4B2]">
                  Buyer
                </label>
                <input
                  type="text"
                  value={buyer}
                  onChange={(e) => setBuyer(e.target.value)}
                  maxLength={120}
                  placeholder="Optional buyer name"
                  className="w-full rounded-md border border-[#252B36] bg-[#0D0F12] px-3 py-2 text-sm text-[#F1F3F5] placeholder-[#6B7280] focus:border-[#D99B26] focus:outline-none"
                />
              </div>
            </div>

            {/* Notes */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#9AA4B2]">
                Sale Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={2000}
                placeholder="Tracking number, payment method, bundle details..."
                className="w-full resize-none rounded-md border border-[#252B36] bg-[#0D0F12] px-3 py-2 text-sm text-[#F1F3F5] placeholder-[#6B7280] focus:border-[#D99B26] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#252B36] bg-[#11151B] px-5 py-3.5">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#9AA4B2]">
              {isLot ? <Package className="h-3.5 w-3.5 text-[#D99B26]" /> : <Tag className="h-3.5 w-3.5 text-[#D99B26]" />}
              {selectedItems.length === 0
                ? 'No items selected'
                : isLot
                ? `Selling lot of ${selectedItems.length} items`
                : 'Selling 1 item'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-md border border-[#252B36] bg-[#1C212A] px-3.5 py-2 text-xs font-medium text-[#E5E9F0] transition-colors hover:bg-[#252B36] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || selectedItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#D99B26] px-4 py-2 text-xs font-semibold text-[#0D0F12] transition-colors hover:bg-[#E5AA38] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BadgeDollarSign className="h-3.5 w-3.5" />
                )}
                {isLot ? `Confirm Lot Sale` : 'Confirm Sale'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
