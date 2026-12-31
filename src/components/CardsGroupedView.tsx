import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, LayoutGrid, List } from 'lucide-react';
import { CollectionItem, CurrencyCode, formatMoney } from '../types';
import { CardFlipIconButton, FlippableCardArtwork, getCardBackCoverUrl } from './FlippableCardArtwork';
import { getCardTiltHandlers, staggerStyle } from '../lib/tilt';

export type CardGroupMode = 'none' | 'set' | 'category' | 'publisher' | 'checklists';

interface CardGroup {
  key: string;
  label: string;
  items: CollectionItem[];
  totalValue: number;
  coverUrl?: string;
}

interface CardsGroupedViewProps {
  items: CollectionItem[];
  mode: Exclude<CardGroupMode, 'none' | 'checklists'>;
  layout?: 'grid' | 'list';
  currency: CurrencyCode;
  onSelectItem: (item: CollectionItem) => void;
}

export function CardsGroupedView({ items, mode, layout: controlledLayout, currency, onSelectItem }: CardsGroupedViewProps) {
  const [internalLayout, setInternalLayout] = useState<'grid' | 'list'>('grid');
  const layout = controlledLayout ?? internalLayout;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [flippedIds, setFlippedIds] = useState<Set<string>>(() => new Set());

  const toggleCardFlipped = (id: string) => {
    setFlippedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const groups = useMemo<CardGroup[]>(() => {
    const map = new Map<string, CollectionItem[]>();
    for (const item of items) {
      let label = '';
      if (mode === 'set') {
        label = String(item.customFields?.series || '').trim() || 'Unassigned Set';
      } else if (mode === 'category') {
        label = item.genre?.trim() || 'Uncategorized';
      } else {
        label = item.publisher?.trim() || 'Unknown Manufacturer';
      }
      const list = map.get(label) || [];
      list.push(item);
      map.set(label, list);
    }

    const out: CardGroup[] = [];
    for (const [label, groupItems] of map.entries()) {
      const sorted = [...groupItems].sort((a, b) => {
        const na = Number(String(a.customFields?.cardNumber || '').replace(/[^0-9.]/g, ''));
        const nb = Number(String(b.customFields?.cardNumber || '').replace(/[^0-9.]/g, ''));
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
        return a.title.localeCompare(b.title);
      });
      out.push({
        key: label.toLowerCase(),
        label,
        items: sorted,
        totalValue: sorted.reduce((sum, i) => sum + i.currentValue * (i.quantity || 1), 0),
        coverUrl: sorted.find((i) => i.coverUrl)?.coverUrl,
      });
    }
    return out.sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label));
  }, [items, mode]);

  const toggleGroup = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (groups.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-14 text-center text-sm text-[#98A2B3]">
        No cards to group yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-[#98A2B3] font-mono tabular-nums">
          {groups.length} group{groups.length === 1 ? '' : 's'} · {items.length} card{items.length === 1 ? '' : 's'}
        </p>
        {!controlledLayout && (
          <div className="flex items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg">
            <button
              type="button"
              onClick={() => setInternalLayout('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-md cursor-pointer ${
                layout === 'grid' ? 'bg-[#D99B26] text-[#0D0F12]' : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setInternalLayout('list')}
              aria-label="List view"
              className={`p-1.5 rounded-md cursor-pointer ${
                layout === 'list' ? 'bg-[#D99B26] text-[#0D0F12]' : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {layout === 'grid' ? (
        <div className="space-y-5">
          {groups.map((group) => {
            const isOpen = expanded.has(group.key) || groups.length === 1;
            return (
              <div key={group.key} className="rounded-xl border border-[#252B36] bg-[#151920] overflow-hidden">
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
                    <span className="font-display text-sm font-semibold text-[#F1F3F5] truncate">
                      {group.label}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#98A2B3] shrink-0">
                      {group.items.length} card{group.items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-medium text-[#D99B26] shrink-0">
                    {formatMoney(group.totalValue, currency)}
                  </span>
                </button>
                {isOpen && (
                  <div className="p-4 pt-1 border-t border-[#252B36]/60 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {group.items.map((card, idx) => {
                      const isFlipped = flippedIds.has(card.id);
                      const hasBack = Boolean(getCardBackCoverUrl(card));
                      return (
                        <div
                          key={card.id}
                          role="button"
                          tabIndex={0}
                          style={staggerStyle(idx, 18)}
                          {...getCardTiltHandlers(7, -3, 1.025)}
                          onClick={() => onSelectItem(card)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectItem(card);
                            }
                          }}
                          className="vault-card-stagger vault-tilt-card group rounded-lg text-left space-y-1.5 cursor-pointer focus:outline-none p-1"
                        >
                          <div className="rounded-lg overflow-hidden border border-[#252B36] group-hover:border-[#D99B26] transition-colors">
                            <FlippableCardArtwork
                              item={card}
                              aspect="portrait"
                              flipped={isFlipped}
                            />
                          </div>
                          <p className="text-xs font-medium text-[#F1F3F5] truncate">{card.title}</p>
                          <div className="flex items-center justify-between gap-1.5">
                            <p className="text-[11px] font-mono tabular-nums text-[#98A2B3] truncate">
                              {card.currentValue > 0 ? formatMoney(card.currentValue, currency) : '—'}
                            </p>
                            {hasBack && (
                              <CardFlipIconButton
                                title={card.title}
                                flipped={isFlipped}
                                onToggle={() => toggleCardFlipped(card.id)}
                              />
                            )}
                          </div>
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
            const isOpen = expanded.has(group.key);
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
                    <span className="font-display text-sm font-semibold text-[#F1F3F5] truncate">
                      {group.label}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#98A2B3]">
                      {group.items.length}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-medium text-[#D99B26] shrink-0">
                    {formatMoney(group.totalValue, currency)}
                  </span>
                </button>
                {isOpen && (
                  <div className="divide-y divide-[#252B36]/50 bg-[#111419]/50">
                    {group.items.map((card, idx) => (
                      <button
                        key={card.id}
                        type="button"
                        style={staggerStyle(idx, 20)}
                        onClick={() => onSelectItem(card)}
                        className="vault-row-stagger vault-row-tilt w-full px-6 py-2 flex items-center justify-between gap-4 text-xs hover:bg-[#1C212A]/60 cursor-pointer"
                      >
                        <span className="text-[#F1F3F5] truncate">{card.title}</span>
                        <span className="font-mono tabular-nums text-[#98A2B3] shrink-0">
                          {card.currentValue > 0 ? formatMoney(card.currentValue, currency) : '—'}
                        </span>
                      </button>
                    ))}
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
