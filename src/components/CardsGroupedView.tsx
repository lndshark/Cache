import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, LayoutGrid, List } from 'lucide-react';
import { CollectionItem, CurrencyCode, formatMoney } from '../types';
import { CoverArtwork } from './CoverArtwork';
import {
  CardEnlargeIconButton,
  CardFlipIconButton,
  FlippableCardArtwork,
  getCardBackCoverUrl,
  hasAnyCardImage,
} from './FlippableCardArtwork';
import { CardImageLightbox } from './CardImageLightbox';
import { getCardTiltHandlers, staggerStyle } from '../lib/tilt';

export type CardGroupMode = 'none' | 'set' | 'category' | 'publisher' | 'checklists';

interface CardGroup {
  key: string;
  label: string;
  subtitle: string;
  items: CollectionItem[];
  totalValue: number;
  totalCost: number;
  coverUrl?: string;
}

interface CardsGroupedViewProps {
  items: CollectionItem[];
  mode: Exclude<CardGroupMode, 'none' | 'checklists'>;
  layout?: 'grid' | 'list';
  currency: CurrencyCode;
  initialGroupRequest?: { id: number; key: string } | null;
  onConsumedGroupRequest?: () => void;
  onSelectItem: (item: CollectionItem) => void;
}

export function CardsGroupedView({
  items,
  mode,
  layout: controlledLayout,
  currency,
  initialGroupRequest,
  onConsumedGroupRequest,
  onSelectItem,
}: CardsGroupedViewProps) {
  const [internalLayout, setInternalLayout] = useState<'grid' | 'list'>('grid');
  const layout = controlledLayout ?? internalLayout;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [activeGroupKey, setActiveGroupKey] = useState<string | null>(null);
  const [flippedIds, setFlippedIds] = useState<Set<string>>(() => new Set());
  const [enlargedCardItem, setEnlargedCardItem] = useState<CollectionItem | null>(null);
  const lastConsumedId = useRef<number | null>(null);
  const prevModeRef = useRef(mode);

  const toggleCardFlipped = (id: string) => {
    setFlippedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setCardFlippedState = (id: string, flipped: boolean) => {
    setFlippedIds((prev) => {
      const next = new Set(prev);
      if (flipped) next.add(id);
      else next.delete(id);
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
      const years = sorted
        .map((i) => i.releaseYear || 0)
        .filter((y) => y >= 1880 && y <= 2100);
      const yearRange =
        years.length === 0
          ? ''
          : Math.min(...years) === Math.max(...years)
            ? String(Math.min(...years))
            : `${Math.min(...years)}–${Math.max(...years)}`;
      const fallbackSub =
        mode === 'set' ? 'Set' : mode === 'category' ? 'Category' : 'Manufacturer';
      out.push({
        key: label.toLowerCase(),
        label,
        subtitle: yearRange || fallbackSub,
        items: sorted,
        totalValue: sorted.reduce((sum, i) => sum + i.currentValue * (i.quantity || 1), 0),
        totalCost: sorted.reduce((sum, i) => sum + i.purchasePrice * (i.quantity || 1), 0),
        coverUrl: sorted.find((i) => i.coverUrl)?.coverUrl,
      });
    }
    return out.sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label));
  }, [items, mode]);

  const activeGroup = useMemo(
    () => (activeGroupKey ? groups.find((g) => g.key === activeGroupKey) || null : null),
    [groups, activeGroupKey]
  );

  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      setExpanded(new Set());
      setActiveGroupKey(null);
    }
  }, [mode]);

  useEffect(() => {
    if (initialGroupRequest && initialGroupRequest.id !== lastConsumedId.current) {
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

  if (groups.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-14 text-center text-sm text-[#98A2B3]">
        No cards to group yet.
      </div>
    );
  }

  const modeLabel =
    mode === 'set' ? 'By Set' : mode === 'category' ? 'Categories' : 'Manufacturers';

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
                  {activeGroup.items.length.toLocaleString()} card
                  {activeGroup.items.length === 1 ? '' : 's'}
                  {' · '}
                  <span className="text-[#D99B26]">{formatMoney(activeGroup.totalValue, currency)}</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {activeGroup.items.map((card, idx) => {
                const isFlipped = flippedIds.has(card.id);
                const hasBack = Boolean(getCardBackCoverUrl(card));
                return (
                  <div
                    key={card.id}
                    role="button"
                    tabIndex={0}
                    style={staggerStyle(idx, 18)}
                    {...getCardTiltHandlers(7, -3, 1.02)}
                    onClick={() => onSelectItem(card)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectItem(card);
                      }
                    }}
                    className="vault-card-stagger vault-tilt-card group rounded-xl text-left bg-[#151920] border border-[#252B36] hover:border-[#D99B26]/70 overflow-hidden flex flex-col cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#D99B26]/60"
                  >
                    <FlippableCardArtwork item={card} aspect="portrait" flipped={isFlipped} />
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-1.5">
                      <p className="text-xs font-medium text-[#F1F3F5] line-clamp-2 leading-snug group-hover:text-[#E6AC3C] transition-colors">
                        {card.title}
                      </p>
                      <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-[#1E232C]">
                        <p className="text-xs font-mono tabular-nums text-[#D99B26] truncate">
                          {card.currentValue > 0 ? formatMoney(card.currentValue, currency) : '—'}
                        </p>
                        {(hasAnyCardImage(card) || hasBack) && (
                          <div className="flex items-center gap-1 shrink-0">
                            {hasAnyCardImage(card) && (
                              <CardEnlargeIconButton
                                title={card.title}
                                onEnlarge={() => setEnlargedCardItem(card)}
                              />
                            )}
                            {hasBack && (
                              <CardFlipIconButton
                                title={card.title}
                                flipped={isFlipped}
                                onToggle={() => toggleCardFlipped(card.id)}
                              />
                            )}
                          </div>
                        )}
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
                      collectionType="cards"
                      coverUrl={group.coverUrl}
                      aspect="portrait"
                    />
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="text-[11px] text-[#98A2B3] truncate">{group.subtitle || '—'}</p>
                        <h3 className="font-display text-sm font-semibold text-[#F1F3F5] line-clamp-2 leading-snug group-hover:text-[#E6AC3C] transition-colors">
                          {group.label}
                        </h3>
                      </div>
                      <div className="pt-2 border-t border-[#1E232C] flex items-end justify-between gap-2">
                        <div>
                          <p className="font-mono tabular-nums text-xs font-medium text-[#F1F3F5]">
                            {group.items.length.toLocaleString()} card
                            {group.items.length === 1 ? '' : 's'}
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

      <CardImageLightbox
        open={Boolean(enlargedCardItem)}
        title={enlargedCardItem?.title || ''}
        subtitle={
          enlargedCardItem
            ? [enlargedCardItem.creator, enlargedCardItem.releaseYear || ''].filter(Boolean).join(' · ') || undefined
            : undefined
        }
        frontUrl={enlargedCardItem?.coverUrl}
        backUrl={enlargedCardItem ? getCardBackCoverUrl(enlargedCardItem) : undefined}
        initialFlipped={enlargedCardItem ? flippedIds.has(enlargedCardItem.id) : false}
        onFlippedChange={(nextFlipped) => {
          if (enlargedCardItem) setCardFlippedState(enlargedCardItem.id, nextFlipped);
        }}
        onClose={() => setEnlargedCardItem(null)}
      />
    </div>
  );
}
