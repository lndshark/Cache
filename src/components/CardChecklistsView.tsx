import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  ClipboardPaste,
  Database,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  Globe,
  Heart,
  ListChecks,
  Loader2,
  MinusSquare,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CardChecklist,
  CardChecklistEntry,
  CollectionItem,
  CurrencyCode,
  formatMoney,
  getSafeCardSourceHref,
  getSafeTcdbHref,
  isValidTcdbUrl,
  makeSafeId,
} from '../types';
import {
  bulkUpdateLocalChecklistEntries,
  createLocalChecklist,
  deleteLocalChecklist,
  fetchLocalChecklists,
  fetchTcgChecklistClient,
  scrapeTcdbCardClient,
  scrapeTcdbChecklistClient,
  searchTcgSetsClient,
  TcgProvider,
  TcgSetSummary,
  updateLocalChecklist,
  updateLocalChecklistEntry,
} from '../lib/localSqlClient';
import {
  ImportedChecklistData,
  ImportedChecklistEntry,
  mergeChecklistEntries,
  parseBookmarkletJson,
  parseTabularChecklistWithMetadata,
  parseTcdbChecklistHtmlClient,
} from '../lib/cardImport';
import { ConfirmActionModal } from './ConfirmActionModal';
import { TcdbCompanionSetup } from './TcdbCompanionPanel';
import {
  doesCardMatchChecklistEntry,
  loadBrowserChecklistsStorage,
  saveBrowserChecklistsStorage,
} from '../lib/checklistMatch';
import { getCardTiltHandlers, staggerStyle } from '../lib/tilt';

interface CardChecklistsViewProps {
  items: CollectionItem[];
  familyId: string;
  ownerId: string;
  currency: CurrencyCode;
  canEdit: boolean;
  isSqlMode: boolean;
  refreshRevision?: number;
  onSaveCardItem: (item: CollectionItem, isNew: boolean) => Promise<void>;
  onBulkSaveCardItems?: (items: CollectionItem[]) => Promise<void>;
  onDeleteCardItems?: (ids: string[]) => Promise<void>;
  onSelectItem: (item: CollectionItem) => void;
  incomingTcdbChecklist?: { id: number; checklist: ImportedChecklistData } | null;
  onConsumedIncomingChecklist?: () => void;
}

type ImportMode = 'html' | 'bookmarklet' | 'table' | 'tcg' | 'tcdb_url';

const TCG_PROVIDER_META: Array<{ id: TcgProvider; label: string; placeholder: string }> = [
  { id: 'scryfall', label: 'Magic (Scryfall)', placeholder: 'Search Magic sets (e.g. Alpha, Foundations, MH3)…' },
  { id: 'pokemon', label: 'Pokémon TCG', placeholder: 'Search Pokémon sets (e.g. Base, 151, Surging Sparks)…' },
  { id: 'yugioh', label: 'Yu-Gi-Oh!', placeholder: 'Search Yu-Gi-Oh! sets (e.g. Legend of Blue Eyes, LOB)…' },
];

export function CardChecklistsView({
  items,
  familyId,
  ownerId,
  currency,
  canEdit,
  isSqlMode,
  refreshRevision = 0,
  onSaveCardItem,
  onBulkSaveCardItems,
  onDeleteCardItems,
  onSelectItem,
  incomingTcdbChecklist,
  onConsumedIncomingChecklist,
}: CardChecklistsViewProps) {
  const [checklists, setChecklists] = useState<CardChecklist[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Create checklist modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('bookmarklet');
  const [tcdbUrl, setTcdbUrl] = useState('');
  const [scraping, setScraping] = useState(false);
  const [savingList, setSavingList] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftPublisher, setDraftPublisher] = useState('');
  const [draftSport, setDraftSport] = useState('');
  const [draftYear, setDraftYear] = useState('');
  const [draftSeriesUrl, setDraftSeriesUrl] = useState('');
  const [draftEntries, setDraftEntries] = useState<ImportedChecklistEntry[]>([]);
  const [createMsg, setCreateMsg] = useState('');
  const [createErr, setCreateErr] = useState('');

  // Saved HTML import state
  const htmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const [htmlPaste, setHtmlPaste] = useState('');
  const [showHtmlPaste, setShowHtmlPaste] = useState(false);

  // Auto-Importer / JSON import state
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastIncomingChecklistIdRef = useRef<number | null>(null);
  const [bookmarkletJson, setBookmarkletJson] = useState('');

  // CSV / Browser table paste state
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);
  const [tableText, setTableText] = useState('');
  const [tableFilename, setTableFilename] = useState('');
  const [metaAutoFilled, setMetaAutoFilled] = useState(false);
  const metaEditedRef = useRef({
    title: false,
    publisher: false,
    sport: false,
    year: false,
  });

  // Free public TCG API state (Scryfall, Pokémon TCG, YGOPRODeck)
  const [tcgProvider, setTcgProvider] = useState<TcgProvider>('scryfall');
  const [tcgQuery, setTcgQuery] = useState('');
  const [tcgSets, setTcgSets] = useState<TcgSetSummary[]>([]);
  const [tcgSearching, setTcgSearching] = useState(false);
  const [tcgLoadingSet, setTcgLoadingSet] = useState<string | null>(null);

  // Checklist detail filters & busy rows
  const [entrySearch, setEntrySearch] = useState('');
  const [entryFilter, setEntryFilter] = useState<'all' | 'owned' | 'missing' | 'wishlist'>('all');
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CardChecklist | null>(null);

  // Edit existing checklist metadata modal state
  const [editTarget, setEditTarget] = useState<CardChecklist | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPublisher, setEditPublisher] = useState('');
  const [editSport, setEditSport] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editSeriesUrl, setEditSeriesUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editErr, setEditErr] = useState('');

  const loadLists = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      if (isSqlMode) {
        const lists = await fetchLocalChecklists();
        setChecklists(lists);
      } else {
        setChecklists(loadBrowserChecklistsStorage());
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load checklists.');
    } finally {
      setLoading(false);
    }
  }, [isSqlMode]);

  useEffect(() => {
    void loadLists();
  }, [loadLists, refreshRevision]);

  const activeChecklist = useMemo(
    () => checklists.find((c) => c.id === activeId) || null,
    [checklists, activeId]
  );

  const findMatchingWishlistCard = useCallback(
    (list: CardChecklist, entry: CardChecklistEntry): CollectionItem | undefined =>
      items.find(
        (i) =>
          i.collectionType === 'cards' &&
          i.status === 'wishlist' &&
          doesCardMatchChecklistEntry(i, list, entry)
      ),
    [items]
  );

  const filteredEntries = useMemo(() => {
    if (!activeChecklist) return [];
    const q = entrySearch.trim().toLowerCase();
    return activeChecklist.entries.filter((e) => {
      if (entryFilter === 'owned' && !e.owned) return false;
      if (entryFilter === 'missing' && e.owned) return false;
      if (entryFilter === 'wishlist' && (e.owned || !findMatchingWishlistCard(activeChecklist, e))) return false;
      if (!q) return true;
      return [e.cardNumber, e.title, e.player, e.team, e.notes]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [activeChecklist, entrySearch, entryFilter, findMatchingWishlistCard]);

  const parsedTableResult = useMemo(
    () => (tableText.trim() ? parseTabularChecklistWithMetadata(tableText, tableFilename || undefined) : null),
    [tableText, tableFilename]
  );
  const parsedTablePreview = parsedTableResult?.cards || [];

  const resetCreateModal = () => {
    setImportMode('bookmarklet');
    setTcdbUrl('');
    setDraftTitle('');
    setDraftPublisher('');
    setDraftSport('');
    setDraftYear('');
    setDraftSeriesUrl('');
    setDraftEntries([]);
    setHtmlPaste('');
    setShowHtmlPaste(false);
    setBookmarkletJson('');
    setTableText('');
    setTableFilename('');
    setMetaAutoFilled(false);
    metaEditedRef.current = { title: false, publisher: false, sport: false, year: false };
    setTcgQuery('');
    setTcgSets([]);
    setTcgLoadingSet(null);
    setCreateMsg('');
    setCreateErr('');
  };

  const applyImportedChecklist = (
    imported: {
      title: string;
      seriesUrl: string;
      publisher: string;
      sport: string;
      releaseYear: number;
      cards: ImportedChecklistEntry[];
      truncated?: boolean;
    },
    sourceLabel: string,
    append = false
  ) => {
    if (!append) {
      metaEditedRef.current = { title: false, publisher: false, sport: false, year: false };
      setDraftTitle(imported.title || '');
      setDraftPublisher(imported.publisher || '');
      setDraftSport(imported.sport || '');
      setDraftYear(imported.releaseYear ? String(imported.releaseYear) : '');
      setDraftSeriesUrl(imported.seriesUrl || '');
    } else {
      if (!draftTitle.trim() && imported.title) setDraftTitle(imported.title);
      if (!draftPublisher.trim() && imported.publisher) setDraftPublisher(imported.publisher);
      if (!draftSport.trim() && imported.sport) setDraftSport(imported.sport);
      if (!draftYear.trim() && imported.releaseYear) setDraftYear(String(imported.releaseYear));
      if (!draftSeriesUrl.trim() && imported.seriesUrl) setDraftSeriesUrl(imported.seriesUrl);
    }

    if (imported.title || imported.publisher || imported.sport || imported.releaseYear) {
      setMetaAutoFilled(true);
    }

    if (append && draftEntries.length > 0) {
      const merged = mergeChecklistEntries(draftEntries, imported.cards);
      const added = merged.length - draftEntries.length;
      setDraftEntries(merged);
      setCreateMsg(
        `Merged ${added} new card${added === 1 ? '' : 's'} from ${sourceLabel} (${merged.length} total).`
      );
    } else {
      setDraftEntries(imported.cards);
      setCreateMsg(
        `Loaded ${imported.cards.length} card${imported.cards.length === 1 ? '' : 's'} from ${sourceLabel}${
          imported.truncated ? ' (capped at 1,000 cards)' : ''
        }. Review below and save.`
      );
    }
  };

  // ---- 1. Saved TCDB HTML Import ----
  const processSavedHtml = (html: string, append: boolean) => {
    setCreateErr('');
    setCreateMsg('');
    try {
      const parsed = parseTcdbChecklistHtmlClient(html, tcdbUrl.trim() || undefined);
      applyImportedChecklist(parsed, 'saved TCDB HTML', append);
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Unable to parse saved HTML.');
    }
  };

  const handleHtmlFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, append = false) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setCreateErr('Saved HTML file must be under 5 MB. Use "Webpage, HTML Only" when saving from your browser.');
      return;
    }
    try {
      const text = await file.text();
      processSavedHtml(text, append);
    } catch {
      setCreateErr('Could not read the selected HTML file.');
    }
  };

  // ---- 2. Auto-Importer / Companion JSON Import ----
  const handleImportBookmarkletText = (raw: string, append = false) => {
    setCreateErr('');
    setCreateMsg('');
    try {
      const result = parseBookmarkletJson(raw);
      if (result.kind !== 'checklist') {
        setCreateErr(
          'That data is a single card, not a checklist. Send or paste it into Add/Edit Card instead, or open a TCDB Checklist.cfm page.'
        );
        return;
      }
      applyImportedChecklist(result.checklist, 'TCDB Auto-Importer', append);
      setBookmarkletJson('');
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Invalid TCDB JSON.');
    }
  };

  const handlePasteBookmarkletFromClipboard = async (append = false) => {
    setCreateErr('');
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setCreateErr('Clipboard is empty. Click Copy JSON on the floating Cache bar on tcdb.com first.');
        return;
      }
      handleImportBookmarkletText(clip, append);
    } catch {
      setCreateErr('Browser blocked direct clipboard read—press Ctrl+V / Cmd+V into the box below instead.');
    }
  };

  const handleJsonFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setCreateErr('JSON file must be under 5 MB.');
      return;
    }
    try {
      handleImportBookmarkletText(await file.text(), draftEntries.length > 0);
    } catch {
      setCreateErr('Unable to read that JSON file.');
    }
  };

  // Receive 1-click "Send Page to Cache" pushes from the TCDB Auto-Importer
  useEffect(() => {
    if (!incomingTcdbChecklist) return;
    if (lastIncomingChecklistIdRef.current === incomingTcdbChecklist.id) return;
    lastIncomingChecklistIdRef.current = incomingTcdbChecklist.id;

    const shouldAppend = createOpen && draftEntries.length > 0;
    if (!createOpen) {
      resetCreateModal();
      setCreateOpen(true);
    }
    setImportMode('bookmarklet');
    applyImportedChecklist(incomingTcdbChecklist.checklist, 'TCDB Auto-Importer', shouldAppend);
    onConsumedIncomingChecklist?.();
  }, [incomingTcdbChecklist]);

  // ---- 3. CSV / Browser Table Paste ----
  const applyTabularMetadata = (
    parsed: { title: string; publisher: string; sport: string; releaseYear: number },
    overwriteAll: boolean
  ) => {
    let filledAny = false;
    if ((overwriteAll || !metaEditedRef.current.title) && parsed.title) {
      setDraftTitle(parsed.title);
      filledAny = true;
    }
    if ((overwriteAll || !metaEditedRef.current.publisher) && parsed.publisher) {
      setDraftPublisher(parsed.publisher);
      filledAny = true;
    }
    if ((overwriteAll || !metaEditedRef.current.sport) && parsed.sport) {
      setDraftSport(parsed.sport);
      filledAny = true;
    }
    if ((overwriteAll || !metaEditedRef.current.year) && parsed.releaseYear) {
      setDraftYear(String(parsed.releaseYear));
      filledAny = true;
    }
    if (filledAny) setMetaAutoFilled(true);
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setCreateErr('CSV/text file must be under 3 MB.');
      return;
    }
    try {
      const text = await file.text();
      setTableFilename(file.name);
      setTableText(text);
      if (draftEntries.length > 0) setDraftEntries([]);
      metaEditedRef.current = { title: false, publisher: false, sport: false, year: false };
      const parsed = parseTabularChecklistWithMetadata(text, file.name);
      applyTabularMetadata(parsed, true);
      if (parsed.cards.length > 0) {
        setCreateMsg(`Parsed ${parsed.cards.length} cards from ${file.name}. Review fields below and save.`);
        setCreateErr('');
      } else {
        setCreateErr('No card rows could be detected in that file.');
      }
    } catch {
      setCreateErr('Could not read the selected file.');
    }
  };

  // ---- 4. Free Public TCG APIs (Scryfall, Pokémon TCG, YGOPRODeck) ----
  const handleSearchTcgSets = async (providerOverride?: TcgProvider) => {
    const prov = providerOverride || tcgProvider;
    setTcgSearching(true);
    setCreateErr('');
    try {
      const sets = await searchTcgSetsClient(prov, tcgQuery);
      setTcgSets(sets);
      if (sets.length === 0) {
        setCreateErr('No matching sets found. Try a shorter set name or code.');
      }
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Unable to search sets right now.');
    } finally {
      setTcgSearching(false);
    }
  };

  const handleLoadTcgSet = async (set: TcgSetSummary) => {
    setTcgLoadingSet(set.code || set.name);
    setCreateErr('');
    setCreateMsg('');
    try {
      const imported = await fetchTcgChecklistClient(set.provider, set.code, set.name);
      applyImportedChecklist(
        imported,
        set.provider === 'scryfall'
          ? 'Scryfall'
          : set.provider === 'pokemon'
            ? 'Pokémon TCG API'
            : 'YGOPRODeck',
        false
      );
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Unable to load that set checklist.');
    } finally {
      setTcgLoadingSet(null);
    }
  };

  // ---- 5. Direct TCDB URL Fetch (works when not blocked) ----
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
      applyImportedChecklist(scraped, 'tcdb.com', false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch checklist from TCDB.';
      setCreateErr(`${msg} Tip: Switch to "Saved HTML" or "Bookmarklet" above—they use your own browser and are never blocked.`);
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

    const finalEntries =
      draftEntries.length > 0 ? draftEntries : parsedTablePreview;

    if (finalEntries.length === 0) {
      setCreateErr('Import cards via Saved HTML, Bookmarklet, Paste/CSV, TCG API, or TCDB URL first.');
      return;
    }

    setSavingList(true);
    setCreateErr('');
    try {
      let created: CardChecklist;
      const safeSeriesUrl =
        draftSeriesUrl || (isValidTcdbUrl(tcdbUrl.trim()) ? tcdbUrl.trim() : '');

      if (isSqlMode) {
        created = await createLocalChecklist({
          title,
          seriesUrl: safeSeriesUrl,
          publisher: draftPublisher.trim(),
          sport: draftSport.trim(),
          releaseYear: Number(draftYear) || 0,
          entries: finalEntries,
        });
        setChecklists((prev) => [created, ...prev]);
      } else {
        const listId = makeSafeId('chk');
        const ownedCards = items.filter((i) => i.collectionType === 'cards' && i.status === 'owned');
        const entries: CardChecklistEntry[] = finalEntries.map((d, i) => {
          const baseEntry: CardChecklistEntry = {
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
          };
          const matched = ownedCards.find((card) =>
            doesCardMatchChecklistEntry(card, { title, seriesUrl: safeSeriesUrl }, baseEntry)
          );
          if (matched) {
            baseEntry.owned = true;
            baseEntry.itemId = matched.id;
            if (matched.coverUrl && (!baseEntry.frontImageUrl || /tcdb\.com/i.test(baseEntry.frontImageUrl))) {
              baseEntry.frontImageUrl = matched.coverUrl;
            }
            const mBack =
              typeof matched.customFields?.backCoverUrl === 'string'
                ? matched.customFields.backCoverUrl.trim()
                : '';
            if (mBack && (!baseEntry.backImageUrl || /tcdb\.com/i.test(baseEntry.backImageUrl))) {
              baseEntry.backImageUrl = mBack;
            }
            if (matched.currentValue > 0 && baseEntry.estimatedValue <= 0) {
              baseEntry.estimatedValue = matched.currentValue;
            }
          }
          return baseEntry;
        });

        created = {
          id: listId,
          familyId,
          ownerId,
          title,
          seriesUrl: safeSeriesUrl,
          publisher: draftPublisher.trim(),
          sport: draftSport.trim(),
          releaseYear: Number(draftYear) || 0,
          totalCards: entries.length,
          ownedCount: entries.filter((e) => e.owned).length,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          entries,
        };
        const nextLists = [created, ...checklists];
        setChecklists(nextLists);
        saveBrowserChecklistsStorage(nextLists);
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
    return items.find((i) => i.status !== 'wishlist' && doesCardMatchChecklistEntry(i, list, entry));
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
      if (!isSqlMode) saveBrowserChecklistsStorage(next);
      return next;
    });
  };

  const buildCardItemFromEntry = (
    list: CardChecklist,
    entry: CardChecklistEntry,
    status: 'owned' | 'wishlist' = 'owned'
  ): CollectionItem => {
    const newId = makeSafeId('item');
    const customFields: Record<string, string | number | boolean> = {
      series: list.title,
    };
    if (entry.cardNumber) customFields.cardNumber = entry.cardNumber;
    if (entry.tcdbUrl) customFields.tcdbUrl = entry.tcdbUrl;
    if (entry.backImageUrl) customFields.backCoverUrl = entry.backImageUrl;
    if (entry.team) customFields.team = entry.team;

    return {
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
          : /holo|foil|mythic|secret|ultra/i.test(entry.notes)
            ? 'Foil / Parallel'
            : 'Base Card',
      genre: list.sport || '',
      condition: 'near_mint',
      status,
      purchasePrice: 0,
      currentValue: entry.estimatedValue || 0,
      rating: 0,
      quantity: 1,
      coverUrl: entry.frontImageUrl || '',
      notes: entry.notes || '',
      tags: list.sport ? [list.sport.toLowerCase()] : [],
      customFields,
      metadataSource: entry.tcdbUrl ? 'TCDB' : list.sport || 'Checklist',
      updatedAt: new Date().toISOString(),
    };
  };

  const handleToggleOwned = async (list: CardChecklist, entry: CardChecklistEntry) => {
    if (!canEdit || busyEntryId || bulkBusy) return;
    setBusyEntryId(entry.id);
    setErrorMsg('');
    try {
      const nextOwned = !entry.owned;
      let linkedItemId = entry.itemId || '';

      if (nextOwned) {
        const existingOwned = findExistingCardItem(list, entry);
        const existingWish = findMatchingWishlistCard(list, entry);
        if (existingOwned) {
          linkedItemId = existingOwned.id;
        } else if (existingWish) {
          await onSaveCardItem(
            { ...existingWish, status: 'owned', updatedAt: new Date().toISOString() },
            false
          );
          linkedItemId = existingWish.id;
        } else {
          const newItem = buildCardItemFromEntry(list, entry, 'owned');
          await onSaveCardItem(newItem, true);
          linkedItemId = newItem.id;
        }
      } else {
        const existing = findExistingCardItem(list, entry);
        if (existing && onDeleteCardItems) {
          await onDeleteCardItems([existing.id]);
        }
        linkedItemId = '';
      }

      await persistEntryPatch(list.id, entry.id, { owned: nextOwned, itemId: linkedItemId });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update checklist item.');
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleToggleWishlist = async (list: CardChecklist, entry: CardChecklistEntry) => {
    if (!canEdit || busyEntryId || bulkBusy || entry.owned) return;
    setBusyEntryId(entry.id);
    setErrorMsg('');
    try {
      const existingWish = findMatchingWishlistCard(list, entry);
      if (existingWish) {
        if (onDeleteCardItems) {
          await onDeleteCardItems([existingWish.id]);
        } else {
          setErrorMsg('Unable to remove wishlist item right now.');
        }
      } else {
        const wishItem = buildCardItemFromEntry(list, entry, 'wishlist');
        await onSaveCardItem(wishItem, true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update wishlist.');
    } finally {
      setBusyEntryId(null);
    }
  };

  const handleSelectAllVisible = async (list: CardChecklist, targetEntries: CardChecklistEntry[]) => {
    if (!canEdit || bulkBusy || busyEntryId || targetEntries.length === 0) return;
    const markOwned = targetEntries.some((e) => !e.owned);
    const toChange = targetEntries.filter((e) => e.owned !== markOwned);
    if (toChange.length === 0) return;

    setBulkBusy(true);
    setErrorMsg('');
    try {
      const newItems: CollectionItem[] = [];
      const promotedItems: CollectionItem[] = [];
      const idsToDelete = new Set<string>();
      const updates: Array<{ entryId: string; owned: boolean; itemId: string }> = [];

      for (const entry of toChange) {
        if (markOwned) {
          const existingOwned = findExistingCardItem(list, entry);
          const existingWish = !existingOwned ? findMatchingWishlistCard(list, entry) : undefined;
          if (existingOwned) {
            updates.push({ entryId: entry.id, owned: true, itemId: existingOwned.id });
          } else if (existingWish) {
            promotedItems.push({ ...existingWish, status: 'owned', updatedAt: new Date().toISOString() });
            updates.push({ entryId: entry.id, owned: true, itemId: existingWish.id });
          } else {
            const newItem = buildCardItemFromEntry(list, entry, 'owned');
            newItems.push(newItem);
            updates.push({ entryId: entry.id, owned: true, itemId: newItem.id });
          }
        } else {
          const existing = findExistingCardItem(list, entry);
          if (existing) {
            idsToDelete.add(existing.id);
          }
          updates.push({ entryId: entry.id, owned: false, itemId: '' });
        }
      }

      for (const promoted of promotedItems) {
        await onSaveCardItem(promoted, false);
      }

      if (newItems.length > 0) {
        if (onBulkSaveCardItems) {
          await onBulkSaveCardItems(newItems);
        } else {
          for (const item of newItems) {
            await onSaveCardItem(item, true);
          }
        }
      }

      if (idsToDelete.size > 0 && onDeleteCardItems) {
        await onDeleteCardItems(Array.from(idsToDelete));
      }

      if (isSqlMode) {
        await bulkUpdateLocalChecklistEntries(list.id, updates);
      }

      const updateMap = new Map(updates.map((u) => [u.entryId, u]));
      setChecklists((prev) => {
        const next = prev.map((c) => {
          if (c.id !== list.id) return c;
          const entries = c.entries.map((e) => {
            const u = updateMap.get(e.id);
            return u ? { ...e, owned: u.owned, itemId: u.itemId } : e;
          });
          return {
            ...c,
            entries,
            ownedCount: entries.filter((e) => e.owned).length,
            updatedAt: new Date().toISOString(),
          };
        });
        if (!isSqlMode) saveBrowserChecklistsStorage(next);
        return next;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update checklist selection.');
    } finally {
      setBulkBusy(false);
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
      setErrorMsg(
        `${err instanceof Error ? err.message : 'Unable to fetch card details from TCDB.'} Open the card on TCDB and use the Cache bookmarklet or saved HTML inside Edit Card to import images and price.`
      );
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
        if (!isSqlMode) saveBrowserChecklistsStorage(next);
        return next;
      });
      if (activeId === list.id) setActiveId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete checklist.');
    } finally {
      setDeleteTarget(null);
    }
  };

  const openEditChecklist = (list: CardChecklist) => {
    setEditTarget(list);
    setEditTitle(list.title || '');
    setEditPublisher(list.publisher || '');
    setEditSport(list.sport || '');
    setEditYear(list.releaseYear ? String(list.releaseYear) : '');
    setEditSeriesUrl(list.seriesUrl || '');
    setEditErr('');
  };

  const handleSaveChecklistEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      setEditErr('Checklist title is required.');
      return;
    }
    const cleanUrl = editSeriesUrl.trim();
    if (cleanUrl) {
      try {
        const u = new URL(cleanUrl);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') {
          setEditErr('Source URL must start with http:// or https://.');
          return;
        }
      } catch {
        setEditErr('Enter a valid Source / TCDB URL or leave it blank.');
        return;
      }
    }

    const patch = {
      title: cleanTitle,
      publisher: editPublisher.trim(),
      sport: editSport.trim(),
      releaseYear: editYear ? Math.max(0, Math.min(2100, Math.round(Number(editYear) || 0))) : 0,
      seriesUrl: cleanUrl,
    };

    setSavingEdit(true);
    setEditErr('');
    try {
      let updatedAt = new Date().toISOString();
      if (isSqlMode) {
        const updated = await updateLocalChecklist(editTarget.id, patch);
        updatedAt = updated.updatedAt || updatedAt;
      }
      setChecklists((prev) => {
        const next = prev.map((c) =>
          c.id === editTarget.id
            ? {
                ...c,
                ...patch,
                updatedAt,
              }
            : c
        );
        if (!isSqlMode) saveBrowserChecklistsStorage(next);
        return next;
      });
      setEditTarget(null);
    } catch (err) {
      setEditErr(err instanceof Error ? err.message : 'Unable to save checklist details.');
    } finally {
      setSavingEdit(false);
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

  const effectiveEntries = draftEntries.length > 0 ? draftEntries : parsedTablePreview;
  const activeTcgMeta = TCG_PROVIDER_META.find((p) => p.id === tcgProvider) || TCG_PROVIDER_META[0];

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
                Import sets from saved TCDB pages, the browser bookmarklet, CSV/table pastes, or Magic, Pokémon &amp; Yu-Gi-Oh! APIs.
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
                Import a set from a saved TCDB page, the one-click bookmarklet, a pasted table/CSV, or live Scryfall, Pokémon &amp; Yu-Gi-Oh! catalogs.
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
                  Create Card Checklist
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {checklists.map((list, idx) => {
                const total = Math.max(list.totalCards, list.entries.length);
                const owned = list.entries.filter((e) => e.owned).length;
                const pct = total > 0 ? Math.round((owned / total) * 100) : 0;
                const href = getSafeCardSourceHref(list.seriesUrl);
                const sourceLabel = href?.includes('tcdb.com')
                  ? 'TCDB Set'
                  : href?.includes('scryfall.com')
                    ? 'Scryfall Set'
                    : 'Set Source';
                return (
                  <div
                    key={list.id}
                    style={staggerStyle(idx, 12)}
                    {...getCardTiltHandlers(4, -3, 1.012)}
                    className="vault-card-stagger vault-tilt-card rounded-xl bg-[#151920] border border-[#252B36] hover:border-[#D99B26]/60 p-4 flex flex-col justify-between gap-4"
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
                            {sourceLabel}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-[#667085]">{list.sport || 'Checklist'}</span>
                        )}
                        {canEdit && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditChecklist(list)}
                              aria-label={`Edit ${list.title}`}
                              title="Edit checklist details"
                              className="p-1 text-[#667085] hover:text-[#E6AC3C] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(list)}
                              aria-label={`Delete ${list.title}`}
                              title="Delete checklist"
                              className="p-1 text-[#667085] hover:text-rose-400 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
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
                {getSafeCardSourceHref(activeChecklist.seriesUrl) && (
                  <>
                    {' · '}
                    <a
                      href={getSafeCardSourceHref(activeChecklist.seriesUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#D99B26] hover:text-[#E6AC3C]"
                    >
                      {activeChecklist.seriesUrl.includes('tcdb.com') ? 'Open on TCDB' : 'View Source Set'}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </>
                )}
              </p>
            </div>
            {canEdit && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditChecklist(activeChecklist)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#D99B26]" />
                  Edit Details
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeChecklist)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-rose-300 hover:border-rose-500/50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Checklist
                </button>
              </div>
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

          {/* Filters & Select All */}
          {(() => {
            const visibleCount = filteredEntries.length;
            const visibleOwnedCount = filteredEntries.filter((e) => e.owned).length;
            const allVisibleOwned = visibleCount > 0 && visibleOwnedCount === visibleCount;
            const someVisibleOwned = visibleOwnedCount > 0 && !allVisibleOwned;
            const isFiltered =
              entrySearch.trim().length > 0 || entryFilter !== 'all';

            return (
              <>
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
                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && visibleCount > 0 && (
                      <button
                        type="button"
                        disabled={bulkBusy || Boolean(busyEntryId)}
                        onClick={() => void handleSelectAllVisible(activeChecklist, filteredEntries)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {bulkBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
                        ) : allVisibleOwned ? (
                          <Square className="w-3.5 h-3.5 text-[#98A2B3]" />
                        ) : (
                          <CheckSquare className="w-3.5 h-3.5 text-[#D99B26]" />
                        )}
                        {bulkBusy
                          ? 'Updating…'
                          : allVisibleOwned
                            ? isFiltered
                              ? `Uncheck Shown (${visibleCount})`
                              : 'Uncheck All'
                            : isFiltered
                              ? `Select All Shown (${visibleCount})`
                              : 'Select All'}
                      </button>
                    )}
                    <div className="flex items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg">
                      {(['all', 'owned', 'missing', 'wishlist'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setEntryFilter(tab)}
                          className={`inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                            entryFilter === tab
                              ? 'bg-[#D99B26] text-[#0D0F12]'
                              : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                          }`}
                        >
                          {tab === 'wishlist' && (
                            <Heart className={`w-3 h-3 ${entryFilter === 'wishlist' ? 'fill-[#0D0F12]' : ''}`} />
                          )}
                          {tab}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Checklist Entries Table */}
                <div className="rounded-xl border border-[#252B36] bg-[#151920] overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#252B36] text-[#98A2B3] bg-[#111419]/60">
                        <th className="py-2.5 px-3 w-12">
                          {canEdit && visibleCount > 0 ? (
                            <button
                              type="button"
                              disabled={bulkBusy || Boolean(busyEntryId)}
                              onClick={() => void handleSelectAllVisible(activeChecklist, filteredEntries)}
                              title={allVisibleOwned ? 'Uncheck all shown cards' : 'Select all shown cards'}
                              aria-label={allVisibleOwned ? 'Uncheck all shown cards' : 'Select all shown cards'}
                              className="inline-flex items-center justify-center text-[#D99B26] disabled:opacity-50 cursor-pointer"
                            >
                              {bulkBusy ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : allVisibleOwned ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : someVisibleOwned ? (
                                <MinusSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4 text-[#667085] hover:text-[#F1F3F5]" />
                              )}
                            </button>
                          ) : (
                            'Own'
                          )}
                        </th>
                        <th className="py-2.5 px-3 w-24">#</th>
                        <th className="py-2.5 px-3">Player / Card</th>
                        <th className="py-2.5 px-3 hidden sm:table-cell">Team / Type</th>
                        <th className="py-2.5 px-3 hidden md:table-cell">Notes / Rarity</th>
                        <th className="py-2.5 px-3 text-right w-24">Value</th>
                        <th className="py-2.5 px-3 text-right w-28">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252B36]/70">
                      {filteredEntries.map((entry, idx) => {
                        const busy = busyEntryId === entry.id;
                        const linked = findExistingCardItem(activeChecklist, entry);
                        const wishItem = !entry.owned ? findMatchingWishlistCard(activeChecklist, entry) : undefined;
                        const displayItem = linked || wishItem;
                        const entryHref = getSafeTcdbHref(entry.tcdbUrl);
                        return (
                          <tr
                            key={entry.id}
                            style={staggerStyle(idx, 20)}
                            className={`vault-row-stagger vault-row-tilt hover:bg-[#1C212A]/60 ${
                              entry.owned ? 'bg-[#D99B26]/[0.04]' : ''
                            }`}
                          >
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                disabled={!canEdit || busy || bulkBusy}
                                onClick={() => void handleToggleOwned(activeChecklist, entry)}
                                aria-label={
                                  entry.owned
                                    ? `Uncheck ${entry.title} and remove from vault`
                                    : `Mark ${entry.title} as owned and add to vault`
                                }
                                title={
                                  entry.owned
                                    ? 'Uncheck and remove from vault'
                                    : wishItem
                                      ? 'Check off and move from wishlist to vault'
                                      : 'Check off and add to vault'
                                }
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
                          {displayItem ? (
                            <button
                              type="button"
                              onClick={() => onSelectItem(displayItem)}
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
                          {!entry.owned && wishItem && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-[#D99B26] shrink-0">
                              <Heart className="w-2.5 h-2.5 fill-[#D99B26]" /> Wishlist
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
                          {canEdit && !entry.owned && (
                            <button
                              type="button"
                              disabled={busy || bulkBusy}
                              onClick={() => void handleToggleWishlist(activeChecklist, entry)}
                              aria-label={
                                wishItem
                                  ? `Remove ${entry.title} from wishlist`
                                  : `Add ${entry.title} to wishlist`
                              }
                              title={wishItem ? 'Remove from wishlist' : 'Add to wishlist'}
                              className={`disabled:opacity-40 transition-colors cursor-pointer ${
                                wishItem
                                  ? 'text-[#D99B26] hover:text-[#E6AC3C]'
                                  : 'text-[#667085] hover:text-[#D99B26]'
                              }`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${wishItem ? 'fill-[#D99B26]' : ''}`} />
                            </button>
                          )}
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
              </>
            );
          })()}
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
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-[#151920] border border-[#252B36] rounded-xl p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">New Card Checklist</h3>
                <p className="text-xs text-[#98A2B3] mt-0.5">
                  Choose any import method below—Saved HTML, Bookmarklet, Paste/CSV, and TCG APIs never hit TCDB blocks.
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

            {/* Source Selector Tabs */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0D0F12] border border-[#252B36] rounded-lg">
              {(
                [
                  { id: 'bookmarklet', label: 'Auto-Importer', Icon: Puzzle },
                  { id: 'html', label: 'Saved HTML', Icon: FileCode2 },
                  { id: 'table', label: 'Paste / CSV', Icon: FileSpreadsheet },
                  { id: 'tcg', label: 'TCG APIs', Icon: Database },
                  { id: 'tcdb_url', label: 'TCDB URL', Icon: Globe },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setImportMode(id);
                    setCreateErr('');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    importMode === id
                      ? 'bg-[#D99B26] text-[#0D0F12]'
                      : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* TAB 1: Saved TCDB HTML */}
            {importMode === 'html' && (
              <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[#F1F3F5]">Import a Saved TCDB Checklist Page</p>
                  <p className="text-[11px] text-[#98A2B3] leading-relaxed">
                    Open the checklist on <span className="font-mono text-[#D0D5DD]">tcdb.com</span> in your browser, press{' '}
                    <span className="font-mono text-[#F1F3F5]">Ctrl+S</span> /{' '}
                    <span className="font-mono text-[#F1F3F5]">Cmd+S</span> (save as <em>Webpage, HTML Only</em>), and upload the file below. All card numbers, players, teams, images, and individual TCDB links are extracted locally.
                  </p>
                </div>

                <input
                  ref={htmlFileInputRef}
                  type="file"
                  accept=".html,.htm,text/html"
                  onChange={(e) => void handleHtmlFileUpload(e, draftEntries.length > 0)}
                  className="hidden"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => htmlFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#D99B26]/60 text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#D99B26]" />
                    {draftEntries.length > 0 ? 'Add Another Page (.html)' : 'Upload Saved .html File'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHtmlPaste((v) => !v)}
                    className="text-xs text-[#98A2B3] hover:text-[#E6AC3C] cursor-pointer"
                  >
                    {showHtmlPaste ? 'Hide page source box' : 'Or paste HTML source (Ctrl+U)'}
                  </button>
                  {draftEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftEntries([]);
                        setCreateMsg('');
                      }}
                      className="ml-auto text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      Clear loaded cards
                    </button>
                  )}
                </div>

                {showHtmlPaste && (
                  <div className="space-y-2 pt-1">
                    <textarea
                      rows={4}
                      value={htmlPaste}
                      onChange={(e) => setHtmlPaste(e.target.value)}
                      placeholder="Paste full HTML source from a tcdb.com Checklist.cfm page…"
                      className="w-full px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!htmlPaste.trim()}
                        onClick={() => {
                          processSavedHtml(htmlPaste, draftEntries.length > 0);
                          setHtmlPaste('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-40 cursor-pointer"
                      >
                        {draftEntries.length > 0 ? 'Parse & Append Page' : 'Parse Pasted HTML'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 1: Auto-Importer (Tampermonkey Userscript & Chrome Extension) */}
            {importMode === 'bookmarklet' && (
              <div className="space-y-3">
                <TcdbCompanionSetup
                  onStatusMessage={(msg) => {
                    setCreateErr('');
                    setCreateMsg(msg);
                  }}
                />

                <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[#F1F3F5]">
                      Or import copied / saved TCDB JSON manually
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={jsonFileInputRef}
                        type="file"
                        accept=".json,application/json"
                        onChange={(e) => void handleJsonFileUpload(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => jsonFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#D0D5DD] hover:border-[#D99B26] cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#D99B26]" />
                        {draftEntries.length > 0 ? 'Append .json File' : 'Upload .json File'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePasteBookmarkletFromClipboard(draftEntries.length > 0)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        {draftEntries.length > 0 ? 'Paste & Append Page' : 'Paste from Clipboard'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <textarea
                      rows={2}
                      value={bookmarkletJson}
                      onChange={(e) => setBookmarkletJson(e.target.value)}
                      placeholder='Or press Ctrl+V / Cmd+V here to paste JSON copied from the Cache TCDB bar…'
                      className="w-full px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                    />
                    {bookmarkletJson.trim() && (
                      <button
                        type="button"
                        onClick={() => handleImportBookmarkletText(bookmarkletJson, draftEntries.length > 0)}
                        className="px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                      >
                        {draftEntries.length > 0 ? 'Parse & Append Cards' : 'Import JSON Data'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: Paste Browser Table or Upload CSV */}
            {importMode === 'table' && (
              <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-[#F1F3F5]">Paste Browser Table or Upload CSV / TSV</p>
                    <p className="text-[11px] text-[#98A2B3]">
                      Highlight rows on TCDB, Beckett, Cardboard Connection, or Excel/Sheets and paste directly, or upload a .csv file.
                    </p>
                  </div>
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt,text/csv,text/plain"
                    onChange={(e) => void handleCsvFileUpload(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#D99B26]" />
                    Upload CSV
                  </button>
                </div>

                <textarea
                  rows={6}
                  value={tableText}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setTableText(nextVal);
                    if (draftEntries.length > 0) setDraftEntries([]);
                    if (nextVal.trim()) {
                      const parsed = parseTabularChecklistWithMetadata(nextVal, tableFilename || undefined);
                      applyTabularMetadata(parsed, false);
                    }
                  }}
                  placeholder={
                    '1989 Upper Deck Baseball Checklist\nCard #, Player, Team, Notes\n1, Ken Griffey Jr., Seattle Mariners, RC\n25, Randy Johnson, Montreal Expos, RC\n— or paste tab-separated rows directly from any website or spreadsheet'
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                />
              </div>
            )}

            {/* TAB 4: Free Public TCG APIs (Scryfall, Pokémon TCG, YGOPRODeck) */}
            {importMode === 'tcg' && (
              <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg">
                    {TCG_PROVIDER_META.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setTcgProvider(p.id);
                          setTcgSets([]);
                          setCreateErr('');
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          tcgProvider === p.id
                            ? 'bg-[#D99B26] text-[#0D0F12]'
                            : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-[#667085]">Free public API · Art &amp; prices included</span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tcgQuery}
                    onChange={(e) => setTcgQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchTcgSets();
                      }
                    }}
                    placeholder={activeTcgMeta.placeholder}
                    className="flex-1 min-w-0 px-3.5 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                  />
                  <button
                    type="button"
                    disabled={tcgSearching}
                    onClick={() => void handleSearchTcgSets()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {tcgSearching ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
                    ) : (
                      <Search className="w-3.5 h-3.5 text-[#D99B26]" />
                    )}
                    Find Sets
                  </button>
                </div>

                {tcgSets.length > 0 && (
                  <div className="max-h-48 overflow-y-auto divide-y divide-[#252B36] rounded-lg border border-[#252B36] bg-[#151920]">
                    {tcgSets.map((s) => {
                      const key = s.code || s.name;
                      const busy = tcgLoadingSet === key;
                      return (
                        <div
                          key={`${s.provider}-${key}`}
                          className="px-3 py-2 flex items-center justify-between gap-3 text-xs hover:bg-[#1C212A]/60"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#F1F3F5] truncate">{s.name}</p>
                            <p className="text-[11px] text-[#98A2B3] font-mono">
                              {[s.code.toUpperCase(), s.releaseYear || '', s.cardCount ? `${s.cardCount} cards` : '']
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(tcgLoadingSet)}
                            onClick={() => void handleLoadTcgSet(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-40 shrink-0 cursor-pointer"
                          >
                            {busy ? <Loader2 className="w-3 h-3 animate-spin text-[#D99B26]" /> : null}
                            {busy ? 'Loading…' : 'Load Set'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: Direct TCDB URL */}
            {importMode === 'tcdb_url' && (
              <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] p-4 space-y-2.5">
                <label className="block text-xs font-medium text-[#98A2B3]">
                  TCDB Series / Checklist URL
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={tcdbUrl}
                    onChange={(e) => setTcdbUrl(e.target.value)}
                    placeholder="https://www.tcdb.com/Checklist.cfm/sid/..."
                    className="flex-1 min-w-0 px-3.5 py-2 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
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
                <p className="text-[11px] text-[#667085]">
                  Direct fetches may be blocked by TCDB&apos;s bot protection on cloud servers. If blocked, use Saved HTML or Bookmarklet instead.
                </p>
              </div>
            )}

            {/* Metadata Fields */}
            <div className="space-y-2.5">
              {metaAutoFilled && (
                <p className="text-[11px] text-[#98A2B3]">
                  Auto-filled from import — edit any field below before saving.
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1">Checklist Title *</label>
                  <input
                    type="text"
                    required
                    value={draftTitle}
                    onChange={(e) => {
                      metaEditedRef.current.title = true;
                      setDraftTitle(e.target.value);
                    }}
                    placeholder="e.g. 1989 Upper Deck Baseball"
                    className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1">Manufacturer</label>
                  <input
                    type="text"
                    value={draftPublisher}
                    onChange={(e) => {
                      metaEditedRef.current.publisher = true;
                      setDraftPublisher(e.target.value);
                    }}
                    placeholder="Topps, Panini, Upper Deck, Wizards…"
                    className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-[#98A2B3] mb-1">Category</label>
                    <input
                      type="text"
                      value={draftSport}
                      onChange={(e) => {
                        metaEditedRef.current.sport = true;
                        setDraftSport(e.target.value);
                      }}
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
                      onChange={(e) => {
                        metaEditedRef.current.year = true;
                        setDraftYear(e.target.value);
                      }}
                      placeholder="1989"
                      className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {effectiveEntries.length > 0 && (
              <div className="rounded-lg bg-[#0D0F12] border border-[#252B36] p-3 text-xs text-[#98A2B3] space-y-1">
                <div className="flex items-center justify-between">
                  <span>
                    Ready to save <span className="font-mono text-[#F1F3F5] font-semibold">{effectiveEntries.length}</span>{' '}
                    card{effectiveEntries.length === 1 ? '' : 's'}
                  </span>
                  {effectiveEntries.some((c) => c.tcdbUrl) && (
                    <span className="text-[11px] text-emerald-400">TCDB card links included</span>
                  )}
                  {effectiveEntries.some((c) => c.frontImageUrl) && !effectiveEntries.some((c) => c.tcdbUrl) && (
                    <span className="text-[11px] text-emerald-400">Card art &amp; prices included</span>
                  )}
                </div>
                <p className="text-[11px] text-[#667085] truncate">
                  Preview: {effectiveEntries.slice(0, 4).map((c) => c.title).join(', ')}
                  {effectiveEntries.length > 4 ? '…' : ''}
                </p>
              </div>
            )}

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
                disabled={savingList || effectiveEntries.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 cursor-pointer"
              >
                {savingList && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Checklist ({effectiveEntries.length})
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Existing Checklist Details Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit checklist details"
        >
          <form
            onSubmit={handleSaveChecklistEdit}
            className="w-full max-w-lg bg-[#151920] border border-[#252B36] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">
                  Edit Checklist Details
                </h3>
                <p className="text-xs text-[#98A2B3] mt-0.5">
                  Update the title, publisher, category, year, or source link for this checklist.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#98A2B3] mb-1">
                  Checklist Title *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="e.g. 1989 Upper Deck Baseball"
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#98A2B3] mb-1">
                  Manufacturer / Publisher
                </label>
                <input
                  type="text"
                  value={editPublisher}
                  onChange={(e) => setEditPublisher(e.target.value)}
                  placeholder="Topps, Panini, Upper Deck, Wizards…"
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1">Category</label>
                  <input
                    type="text"
                    value={editSport}
                    onChange={(e) => setEditSport(e.target.value)}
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
                    value={editYear}
                    onChange={(e) => setEditYear(e.target.value)}
                    placeholder="1989"
                    className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#98A2B3] mb-1">
                  Source / TCDB Series URL
                </label>
                <input
                  type="url"
                  value={editSeriesUrl}
                  onChange={(e) => setEditSeriesUrl(e.target.value)}
                  placeholder="https://www.tcdb.com/Checklist.cfm/sid/..."
                  className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                />
              </div>
            </div>

            {editErr && (
              <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                {editErr}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#252B36]">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 cursor-pointer"
              >
                {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Changes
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
