import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  Monitor,
} from 'lucide-react';
import {
  CONDITION_LABELS,
  CollectionItem,
  CurrencyCode,
  formatMoney,
} from '../types';
import { CoverArtwork } from './CoverArtwork';
import { getCardTiltHandlers, staggerStyle } from '../lib/tilt';

export type GameGroupMode = 'none' | 'series' | 'platform';
type GameGroupSort = 'count_desc' | 'alpha' | 'value_desc';

interface GameGroup {
  key: string;
  label: string;
  isUnassigned: boolean;
  items: CollectionItem[];
  totalValue: number;
  coverUrl?: string;
}

interface GamesGroupedViewProps {
  items: CollectionItem[];
  mode: Exclude<GameGroupMode, 'none'>;
  layout: 'grid' | 'list';
  currency: CurrencyCode;
  selectMode: boolean;
  canEdit: boolean;
  selectedIds: Set<string>;
  onSelectItem: (item: CollectionItem) => void;
  onToggleSelectItem: (id: string) => void;
}

function getGameSeries(item: CollectionItem): string {
  return typeof item.customFields?.series === 'string' ? item.customFields.series.trim() : '';
}

function getGamePlatform(item: CollectionItem): string {
  return typeof item.customFields?.platform === 'string' ? item.customFields.platform.trim() : '';
}

export function GamesGroupedView({
  items,
  mode,
  layout,
  currency,
  selectMode,
  canEdit,
  selectedIds,
  onSelectItem,
  onToggleSelectItem,
}: GamesGroupedViewProps) {
  const [groupSort, setGroupSort] = useState<GameGroupSort>('count_desc');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const groups = useMemo<GameGroup[]>(() => {
    const map = new Map<string, { label: string; isUnassigned: boolean; items: CollectionItem[] }>();
    const unassignedLabel = mode === 'series' ? 'Standalone / Unassigned' : 'Unassigned Platform';

    for (const item of items) {
      const raw = mode === 'series' ? getGameSeries(item) : getGamePlatform(item);
      const isUnassigned = !raw;
      const label = raw || unassignedLabel;
      const key = isUnassigned ? '__unassigned__' : label.toLowerCase();
      const bucket = map.get(key) || { label, isUnassigned, items: [] };
      bucket.items.push(item);
      map.set(key, bucket);
    }

    const out: GameGroup[] = [];
    for (const [key, bucket] of map.entries()) {
      const sorted = [...bucket.items].sort((a, b) => {
        if (mode === 'series') {
          const ya = a.releaseYear || 9999;
          const yb = b.releaseYear || 9999;
          if (ya !== yb) return ya - yb;
        }
        return a.title.localeCompare(b.title);
      });
      out.push({
        key,
        label: bucket.label,
        isUnassigned: bucket.isUnassigned,
        items: sorted,
        totalValue: sorted.reduce((sum, i) => sum + i.currentValue * (i.quantity || 1), 0),
        coverUrl: sorted.find((i) => i.coverUrl)?.coverUrl,
      });
    }

    return out.sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      if (groupSort === 'alpha') return a.label.localeCompare(b.label);
      if (groupSort === 'value_desc') {
        return b.totalValue - a.totalValue || a.label.localeCompare(b.label);
      }
      return b.items.length - a.items.length || a.label.localeCompare(b.label);
    });
  }, [items, mode, groupSort]);

  useEffect(() => {
    setExpanded(new Set());
  }, [mode]);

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
    if (allExpanded) {
      setExpanded(new Set());
    } else {
      setExpanded(new Set(groups.map((g) => g.key)));
    }
  };

  const handleItemClick = (item: CollectionItem) => {
    if (selectMode && canEdit) {
      onToggleSelectItem(item.id);
    } else {
      onSelectItem(item);
    }
  };

  if (groups.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-14 text-center text-sm text-[#98A2B3]">
        No video games to group yet.
      </div>
    );
  }

  const ModeIcon = mode === 'series' ? Layers : Monitor;
  const noun = mode === 'series' ? 'series' : 'platform';
  const nounPlural = mode === 'series' ? 'series' : 'platforms';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#98A2B3]">
          <ModeIcon className="w-3.5 h-3.5 text-[#D99B26]" />
          <span className="font-mono tabular-nums">
            {groups.length} {groups.length === 1 ? noun : nounPlural} · {items.length} game
            {items.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#667085] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={groupSort}
              onChange={(e) => setGroupSort(e.target.value as GameGroupSort)}
              aria-label="Sort game groups"
              className="pl-7 pr-6 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              <option value="count_desc">Most Games</option>
              <option value="value_desc">Highest Value</option>
              <option value="alpha">A – Z</option>
            </select>
          </div>
          {groups.length > 1 && (
            <button
              type="button"
              onClick={toggleExpandAll}
              className="px-2.5 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#D99B26]/60 transition-colors cursor-pointer"
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}
        </div>
      </div>

      {layout === 'grid' ? (
        <div className="space-y-4">
          {groups.map((group) => {
            const isOpen = expanded.has(group.key) || groups.length === 1;
            return (
              <div
                key={group.key}
                className="rounded-xl border border-[#252B36] bg-[#151920] overflow-hidden"
              >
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
                      {group.items.length} game{group.items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-medium text-[#D99B26] shrink-0">
                    {formatMoney(group.totalValue, currency)}
                  </span>
                </button>

                {isOpen && (
                  <div className="p-4 pt-3 border-t border-[#252B36]/60 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                    {group.items.map((game, idx) => {
                      const isSelected = selectMode && selectedIds.has(game.id);
                      const secondary =
                        mode === 'series'
                          ? [getGamePlatform(game), game.releaseYear || ''].filter(Boolean).join(' · ')
                          : [getGameSeries(game), game.releaseYear || ''].filter(Boolean).join(' · ');
                      return (
                        <div
                          key={game.id}
                          role="button"
                          tabIndex={0}
                          style={staggerStyle(idx, 18)}
                          {...getCardTiltHandlers(7, -3, 1.02)}
                          onClick={() => handleItemClick(game)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleItemClick(game);
                            }
                          }}
                          className={`vault-card-stagger vault-tilt-card group relative rounded-lg text-left space-y-1.5 cursor-pointer focus:outline-none p-1 ${
                            isSelected ? 'ring-1 ring-[#D99B26]' : ''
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
                          <div className="rounded-lg overflow-hidden border border-[#252B36] group-hover:border-[#D99B26] transition-colors">
                            <CoverArtwork
                              title={game.title}
                              creator={game.creator}
                              collectionType="games"
                              coverUrl={game.coverUrl}
                              aspect="portrait"
                            />
                          </div>
                          <p className="text-xs font-medium text-[#F1F3F5] truncate group-hover:text-[#E6AC3C] transition-colors">
                            {game.title}
                          </p>
                          {secondary && (
                            <p className="text-[11px] text-[#98A2B3] truncate">{secondary}</p>
                          )}
                          <p className="text-[11px] font-mono tabular-nums text-[#D99B26]/90 truncate">
                            {game.currentValue > 0 ? formatMoney(game.currentValue, currency) : '—'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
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
                    {group.items.map((game, idx) => {
                      const isSelected = selectMode && selectedIds.has(game.id);
                      const secondaryLabel =
                        mode === 'series' ? getGamePlatform(game) : getGameSeries(game);
                      return (
                        <button
                          key={game.id}
                          type="button"
                          style={staggerStyle(idx, 20)}
                          onClick={() => handleItemClick(game)}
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
                                title={game.title}
                                creator={game.creator}
                                collectionType="games"
                                coverUrl={game.coverUrl}
                                aspect="portrait"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[#F1F3F5] font-medium truncate">{game.title}</p>
                              <p className="text-[11px] text-[#98A2B3] truncate">
                                {[secondaryLabel, game.creator, CONDITION_LABELS[game.condition]]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                            <span className="text-[#667085] hidden sm:inline">
                              {game.releaseYear || '—'}
                            </span>
                            <span className="text-[#98A2B3] min-w-[64px] text-right">
                              {game.currentValue > 0 ? formatMoney(game.currentValue, currency) : '—'}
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
