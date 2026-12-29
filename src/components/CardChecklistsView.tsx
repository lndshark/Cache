import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  ExternalLink,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  CardChecklist,
  CardChecklistEntry,
  CollectionItem,
  CurrencyCode,
  formatMoney,
  getSafeTcdbHref,
  isValidTcdbUrl,
  makeSafeId,
} from '../types';
import {
  createLocalChecklist,
  deleteLocalChecklist,
  fetchLocalChecklists,
  scrapeTcdbCardClient,
  scrapeTcdbChecklistClient,
  updateLocalChecklistEntry,
} from '../lib/localSqlClient';
import { ConfirmActionModal } from './ConfirmActionModal';

interface CardChecklistsViewProps {
  items: CollectionItem[];
  familyId: string;
  ownerId: string;
  currency: CurrencyCode;
  canEdit: boolean;
  isSqlMode: boolean;
  onSaveCardItem: (item: CollectionItem, isNew: boolean) => Promise<void>;
  onSelectItem: (item: CollectionItem) => void;
}

const LOCAL_STORAGE_KEY = 'cache_card_checklists_v1';

function loadBrowserChecklists(): CardChecklist[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveBrowserChecklists(lists: CardChecklist[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(lists));
  } catch {
    // ignore storage quota failures
  }
}

function parseManualLinesClient(raw: string): CardChecklistEntry[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 1000);

  return lines.map((line, i) => {
    const parts = line.split(/\s*(?:\t|\s+[-–—]\s+|\s*\|\s*|\s*,\s*)\s*/).filter(Boolean);
    let cardNumber = '';
    let player = '';
    let team = '';
    let notes = '';
    if (parts.length >= 2) {
      const leadMatch = parts[0].match(/^#?([A-Za-z0-9\-./]{1,12})\s+(.+)$/);
      if (leadMatch) {
        cardNumber = leadMatch[1];
        player = leadMatch[2];
        team = parts[1];
        if (parts[2]) notes = parts.slice(2).join(', ');
      } else {
        cardNumber = parts[0].replace(/^#/, '');
        player = parts[1];
        if (parts[2]) team = parts[2];
        if (parts[3]) notes = parts.slice(3).join(', ');
      }
    } else {
      const m = line.match(/^#?([A-Za-z0-9\-./]{1,12})\s+(.+)$/);
      if (m) {
        cardNumber = m[1];
        player = m[2];
      } else {
        player = line;
      }
    }
    return {
      id: makeSafeId('che'),
      checklistId: '',
      cardNumber,
      title: cardNumber ? `${player} #${cardNumber}` : player,
      player,
      team,
      notes,
      tcdbUrl: '',
      frontImageUrl: '',
      backImageUrl: '',
      estimatedValue: 0,
      owned: false,
      itemId: '',
      sortOrder: i,
    };
  });
}

export function CardChecklistsView({
  items,
  familyId,
  ownerId,
  currency,
  canEdit,
  isSqlMode,
  onSaveCardItem,
  onSelectItem,
}: CardChecklistsViewProps) {
  const [checklists, setChecklists] = useState<CardChecklist[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Create checklist modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [tcdbUrl, setTcdbUrl] = useState('');
  const [scraping, setScraping] = useState(false);
  const [savingList, setSavingList] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftPublisher, setDraftPublisher] = useState('');
  const [draftSport, setDraftSport] = useState('');
  const [draftYear, setDraftYear] = useState('');
  const [draftSeriesUrl, setDraftSeriesUrl] = useState('');
  const [draftEntries, setDraftEntries] = useState<
    Array<{
      cardNumber: string;
      title: string;
      player: string;
      team: string;
      notes: string;
      tcdbUrl: string;
      frontImageUrl: string;
      backImageUrl: string;
      estimatedValue: number;
    }>
  >([]);
  const [showManual, setShowManual] = useState(false);
  const [manualText, setManualText] = useState('');
  const [createMsg, setCreateMsg] = useState('');
  const [createErr, setCreateErr] = useState('');

  // Checklist detail filters & busy rows
  const [entrySearch, setEntrySearch] = useState('');
  const [entryFilter, setEntryFilter] = useState<'all' | 'owned' | 'missing'>('all');
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CardChecklist | null>(null);

  const loadLists = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      if (isSqlMode) {
        const lists = await fetchLocalChecklists();
        setChecklists(lists);
      } else {
        setChecklists(loadBrowserChecklists());
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load checklists.');
    } finally {
      setLoading(false);
    }
  }, [isSqlMode]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const activeChecklist = useMemo(
    () => checklists.find((c) => c.id === activeId) || null,
    [checklists, activeId]
  );

  const filteredEntries = useMemo(() => {
    if (!activeChecklist) return [];
    const q = entrySearch.trim().toLowerCase();
    return activeChecklist.entries.filter((e) => {
      if (entryFilter === 'owned' && !e.owned) return false;
      if (entryFilter === 'missing' && e.owned) return false;
      if (!q) return true;
      return [e.cardNumber, e.title, e.player, e.team, e.notes]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [activeChecklist, entrySearch, entryFilter]);

  const resetCreateModal = () => {
    setTcdbUrl('');
    setDraftTitle('');
    setDraftPublisher('');
    setDraftSport('');
    setDraftYear('');
    setDraftSeriesUrl('');
    setDraftEntries([]);
    setShowManual(false);
    setManualText('');
    setCreateMsg('');
    setCreateErr('');
  };

  const handleFetchSeries = async () => {
    const raw = tcdbUrl.trim();
    if (!isValidTcdbUrl(raw)) {
      setCreateErr('Enter a valid tcdb.com series or checklist URL (Checklist.cfm or ViewSet.cfm).');
      return;
    }
    setScraping(true);
    setCreateErr('');
    setCreateMsg('');
    try {
      const scraped = await scrapeTcdbChecklistClient(raw);
      setDraftTitle(scraped.title);
      setDraftPublisher(scraped.publisher);
      setDraftSport(scraped.sport);
      setDraftYear(scraped.releaseYear ? String(scraped.releaseYear) : '');
      setDraftSeriesUrl(scraped.seriesUrl);
      setDraftEntries(scraped.cards);
      setCreateMsg(
        `Found ${scraped.cards.length} card${scraped.cards.length === 1 ? '' : 's'}${
          scraped.truncated ? ' (capped at first 1,000 cards / 5 pages)' : ''
        }. Review below and save.`
      );
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Unable to fetch checklist from TCDB.');
      setShowManual(true);
    } finally {
      setScraping(false);
    }
  };

  const handleSaveChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title) {
      setCreateErr('Enter a title for this checklist.');
      return;
    }
    const useManual = draftEntries.length === 0 && manualText.trim().length > 0;
    if (draftEntries.length === 0 && !useManual) {
      setCreateErr('Fetch a checklist from TCDB or paste card lines manually.');
      return;
    }

    setSavingList(true);
    setCreateErr('');
    try {
      let created: CardChecklist;
      if (isSqlMode) {
        created = await createLocalChecklist({
          title,
          seriesUrl: draftSeriesUrl || (isValidTcdbUrl(tcdbUrl.trim()) ? tcdbUrl.trim() : ''),
          publisher: draftPublisher.trim(),
          sport: draftSport.trim(),
          releaseYear: Number(draftYear) || 0,
          entries: draftEntries.length > 0 ? draftEntries : undefined,
          manualLines: useManual ? manualText : undefined,
        });
        setChecklists((prev) => [created, ...prev]);
      } else {
        const listId = makeSafeId('chk');
        const entries = (draftEntries.length > 0
          ? draftEntries.map((d, i) => ({
              id: makeSafeId('che'),
              checklistId: listId,
              cardNumber: d.cardNumber,
              title: d.title,
              player: d.player,
              team: d.team,
              notes: d.notes,
              tcdbUrl: d.tcdbUrl,
              frontImageUrl: d.frontImageUrl,
              backImageUrl: d.backImageUrl,
              estimatedValue: d.estimatedValue,
              owned: false,
              itemId: '',
              sortOrder: i,
            }))
          : parseManualLinesClient(manualText).map((m) => ({ ...m, checklistId: listId })));

        created = {
          id: listId,
          familyId,
          ownerId,
          title,
          seriesUrl: draftSeriesUrl || (isValidTcdbUrl(tcdbUrl.trim()) ? tcdbUrl.trim() : ''),
          publisher: draftPublisher.trim(),
          sport: draftSport.trim(),
          releaseYear: Number(draftYear) || 0,
          totalCards: entries.length,
          ownedCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          entries,
        };
        const nextLists = [created, ...checklists];
        setChecklists(nextLists);
        saveBrowserChecklists(nextLists);
      }

      setCreateOpen(false);
      resetCreateModal();
      setActiveId(created.id);
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Unable to save checklist.');
    } finally {
      setSavingList(false);
    }
  };

  const findExistingCardItem = (list: CardChecklist, entry: CardChecklistEntry): CollectionItem | undefined => {
    if (entry.itemId) {
      const byId = items.find((i) => i.id === entry.itemId);
      if (byId) return byId;
    }
    return items.find((i) => {
      if (i.collectionType !== 'cards') return false;
      if (entry.tcdbUrl && i.customFields?.tcdbUrl === entry.tcdbUrl) return true;
      const sameSeries =
        String(i.customFields?.series || '').trim().toLowerCase() === list.title.trim().toLowerCase();
      const sameNum =
        entry.cardNumber &&
        String(i.customFields?.cardNumber || '').trim().toLowerCase() === entry.cardNumber.trim().toLowerCase();
      return Boolean(sameSeries && sameNum);
    });
  };

  const persistEntryPatch = async (
    listId: string,
    entryId: string,
    patch: {
      owned: boolean;
      itemId: string;
      frontImageUrl?: string;
      backImageUrl?: string;
      estimatedValue?: number;
    }
  ) => {
    if (isSqlMode) {
      await updateLocalChecklistEntry(listId, entryId, patch);
    }
    setChecklists((prev) => {
      const next = prev.map((list) => {
        if (list.id !== listId) return list;
        const entries = list.entries.map((e) =>
          e.id === entryId
            ? {
                ...e,
                owned: patch.owned,
                itemId: patch.itemId,
                frontImageUrl: patch.frontImageUrl ?? e.frontImageUrl,
                backImageUrl: patch.backImageUrl ?? e.backImageUrl,
                estimatedValue: patch.estimatedValue ?? e.estimatedValue,
              }
            : e
        );
        return {
          ...list,
          entries,
          ownedCount: entries.filter((e) => e.owned).length,
          updatedAt: new Date().toISOString(),
        };
      });
      if (!isSqlMode) saveBrowserChecklists(next);
      return next;
    });
  };

  const handleToggleOwned = async (list: CardChecklist, entry: CardChecklistEntry) => {
    if (!canEdit || busyEntryId) return;
    setBusyEntryId(entry.id);
    setErrorMsg('');
    try {
      const nextOwned = !entry.owned;
      let linkedItemId = entry.itemId || '';

      if (nextOwned) {
        const existing = findExistingCardItem(list, entry);
        if (existing) {
          linkedItemId = existing.id;
        } else {
          const newId = makeSafeId('item');
          const customFields: Record<string, string | number | boolean> = {
            series: list.title,
          };
          if (entry.cardNumber) customFields.cardNumber = entry.cardNumber;
          if (entry.tcdbUrl) customFields.tcdbUrl = entry.tcdbUrl;
          if (entry.backImageUrl) customFields.backCoverUrl = entry.backImageUrl;
          if (entry.team) customFields.team = entry.team;

          const newItem: CollectionItem = {
            id: newId,
            familyId,
            ownerId,
            collectionType: 'cards',
            title: entry.title || `${entry.player || 'Card'}${entry.cardNumber ? ` #${entry.cardNumber}` : ''}`,
            subtitle: entry.team || '',
            creator: entry.player || '',
            publisher: list.publisher || '',
            releaseYear: list.releaseYear || 0,
            format: /\bAU\b|auto/i.test(entry.notes)
              ? 'Autograph'
              : /\bRC\b|rookie/i.test(entry.notes)
                ? 'Rookie Card'
                : 'Base Card',
            genre: list.sport || '',
            condition: 'near_mint',
            status: 'owned',
            purchasePrice: 0,
            currentValue: entry.estimatedValue || 0,
            rating: 0,
            quantity: 1,
            coverUrl: entry.frontImageUrl || '',
            notes: entry.notes || '',
            tags: list.sport ? [list.sport.toLowerCase()] : [],
            customFields,
            metadataSource: entry.tcdbUrl ? 'TCDB' : 'Checklist',
            updatedAt: new Date().toISOString(),
          };
          await onSaveCardItem(newItem, true);
          linkedItemId = newId;
        }
      }

      await persistEntryPatch(list.id, entry.id, { owned: nextOwned, itemId: linkedItemId });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update checklist item.');
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleFetchEntryDetails = async (list: CardChecklist, entry: CardChecklistEntry) => {
    if (!entry.tcdbUrl || busyEntryId) return;
    setBusyEntryId(entry.id);
    setErrorMsg('');
    try {
      const scraped = await scrapeTcdbCardClient(entry.tcdbUrl);
      await persistEntryPatch(list.id, entry.id, {
        owned: entry.owned,
        itemId: entry.itemId,
        frontImageUrl: scraped.frontImageUrl || entry.frontImageUrl,
        backImageUrl: scraped.backImageUrl || entry.backImageUrl,
        estimatedValue: scraped.estimatedValue > 0 ? scraped.estimatedValue : entry.estimatedValue,
      });

      // Also enrich linked collection item if it exists
      const linked = findExistingCardItem(list, entry);
      if (linked && canEdit) {
        const nextCustom = { ...(linked.customFields || {}) };
        if (scraped.backImageUrl && !nextCustom.backCoverUrl) nextCustom.backCoverUrl = scraped.backImageUrl;
        if (scraped.series && !nextCustom.series) nextCustom.series = scraped.series;
        if (scraped.cardNumber && !nextCustom.cardNumber) nextCustom.cardNumber = scraped.cardNumber;
        if (scraped.tcdbUrl && !nextCustom.tcdbUrl) nextCustom.tcdbUrl = scraped.tcdbUrl;
        await onSaveCardItem(
          {
            ...linked,
            coverUrl: linked.coverUrl || scraped.frontImageUrl || '',
            currentValue: scraped.estimatedValue > 0 ? scraped.estimatedValue : linked.currentValue,
            publisher: linked.publisher || scraped.publisher || '',
            genre: linked.genre || scraped.sport || '',
            releaseYear: linked.releaseYear || scraped.releaseYear || 0,
            customFields: nextCustom,
            metadataSource: 'TCDB',
            updatedAt: new Date().toISOString(),
          },
          false
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch card details from TCDB.');
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleDeleteChecklist = async (list: CardChecklist) => {
    try {
      if (isSqlMode) {
        await deleteLocalChecklist(list.id);
      }
      setChecklists((prev) => {
        const next = prev.filter((c) => c.id !== list.id);
        if (!isSqlMode) saveBrowserChecklists(next);
        return next;
      });
      if (activeId === list.id) setActiveId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete checklist.');
    } finally {
      setDeleteTarget(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-[#98A2B3] gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#D99B26]" />
        Loading checklists…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="hover:text-white cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!activeChecklist ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-[#F1F3F5]">Card Checklists</h3>
              <p className="text-xs text-[#98A2B3] mt-0.5">
                Import a series checklist from tcdb.com and check off cards to add them directly to your vault.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  resetCreateModal();
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Checklist
              </button>
            )}
          </div>

          {checklists.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-14 px-6 text-center space-y-3">
              <ListChecks className="w-8 h-8 text-[#667085] mx-auto" />
              <p className="text-sm font-medium text-[#F1F3F5]">No card checklists yet</p>
              <p className="text-xs text-[#98A2B3] max-w-md mx-auto">
                Paste a tcdb.com series or checklist URL to track every card you own and need in a set.
              </p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    resetCreateModal();
                    setCreateOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Create Checklist from TCDB
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {checklists.map((list) => {
                const total = Math.max(list.totalCards, list.entries.length);
                const owned = list.entries.filter((e) => e.owned).length;
                const pct = total > 0 ? Math.round((owned / total) * 100) : 0;
                const href = getSafeTcdbHref(list.seriesUrl);
                return (
                  <div
                    key={list.id}
                    className="rounded-xl bg-[#151920] border border-[#252B36] hover:border-[#D99B26]/60 p-4 flex flex-col justify-between gap-4 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(list.id);
                        setEntrySearch('');
                        setEntryFilter('all');
                      }}
                      className="text-left space-y-2 cursor-pointer"
                    >
                      <h4 className="font-display text-sm font-semibold text-[#F1F3F5] line-clamp-2">
                        {list.title}
                      </h4>
                      <p className="text-xs text-[#98A2B3]">
                        {[list.releaseYear || '', list.publisher, list.sport].filter(Boolean).join(' · ') ||
                          'Trading Card Set'}
                      </p>
                    </button>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="text-[#F1F3F5]">
                          {owned} / {total} owned
                        </span>
                        <span className="text-[#D99B26]">{pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#0D0F12] overflow-hidden border border-[#252B36]">
                        <div
                          className="h-full bg-[#D99B26] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[#98A2B3] hover:text-[#E6AC3C]"
                          >
                            TCDB Set
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-[#667085]">Manual checklist</span>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(list)}
                            aria-label={`Delete ${list.title}`}
                            className="p-1 text-[#667085] hover:text-rose-400 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4">
          {/* Active Checklist Header */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setActiveId(null)}
                className="inline-flex items-center gap-1.5 text-xs text-[#98A2B3] hover:text-[#E6AC3C] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Checklists
              </button>
              <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">
                {activeChecklist.title}
              </h3>
              <p className="text-xs text-[#98A2B3]">
                {[
                  activeChecklist.releaseYear || '',
                  activeChecklist.publisher,
                  activeChecklist.sport,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Card Series Checklist'}
                {getSafeTcdbHref(activeChecklist.seriesUrl) && (
                  <>
                    {' · '}
                    <a
                      href={getSafeTcdbHref(activeChecklist.seriesUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#D99B26] hover:text-[#E6AC3C]"
                    >
                      Open on TCDB
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </>
                )}
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setDeleteTarget(activeChecklist)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-rose-300 hover:border-rose-500/50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Checklist
              </button>
            )}
          </div>

          {/* Completion Bar */}
          {(() => {
            const total = Math.max(activeChecklist.totalCards, activeChecklist.entries.length);
            const owned = activeChecklist.entries.filter((e) => e.owned).length;
            const pct = total > 0 ? Math.round((owned / total) * 100) : 0;
            return (
              <div className="rounded-xl bg-[#151920] border border-[#252B36] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="text-[#F1F3F5]">
                    {owned} owned · {Math.max(0, total - owned)} missing · {total} total
                  </span>
                  <span className="text-[#D99B26] font-semibold">{pct}% Complete</span>
                </div>
                <div className="h-2 rounded-full bg-[#0D0F12] overflow-hidden border border-[#252B36]">
                  <div
                    className="h-full bg-[#D99B26] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })()}

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-[#667085] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={entrySearch}
                onChange={(e) => setEntrySearch(e.target.value)}
                placeholder="Search card #, player, team, notes…"
                className="w-full pl-9 pr-3.5 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg">
              {(['all', 'owned', 'missing'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setEntryFilter(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                    entryFilter === tab
                      ? 'bg-[#D99B26] text-[#0D0F12]'
                      : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {/* Checklist Entries Table */}
          <div className="rounded-xl border border-[#252B36] bg-[#151920] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#252B36] text-[#98A2B3] bg-[#111419]/60">
                  <th className="py-2.5 px-3 w-10">Own</th>
                  <th className="py-2.5 px-3 w-24">#</th>
                  <th className="py-2.5 px-3">Player / Card</th>
                  <th className="py-2.5 px-3 hidden sm:table-cell">Team</th>
                  <th className="py-2.5 px-3 hidden md:table-cell">Notes</th>
                  <th className="py-2.5 px-3 text-right w-24">Value</th>
                  <th className="py-2.5 px-3 text-right w-28">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252B36]/70">
                {filteredEntries.map((entry) => {
                  const busy = busyEntryId === entry.id;
                  const linked = findExistingCardItem(activeChecklist, entry);
                  const entryHref = getSafeTcdbHref(entry.tcdbUrl);
                  return (
                    <tr
                      key={entry.id}
                      className={`hover:bg-[#1C212A]/60 transition-colors ${
                        entry.owned ? 'bg-[#D99B26]/[0.04]' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          disabled={!canEdit || busy}
                          onClick={() => void handleToggleOwned(activeChecklist, entry)}
                          aria-label={`Mark ${entry.title} as ${entry.owned ? 'missing' : 'owned'}`}
                          className="text-[#D99B26] disabled:opacity-50 cursor-pointer"
                        >
                          {busy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : entry.owned ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-[#667085] hover:text-[#F1F3F5]" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#98A2B3]">
                        {entry.cardNumber || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2 min-w-0">
                          {linked ? (
                            <button
                              type="button"
                              onClick={() => onSelectItem(linked)}
                              className="font-medium text-[#F1F3F5] hover:text-[#E6AC3C] text-left cursor-pointer"
                            >
                              {entry.player || entry.title}
                            </button>
                          ) : (
                            <span className={entry.owned ? 'font-medium text-[#F1F3F5]' : 'text-[#D0D5DD]'}>
                              {entry.player || entry.title}
                            </span>
                          )}
                          {entry.owned && linked && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-400 shrink-0">
                              <Check className="w-3 h-3" /> In Vault
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[#98A2B3] hidden sm:table-cell">
                        {entry.team || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#98A2B3] hidden md:table-cell">
                        {entry.notes || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#F1F3F5]">
                        {entry.estimatedValue > 0 ? formatMoney(entry.estimatedValue, currency) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {entryHref && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleFetchEntryDetails(activeChecklist, entry)}
                              title="Fetch card images & value from TCDB"
                              className="text-[#98A2B3] hover:text-[#E6AC3C] disabled:opacity-40 cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {entryHref && (
                            <a
                              href={entryHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open card on TCDB"
                              className="text-[#98A2B3] hover:text-[#E6AC3C]"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredEntries.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#667085]">
                      No cards match your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Checklist Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create card checklist"
        >
          <form
            onSubmit={(e) => void handleSaveChecklist(e)}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-[#151920] border border-[#252B36] rounded-xl p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">New Card Checklist</h3>
                <p className="text-xs text-[#98A2B3] mt-0.5">
                  Paste a tcdb.com series URL to pull its checklist automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#98A2B3]">
                TCDB Series / Checklist URL
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={tcdbUrl}
                  onChange={(e) => setTcdbUrl(e.target.value)}
                  placeholder="https://www.tcdb.com/Checklist.cfm/sid/..."
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                />
                <button
                  type="button"
                  disabled={scraping || !tcdbUrl.trim()}
                  onClick={() => void handleFetchSeries()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {scraping ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
                  ) : (
                    <Search className="w-3.5 h-3.5 text-[#D99B26]" />
                  )}
                  Fetch
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#98A2B3] mb-1">Checklist Title *</label>
                <input
                  type="text"
                  required
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="e.g. 1989 Upper Deck Baseball"
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#98A2B3] mb-1">Manufacturer</label>
                <input
                  type="text"
                  value={draftPublisher}
                  onChange={(e) => setDraftPublisher(e.target.value)}
                  placeholder="Topps, Panini, Upper Deck…"
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1">Category</label>
                  <input
                    type="text"
                    value={draftSport}
                    onChange={(e) => setDraftSport(e.target.value)}
                    placeholder="Baseball"
                    className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1">Year</label>
                  <input
                    type="number"
                    min={0}
                    max={2100}
                    value={draftYear}
                    onChange={(e) => setDraftYear(e.target.value)}
                    placeholder="1989"
                    className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                </div>
              </div>
            </div>

            {draftEntries.length > 0 && (
              <div className="rounded-lg bg-[#0D0F12] border border-[#252B36] p-3 text-xs text-[#98A2B3]">
                Ready to save <span className="font-mono text-[#F1F3F5]">{draftEntries.length}</span> cards.
                Preview: {draftEntries.slice(0, 3).map((c) => c.title).join(', ')}
                {draftEntries.length > 3 ? '…' : ''}
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowManual((v) => !v)}
                className="text-xs text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
              >
                {showManual ? 'Hide manual card list input' : 'Or paste card list manually'}
              </button>
              {showManual && (
                <textarea
                  rows={5}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder={'1 - Ken Griffey Jr. - Seattle Mariners - RC\n2 - Nolan Ryan - Texas Rangers\n3 - Randy Johnson - Montreal Expos - RC'}
                  className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                />
              )}
            </div>

            {createMsg && (
              <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
                {createMsg}
              </p>
            )}
            {createErr && (
              <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                {createErr}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#252B36]">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingList}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 cursor-pointer"
              >
                {savingList && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Checklist
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title="Delete Card Checklist?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.title}" and its checklist entries? Cards already added to your vault will not be deleted.`
            : ''
        }
        confirmLabel="Delete Checklist"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) await handleDeleteChecklist(deleteTarget);
        }}
      />
    </div>
  );
}
