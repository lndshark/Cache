import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  Download,
  ExternalLink,
  MapPin,
  Plus,
  Printer,
  QrCode,
  ScanLine,
  Search,
} from 'lucide-react';
import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  FIELD_LIMITS,
  formatMoney,
} from '../types';
import {
  buildLocationQrPayload,
  downloadLocationLabelPng,
  generateLocationQrDataUrl,
} from '../lib/locationQr';
import { SortDirection, SortDirectionButton } from './SortDirectionButton';

interface LocationSummary {
  key: string;
  name: string;
  units: number;
  itemCount: number;
  totalValue: number;
  breakdown: string[];
  isCustom?: boolean;
}

type LocationSort = 'name' | 'count' | 'value';

interface LocationsViewProps {
  items: CollectionItem[];
  currency: CurrencyCode;
  onViewLocationContents: (location: string) => void;
  onOpenLocationQr: (location: string) => void;
  onOpenScanner: () => void;
  suppressPrintSheet?: boolean;
}

export function LocationsView({
  items,
  currency,
  onViewLocationContents,
  onOpenLocationQr,
  onOpenScanner,
  suppressPrintSheet = false,
}: LocationsViewProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<LocationSort>('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [customInput, setCustomInput] = useState('');
  const [customLocations, setCustomLocations] = useState<string[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const handleSortFieldChange = (next: LocationSort) => {
    setSortBy(next);
    setSortDir(next === 'name' ? 'asc' : 'desc');
  };

  const { locations, unassignedCount, totalAssignedUnits, totalAssignedValue } = useMemo(() => {
    const map = new Map<
      string,
      { name: string; units: number; itemCount: number; totalValue: number; counts: Map<CollectionType, number>; isCustom?: boolean }
    >();
    let unassigned = 0;
    let assignedUnits = 0;
    let assignedValue = 0;

    for (const item of items) {
      if (item.status === 'sold') continue;
      const loc = (item.location || '').trim();
      const qty = item.quantity || 1;
      if (!loc) {
        unassigned += qty;
        continue;
      }
      const key = loc.toLowerCase();
      const bucket = map.get(key) || {
        name: loc,
        units: 0,
        itemCount: 0,
        totalValue: 0,
        counts: new Map<CollectionType, number>(),
      };
      bucket.units += qty;
      bucket.itemCount += 1;
      bucket.totalValue += item.currentValue * qty;
      bucket.counts.set(item.collectionType, (bucket.counts.get(item.collectionType) || 0) + qty);
      map.set(key, bucket);
      assignedUnits += qty;
      assignedValue += item.currentValue * qty;
    }

    for (const custom of customLocations) {
      const clean = custom.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name: clean,
          units: 0,
          itemCount: 0,
          totalValue: 0,
          counts: new Map<CollectionType, number>(),
          isCustom: true,
        });
      }
    }

    const list: LocationSummary[] = Array.from(map.entries()).map(([key, bucket]) => ({
      key,
      name: bucket.name,
      units: bucket.units,
      itemCount: bucket.itemCount,
      totalValue: bucket.totalValue,
      isCustom: bucket.isCustom,
      breakdown: Array.from(bucket.counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([type, count]) => `${COLLECTION_META[type].label}: ${count}`),
    }));

    return {
      locations: list,
      unassignedCount: unassigned,
      totalAssignedUnits: assignedUnits,
      totalAssignedValue: assignedValue,
    };
  }, [items, customLocations]);

  const filteredLocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? locations.filter(
          (l) =>
            l.name.toLowerCase().includes(q) ||
            l.breakdown.some((b) => b.toLowerCase().includes(q))
        )
      : locations;
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'count') {
        return (a.units - b.units) * mult || a.name.localeCompare(b.name);
      }
      if (sortBy === 'value') {
        return (a.totalValue - b.totalValue) * mult || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * mult;
    });
  }, [locations, search, sortBy, sortDir]);

  // Generate QR code previews for visible locations lazily
  useEffect(() => {
    let cancelled = false;
    const missing = filteredLocations.filter((l) => !qrMap[l.key]);
    if (missing.length === 0) return;

    Promise.all(
      missing.map(async (l) => {
        const payload = buildLocationQrPayload(l.name);
        const dataUrl = await generateLocationQrDataUrl(payload, { width: 260, margin: 2 });
        return [l.key, dataUrl] as const;
      })
    )
      .then((entries) => {
        if (cancelled) return;
        setQrMap((prev) => {
          const next = { ...prev };
          for (const [key, url] of entries) {
            if (url) next[key] = url;
          }
          return next;
        });
      })
      .catch(() => {
        // leave missing thumbnail blank
      });

    return () => {
      cancelled = true;
    };
  }, [filteredLocations, qrMap]);

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allVisibleSelected =
    filteredLocations.length > 0 && filteredLocations.every((l) => selectedKeys.has(l.key));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(filteredLocations.map((l) => l.key)));
    }
  };

  const handleAddCustomLocation = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customInput.trim().replace(/\s+/g, ' ').slice(0, FIELD_LIMITS.location);
    if (!cleaned) return;
    setCustomLocations((prev) =>
      prev.some((p) => p.toLowerCase() === cleaned.toLowerCase()) ? prev : [cleaned, ...prev]
    );
    setCustomInput('');
    onOpenLocationQr(cleaned);
  };

  const handleDownloadOne = async (loc: LocationSummary) => {
    setDownloadingKey(loc.key);
    try {
      await downloadLocationLabelPng(loc.name, loc.units, buildLocationQrPayload(loc.name));
    } finally {
      setDownloadingKey(null);
    }
  };

  const printTargets = useMemo(() => {
    if (selectedKeys.size > 0) {
      return filteredLocations.filter((l) => selectedKeys.has(l.key));
    }
    return filteredLocations;
  }, [filteredLocations, selectedKeys]);

  const handlePrintSheet = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        {/* Header / Summary Banner */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl bg-[#151920] border border-[#252B36] p-5">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5] inline-flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#D99B26]" />
              Storage Locations & QR Labels
            </h2>
            <p className="text-xs text-[#98A2B3] max-w-2xl leading-relaxed">
              Print or download QR labels for shelves, bins, and comic boxes. Scanning a label with your phone camera or the Cache Scanner opens that location and lists everything stored inside.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs font-mono tabular-nums text-[#98A2B3]">
              <span>
                <span className="text-[#F1F3F5] font-semibold">{locations.length}</span> location{locations.length === 1 ? '' : 's'}
              </span>
              <span>
                <span className="text-[#F1F3F5] font-semibold">{totalAssignedUnits.toLocaleString()}</span> assigned item{totalAssignedUnits === 1 ? '' : 's'}
              </span>
              <span>
                <span className="text-[#D99B26] font-semibold">{formatMoney(totalAssignedValue, currency)}</span>
              </span>
              {unassignedCount > 0 && (
                <span className="text-[#667085]">
                  {unassignedCount.toLocaleString()} unassigned
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenScanner}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScanLine className="w-3.5 h-3.5 text-[#D99B26]" />
              Scan Location QR
            </button>
            {printTargets.length > 0 && (
              <button
                type="button"
                onClick={handlePrintSheet}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D99B26] hover:bg-[#E6AC3C] text-[#0D0F12] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {selectedKeys.size > 0
                  ? `Print Selected (${selectedKeys.size})`
                  : `Print All Labels (${printTargets.length})`}
              </button>
            )}
          </div>
        </div>

        {/* Create Label for a New Location */}
        <form
          onSubmit={handleAddCustomLocation}
          className="flex flex-col sm:flex-row sm:items-center gap-2.5 rounded-xl bg-[#151920] border border-[#252B36] p-4"
        >
          <div className="flex-1 min-w-0">
            <label htmlFor="new-location-qr-input" className="sr-only">
              Create QR label for a new storage location
            </label>
            <input
              id="new-location-qr-input"
              type="text"
              maxLength={FIELD_LIMITS.location}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Create a label for a new box, shelf, or bin (e.g. Long Box 4, Office Shelf B)..."
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
            />
          </div>
          <button
            type="submit"
            disabled={!customInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#D99B26]" />
            Generate QR Label
          </button>
        </form>

        {/* Search, Sort & Selection Toolbar */}
        {locations.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-1 flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter storage locations..."
                  className="w-full pl-9 pr-3.5 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                />
              </div>

              <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#151920] border border-[#252B36]">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#98A2B3] shrink-0" />
                <select
                  value={sortBy}
                  onChange={(e) => handleSortFieldChange(e.target.value as LocationSort)}
                  aria-label="Sort storage locations"
                  className="bg-transparent text-xs font-medium text-[#F1F3F5] focus:outline-none"
                >
                  <option value="name" className="bg-[#151920]">Name</option>
                  <option value="count" className="bg-[#151920]">Item Count</option>
                  <option value="value" className="bg-[#151920]">Value</option>
                </select>
                <SortDirectionButton
                  direction={sortDir}
                  onToggle={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  ascLabel={sortBy === 'name' ? 'A–Z' : sortBy === 'count' ? 'Fewest first' : 'Lowest first'}
                  descLabel={sortBy === 'name' ? 'Z–A' : sortBy === 'count' ? 'Most first' : 'Highest first'}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="px-3 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#D99B26]/60 transition-colors cursor-pointer"
              >
                {allVisibleSelected ? 'Clear Selection' : 'Select All'}
              </button>
            </div>
          </div>
        )}

        {/* Location Grid */}
        {locations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-16 px-6 text-center space-y-2">
            <MapPin className="w-8 h-8 text-[#667085] mx-auto" />
            <p className="text-sm font-medium text-[#F1F3F5]">No storage locations assigned yet</p>
            <p className="text-xs text-[#98A2B3] max-w-md mx-auto">
              Assign a Storage Location when editing any item, or type a new box or shelf name above to generate its QR label ahead of time.
            </p>
          </div>
        ) : filteredLocations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-12 text-center text-sm text-[#98A2B3]">
            No locations match &ldquo;{search}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredLocations.map((loc) => {
              const checked = selectedKeys.has(loc.key);
              const qrUrl = qrMap[loc.key];
              return (
                <div
                  key={loc.key}
                  className={`flex flex-col gap-4 rounded-xl bg-[#151920] border p-4 transition-colors ${
                    checked
                      ? 'border-[#D99B26] ring-1 ring-[#D99B26]/40'
                      : 'border-[#252B36] hover:border-[#D99B26]/50'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <button
                      type="button"
                      onClick={() => onOpenLocationQr(loc.name)}
                      title={`Enlarge QR code for ${loc.name}`}
                      className="w-[88px] h-[88px] rounded-lg bg-white p-1.5 shrink-0 flex items-center justify-center border border-[#252B36] hover:ring-2 hover:ring-[#D99B26] transition-shadow cursor-pointer"
                    >
                      {qrUrl ? (
                        <img
                          src={qrUrl}
                          alt={`QR code for ${loc.name}`}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <QrCode className="w-7 h-7 text-[#667085]" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#F1F3F5] leading-snug break-words">
                          {loc.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => toggleSelect(loc.key)}
                          aria-label={checked ? `Deselect ${loc.name}` : `Select ${loc.name} for printing`}
                          className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                            checked
                              ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                              : 'bg-[#0D0F12] border-[#475467] text-transparent hover:border-[#D99B26]'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <p className="font-mono tabular-nums text-xs text-[#98A2B3]">
                        {loc.units.toLocaleString()} item{loc.units === 1 ? '' : 's'}
                        {loc.totalValue > 0 && (
                          <>
                            {' · '}
                            <span className="text-[#D99B26] font-semibold">
                              {formatMoney(loc.totalValue, currency)}
                            </span>
                          </>
                        )}
                      </p>

                      {loc.breakdown.length > 0 ? (
                        <p className="text-[11px] text-[#667085] line-clamp-2">
                          {loc.breakdown.join(' · ')}
                        </p>
                      ) : (
                        <p className="text-[11px] text-[#667085]">
                          Empty label — ready for items
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#1E232C]">
                    <button
                      type="button"
                      onClick={() => onViewLocationContents(loc.name)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D99B26]/15 border border-[#D99B26]/40 text-xs font-medium text-[#E6AC3C] hover:bg-[#D99B26]/25 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      View Contents
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenLocationQr(loc.name)}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#D99B26]" />
                      Label
                    </button>
                    <button
                      type="button"
                      disabled={downloadingKey === loc.key}
                      onClick={() => void handleDownloadOne(loc)}
                      title={`Download PNG label for ${loc.name}`}
                      aria-label={`Download PNG label for ${loc.name}`}
                      className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Print-only multi-up QR sticker sheet */}
      {!suppressPrintSheet && printTargets.length > 0 && (
        <div className="hidden print:block bg-white text-[#0D0F12] p-4">
          <div className="grid grid-cols-3 gap-4">
            {printTargets.map((loc) => (
              <div
                key={`print-${loc.key}`}
                className="border-2 border-[#0D0F12] rounded-lg p-3 text-center break-inside-avoid flex flex-col items-center gap-1.5 bg-white"
              >
                <p className="text-[8px] font-semibold tracking-widest uppercase text-[#475467]">
                  Cache · Storage
                </p>
                {qrMap[loc.key] && (
                  <img
                    src={qrMap[loc.key]}
                    alt={`QR code for ${loc.name}`}
                    className="w-[132px] h-[132px] object-contain"
                  />
                )}
                <p className="text-xs font-bold leading-tight text-[#0D0F12] break-words w-full">
                  {loc.name}
                </p>
                <p className="text-[9px] text-[#475467]">
                  {loc.units.toLocaleString()} item{loc.units === 1 ? '' : 's'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
