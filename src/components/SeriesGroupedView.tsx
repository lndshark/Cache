import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  Tag,
  User,
} from 'lucide-react';
import {
  CONDITION_LABELS,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  formatMoney,
} from '../types';
import { CoverArtwork } from './CoverArtwork';
import { SortDirection, SortDirectionButton } from './SortDirectionButton';
import { getCardTiltHandlers, staggerStyle } from '../lib/tilt';

interface SeriesGroup {
  key: string;
  label: string;
  subtitle: string;
  isUnassigned: boolean;
  items: CollectionItem[];
  totalValue: number;
  totalCost: number;
  coverUrl?: string;
}

interface SeriesGroupedViewProps {
  items: CollectionItem[];
  collectionType: Extract<CollectionType, 'books' | 'movies'>;
  mode?: 'series' | 'genre' | 'author';
  layout: 'grid' | 'list';
  currency: CurrencyCode;
  selectMode: boolean;
  canEdit: boolean;
  selectedIds: Set<string>;
  initialGroupRequest?: { id: number; key: string } | null;
  onConsumedGroupRequest?: () => void;
  onSelectItem: (item: CollectionItem) => void;
  onToggleSelectItem: (id: string) => void;
}

type SeriesGroupSort = 'count_desc' | 'alpha' | 'value_desc';

function getItemSeries(item: CollectionItem): string {
  return typeof item.customFields?.series === 'string' ? item.customFields.series.trim() : '';
}

export function getMovieGenres(item: CollectionItem): string[] {
  const raw = (item.genre || '').trim();
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;/]+/)) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

export function getBookAuthors(item: CollectionItem): string[] {
  const raw = (item.creator || '').trim();
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const pushAuthor = (name: string) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  };

  for (const chunk of raw.split(/\s*(?:;|\/|\s&\s|\sand\s)\s*/i)) {
    const trimmedChunk = chunk.trim();
    if (!trimmedChunk) continue;
    const commaParts = trimmedChunk.split(',').map((p) => p.trim()).filter(Boolean);
    // Split on commas only when each entry looks like a full name (avoids splitting "Tolkien, J.R.R.")
    if (commaParts.length >= 2 && commaParts.every((p) => /\S+\s+\S+/.test(p))) {
      for (const p of commaParts) pushAuthor(p);
    } else {
      pushAuthor(trimmedChunk);
    }
  }
  return out;
}

export function SeriesGroupedView({
  items,
  collectionType,
  mode = 'series',
  layout,
  currency,
  selectMode,
  canEdit,
  selectedIds,
  initialGroupRequest,
  onConsumedGroupRequest,
  onSelectItem,
  onToggleSelectItem,
}: SeriesGroupedViewProps) {
  const [groupSort, setGroupSort] = useState<SeriesGroupSort>('count_desc');
  const [groupSortDir, setGroupSortDir] = useState<SortDirection>('desc');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [activeGroupKey, setActiveGroupKey] = useState<string | null>(null);
  const lastConsumedId = useRef<number | null>(null);
  const prevCollectionRef = useRef(collectionType);
  const prevModeRef = useRef(mode);

  const handleGroupSortChange = (next: SeriesGroupSort) => {
    setGroupSort(next);
    setGroupSortDir(next === 'alpha' ? 'asc' : 'desc');
  };

  const singular = collectionType === 'books' ? 'book' : 'movie';
  const plural = collectionType === 'books' ? 'books' : 'movies';

  const groups = useMemo<SeriesGroup[]>(() => {
    const map = new Map<string, { label: string; isUnassigned: boolean; items: CollectionItem[] }>();
    const unassignedLabel =
      mode === 'genre'
        ? 'Unassigned Genre'
        : mode === 'author'
          ? 'Unknown Author'
          : 'Standalone / Unassigned';

    for (const item of items) {
      const labels =
        mode === 'genre'
          ? getMovieGenres(item)
          : mode === 'author'
            ? getBookAuthors(item)
            : (() => {
                const s = getItemSeries(item);
                return s ? [s] : [];
              })();
      if (labels.length === 0) {
        const bucket = map.get('__unassigned__') || {
          label: unassignedLabel,
          isUnassigned: true,
          items: [],
        };
        bucket.items.push(item);
        map.set('__unassigned__', bucket);
      } else {
        for (const label of labels) {
          const key = label.toLowerCase();
          const bucket = map.get(key) || { label, isUnassigned: false, items: [] };
          if (!bucket.items.some((existing) => existing.id === item.id)) {
            bucket.items.push(item);
          }
          map.set(key, bucket);
        }
      }
    }

    const out: SeriesGroup[] = [];
    for (const [key, bucket] of map.entries()) {
      const sorted = [...bucket.items].sort((a, b) => {
        if (mode === 'series' || mode === 'author') {
          const ya = a.releaseYear || 9999;
          const yb = b.releaseYear || 9999;
          if (ya !== yb) return ya - yb;
        }
        return a.title.localeCompare(b.title);
      });
      const years = sorted
        .map((i) => i.releaseYear || 0)
        .filter((y) => y >= 1800 && y <= 2100);
      const yearRange =
        years.length === 0
          ? ''
          : Math.min(...years) === Math.max(...years)
            ? String(Math.min(...years))
            : `${Math.min(...years)}–${Math.max(...years)}`;

      out.push({
        key,
        label: bucket.label,
        subtitle:
          yearRange ||
          (mode === 'genre' ? 'Genre' : mode === 'author' ? 'Author' : 'Series'),
        isUnassigned: bucket.isUnassigned,
        items: sorted,
        totalValue: sorted.reduce((sum, i) => sum + i.currentValue * (i.quantity || 1), 0),
        totalCost: sorted.reduce((sum, i) => sum + i.purchasePrice * (i.quantity || 1), 0),
        coverUrl: sorted.find((i) => i.coverUrl)?.coverUrl,
      });
    }

    const mult = groupSortDir === 'asc' ? 1 : -1;
    return out.sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      if (groupSort === 'alpha') {
        return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) * mult;
      }
      if (groupSort === 'value_desc') {
        return (a.totalValue - b.totalValue) * mult || a.label.localeCompare(b.label);
      }
      return (a.items.length - b.items.length) * mult || a.label.localeCompare(b.label);
    });
  }, [items, groupSort, groupSortDir, mode]);

  const activeGroup = useMemo(
    () => (activeGroupKey ? groups.find((g) => g.key === activeGroupKey) || null : null),
    [groups, activeGroupKey]
  );

  useEffect(() => {
    if (prevCollectionRef.current !== collectionType || prevModeRef.current !== mode) {
      prevCollectionRef.current = collectionType;
      prevModeRef.current = mode;
      setExpanded(new Set());
      setActiveGroupKey(null);
    }
  }, [collectionType, mode]);

  useEffect(() => {
    if (
      initialGroupRequest &&
      initialGroupRequest.id !== lastConsumedId.current
    ) {
      const target = groups.find((g) => g.key === initialGroupRequest.key);
      if (target) {
        lastConsumedId.current = initialGroupRequest.id;
        setActiveGroupKey(target.key);
        setExpanded(new Set([target.key]));
        onConsumedGroupRequest?.();
      }
    }
  }, [initialGroupRequest, groups, onConsumedGroupRequest]);

  useEffect(() => {
    if (activeGroupKey && !activeGroup) {
      setActiveGroupKey(null);
    }
  }, [activeGroupKey, activeGroup]);

  useEffect(() => {
    if (layout === 'list' && activeGroupKey) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add(activeGroupKey);
        return next;
      });
    }
  }, [layout, activeGroupKey]);

  const toggleGroup = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allExpanded = groups.length > 0 && groups.every((g) => expanded.has(g.key));
  const toggleExpandAll = () => {
    if (allExpanded) setExpanded(new Set());
    else setExpanded(new Set(groups.map((g) => g.key)));
  };

  const handleItemClick = (item: CollectionItem) => {
    if (selectMode && canEdit) onToggleSelectItem(item.id);
    else onSelectItem(item);
  };

  if (groups.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-14 text-center text-sm text-[#98A2B3]">
        No {plural} to group yet.
      </div>
    );
  }

  const totalValue = items.reduce((sum, i) => sum + i.currentValue * (i.quantity || 1), 0);
  const ModeIcon = mode === 'genre' ? Tag : mode === 'author' ? User : Layers;
  const modeLabel =
    mode === 'genre' ? 'By Genre' : mode === 'author' ? 'By Author' : 'By Series';
  const groupNoun =
    mode === 'genre'
      ? groups.length === 1
        ? 'genre'
        : 'genres'
      : mode === 'author'
        ? groups.length === 1
          ? 'author'
          : 'authors'
        : 'series';

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#151920] border border-[#252B36]">
        <div className="flex items-start gap-2.5 min-w-0">
          <ModeIcon className="w-4 h-4 text-[#D99B26] mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#F1F3F5]">
              {groups.length.toLocaleString()} {groupNoun}
              <span className="text-[#667085] font-mono tabular-nums font-normal ml-2">
                {items.length.toLocaleString()} {items.length === 1 ? singular : plural}
                {' · '}
                {formatMoney(totalValue, currency)}
              </span>
            </p>
            <p className="text-[11px] text-[#98A2B3] mt-0.5 leading-relaxed">
              {mode === 'genre'
                ? 'Movies grouped by genre (multi-genre movies appear in each).'
                : mode === 'author'
                  ? 'Books grouped by author and ordered chronologically (co-authored books appear under each).'
                  : collectionType === 'books'
                    ? 'Books grouped by series and ordered chronologically.'
                    : 'Movies grouped by collection or series and ordered chronologically.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36]">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#98A2B3] shrink-0" />
            <select
              value={groupSort}
              onChange={(e) => handleGroupSortChange(e.target.value as SeriesGroupSort)}
              aria-label={`Sort ${mode === 'genre' ? 'genre' : mode === 'author' ? 'author' : 'series'} groups`}
              className="bg-transparent text-xs font-medium text-[#F1F3F5] focus:outline-none"
            >
              <option value="count_desc" className="bg-[#151920]">
                {collectionType === 'books' ? 'Book Count' : 'Movie Count'}
              </option>
              <option value="value_desc" className="bg-[#151920]">Value</option>
              <option value="alpha" className="bg-[#151920]">Name</option>
            </select>
            <SortDirectionButton
              direction={groupSortDir}
              onToggle={() => setGroupSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              ascLabel={groupSort === 'alpha' ? 'A–Z' : groupSort === 'count_desc' ? 'Fewest first' : 'Lowest first'}
              descLabel={groupSort === 'alpha' ? 'Z–A' : groupSort === 'count_desc' ? 'Most first' : 'Highest first'}
            />
          </div>
          {layout === 'list' && groups.length > 1 && (
            <button
              type="button"
              onClick={toggleExpandAll}
              className="px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#D99B26]/60 transition-colors cursor-pointer"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}
        </div>
      </div>

      {layout === 'grid' ? (
        activeGroup ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#151920] border border-[#252B36]">
              <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveGroupKey(null)}
                  className="inline-flex items-center gap-1 text-[#98A2B3] hover:text-[#E6AC3C] transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {modeLabel}
                </button>
                <span className="text-[#475467]">/</span>
                <span className="font-display font-semibold text-sm text-[#F1F3F5] truncate">
                  {activeGroup.label}
                </span>
                <span className="font-mono tabular-nums text-[#98A2B3] shrink-0">
                  {activeGroup.items.length.toLocaleString()}{' '}
                  {activeGroup.items.length === 1 ? singular : plural}
                  {' · '}
                  <span className="text-[#D99B26]">{formatMoney(activeGroup.totalValue, currency)}</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
              {activeGroup.items.map((item, idx) => {
                const isSelected = selectMode && selectedIds.has(item.id);
                const secondary = [item.creator, item.releaseYear || ''].filter(Boolean).join(' · ');
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    style={staggerStyle(idx, 18)}
                    {...getCardTiltHandlers(7, -4, 1.018)}
                    onClick={() => handleItemClick(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleItemClick(item);
                      }
                    }}
                    className={`vault-card-stagger vault-tilt-card group relative text-left flex flex-col bg-[#151920] border rounded-xl overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#D99B26]/60 ${
                      isSelected
                        ? 'border-[#D99B26] ring-1 ring-[#D99B26]/60'
                        : 'border-[#252B36] hover:border-[#D99B26]/70'
                    }`}
                  >
                    {selectMode && canEdit && (
                      <span
                        className={`absolute top-2.5 left-2.5 z-20 w-5 h-5 rounded-md border flex items-center justify-center shadow ${
                          isSelected
                            ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                            : 'bg-[#0D0F12]/85 border-[#667085] text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                    <CoverArtwork
                      title={item.title}
                      creator={item.creator}
                      collectionType={collectionType}
                      coverUrl={item.coverUrl}
                      aspect="portrait"
                    />
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="text-[11px] text-[#98A2B3] truncate">{secondary || '—'}</p>
                        <h3 className="font-display text-sm font-semibold text-[#F1F3F5] line-clamp-2 leading-snug group-hover:text-[#E6AC3C] transition-colors">
                          {item.title}
                        </h3>
                      </div>
                      <div className="pt-2 border-t border-[#1E232C] flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#667085] truncate">
                          {CONDITION_LABELS[item.condition]}
                        </span>
                        <span className="font-mono tabular-nums text-xs font-semibold text-[#D99B26] shrink-0">
                          {item.currentValue > 0 ? formatMoney(item.currentValue, currency) : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
            {groups.map((group, idx) => {
              const gain = group.totalValue - group.totalCost;
              return (
                <div
                  key={group.key}
                  style={staggerStyle(idx, 18)}
                  className="vault-card-stagger group relative flex flex-col pt-1.5"
                >
                  {group.items.length > 1 && (
                    <div
                      aria-hidden="true"
                      className="mx-2.5 h-1.5 -mb-0.5 rounded-t-md bg-[#1C212A] border border-b-0 border-[#252B36] group-hover:border-[#D99B26]/40 transition-colors"
                    />
                  )}
                  <div
                    role="button"
                    tabIndex={0}
                    {...getCardTiltHandlers(6, -3, 1.015)}
                    onClick={() => setActiveGroupKey(group.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveGroupKey(group.key);
                      }
                    }}
                    className="vault-tilt-card relative flex-1 flex flex-col text-left bg-[#151920] border border-[#252B36] hover:border-[#D99B26]/70 rounded-xl overflow-hidden transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#D99B26]/60"
                  >
                    <CoverArtwork
                      title={group.label}
                      collectionType={collectionType}
                      coverUrl={group.coverUrl}
                      aspect="portrait"
                    />
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="text-[11px] text-[#98A2B3] truncate">{group.subtitle || '—'}</p>
                        <h3
                          className={`font-display text-sm font-semibold line-clamp-2 leading-snug group-hover:text-[#E6AC3C] transition-colors ${
                            group.isUnassigned ? 'text-[#98A2B3]' : 'text-[#F1F3F5]'
                          }`}
                        >
                          {group.label}
                        </h3>
                      </div>
                      <div className="pt-2 border-t border-[#1E232C] flex items-end justify-between gap-2">
                        <div>
                          <p className="font-mono tabular-nums text-xs font-medium text-[#F1F3F5]">
                            {group.items.length.toLocaleString()}{' '}
                            {group.items.length === 1 ? singular : plural}
                          </p>
                          {group.totalCost > 0 && (
                            <p
                              className={`font-mono tabular-nums text-[10px] ${
                                gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {gain >= 0 ? '+' : ''}
                              {formatMoney(gain, currency)}
                            </p>
                          )}
                        </div>
                        <p className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#D99B26] shrink-0">
                          {formatMoney(group.totalValue, currency)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="rounded-xl border border-[#252B36] bg-[#151920] divide-y divide-[#252B36]">
          {groups.map((group) => {
            const isOpen = expanded.has(group.key) || groups.length === 1;
            return (
              <div key={group.key}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#1C212A]/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-[#D99B26] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#667085] shrink-0" />
                    )}
                    <span
                      className={`font-display text-sm font-semibold truncate ${
                        group.isUnassigned ? 'text-[#98A2B3]' : 'text-[#F1F3F5]'
                      }`}
                    >
                      {group.label}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#98A2B3] shrink-0">
                      {group.items.length}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-medium text-[#D99B26] shrink-0">
                    {formatMoney(group.totalValue, currency)}
                  </span>
                </button>

                {isOpen && (
                  <div className="divide-y divide-[#252B36]/50 bg-[#111419]/50">
                    {group.items.map((item, idx) => {
                      const isSelected = selectMode && selectedIds.has(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          style={staggerStyle(idx, 20)}
                          onClick={() => handleItemClick(item)}
                          className={`vault-row-stagger vault-row-tilt w-full px-5 py-2.5 flex items-center justify-between gap-4 text-left text-xs hover:bg-[#1C212A]/60 cursor-pointer ${
                            isSelected ? 'bg-[#D99B26]/10' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {selectMode && canEdit && (
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                                    : 'bg-[#0D0F12] border-[#667085] text-transparent'
                                }`}
                              >
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                            <div className="w-8 h-11 rounded overflow-hidden border border-[#252B36] shrink-0 bg-[#0D0F12]">
                              <CoverArtwork
                                title={item.title}
                                creator={item.creator}
                                collectionType={collectionType}
                                coverUrl={item.coverUrl}
                                aspect="portrait"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[#F1F3F5] font-medium truncate">{item.title}</p>
                              <p className="text-[11px] text-[#98A2B3] truncate">
                                {[item.creator, item.publisher, CONDITION_LABELS[item.condition]]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                            <span className="text-[#667085] hidden sm:inline">
                              {item.releaseYear || '—'}
                            </span>
                            <span className="text-[#98A2B3] min-w-[64px] text-right">
                              {item.currentValue > 0 ? formatMoney(item.currentValue, currency) : '—'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
