import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  GitMerge,
  Layers,
} from 'lucide-react';
import {
  CONDITION_LABELS,
  CollectionItem,
  CurrencyCode,
  STATUS_LABELS,
  formatMoney,
} from '../types';
import {
  ComicGroup,
  ComicGroupMode,
  ComicGroupSort,
  ComicSeriesBucket,
  extractComicIssue,
  extractComicSeries,
  groupComics,
} from '../lib/comicGrouping';
import { CoverArtwork } from './CoverArtwork';

interface ComicsGroupedViewProps {
  items: CollectionItem[];
  mode: Exclude<ComicGroupMode, 'none'>;
  currency: CurrencyCode;
  selectMode: boolean;
  canEdit: boolean;
  selectedIds: Set<string>;
  onSelectItem: (item: CollectionItem) => void;
  onToggleSelectItem: (id: string) => void;
  onToggleSelectMany: (ids: string[], select: boolean) => void;
}

const GROUPS_PAGE_SIZE = 60;

const MODE_META: Record<
  Exclude<ComicGroupMode, 'none'>,
  { label: string; description: string; icon: typeof Layers }
> = {
  title: {
    label: 'By Title',
    description: 'Issues grouped under each series and ordered naturally by issue number.',
    icon: Layers,
  },
  family: {
    label: 'Title Groups',
    description: 'Related series bundled under franchise families like X-Men, Spider-Man, and Superman.',
    icon: FolderKanban,
  },
  crossover: {
    label: 'Crossovers',
    description: 'Multi-title events and storylines. Tag an issue with "crossover: Name" or a crossover custom field to add custom events.',
    icon: GitMerge,
  },
  publisher: {
    label: 'Publishers',
    description: 'Comics organized by publisher with nested series breakdowns.',
    icon: Building2,
  },
};

export function ComicsGroupedView({
  items,
  mode,
  currency,
  selectMode,
  canEdit,
  selectedIds,
  onSelectItem,
  onToggleSelectItem,
  onToggleSelectMany,
}: ComicsGroupedViewProps) {
  const [groupSort, setGroupSort] = useState<ComicGroupSort>('count_desc');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [expandedSeries, setExpandedSeries] = useState<Set<string>>(new Set());
  const [visibleGroupCount, setVisibleGroupCount] = useState(GROUPS_PAGE_SIZE);
  const [showUnassigned, setShowUnassigned] = useState(false);

  const grouped = useMemo(() => groupComics(items, mode, groupSort), [items, mode, groupSort]);

  useEffect(() => {
    setExpandedGroups(new Set());
    setExpandedSeries(new Set());
    setVisibleGroupCount(GROUPS_PAGE_SIZE);
    setShowUnassigned(false);
  }, [mode]);

  const visibleGroups = useMemo(
    () => grouped.groups.slice(0, visibleGroupCount),
    [grouped.groups, visibleGroupCount]
  );
  const remainingGroups = Math.max(0, grouped.groups.length - visibleGroups.length);

  const totalIssuesInGroups = useMemo(
    () => grouped.groups.reduce((sum, g) => sum + g.issueCount, 0),
    [grouped.groups]
  );
  const totalValueInGroups = useMemo(
    () => grouped.groups.reduce((sum, g) => sum + g.totalValue, 0),
    [grouped.groups]
  );

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSeries = (key: string) => {
    setExpandedSeries((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allVisibleExpanded =
    visibleGroups.length > 0 && visibleGroups.every((g) => expandedGroups.has(g.key));

  const toggleExpandVisible = () => {
    if (allVisibleExpanded) {
      setExpandedGroups(new Set());
      setExpandedSeries(new Set());
    } else {
      setExpandedGroups(new Set(visibleGroups.map((g) => g.key)));
    }
  };

  const handleRowClick = (item: CollectionItem) => {
    if (selectMode && canEdit) {
      onToggleSelectItem(item.id);
    } else {
      onSelectItem(item);
    }
  };

  const isAllSelected = (bucketItems: CollectionItem[]) =>
    bucketItems.length > 0 && bucketItems.every((i) => selectedIds.has(i.id));

  const isSomeSelected = (bucketItems: CollectionItem[]) =>
    bucketItems.some((i) => selectedIds.has(i.id)) && !isAllSelected(bucketItems);

  const meta = MODE_META[mode];
  const MetaIcon = meta.icon;
  const usesNestedSeries = mode === 'family' || mode === 'publisher';

  const renderIssueList = (issueItems: CollectionItem[], showSeriesName: boolean) => (
    <div className="divide-y divide-[#1E232C]">
      {issueItems.map((item) => {
        const issueLabel = extractComicIssue(item);
        const seriesName = extractComicSeries(item);
        const isSelected = selectMode && selectedIds.has(item.id);
        return (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            onClick={() => handleRowClick(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleRowClick(item);
              }
            }}
            className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors cursor-pointer ${
              isSelected ? 'bg-[#D99B26]/10' : 'hover:bg-[#1C212A]'
            }`}
          >
            {selectMode && canEdit && (
              <span
                className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center ${
                  isSelected
                    ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                    : 'border-[#667085] text-transparent'
                }`}
              >
                <Check className="w-3 h-3" />
              </span>
            )}
            <div className="w-7 shrink-0 rounded overflow-hidden">
              <CoverArtwork
                title={item.title}
                collectionType="comics"
                coverUrl={item.coverUrl}
                aspect="portrait"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 min-w-0">
                <p className="font-medium text-[#F1F3F5] truncate">
                  {showSeriesName ? item.title : issueLabel ? `#${issueLabel}` : item.title}
                </p>
                {!showSeriesName && item.subtitle ? (
                  <span className="text-xs text-[#667085] truncate hidden sm:inline">
                    {item.subtitle}
                  </span>
                ) : null}
                {showSeriesName && item.subtitle ? (
                  <span className="text-xs text-[#667085] truncate hidden md:inline">
                    {item.subtitle}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-[#98A2B3] truncate">
                {showSeriesName ? seriesName : item.creator || item.publisher || '—'}
                {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                {item.loanedTo ? ` · Loaned (${item.loanedTo})` : item.status !== 'owned' ? ` · ${STATUS_LABELS[item.status]}` : ''}
              </p>
            </div>
            <div className="hidden sm:block text-xs text-[#98A2B3] whitespace-nowrap shrink-0">
              {CONDITION_LABELS[item.condition]}
            </div>
            <div className="text-right font-mono tabular-nums text-xs sm:text-sm font-medium text-[#F1F3F5] whitespace-nowrap shrink-0 w-20">
              {formatMoney(item.currentValue, currency)}
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderSeriesRow = (groupKey: string, bucket: ComicSeriesBucket) => {
    const compositeKey = `${groupKey}::${bucket.key}`;
    const expanded = expandedSeries.has(compositeKey);
    const allSel = isAllSelected(bucket.items);
    const someSel = isSomeSelected(bucket.items);
    const gain = bucket.totalValue - bucket.totalCost;

    return (
      <div key={compositeKey} className="border-t border-[#1E232C] first:border-t-0">
        <div
          className={`flex items-center gap-3 px-4 sm:px-5 py-3 transition-colors ${
            expanded ? 'bg-[#111419]/80' : 'hover:bg-[#1C212A]/80'
          }`}
        >
          {selectMode && canEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelectMany(
                  bucket.items.map((i) => i.id),
                  !allSel
                );
              }}
              aria-label={allSel ? `Deselect all in ${bucket.label}` : `Select all in ${bucket.label}`}
              className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center cursor-pointer ${
                allSel
                  ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                  : someSel
                    ? 'bg-[#D99B26]/30 border-[#D99B26] text-[#0D0F12]'
                    : 'border-[#667085] text-transparent hover:border-[#D99B26]'
              }`}
            >
              <Check className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => toggleSeries(compositeKey)}
            className="flex flex-1 items-center gap-3 min-w-0 text-left cursor-pointer"
          >
            <span className="text-[#667085] shrink-0">
              {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </span>
            <div className="w-8 shrink-0 rounded overflow-hidden">
              <CoverArtwork
                title={bucket.label}
                collectionType="comics"
                coverUrl={bucket.coverUrl}
                aspect="portrait"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm text-[#F1F3F5] truncate">{bucket.label}</p>
              <p className="text-xs text-[#667085] truncate">
                {mode === 'publisher'
                  ? bucket.yearRange || '—'
                  : [bucket.publisher, bucket.yearRange].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
            <div className="text-right shrink-0 space-y-0.5 pl-2">
              <p className="font-mono tabular-nums text-xs sm:text-sm font-medium text-[#F1F3F5]">
                {formatMoney(bucket.totalValue, currency)}
              </p>
              <p className="font-mono tabular-nums text-[11px] text-[#98A2B3]">
                {bucket.issueCount.toLocaleString()} issue{bucket.issueCount === 1 ? '' : 's'}
                {bucket.totalCost > 0 && (
                  <span className={`hidden sm:inline ml-2 ${gain >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {gain >= 0 ? '+' : ''}
                    {formatMoney(gain, currency)}
                  </span>
                )}
              </p>
            </div>
          </button>
        </div>
        {expanded && (
          <div className="bg-[#0D0F12]/55 border-t border-[#1E232C] pl-4 sm:pl-9">
            {renderIssueList(bucket.items, false)}
          </div>
        )}
      </div>
    );
  };

  const renderGroupCard = (group: ComicGroup) => {
    const expanded = expandedGroups.has(group.key);
    const allSel = isAllSelected(group.items);
    const someSel = isSomeSelected(group.items);
    const gain = group.totalValue - group.totalCost;

    return (
      <div
        key={group.key}
        className={`border rounded-xl bg-[#151920] overflow-hidden transition-colors ${
          expanded ? 'border-[#D99B26]/50' : 'border-[#252B36]'
        }`}
      >
        <div
          className={`flex items-center gap-3.5 px-4 sm:px-5 py-3.5 transition-colors ${
            expanded ? 'bg-[#181D26]' : 'hover:bg-[#1C212A]'
          }`}
        >
          {selectMode && canEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSelectMany(
                  group.items.map((i) => i.id),
                  !allSel
                );
              }}
              aria-label={allSel ? `Deselect all in ${group.label}` : `Select all in ${group.label}`}
              className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center cursor-pointer ${
                allSel
                  ? 'bg-[#D99B26] border-[#D99B26] text-[#0D0F12]'
                  : someSel
                    ? 'bg-[#D99B26]/30 border-[#D99B26] text-[#0D0F12]'
                    : 'border-[#667085] text-transparent hover:border-[#D99B26]'
              }`}
            >
              <Check className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => toggleGroup(group.key)}
            aria-expanded={expanded}
            className="flex flex-1 items-center gap-3.5 min-w-0 text-left cursor-pointer"
          >
            <span className={`shrink-0 transition-colors ${expanded ? 'text-[#D99B26]' : 'text-[#667085]'}`}>
              {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </span>
            <div className="w-10 shrink-0 rounded-md overflow-hidden border border-[#252B36]/80">
              <CoverArtwork
                title={group.label}
                collectionType="comics"
                coverUrl={group.coverUrl}
                aspect="portrait"
              />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-sm sm:text-base font-semibold text-[#F1F3F5] truncate">
                {group.label}
              </h3>
              <p className="text-xs text-[#98A2B3] truncate mt-0.5">{group.subtitle || '—'}</p>
            </div>
            <div className="flex items-center gap-4 sm:gap-7 shrink-0">
              <div className="text-right">
                <p className="font-mono tabular-nums text-sm font-semibold text-[#F1F3F5]">
                  {group.issueCount.toLocaleString()}
                </p>
                <p className="text-[11px] text-[#667085]">
                  issue{group.issueCount === 1 ? '' : 's'}
                </p>
              </div>
              <div className="text-right min-w-[78px] sm:min-w-[96px]">
                <p className="font-mono tabular-nums text-sm font-semibold text-[#D99B26]">
                  {formatMoney(group.totalValue, currency)}
                </p>
                {group.totalCost > 0 ? (
                  <p
                    className={`font-mono tabular-nums text-[11px] ${
                      gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {gain >= 0 ? '+' : ''}
                    {formatMoney(gain, currency)}
                  </p>
                ) : (
                  <p className="text-[11px] text-[#667085]">est. value</p>
                )}
              </div>
            </div>
          </button>
        </div>

        {expanded && (
          <div className="border-t border-[#252B36] bg-[#111419]/60">
            {usesNestedSeries
              ? group.seriesBuckets.map((bucket) => renderSeriesRow(group.key, bucket))
              : renderIssueList(group.items, mode === 'crossover')}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header summary bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#151920] border border-[#252B36]">
        <div className="flex items-start gap-2.5 min-w-0">
          <MetaIcon className="w-4 h-4 text-[#D99B26] mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#F1F3F5]">
              {grouped.groups.length.toLocaleString()} {meta.label.toLowerCase()}
              <span className="text-[#667085] font-mono tabular-nums font-normal ml-2">
                {totalIssuesInGroups.toLocaleString()} issue{totalIssuesInGroups === 1 ? '' : 's'}
                {' · '}
                {formatMoney(totalValueInGroups, currency)}
                {mode === 'crossover' && grouped.unassignedCount > 0
                  ? ` · ${grouped.unassignedCount.toLocaleString()} standalone`
                  : ''}
              </span>
            </p>
            <p className="text-[11px] text-[#98A2B3] mt-0.5 leading-relaxed">{meta.description}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36]">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#98A2B3]" />
            <select
              value={groupSort}
              onChange={(e) => setGroupSort(e.target.value as ComicGroupSort)}
              aria-label="Sort comic groups"
              className="bg-transparent text-xs font-medium text-[#F1F3F5] focus:outline-none"
            >
              <option value="count_desc" className="bg-[#151920]">Most Issues</option>
              <option value="value_desc" className="bg-[#151920]">Highest Value</option>
              <option value="name_asc" className="bg-[#151920]">Name A–Z</option>
            </select>
          </div>
          {visibleGroups.length > 0 && (
            <button
              type="button"
              onClick={toggleExpandVisible}
              className="px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#D99B26]/60 transition-colors cursor-pointer"
            >
              {allVisibleExpanded ? 'Collapse all' : 'Expand visible'}
            </button>
          )}
        </div>
      </div>

      {/* Groups list */}
      {grouped.groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-12 px-6 text-center space-y-2">
          <p className="text-sm font-medium text-[#F1F3F5]">
            {mode === 'crossover' ? 'No crossover events detected' : 'No comic groups match your filters'}
          </p>
          <p className="text-xs text-[#98A2B3] max-w-md mx-auto leading-relaxed">
            {mode === 'crossover'
              ? 'Add a tag like "crossover: Age of Apocalypse" or set a crossover custom field on any issues that belong to a shared storyline.'
              : 'Adjust your search terms or active filters to see grouped comics.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">{visibleGroups.map(renderGroupCard)}</div>
      )}

      {remainingGroups > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#252B36]">
          <p className="text-xs text-[#98A2B3] font-mono tabular-nums">
            Showing {visibleGroups.length.toLocaleString()} of {grouped.groups.length.toLocaleString()} groups
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVisibleGroupCount((c) => c + GROUPS_PAGE_SIZE)}
              className="px-4 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
            >
              Show {Math.min(GROUPS_PAGE_SIZE, remainingGroups)} more
            </button>
            {remainingGroups <= 600 && (
              <button
                type="button"
                onClick={() => setVisibleGroupCount(grouped.groups.length)}
                className="px-4 py-2 rounded-lg bg-transparent border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
              >
                Show all
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional standalone / non-crossover issues section */}
      {mode === 'crossover' && grouped.unassignedCount > 0 && (
        <div className="pt-2 border-t border-[#252B36]">
          <button
            type="button"
            onClick={() => setShowUnassigned((v) => !v)}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
          >
            {showUnassigned ? (
              <ChevronDown className="w-3.5 h-3.5 text-[#D99B26]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            {showUnassigned ? 'Hide' : 'Show'} standalone issues not matched to a crossover (
            {grouped.unassignedCount.toLocaleString()})
          </button>

          {showUnassigned && (
            <div className="mt-3 border border-[#252B36] rounded-xl bg-[#151920] overflow-hidden">
              {renderIssueList(grouped.unassignedItems.slice(0, 150), true)}
              {grouped.unassignedItems.length > 150 && (
                <div className="px-4 py-2.5 border-t border-[#252B36] text-xs text-[#667085]">
                  Showing first 150 of {grouped.unassignedItems.length.toLocaleString()} standalone issues. Use search above to narrow down.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
