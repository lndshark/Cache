import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BadgeDollarSign,
  Building2,
  Check,
  CheckSquare,
  Disc3,
  FolderKanban,
  GalleryVerticalEnd,
  GitMerge,
  Heart,
  Layers,
  LayoutGrid,
  List,
  ListPlus,
  ListChecks,
  MapPin,
  Monitor,
  Plus,
  QrCode,
  RotateCw,
  ScanBarcode,
  Search,
  Sparkles,
  Square,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  ALL_COLLECTION_TYPES,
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
import {
  CardEnlargeIconButton,
  CardFlipIconButton,
  FlippableCardArtwork,
  getCardBackCoverUrl,
  hasAnyCardImage,
} from './FlippableCardArtwork';
import { CardImageLightbox } from './CardImageLightbox';
import { ConfirmActionModal } from './ConfirmActionModal';
import { ComicsGroupedView } from './ComicsGroupedView';
import { ComicGroupMode } from '../lib/comicGrouping';
import { getVaultTagStats, itemMatchesTagKeys, normalizeTagKey } from '../lib/tags';
import { CardGroupMode, CardsGroupedView } from './CardsGroupedView';
import { GameGroupMode, GamesGroupedView } from './GamesGroupedView';
import { MusicGroupMode, MusicGroupedView } from './MusicGroupedView';
import { SeriesGroupedView } from './SeriesGroupedView';
import { SortDirection, SortDirectionButton } from './SortDirectionButton';
import { CardChecklistsView } from './CardChecklistsView';
import { ImportedChecklistData } from '../lib/cardImport';
import { getCardTiltHandlers, staggerStyle } from '../lib/tilt';

interface CollectionBrowserProps {
  items: CollectionItem[];
  activeCollection: 'all' | CollectionType;
  enabledCollections?: CollectionType[];
  wishlistOnly?: boolean;
  currency: CurrencyCode;
  viewLayout: ViewLayout;
  canEdit: boolean;
  isSeeding: boolean;
  familyId?: string;
  ownerId?: string;
  isSqlMode?: boolean;
  onViewLayoutChange: (layout: ViewLayout) => void;
  onSelectItem: (item: CollectionItem) => void;
  onSaveItem?: (item: CollectionItem, isNew: boolean) => Promise<void>;
  onBulkSaveItems?: (items: CollectionItem[]) => Promise<void>;
  onOpenAdd: () => void;
  onOpenScanner: () => void;
  onOpenBatchAdd?: () => void;
  onLoadSamples: () => void;
  onBulkDeleteItems?: (ids: string[]) => Promise<void>;
  onSellItems?: (items: CollectionItem[]) => void;
  onClearCollection?: (scope: 'all' | CollectionType, includeCustomFields: boolean) => Promise<void>;
  checklistRevision?: number;
  incomingTcdbChecklist?: { id: number; checklist: ImportedChecklistData } | null;
  onConsumedIncomingChecklist?: () => void;
  incomingSeriesNav?: {
    id: number;
    collectionType: CollectionType;
    series: string;
    fromWishlist?: boolean;
    mode?: 'series' | 'genre' | 'author';
  } | null;
  onConsumedSeriesNav?: () => void;
  incomingMusicNav?: {
    id: number;
    mode: Exclude<MusicGroupMode, 'none'>;
    key: string;
    fromWishlist?: boolean;
  } | null;
  onConsumedMusicNav?: () => void;
  incomingTagNav?: {
    id: number;
    tag: string;
  } | null;
  onConsumedTagNav?: () => void;
  incomingLocationNav?: {
    id: number;
    location: string;
  } | null;
  onConsumedLocationNav?: () => void;
  onOpenLocationQr?: (location: string) => void;
}

type SortKey = 'newest' | 'title' | 'year_desc' | 'value_desc' | 'purchase_desc' | 'rating_desc';

export function CollectionBrowser({
  items,
  activeCollection,
  enabledCollections = ALL_COLLECTION_TYPES,
  wishlistOnly = false,
  currency,
  viewLayout,
  canEdit,
  isSeeding,
  familyId = 'local_vault',
  ownerId = 'local_owner',
  isSqlMode = false,
  onViewLayoutChange,
  onSelectItem,
  onSaveItem,
  onBulkSaveItems,
  onOpenAdd,
  onOpenScanner,
  onOpenBatchAdd,
  onLoadSamples,
  onBulkDeleteItems,
  onSellItems,
  onClearCollection,
  checklistRevision = 0,
  incomingTcdbChecklist,
  onConsumedIncomingChecklist,
  incomingSeriesNav,
  onConsumedSeriesNav,
  incomingMusicNav,
  onConsumedMusicNav,
  incomingTagNav,
  onConsumedTagNav,
  incomingLocationNav,
  onConsumedLocationNav,
  onOpenLocationQr,
}: CollectionBrowserProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ItemStatus | 'loaned'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | CollectionType>('all');
  const [conditionFilter, setConditionFilter] = useState<'all' | ConditionGrade>('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [selectedTagKeys, setSelectedTagKeys] = useState<string[]>([]);
  const [showAllTags, setShowAllTags] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const handleSortFieldChange = (next: SortKey) => {
    setSortBy(next);
    setSortDir(next === 'title' ? 'asc' : 'desc');
  };
  const [comicGroupMode, setComicGroupMode] = useState<ComicGroupMode>('none');
  const [cardGroupMode, setCardGroupMode] = useState<CardGroupMode>('none');
  const [gameGroupMode, setGameGroupMode] = useState<GameGroupMode>('none');
  const [musicGroupMode, setMusicGroupMode] = useState<MusicGroupMode>('none');
  const [seriesGroupMode, setSeriesGroupMode] = useState<'none' | 'series' | 'genre' | 'author'>('none');
  const [pendingGroupRequest, setPendingGroupRequest] = useState<{
    id: number;
    collectionType: CollectionType;
    key: string;
  } | null>(null);
  const PAGE_SIZE = 120;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [flippedCardIds, setFlippedCardIds] = useState<Set<string>>(new Set());
  const [enlargedCardItem, setEnlargedCardItem] = useState<CollectionItem | null>(null);

  // Multi-select & bulk management state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [clearCollectionConfirmOpen, setClearCollectionConfirmOpen] = useState(false);

  const showComicGrouping = activeCollection === 'comics' && !wishlistOnly;
  const isComicsGrouped = showComicGrouping && comicGroupMode !== 'none';
  const showCardGrouping = activeCollection === 'cards' && !wishlistOnly;
  const isCardChecklists = showCardGrouping && cardGroupMode === 'checklists';
  const isCardsGrouped = showCardGrouping && cardGroupMode !== 'none' && cardGroupMode !== 'checklists';
  const showGameGrouping = activeCollection === 'games' && !wishlistOnly;
  const isGamesGrouped = showGameGrouping && gameGroupMode !== 'none';
  const showMusicGrouping = activeCollection === 'music' && !wishlistOnly;
  const isMusicGrouped = showMusicGrouping && musicGroupMode !== 'none';
  const showBookMovieGrouping =
    (activeCollection === 'books' || activeCollection === 'movies') && !wishlistOnly;
  const isBookMovieGrouped = showBookMovieGrouping && seriesGroupMode !== 'none';
  const isAnyGroupedView =
    isComicsGrouped || isCardsGrouped || isGamesGrouped || isMusicGrouped || isBookMovieGrouped;

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeCollection, wishlistOnly, search, statusFilter, typeFilter, conditionFilter, locationFilter, sortBy, sortDir, viewLayout]);

  useEffect(() => {
    // Exit selection mode and clear picks when switching collection/wishlist tabs
    setSelectMode(false);
    setSelectedIds(new Set());
    setSelectedTagKeys([]);
    setShowAllTags(false);
    if (activeCollection !== 'comics' || wishlistOnly) {
      setComicGroupMode('none');
    }
    if (activeCollection !== 'cards' || wishlistOnly) {
      setCardGroupMode('none');
    }
    if (activeCollection !== 'games' || wishlistOnly) {
      setGameGroupMode('none');
    }
    if (activeCollection !== 'music' || wishlistOnly) {
      setMusicGroupMode('none');
    }
    if ((activeCollection !== 'books' && activeCollection !== 'movies') || wishlistOnly) {
      setSeriesGroupMode('none');
    } else if (activeCollection === 'books' && seriesGroupMode === 'genre') {
      setSeriesGroupMode('none');
    } else if (activeCollection === 'movies' && seriesGroupMode === 'author') {
      setSeriesGroupMode('none');
    }
  }, [activeCollection, wishlistOnly]);

  useEffect(() => {
    if (incomingTcdbChecklist && activeCollection === 'cards' && !wishlistOnly) {
      setCardGroupMode('checklists');
    }
  }, [incomingTcdbChecklist, activeCollection, wishlistOnly]);

  useEffect(() => {
    if (!incomingSeriesNav || wishlistOnly) return;
    if (activeCollection !== incomingSeriesNav.collectionType) return;
    const rawSeries = incomingSeriesNav.series.trim();
    if (!rawSeries) {
      onConsumedSeriesNav?.();
      return;
    }
    setSearch('');
    setTypeFilter('all');
    setConditionFilter('all');
    setLocationFilter('all');
    setStatusFilter(incomingSeriesNav.fromWishlist ? 'wishlist' : 'all');

    const col = incomingSeriesNav.collectionType;
    const key = col === 'comics' ? `title:${rawSeries.toLowerCase()}` : rawSeries.toLowerCase();
    if (col === 'games') {
      setGameGroupMode('series');
    } else if (col === 'cards') {
      setCardGroupMode('set');
    } else if (col === 'comics') {
      setComicGroupMode('title');
    } else if (col === 'books' || col === 'movies') {
      setSeriesGroupMode(
        col === 'movies' && incomingSeriesNav.mode === 'genre'
          ? 'genre'
          : col === 'books' && incomingSeriesNav.mode === 'author'
            ? 'author'
            : 'series'
      );
    }
    setPendingGroupRequest({ id: incomingSeriesNav.id, collectionType: col, key });
    onConsumedSeriesNav?.();
  }, [incomingSeriesNav, activeCollection, wishlistOnly, onConsumedSeriesNav]);

  useEffect(() => {
    if (!incomingMusicNav || wishlistOnly) return;
    if (activeCollection !== 'music') return;
    const rawKey = incomingMusicNav.key.trim();
    if (!rawKey) {
      onConsumedMusicNav?.();
      return;
    }
    setSearch('');
    setTypeFilter('all');
    setConditionFilter('all');
    setLocationFilter('all');
    setStatusFilter(incomingMusicNav.fromWishlist ? 'wishlist' : 'all');
    setMusicGroupMode(incomingMusicNav.mode);
    setPendingGroupRequest({
      id: incomingMusicNav.id,
      collectionType: 'music',
      key: rawKey.toLowerCase(),
    });
    onConsumedMusicNav?.();
  }, [incomingMusicNav, activeCollection, wishlistOnly, onConsumedMusicNav]);

  useEffect(() => {
    if (!incomingTagNav) return;
    const key = normalizeTagKey(incomingTagNav.tag);
    if (key) {
      setSearch('');
      setConditionFilter('all');
      setLocationFilter('all');
      setSelectedTagKeys([key]);
      setComicGroupMode('none');
      setCardGroupMode('none');
      setGameGroupMode('none');
      setMusicGroupMode('none');
      setSeriesGroupMode('none');
      setVisibleCount(PAGE_SIZE);
    }
    onConsumedTagNav?.();
  }, [incomingTagNav, onConsumedTagNav]);

  useEffect(() => {
    if (!incomingLocationNav) return;
    const rawLoc = incomingLocationNav.location.trim();
    if (rawLoc) {
      const lower = rawLoc.toLowerCase();
      const matched = items.find(
        (i) => i.location && i.location.trim().toLowerCase() === lower
      )?.location;
      setSearch('');
      setStatusFilter('all');
      setTypeFilter('all');
      setConditionFilter('all');
      setSelectedTagKeys([]);
      setComicGroupMode('none');
      setCardGroupMode('none');
      setGameGroupMode('none');
      setMusicGroupMode('none');
      setSeriesGroupMode('none');
      setLocationFilter(matched || rawLoc);
      setVisibleCount(PAGE_SIZE);
    }
    onConsumedLocationNav?.();
  }, [incomingLocationNav, items, onConsumedLocationNav]);

  useEffect(() => {
    if (typeFilter !== 'all' && !enabledCollections.includes(typeFilter)) {
      setTypeFilter('all');
    }
  }, [typeFilter, enabledCollections]);

  useEffect(() => {
    // Prune any IDs that no longer exist in the current item list
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(items.map((i) => i.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [items]);

  const scopedItems = useMemo(() => {
    if (wishlistOnly) {
      return items.filter(
        (i) => i.status === 'wishlist' && (typeFilter === 'all' || i.collectionType === typeFilter)
      );
    }
    if (activeCollection === 'all') return items;
    return items.filter((i) => i.collectionType === activeCollection);
  }, [items, activeCollection, wishlistOnly, typeFilter]);

  const statusCounts = useMemo(() => {
    let owned = 0;
    let loaned = 0;
    let wishlist = 0;
    let ordered = 0;
    let sold = 0;
    let nonWishlistAll = 0;
    for (const item of scopedItems) {
      if (item.status !== 'wishlist') nonWishlistAll++;
      if (item.loanedTo) loaned++;
      else if (item.status === 'owned') owned++;
      if (item.status === 'wishlist') wishlist++;
      else if (item.status === 'ordered') ordered++;
      else if (item.status === 'sold') sold++;
    }
    return { all: nonWishlistAll, owned, loaned, wishlist, ordered, sold };
  }, [scopedItems]);

  const locations = useMemo(() => {
    const set = new Set<string>();
    scopedItems.forEach((i) => {
      if (i.location) set.add(i.location);
    });
    return Array.from(set).sort();
  }, [scopedItems]);

  const availableTags = useMemo(() => getVaultTagStats(scopedItems), [scopedItems]);

  const toggleTagKey = (key: string) => {
    setSelectedTagKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
    setVisibleCount(PAGE_SIZE);
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedItems.filter((item) => {
      if (!wishlistOnly) {
        if (statusFilter === 'all' && item.status === 'wishlist') return false;
        if (statusFilter === 'loaned' && !item.loanedTo) return false;
        if (statusFilter === 'owned' && (item.status !== 'owned' || Boolean(item.loanedTo))) return false;
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'loaned' &&
          statusFilter !== 'owned' &&
          item.status !== statusFilter
        ) {
          return false;
        }
      }
      if (conditionFilter !== 'all' && item.condition !== conditionFilter) return false;
      if (
        locationFilter !== 'all' &&
        (item.location || '').trim().toLowerCase() !== locationFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (!itemMatchesTagKeys(item, selectedTagKeys)) return false;
      if (q) {
        const hay = [
          item.title,
          item.subtitle,
          item.creator,
          item.publisher,
          item.barcode,
          item.genre,
          item.location,
          typeof item.customFields?.series === 'string' ? item.customFields.series : '',
          typeof item.customFields?.platform === 'string' ? item.customFields.platform : '',
          typeof item.customFields?.style === 'string' ? item.customFields.style : '',
          ...(item.tags || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }) * dir;
      }
      if (sortBy === 'year_desc') {
        const ya = a.releaseYear || 0;
        const yb = b.releaseYear || 0;
        if (!ya && !yb) return 0;
        if (!ya) return 1;
        if (!yb) return -1;
        return (ya - yb) * dir;
      }
      if (sortBy === 'value_desc') return (a.currentValue - b.currentValue) * dir;
      if (sortBy === 'purchase_desc') return (a.purchasePrice - b.purchasePrice) * dir;
      if (sortBy === 'rating_desc') return (a.rating - b.rating) * dir;
      return (a.updatedAt || a.createdAt || '').localeCompare(b.updatedAt || b.createdAt || '') * dir;
    });
  }, [scopedItems, search, statusFilter, conditionFilter, locationFilter, selectedTagKeys, sortBy, sortDir]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

  const flippableVisibleIds = useMemo(
    () => visibleItems.filter((i) => Boolean(getCardBackCoverUrl(i))).map((i) => i.id),
    [visibleItems]
  );
  const allVisibleFlipped =
    flippableVisibleIds.length > 0 && flippableVisibleIds.every((id) => flippedCardIds.has(id));

  const toggleCardFlipped = (id: string) => {
    setFlippedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setCardFlippedState = (id: string, flipped: boolean) => {
    setFlippedCardIds((prev) => {
      const next = new Set(prev);
      if (flipped) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleFlipAllVisible = () => {
    setFlippedCardIds((prev) => {
      const next = new Set(prev);
      if (allVisibleFlipped) {
        for (const id of flippableVisibleIds) next.delete(id);
      } else {
        for (const id of flippableVisibleIds) next.add(id);
      }
      return next;
    });
  };

  const metrics = useMemo(() => {
    const owned = scopedItems.filter((i) => i.status !== 'wishlist' && i.status !== 'sold');
    const totalCount = owned.reduce((acc, i) => acc + (i.quantity || 1), 0);
    const totalTitles = owned.length;
    const totalValue = owned.reduce((acc, i) => acc + i.currentValue * (i.quantity || 1), 0);
    const totalCost = owned.reduce((acc, i) => acc + i.purchasePrice * (i.quantity || 1), 0);
    const loanedCount = scopedItems.filter((i) => Boolean(i.loanedTo)).length;
    const wishlistItems = items.filter((i) => i.status === 'wishlist');
    const wishlistCount = wishlistItems.reduce((acc, i) => acc + (i.quantity || 1), 0);
    const wishlistEstCost = wishlistItems.reduce(
      (acc, i) => acc + (i.currentValue || i.purchasePrice || 0) * (i.quantity || 1),
      0
    );
    const orderedCount = items.filter((i) => i.status === 'ordered').reduce((acc, i) => acc + (i.quantity || 1), 0);
    const vaultOwnedCount = items
      .filter((i) => i.status === 'owned')
      .reduce((acc, i) => acc + (i.quantity || 1), 0);

    // Recent additions (last 30 days by createdAt/updatedAt)
    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const sortedByAdded = [...scopedItems].sort((a, b) =>
      (b.createdAt || b.updatedAt || '').localeCompare(a.createdAt || a.updatedAt || '')
    );
    const recent30Count = scopedItems.filter((i) => {
      const raw = i.createdAt || i.updatedAt;
      if (!raw) return false;
      const ts = Date.parse(raw);
      return Number.isFinite(ts) && ts >= thirtyDaysAgoMs;
    }).length;
    const recentAdditions = sortedByAdded.slice(0, 3);

    return {
      totalCount,
      totalTitles,
      totalValue,
      totalCost,
      gain: totalValue - totalCost,
      loanedCount,
      wishlistCount,
      wishlistEstCost,
      orderedCount,
      vaultOwnedCount,
      recent30Count,
      recentAdditions,
    };
  }, [scopedItems, items]);

  const headingLabel = wishlistOnly
    ? 'Wishlist'
    : activeCollection === 'all'
      ? 'All Collections'
      : COLLECTION_META[activeCollection].label;

  const toggleItemSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectMany = (ids: string[], select: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (select) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const handleCardClick = (item: CollectionItem) => {
    if (selectMode && canEdit) {
      toggleItemSelected(item.id);
    } else {
      onSelectItem(item);
    }
  };

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((i) => i.id)));
    }
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const clearConfirmPhrase =
    wishlistOnly
      ? 'WISHLIST'
      : activeCollection === 'all'
        ? 'DELETE ALL'
        : COLLECTION_META[activeCollection].label.toUpperCase();

  return (
    <div className="space-y-6">
      {/* Summary Statistics Widget (single hairline surface, zero nested cards) */}
      {wishlistOnly ? (
        <div className="border border-[#252B36] rounded-xl bg-[#151920] overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#252B36]">
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">Wishlist Items</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#D99B26] mt-1">
                {metrics.wishlistCount.toLocaleString()}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">Est. Acquisition Cost</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
                {formatMoney(metrics.wishlistEstCost, currency)}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">Recent Additions (30d)</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
                {metrics.recent30Count.toLocaleString()}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">On Order / Owned</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
                {metrics.orderedCount.toLocaleString()}
                <span className="text-base font-normal text-[#667085] mx-1.5">/</span>
                {metrics.vaultOwnedCount.toLocaleString()}
              </p>
            </div>
          </div>
          {metrics.recentAdditions.length > 0 && (
            <div className="px-4 sm:px-5 py-2.5 border-t border-[#252B36] bg-[#111419]/60 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              <span className="text-[#667085] font-medium shrink-0">Latest wishlist additions:</span>
              {metrics.recentAdditions.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectItem(entry)}
                  className="text-[#F1F3F5] hover:text-[#E6AC3C] transition-colors truncate max-w-[220px] cursor-pointer"
                  title={entry.title}
                >
                  {entry.title}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="border border-[#252B36] rounded-xl bg-[#151920] overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#252B36]">
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">Total Items</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
                {metrics.totalCount.toLocaleString()}
              </p>
              <p className="text-[11px] text-[#667085] mt-0.5 font-mono tabular-nums">
                {metrics.totalTitles.toLocaleString()} unique title{metrics.totalTitles === 1 ? '' : 's'}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">Estimated Value</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#D99B26] mt-1">
                {formatMoney(metrics.totalValue, currency)}
              </p>
              <p
                className={`text-[11px] mt-0.5 font-mono tabular-nums ${
                  metrics.gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {metrics.gain >= 0 ? '+' : ''}
                {formatMoney(metrics.gain, currency)} vs. cost
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">Recent Additions</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
                {metrics.recent30Count.toLocaleString()}
              </p>
              <p className="text-[11px] text-[#667085] mt-0.5">
                Added in the last 30 days
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs text-[#98A2B3]">Loaned / Wishlist</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#F1F3F5] mt-1">
                <button
                  type="button"
                  onClick={() => setStatusFilter('loaned')}
                  className="hover:text-[#E6AC3C] cursor-pointer"
                  title="Show loaned items"
                >
                  {metrics.loanedCount}
                </button>
                <span className="text-base font-normal text-[#667085] mx-1.5">/</span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('wishlist')}
                  className="text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
                  title="Show wishlist items"
                >
                  {statusCounts.wishlist}
                </button>
              </p>
              <p className="text-[11px] text-[#667085] mt-0.5">
                Click count to filter view
              </p>
            </div>
          </div>

          {metrics.recentAdditions.length > 0 && (
            <div className="px-4 sm:px-5 py-2.5 border-t border-[#252B36] bg-[#111419]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
                <span className="text-[#667085] font-medium shrink-0">Recently added:</span>
                {metrics.recentAdditions.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onSelectItem(entry)}
                    className="inline-flex items-center gap-1.5 text-[#F1F3F5] hover:text-[#E6AC3C] transition-colors truncate max-w-[240px] cursor-pointer"
                    title={entry.title}
                  >
                    <span className="truncate">{entry.title}</span>
                    {entry.releaseYear ? (
                      <span className="font-mono text-[10px] text-[#667085] shrink-0">
                        {entry.releaseYear}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleSortFieldChange('newest')}
                className="text-[11px] font-medium text-[#D99B26] hover:text-[#E6AC3C] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sort by newest
              </button>
            </div>
          )}
        </div>
      )}

      {/* Quick Status Split Tabs (+ Comics Grouping Switcher) */}
      {!wishlistOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="flex flex-wrap items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg w-fit"
            role="tablist"
            aria-label="Filter items by acquisition status"
          >
            {(
              [
                { id: 'all', label: 'All', count: statusCounts.all },
                { id: 'owned', label: 'Owned', count: statusCounts.owned },
                { id: 'loaned', label: 'Loaned', count: statusCounts.loaned },
                { id: 'wishlist', label: 'Wishlist', count: statusCounts.wishlist },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#D99B26] text-[#0D0F12]'
                      : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                  }`}
                >
                  {tab.id === 'wishlist' && (
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        active ? 'fill-[#0D0F12]' : tab.count > 0 ? 'text-[#D99B26]' : ''
                      }`}
                    />
                  )}
                  {tab.label}
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-[#0D0F12]/75' : 'text-[#667085]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {showComicGrouping && (
            <div
              className="flex flex-wrap items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg w-fit"
              role="tablist"
              aria-label="Group comics view"
            >
              {(
                [
                  { id: 'none', label: 'Issues', icon: LayoutGrid },
                  { id: 'title', label: 'By Title', icon: Layers },
                  { id: 'family', label: 'Title Groups', icon: FolderKanban },
                  { id: 'crossover', label: 'Crossovers', icon: GitMerge },
                  { id: 'publisher', label: 'Publishers', icon: Building2 },
                ] as const
              ).map((tab) => {
                const active = comicGroupMode === tab.id;
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setComicGroupMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#D99B26]/15 text-[#E6AC3C] border border-[#D99B26]/45'
                        : 'text-[#98A2B3] hover:text-[#F1F3F5] border border-transparent'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
          {showCardGrouping && (
            <div
              className="flex flex-wrap items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg w-fit"
              role="tablist"
              aria-label="Group cards view"
            >
              {(
                [
                  { id: 'none', label: 'Cards', icon: LayoutGrid },
                  { id: 'set', label: 'By Set', icon: Layers },
                  { id: 'category', label: 'Categories', icon: FolderKanban },
                  { id: 'publisher', label: 'Manufacturers', icon: Building2 },
                  { id: 'checklists', label: 'Checklists', icon: ListChecks },
                ] as const
              ).map((tab) => {
                const active = cardGroupMode === tab.id;
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCardGroupMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#D99B26]/15 text-[#E6AC3C] border border-[#D99B26]/45'
                        : 'text-[#98A2B3] hover:text-[#F1F3F5] border border-transparent'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
          {showGameGrouping && (
            <div
              className="flex flex-wrap items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg w-fit"
              role="tablist"
              aria-label="Group video games view"
            >
              {(
                [
                  { id: 'none', label: 'Games', icon: LayoutGrid },
                  { id: 'series', label: 'By Series', icon: Layers },
                  { id: 'platform', label: 'By Platform', icon: Monitor },
                ] as const
              ).map((tab) => {
                const active = gameGroupMode === tab.id;
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setGameGroupMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#D99B26]/15 text-[#E6AC3C] border border-[#D99B26]/45'
                        : 'text-[#98A2B3] hover:text-[#F1F3F5] border border-transparent'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
          {showMusicGrouping && (
            <div
              className="flex flex-wrap items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg w-fit"
              role="tablist"
              aria-label="Group music view"
            >
              {(
                [
                  { id: 'none', label: 'Albums', icon: LayoutGrid },
                  { id: 'artist', label: 'By Artist', icon: User },
                  { id: 'style', label: 'By Style', icon: Disc3 },
                  { id: 'genre', label: 'By Genre', icon: Tag },
                ] as const
              ).map((tab) => {
                const active = musicGroupMode === tab.id;
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMusicGroupMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#D99B26]/15 text-[#E6AC3C] border border-[#D99B26]/45'
                        : 'text-[#98A2B3] hover:text-[#F1F3F5] border border-transparent'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
          {showBookMovieGrouping && (
            <div
              className="flex flex-wrap items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg w-fit"
              role="tablist"
              aria-label={`Group ${activeCollection} view`}
            >
              {(activeCollection === 'movies'
                ? ([
                    { id: 'none', label: 'Movies', icon: LayoutGrid },
                    { id: 'series', label: 'By Series', icon: Layers },
                    { id: 'genre', label: 'By Genre', icon: Tag },
                  ] as const)
                : ([
                    { id: 'none', label: 'Books', icon: LayoutGrid },
                    { id: 'series', label: 'By Series', icon: Layers },
                    { id: 'author', label: 'By Author', icon: User },
                  ] as const)
              ).map((tab) => {
                const active = seriesGroupMode === tab.id;
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSeriesGroupMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#D99B26]/15 text-[#E6AC3C] border border-[#D99B26]/45'
                        : 'text-[#98A2B3] hover:text-[#F1F3F5] border border-transparent'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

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

          {wishlistOnly ? (
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | CollectionType)}
              aria-label="Filter wishlist by collection type"
              className="px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              <option value="all">All Types</option>
              {enabledCollections.map((t) => (
                <option key={t} value={t}>
                  {COLLECTION_META[t].label}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ItemStatus | 'loaned')}
              aria-label="Filter by status"
              className="px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              <option value="all">All (Excl. Wishlist)</option>
              <option value="owned">Owned (In Vault)</option>
              <option value="wishlist">Wishlist</option>
              <option value="ordered">Ordered</option>
              <option value="sold">Sold</option>
              <option value="loaned">Loaned Out</option>
            </select>
          )}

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

          {(locations.length > 0 || locationFilter !== 'all') && (
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              aria-label="Filter by location"
              className="px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              <option value="all">All Locations</option>
              {locationFilter !== 'all' &&
                !locations.some((loc) => loc.toLowerCase() === locationFilter.toLowerCase()) && (
                  <option value={locationFilter}>{locationFilter}</option>
                )}
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canEdit && onBulkDeleteItems && scopedItems.length > 0 && (
            <button
              type="button"
              onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectMode
                  ? 'bg-[#D99B26]/15 border-[#D99B26]/70 text-[#E6AC3C]'
                  : 'bg-[#151920] border-[#252B36] text-[#F1F3F5] hover:border-[#D99B26]'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {selectMode ? 'Done' : 'Select'}
            </button>
          )}

          {canEdit && scopedItems.length > 0 && (onClearCollection || (wishlistOnly && onBulkDeleteItems)) && (
            <button
              type="button"
              onClick={() => setClearCollectionConfirmOpen(true)}
              title={wishlistOnly ? 'Clear entire wishlist' : `Delete all ${headingLabel.toLowerCase()} and start over`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-rose-400 hover:border-rose-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {wishlistOnly ? 'Clear Wishlist' : activeCollection === 'all' ? 'Reset Vault' : `Clear ${COLLECTION_META[activeCollection].label}`}
              </span>
            </button>
          )}

          {!isComicsGrouped && !isCardsGrouped && !isCardChecklists && (viewLayout === 'grid' || viewLayout === 'gallery') && flippableVisibleIds.length > 0 && (
            <button
              type="button"
              onClick={toggleFlipAllVisible}
              title={allVisibleFlipped ? 'Show front of all cards' : 'Flip all cards with back scans'}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                allVisibleFlipped
                  ? 'bg-[#D99B26]/15 border-[#D99B26]/70 text-[#E6AC3C]'
                  : 'bg-[#151920] border-[#252B36] text-[#F1F3F5] hover:border-[#D99B26]'
              }`}
            >
              <RotateCw className={`w-3.5 h-3.5 transition-transform duration-300 ${allVisibleFlipped ? 'rotate-180' : ''}`} />
              <span>{allVisibleFlipped ? 'Show Fronts' : 'Flip All'}</span>
            </button>
          )}

          {!isComicsGrouped && (
            <div className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#151920] border border-[#252B36]">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#98A2B3] shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => handleSortFieldChange(e.target.value as SortKey)}
                aria-label="Sort collection"
                className="bg-transparent text-xs font-medium text-[#F1F3F5] focus:outline-none"
              >
                <option value="newest" className="bg-[#151920]">Recently Updated</option>
                <option value="title" className="bg-[#151920]">Title</option>
                <option value="year_desc" className="bg-[#151920]">Release Year</option>
                <option value="value_desc" className="bg-[#151920]">Value</option>
                <option value="purchase_desc" className="bg-[#151920]">Purchase Price</option>
                <option value="rating_desc" className="bg-[#151920]">Rating</option>
              </select>
              <SortDirectionButton
                direction={sortDir}
                onToggle={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                ascLabel={
                  sortBy === 'title'
                    ? 'A–Z'
                    : sortBy === 'year_desc' || sortBy === 'newest'
                      ? 'Oldest first'
                      : 'Lowest first'
                }
                descLabel={
                  sortBy === 'title'
                    ? 'Z–A'
                    : sortBy === 'year_desc' || sortBy === 'newest'
                      ? 'Newest first'
                      : 'Highest first'
                }
              />
            </div>
          )}

          <div
            className="inline-flex items-center p-1 bg-[#151920] border border-[#252B36] rounded-lg"
            role="group"
            aria-label="View layout"
          >
            {(
              isAnyGroupedView
                ? ([
                    { id: 'grid', icon: LayoutGrid, label: 'Grid' },
                    { id: 'list', icon: List, label: 'List' },
                  ] as const)
                : ([
                    { id: 'grid', icon: LayoutGrid, label: 'Grid' },
                    { id: 'list', icon: List, label: 'List' },
                    { id: 'gallery', icon: GalleryVerticalEnd, label: 'Gallery' },
                  ] as const)
            ).map(({ id, icon: Icon, label }) => {
              const isActive = isAnyGroupedView
                ? (viewLayout === 'list' ? 'list' : 'grid') === id
                : viewLayout === id;
              return (
                <button
                  key={id}
                  onClick={() => onViewLayoutChange(id)}
                  title={`${label} view`}
                  aria-label={`${label} view`}
                  aria-pressed={isActive}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#D99B26] text-[#0D0F12]'
                      : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Filterable Tag Pills */}
      {(availableTags.length > 0 || selectedTagKeys.length > 0) && !isCardChecklists && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter by tag"
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#667085] mr-1 shrink-0">
            <Tag className="w-3 h-3 text-[#D99B26]" />
            Tags
          </span>
          {(() => {
            const DEFAULT_VISIBLE = 14;
            const visibleTags = showAllTags
              ? availableTags
              : availableTags.filter(
                  (t, idx) => idx < DEFAULT_VISIBLE || selectedTagKeys.includes(t.key)
                );
            const hiddenCount = Math.max(0, availableTags.length - visibleTags.length);
            return (
              <>
                {visibleTags.map((entry) => {
                  const active = selectedTagKeys.includes(entry.key);
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleTagKey(entry.key)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#D99B26]/15 border-[#D99B26] text-[#E6AC3C]'
                          : 'bg-[#151920] border-[#252B36] text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#3A4352]'
                      }`}
                    >
                      <span>{entry.tag}</span>
                      <span
                        className={`font-mono tabular-nums text-[10px] ${
                          active ? 'text-[#E6AC3C]/80' : 'text-[#667085]'
                        }`}
                      >
                        {entry.count}
                      </span>
                    </button>
                  );
                })}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTags(true)}
                    className="px-2.5 py-1 rounded-full text-xs text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                  >
                    +{hiddenCount} more
                  </button>
                )}
                {showAllTags && availableTags.length > DEFAULT_VISIBLE && (
                  <button
                    type="button"
                    onClick={() => setShowAllTags(false)}
                    className="px-2.5 py-1 rounded-full text-xs text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                  >
                    Show less
                  </button>
                )}
                {selectedTagKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTagKeys([])}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Clear tags
                  </button>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Multi-Select Bulk Action Bar */}
      {selectMode && canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#151920] border border-[#D99B26]/50 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-mono tabular-nums font-semibold text-[#E6AC3C]">
              {selectedIds.size.toLocaleString()} selected
            </span>
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="inline-flex items-center gap-1.5 text-[#F1F3F5] hover:text-[#E6AC3C] cursor-pointer"
            >
              {allFilteredSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-[#D99B26]" />
              ) : (
                <Square className="w-3.5 h-3.5 text-[#98A2B3]" />
              )}
              {allFilteredSelected
                ? 'Deselect all'
                : `Select all matching (${filteredItems.length.toLocaleString()})`}
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
              >
                Clear selection
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSellItems && !wishlistOnly && (
              <button
                type="button"
                disabled={
                  selectedIds.size === 0 ||
                  !items.some((item) => selectedIds.has(item.id) && item.status !== 'wishlist')
                }
                onClick={() => {
                  const chosen = items.filter(
                    (item) => selectedIds.has(item.id) && item.status !== 'wishlist'
                  );
                  if (chosen.length === 0) return;
                  onSellItems(chosen);
                  exitSelectMode();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <BadgeDollarSign className="w-3.5 h-3.5" />
                {(() => {
                  const sellableCount = items.filter(
                    (item) => selectedIds.has(item.id) && item.status !== 'wishlist'
                  ).length;
                  return sellableCount > 1
                    ? `Sell Lot (${sellableCount.toLocaleString()})`
                    : `Sell (${sellableCount.toLocaleString()})`;
                })()}
              </button>
            )}
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={() => setBulkDeleteConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Selected ({selectedIds.size.toLocaleString()})
            </button>
            <button
              type="button"
              onClick={exitSelectMode}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Done
            </button>
          </div>
        </div>
      )}

      {/* Active Storage Location Contents Banner */}
      {locationFilter !== 'all' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#151920] border border-[#D99B26]/45">
          <div className="flex items-center gap-2.5 min-w-0">
            <MapPin className="w-4 h-4 text-[#D99B26] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F1F3F5] truncate">
                Storage Location: {locationFilter}
              </p>
              <p className="text-[11px] text-[#98A2B3] font-mono tabular-nums">
                {filteredItems.reduce((sum, i) => sum + (i.quantity || 1), 0).toLocaleString()} item
                {filteredItems.reduce((sum, i) => sum + (i.quantity || 1), 0) === 1 ? '' : 's'}
                {' · '}
                {formatMoney(
                  filteredItems.reduce((sum, i) => sum + i.currentValue * (i.quantity || 1), 0),
                  currency
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenLocationQr && (
              <button
                type="button"
                onClick={() => onOpenLocationQr(locationFilter)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 text-[#D99B26]" />
                QR Label
              </button>
            )}
            <button
              type="button"
              onClick={() => setLocationFilter('all')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Checklists View (available even before cards exist in the vault) */}
      {isCardChecklists && onSaveItem ? (
        <CardChecklistsView
          items={items}
          familyId={familyId}
          ownerId={ownerId}
          currency={currency}
          canEdit={canEdit}
          isSqlMode={isSqlMode}
          refreshRevision={checklistRevision}
          onSaveCardItem={onSaveItem}
          onBulkSaveCardItems={onBulkSaveItems}
          onDeleteCardItems={onBulkDeleteItems}
          onSelectItem={onSelectItem}
          incomingTcdbChecklist={incomingTcdbChecklist}
          onConsumedIncomingChecklist={onConsumedIncomingChecklist}
        />
      ) : /* Empty State */
      scopedItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-16 px-6 text-center space-y-5">
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">
              {wishlistOnly
                ? 'Your wishlist is empty'
                : `Your ${activeCollection === 'all' ? 'vault' : COLLECTION_META[activeCollection].label.toLowerCase()} shelf is empty`}
            </h3>
            <p className="text-sm text-[#98A2B3] leading-relaxed">
              {wishlistOnly
                ? 'Track books, movies, comics, music, and games you want to acquire separately from owned and loaned items.'
                : 'Add your first item manually, scan a barcode to fetch metadata automatically, or load an archival sample set to explore all views and reports.'}
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={onOpenAdd}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
              >
                {wishlistOnly ? <Heart className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {wishlistOnly ? 'Add Wishlist Item' : 'Add First Item'}
              </button>
              <button
                onClick={onOpenScanner}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer"
              >
                <ScanBarcode className="w-4 h-4 text-[#D99B26]" />
                Scan Barcode
              </button>
              {onOpenBatchAdd && (
                <button
                  onClick={onOpenBatchAdd}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer"
                >
                  <ListPlus className="w-4 h-4 text-[#D99B26]" />
                  Batch Add
                </button>
              )}
              {!wishlistOnly && activeCollection === 'all' && (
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
        <div className="rounded-xl border border-[#252B36] bg-[#151920] py-12 px-6 text-center space-y-3">
          <p className="text-sm font-medium text-[#F1F3F5]">No matching items</p>
          <p className="text-xs text-[#98A2B3]">
            {!wishlistOnly && statusFilter === 'all' && statusCounts.wishlist > 0
              ? `No owned items here yet — ${statusCounts.wishlist} item${statusCounts.wishlist === 1 ? ' is' : 's are'} currently on your wishlist.`
              : 'Adjust your search terms or clear active status, condition, and location filters.'}
          </p>
          {!wishlistOnly && statusFilter === 'all' && statusCounts.wishlist > 0 && (
            <button
              type="button"
              onClick={() => setStatusFilter('wishlist')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#E6AC3C] hover:border-[#D99B26] transition-colors cursor-pointer"
            >
              <Heart className="w-3.5 h-3.5" />
              View Wishlist ({statusCounts.wishlist})
            </button>
          )}
        </div>
      ) : isComicsGrouped ? (
        <ComicsGroupedView
          items={filteredItems}
          mode={comicGroupMode as Exclude<ComicGroupMode, 'none'>}
          layout={viewLayout === 'list' ? 'list' : 'grid'}
          currency={currency}
          selectMode={selectMode}
          canEdit={canEdit}
          selectedIds={selectedIds}
          initialGroupRequest={
            pendingGroupRequest?.collectionType === 'comics' ? pendingGroupRequest : null
          }
          onConsumedGroupRequest={() => setPendingGroupRequest(null)}
          onSelectItem={onSelectItem}
          onToggleSelectItem={toggleItemSelected}
          onToggleSelectMany={toggleSelectMany}
        />
      ) : isCardsGrouped ? (
        <CardsGroupedView
          items={filteredItems}
          mode={cardGroupMode as Exclude<CardGroupMode, 'none' | 'checklists'>}
          layout={viewLayout === 'list' ? 'list' : 'grid'}
          currency={currency}
          initialGroupRequest={
            pendingGroupRequest?.collectionType === 'cards' ? pendingGroupRequest : null
          }
          onConsumedGroupRequest={() => setPendingGroupRequest(null)}
          onSelectItem={onSelectItem}
        />
      ) : isGamesGrouped ? (
        <GamesGroupedView
          items={filteredItems}
          mode={gameGroupMode as Exclude<GameGroupMode, 'none'>}
          layout={viewLayout === 'list' ? 'list' : 'grid'}
          currency={currency}
          selectMode={selectMode}
          canEdit={canEdit}
          selectedIds={selectedIds}
          initialGroupRequest={
            pendingGroupRequest?.collectionType === 'games' ? pendingGroupRequest : null
          }
          onConsumedGroupRequest={() => setPendingGroupRequest(null)}
          onSelectItem={onSelectItem}
          onToggleSelectItem={toggleItemSelected}
        />
      ) : isMusicGrouped ? (
        <MusicGroupedView
          items={filteredItems}
          mode={musicGroupMode as Exclude<MusicGroupMode, 'none'>}
          layout={viewLayout === 'list' ? 'list' : 'grid'}
          currency={currency}
          selectMode={selectMode}
          canEdit={canEdit}
          selectedIds={selectedIds}
          initialGroupRequest={
            pendingGroupRequest?.collectionType === 'music' ? pendingGroupRequest : null
          }
          onConsumedGroupRequest={() => setPendingGroupRequest(null)}
          onSelectItem={onSelectItem}
          onToggleSelectItem={toggleItemSelected}
        />
      ) : isBookMovieGrouped ? (
        <SeriesGroupedView
          items={filteredItems}
          collectionType={activeCollection as 'books' | 'movies'}
          mode={
            activeCollection === 'movies' && seriesGroupMode === 'genre'
              ? 'genre'
              : activeCollection === 'books' && seriesGroupMode === 'author'
                ? 'author'
                : 'series'
          }
          layout={viewLayout === 'list' ? 'list' : 'grid'}
          currency={currency}
          selectMode={selectMode}
          canEdit={canEdit}
          selectedIds={selectedIds}
          initialGroupRequest={
            pendingGroupRequest?.collectionType === activeCollection ? pendingGroupRequest : null
          }
          onConsumedGroupRequest={() => setPendingGroupRequest(null)}
          onSelectItem={onSelectItem}
          onToggleSelectItem={toggleItemSelected}
        />
      ) : viewLayout === 'grid' ? (
        /* Grid View */
        <div
          key={`grid-${activeCollection}-${wishlistOnly ? 'w' : 'a'}-${sortBy}-${sortDir}`}
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5"
        >
          {visibleItems.map((item, idx) => {
            const isSelected = selectMode && selectedIds.has(item.id);
            const isFlipped = flippedCardIds.has(item.id);
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                style={staggerStyle(idx, 18)}
                {...getCardTiltHandlers(7, -4, 1.018)}
                onClick={() => handleCardClick(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardClick(item);
                  }
                }}
                aria-pressed={selectMode ? isSelected : undefined}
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
                <FlippableCardArtwork
                  item={item}
                  aspect="portrait"
                  flipped={isFlipped}
                />
                <div className="p-3.5 space-y-1 flex-1 flex flex-col justify-between">
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-[#98A2B3] truncate">
                        {COLLECTION_META[item.collectionType].singular}
                        {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                        {item.loanedTo ? ' · Loaned' : ''}
                        {item.status === 'wishlist' ? (
                          <span className="text-[#E6AC3C]"> · Wishlist</span>
                        ) : null}
                      </p>
                      {(hasAnyCardImage(item) || getCardBackCoverUrl(item)) && (
                        <div className="flex items-center gap-1 shrink-0">
                          {hasAnyCardImage(item) && (
                            <CardEnlargeIconButton
                              title={item.title}
                              onEnlarge={() => setEnlargedCardItem(item)}
                            />
                          )}
                          {getCardBackCoverUrl(item) && (
                            <CardFlipIconButton
                              title={item.title}
                              flipped={isFlipped}
                              onToggle={() => toggleCardFlipped(item.id)}
                            />
                          )}
                        </div>
                      )}
                    </div>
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
              </div>
            );
          })}
        </div>
      ) : viewLayout === 'gallery' ? (
        /* Gallery View — large cover-forward wall */
        <div
          key={`gallery-${activeCollection}-${wishlistOnly ? 'w' : 'a'}-${sortBy}-${sortDir}`}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {visibleItems.map((item, idx) => {
            const isSelected = selectMode && selectedIds.has(item.id);
            const isFlipped = flippedCardIds.has(item.id);
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                style={staggerStyle(idx, 12)}
                {...getCardTiltHandlers(5, -5, 1.015)}
                onClick={() => handleCardClick(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardClick(item);
                  }
                }}
                aria-pressed={selectMode ? isSelected : undefined}
                className={`vault-card-stagger vault-tilt-card group relative text-left flex flex-col rounded-xl overflow-hidden border cursor-pointer bg-[#151920] focus:outline-none focus:ring-2 focus:ring-[#D99B26]/60 ${
                  isSelected
                    ? 'border-[#D99B26] ring-1 ring-[#D99B26]/60'
                    : 'border-[#252B36] hover:border-[#D99B26]/70'
                }`}
              >
                {selectMode && canEdit && (
                  <span
                    className={`absolute top-3 left-3 z-20 w-6 h-6 rounded-md border flex items-center justify-center shadow ${
                      isSelected
                        ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                        : 'bg-[#0D0F12]/85 border-[#667085] text-transparent'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                  </span>
                )}
                <FlippableCardArtwork
                  item={item}
                  aspect="portrait"
                  flipped={isFlipped}
                />
                <div className="p-4 border-t border-[#1E232C] flex-1 flex flex-col justify-between gap-1.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-[#D99B26] font-medium truncate">
                        {COLLECTION_META[item.collectionType].singular}
                        {item.format ? ` · ${item.format}` : ''}
                        {item.status === 'wishlist' ? ' · Wishlist' : ''}
                      </p>
                      {(hasAnyCardImage(item) || getCardBackCoverUrl(item)) && (
                        <div className="flex items-center gap-1 shrink-0">
                          {hasAnyCardImage(item) && (
                            <CardEnlargeIconButton
                              title={item.title}
                              onEnlarge={() => setEnlargedCardItem(item)}
                            />
                          )}
                          {getCardBackCoverUrl(item) && (
                            <CardFlipIconButton
                              title={item.title}
                              flipped={isFlipped}
                              onToggle={() => toggleCardFlipped(item.id)}
                            />
                          )}
                        </div>
                      )}
                    </div>
                    <h3 className="font-display text-lg font-semibold text-[#F1F3F5] mt-0.5 line-clamp-1">
                      {item.title}
                    </h3>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#98A2B3]">
                    <span className="truncate">{item.creator || '—'}</span>
                    <span className="font-mono tabular-nums text-[#F1F3F5] shrink-0 ml-3">
                      {formatMoney(item.currentValue, currency)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* High-Density List View */
        <div className="overflow-x-auto border border-[#252B36] rounded-xl bg-[#151920]">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-[#252B36] text-xs font-medium text-[#98A2B3]">
                {selectMode && canEdit && (
                  <th className="py-3 pl-4 pr-2 w-10">
                    <button
                      type="button"
                      onClick={toggleSelectAllFiltered}
                      aria-label={allFilteredSelected ? 'Deselect all matching items' : 'Select all matching items'}
                      className={`w-4 h-4 rounded border flex items-center justify-center cursor-pointer ${
                        allFilteredSelected
                          ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                          : 'border-[#667085] text-transparent hover:border-[#D99B26]'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </th>
                )}
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Year</th>
                <th className="py-3 px-3">Condition</th>
                <th className="py-3 px-3">Location</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Value</th>
              </tr>
            </thead>
            <tbody
              key={`list-${activeCollection}-${wishlistOnly ? 'w' : 'a'}-${sortBy}-${sortDir}`}
              className="divide-y divide-[#1E232C] text-sm"
            >
              {visibleItems.map((item, idx) => {
                const isSelected = selectMode && selectedIds.has(item.id);
                return (
                  <tr
                    key={item.id}
                    style={staggerStyle(idx, 20)}
                    onClick={() => handleCardClick(item)}
                    className={`vault-row-stagger vault-row-tilt cursor-pointer ${
                      isSelected ? 'bg-[#D99B26]/10' : 'hover:bg-[#1C212A]'
                    }`}
                  >
                    {selectMode && canEdit && (
                      <td className="py-2.5 pl-4 pr-2 w-10">
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center ${
                            isSelected
                              ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                              : 'border-[#667085] text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                      </td>
                    )}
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
                    <span
                      className={
                        item.loanedTo || item.status === 'wishlist'
                          ? 'text-[#E6AC3C]'
                          : 'text-[#98A2B3]'
                      }
                    >
                      {item.loanedTo ? `Loaned (${item.loanedTo})` : STATUS_LABELS[item.status]}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[#F1F3F5] whitespace-nowrap">
                    {formatMoney(item.currentValue, currency)}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!isComicsGrouped && remainingCount > 0 && (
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

      <ConfirmActionModal
        open={bulkDeleteConfirmOpen}
        title={`Delete ${selectedIds.size.toLocaleString()} selected item${selectedIds.size === 1 ? '' : 's'}?`}
        description="This permanently removes the selected items and any associated loan records. This action cannot be undone."
        confirmLabel={`Delete ${selectedIds.size.toLocaleString()} Item${selectedIds.size === 1 ? '' : 's'}`}
        onCancel={() => setBulkDeleteConfirmOpen(false)}
        onConfirm={async () => {
          if (!onBulkDeleteItems) return;
          await onBulkDeleteItems(Array.from(selectedIds));
          exitSelectMode();
        }}
      />

      <ConfirmActionModal
        open={clearCollectionConfirmOpen}
        title={
          wishlistOnly
            ? 'Clear entire wishlist?'
            : activeCollection === 'all'
              ? 'Delete all collections and start over?'
              : `Delete entire ${COLLECTION_META[activeCollection].label} collection?`
        }
        description={
          wishlistOnly
            ? `This permanently deletes all ${scopedItems.length.toLocaleString()} wishlist items shown here. This cannot be undone.`
            : `This permanently deletes all ${scopedItems.length.toLocaleString()} item${scopedItems.length === 1 ? '' : 's'} and linked loan records in ${
                activeCollection === 'all' ? 'every collection' : COLLECTION_META[activeCollection].label
              }. Export a backup first if you may want them later.`
        }
        confirmLabel={
          wishlistOnly
            ? 'Clear Wishlist'
            : activeCollection === 'all'
              ? 'Delete All & Start Over'
              : `Delete ${COLLECTION_META[activeCollection].label}`
        }
        requireText={clearConfirmPhrase}
        optionalCheckboxLabel={
          !wishlistOnly
            ? activeCollection === 'all'
              ? 'Also remove all custom field definitions'
              : `Also remove custom fields scoped to ${COLLECTION_META[activeCollection].label}`
            : undefined
        }
        onCancel={() => setClearCollectionConfirmOpen(false)}
        onConfirm={async ({ checkboxChecked }) => {
          if (wishlistOnly && onBulkDeleteItems) {
            await onBulkDeleteItems(scopedItems.map((i) => i.id));
            exitSelectMode();
            return;
          }
          if (onClearCollection) {
            await onClearCollection(activeCollection, checkboxChecked);
            exitSelectMode();
          }
        }}
      />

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
        initialFlipped={enlargedCardItem ? flippedCardIds.has(enlargedCardItem.id) : false}
        onFlippedChange={(nextFlipped) => {
          if (enlargedCardItem) setCardFlippedState(enlargedCardItem.id, nextFlipped);
        }}
        onClose={() => setEnlargedCardItem(null)}
      />
    </div>
  );
}
