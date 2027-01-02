import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BadgeDollarSign,
  CheckCircle2,
  ExternalLink,
  Heart,
  History,
  ImageDown,
  Loader2,
  Lock,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  RotateCw,
  Tag,
  Trash2,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CONDITION_LABELS,
  CurrencyCode,
  CustomFieldDef,
  FIELD_LIMITS,
  LoanRecord,
  MetadataCandidate,
  STATUS_LABELS,
  ValuationHistoryEntry,
  formatMoney,
  getSafeExternalSourceHref,
  isValidCoverUrl,
} from '../types';
import { isExternalTcdbImageUrl } from '../lib/cardImport';
import { extractComicSeries } from '../lib/comicGrouping';
import { getMusicStyles, MusicGroupMode } from './MusicGroupedView';
import { getBookAuthors, getMovieGenres } from './SeriesGroupedView';
import { decryptString, isEncryptedEnvelope } from '../lib/crypto';
import {
  BOOK_COVER_SOURCE_LABELS,
  BookCoverSource,
  COVRPRICE_ID_KEY,
  SOURCE_URL_KEY,
  clearItemSyncFlag,
  getComicVineUrl,
  getCovrPriceUrl,
  getItemComicVineId,
  getItemCovrPriceId,
  getItemSourceUrl,
  getItemSyncedAt,
  lookupByComicVineId,
  lookupMetadataWithBackoff,
  mergeCandidateIntoItem,
  parseComicVineIdInput,
  parseCovrPriceIdInput,
  resolveItemSourceLink,
  stampItemSynced,
  SyncMergeMode,
} from '../lib/metadataSync';
import { AutocompleteInput } from './AutocompleteInput';
import { ConfirmActionModal } from './ConfirmActionModal';
import { CoverArtwork } from './CoverArtwork';
import { CardImageLightbox } from './CardImageLightbox';
import {
  fetchMarketValuation,
  MarketValuationPanel,
  MarketValuationResult,
} from './MarketValuationPanel';
import { ItemValuationTrend } from './ItemValuationTrend';
import { ItemLoanHistoryTab } from './ItemLoanHistoryTab';

interface ItemDetailDrawerProps {
  item: CollectionItem | null;
  currency: CurrencyCode;
  customFieldDefs: CustomFieldDef[];
  canEdit: boolean;
  encryptionPassphrase?: string;
  valuationHistory?: ValuationHistoryEntry[];
  valuationHistoryLoading?: boolean;
  loans?: LoanRecord[];
  locationOptions?: string[];
  onClose: () => void;
  onEdit: (item: CollectionItem) => void;
  onDelete: (item: CollectionItem) => void | Promise<void>;
  onSellItem?: (item: CollectionItem) => void;
  onLoanItem: (item: CollectionItem, borrowerName: string, contact: string, dueDate: string) => Promise<void>;
  onReturnLoan: (item: CollectionItem) => Promise<void>;
  onSyncSave?: (item: CollectionItem, valuationSource?: string) => Promise<void>;
  onOpenSeries?: (
    collectionType: CollectionType,
    series: string,
    fromWishlist: boolean,
    mode?: 'series' | 'genre' | 'author'
  ) => void;
  onOpenMusicGroup?: (
    mode: Exclude<MusicGroupMode, 'none'>,
    key: string,
    fromWishlist: boolean
  ) => void;
  onOpenTag?: (tag: string, collectionType: CollectionType, fromWishlist: boolean) => void;
  onOpenLocation?: (location: string) => void;
  onOpenLocationQr?: (location: string) => void;
}

export function ItemDetailDrawer({
  item,
  currency,
  customFieldDefs,
  canEdit,
  encryptionPassphrase,
  valuationHistory = [],
  valuationHistoryLoading = false,
  loans = [],
  locationOptions = [],
  onClose,
  onEdit,
  onDelete,
  onSellItem,
  onLoanItem,
  onReturnLoan,
  onSyncSave,
  onOpenSeries,
  onOpenMusicGroup,
  onOpenTag,
  onOpenLocation,
  onOpenLocationQr,
}: ItemDetailDrawerProps) {
  const [decryptedNote, setDecryptedNote] = useState<string>('');
  const [noteStatus, setNoteStatus] = useState<'idle' | 'ok' | 'locked'>('idle');
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerContact, setBorrowerContact] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [loanBusy, setLoanBusy] = useState(false);

  // Manual single-item metadata sync state
  const [syncing, setSyncing] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMergeMode>('fill_missing');
  const [bookCoverSource, setBookCoverSource] = useState<BookCoverSource>('auto');
  const [syncCandidates, setSyncCandidates] = useState<MetadataCandidate[]>([]);
  const [syncMsg, setSyncMsg] = useState('');
  const [syncError, setSyncError] = useState('');
  const [comicVineInput, setComicVineInput] = useState('');
  const [covrPriceEditing, setCovrPriceEditing] = useState(false);
  const [covrPriceInput, setCovrPriceInput] = useState('');
  const [covrPriceSaving, setCovrPriceSaving] = useState(false);
  const [covrPriceError, setCovrPriceError] = useState('');
  const [covrPriceMsg, setCovrPriceMsg] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Quick inline Location & Quantity editing state
  const [locationEditing, setLocationEditing] = useState(false);
  const [locationInput, setLocationInput] = useState('');
  const [locationSaving, setLocationSaving] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [qtyEditing, setQtyEditing] = useState(false);
  const [qtyInput, setQtyInput] = useState('1');
  const [qtyBusy, setQtyBusy] = useState(false);
  const [qtyError, setQtyError] = useState('');

  // Market valuation state
  const [marketOpen, setMarketOpen] = useState(false);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketApplying, setMarketApplying] = useState(false);
  const [marketResult, setMarketResult] = useState<MarketValuationResult | null>(null);
  const [marketError, setMarketError] = useState('');
  const [marketMsg, setMarketMsg] = useState('');

  // Trading card flip & enlarge state
  const [cardFlipped, setCardFlipped] = useState(false);
  const [enlargedOpen, setEnlargedOpen] = useState(false);

  // Drawer tab state (resets only when opening a different item)
  const [activeTab, setActiveTab] = useState<'details' | 'loans'>('details');
  useEffect(() => {
    setActiveTab('details');
    setLocationEditing(false);
    setLocationError('');
    setQtyEditing(false);
    setQtyError('');
  }, [item?.id]);

  useEffect(() => {
    setLocationInput(item?.location || '');
    setQtyInput(String(Math.max(1, Number(item?.quantity) || 1)));
  }, [item?.id, item?.location, item?.quantity]);

  useEffect(() => {
    setShowLoanForm(false);
    setBorrowerName('');
    setBorrowerContact('');
    setDueDate('');
    setDecryptedNote('');
    setNoteStatus('idle');
    setSyncOpen(false);
    setSyncCandidates([]);
    setSyncMsg('');
    setSyncError('');
    setComicVineInput(item ? getItemComicVineId(item) : '');
    setCovrPriceEditing(false);
    setCovrPriceInput(item ? getItemCovrPriceId(item) : '');
    setCovrPriceError('');
    setCovrPriceMsg('');
    setMarketOpen(false);
    setMarketResult(null);
    setMarketError('');
    setCardFlipped(false);
    setEnlargedOpen(false);
    setMarketMsg('');
    setConfirmDeleteOpen(false);
    if (item?.encryptedPrivateNotes && isEncryptedEnvelope(item.encryptedPrivateNotes)) {
      decryptString(item.encryptedPrivateNotes, encryptionPassphrase)
        .then((plain) => {
          setDecryptedNote(plain);
          setNoteStatus('ok');
        })
        .catch(() => setNoteStatus('locked'));
    }
  }, [item, encryptionPassphrase]);

  const handleFetchSync = async (sourceOverride?: BookCoverSource) => {
    if (!item || !onSyncSave) return;
    const effectiveSource = sourceOverride ?? bookCoverSource;
    if (sourceOverride) setBookCoverSource(sourceOverride);
    setSyncOpen(true);
    setSyncing(true);
    setSyncError('');
    setSyncMsg('');
    setSyncCandidates([]);
    try {
      const res = await lookupMetadataWithBackoff(
        item,
        undefined,
        (_s, reason) => {
          setSyncMsg(reason);
        },
        item.collectionType === 'books' ? { source: effectiveSource } : undefined
      );
      setSyncMsg('');
      if (res.status === 'rate_limited' || res.status === 'error') {
        setSyncError(res.error || 'Unable to reach metadata provider.');
      } else if (res.candidates.length === 0) {
        const label =
          item.collectionType === 'books' && effectiveSource !== 'auto'
            ? BOOK_COVER_SOURCE_LABELS[effectiveSource]
            : 'external catalogs';
        setSyncError(`No matching covers found on ${label} for this item.`);
      } else {
        setSyncCandidates(res.candidates);
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleApplyCoverOnly = async (candidate: MetadataCandidate) => {
    if (!item || !onSyncSave || !candidate.coverUrl?.trim()) return;
    setSyncing(true);
    setSyncError('');
    try {
      const safeSourceUrl = getSafeExternalSourceHref(candidate.sourceUrl);
      const nextFields = { ...(item.customFields || {}) };
      if (
        safeSourceUrl &&
        !getItemSourceUrl(item) &&
        (SOURCE_URL_KEY in nextFields || Object.keys(nextFields).length < 20)
      ) {
        nextFields[SOURCE_URL_KEY] = safeSourceUrl;
      }
      await onSyncSave({
        ...item,
        coverUrl: candidate.coverUrl.trim(),
        customFields: nextFields,
        updatedAt: new Date().toISOString(),
      });
      setSyncCandidates([]);
      setSyncMsg(`Updated cover from ${candidate.metadataSource || 'catalog'}.`);
    } catch {
      setSyncError('Could not save cover image.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncByComicVineId = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!item || !onSyncSave) return;
    const normalized = parseComicVineIdInput(comicVineInput);
    if (!normalized) {
      setSyncError('Enter a valid Comic Vine ID (e.g. 4000-12345 or 4050-6789) or paste a Comic Vine URL.');
      setSyncMsg('');
      return;
    }
    setSyncOpen(true);
    setSyncing(true);
    setSyncError('');
    setSyncMsg('');
    setSyncCandidates([]);
    try {
      const res = await lookupByComicVineId(normalized);
      if (res.status !== 'ok') {
        setSyncError(res.error || 'Unable to reach Comic Vine.');
      } else if (res.candidates.length === 0) {
        setSyncError(`No Comic Vine record found for ${normalized}.`);
      } else {
        setComicVineInput(normalized);
        setSyncCandidates(
          res.candidates.map((c) => ({
            ...c,
            externalId: c.externalId || normalized,
            externalIdSource: 'Comic Vine',
          }))
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveCovrPrice = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!item || !onSyncSave) return;
    const raw = covrPriceInput.trim();
    if (!raw) {
      await handleRemoveCovrPrice();
      return;
    }
    const parsed = parseCovrPriceIdInput(raw);
    if (!parsed) {
      setCovrPriceError('Enter a valid covrprice.com/issue/... URL or issue slug.');
      setCovrPriceMsg('');
      return;
    }
    setCovrPriceSaving(true);
    setCovrPriceError('');
    setCovrPriceMsg('');
    try {
      const nextCf = { ...(item.customFields || {}), [COVRPRICE_ID_KEY]: parsed };
      await onSyncSave({ ...item, customFields: nextCf });
      setCovrPriceInput(parsed);
      setCovrPriceEditing(false);
      setCovrPriceMsg('CovrPrice link saved. Open it to pull the latest FMV via Auto-Importer.');
    } catch {
      setCovrPriceError('Could not save CovrPrice link.');
    } finally {
      setCovrPriceSaving(false);
    }
  };

  const handleRemoveCovrPrice = async () => {
    if (!item || !onSyncSave) return;
    setCovrPriceSaving(true);
    setCovrPriceError('');
    setCovrPriceMsg('');
    try {
      const nextCf = { ...(item.customFields || {}) };
      delete nextCf[COVRPRICE_ID_KEY];
      await onSyncSave({ ...item, customFields: nextCf });
      setCovrPriceInput('');
      setCovrPriceEditing(false);
      setCovrPriceMsg('CovrPrice link removed.');
    } catch {
      setCovrPriceError('Could not remove CovrPrice link.');
    } finally {
      setCovrPriceSaving(false);
    }
  };

  const handleSaveLocation = async (e?: React.FormEvent, overrideValue?: string) => {
    e?.preventDefault();
    if (!item || !onSyncSave) return;
    const cleaned = String(overrideValue !== undefined ? overrideValue : locationInput)
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, FIELD_LIMITS.location);
    if (cleaned === (item.location || '').trim()) {
      setLocationEditing(false);
      setLocationError('');
      return;
    }
    setLocationSaving(true);
    setLocationError('');
    try {
      await onSyncSave({ ...item, location: cleaned || undefined });
      setLocationInput(cleaned);
      setLocationEditing(false);
    } catch {
      setLocationError('Could not update storage location.');
    } finally {
      setLocationSaving(false);
    }
  };

  const handleQuickQuantityUpdate = async (nextRaw: number) => {
    if (!item || !onSyncSave || qtyBusy) return;
    const clamped = Math.max(1, Math.min(9999, Math.round(nextRaw)));
    const current = Math.max(1, Number(item.quantity) || 1);
    if (clamped === current) {
      setQtyEditing(false);
      setQtyInput(String(current));
      setQtyError('');
      return;
    }
    setQtyBusy(true);
    setQtyError('');
    try {
      await onSyncSave({ ...item, quantity: clamped });
      setQtyInput(String(clamped));
      setQtyEditing(false);
    } catch {
      setQtyError('Could not update quantity.');
      setQtyInput(String(current));
    } finally {
      setQtyBusy(false);
    }
  };

  const handleQuantityFormSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const parsed = Number(qtyInput);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setQtyError('Enter a quantity of at least 1.');
      return;
    }
    await handleQuickQuantityUpdate(parsed);
  };

  const handleApplyCandidate = async (candidate: MetadataCandidate) => {
    if (!item || !onSyncSave) return;
    const { updatedItem, changedFields } = mergeCandidateIntoItem(item, candidate, syncMode);
    const existingCvId = getItemComicVineId(item);
    const candidateCvId =
      candidate.externalIdSource === 'Comic Vine' &&
      typeof candidate.externalId === 'string' &&
      /^(4000|4050)-(\d{1,12})$/.test(candidate.externalId.trim())
        ? candidate.externalId.trim()
        : '';
    const candidateSourceUrl = getSafeExternalSourceHref(candidate.sourceUrl);
    const existingSourceUrl = getItemSourceUrl(item);
    const needsStampOnly =
      changedFields.length === 0 &&
      (!getItemSyncedAt(item) ||
        (Boolean(candidateCvId) && candidateCvId !== existingCvId) ||
        (Boolean(candidateSourceUrl) && candidateSourceUrl !== existingSourceUrl));

    if (changedFields.length === 0 && !needsStampOnly) {
      setSyncMsg('No new fields to update in current mode.');
      return;
    }
    setSyncing(true);
    setSyncError('');
    try {
      const toSave = needsStampOnly ? stampItemSynced(item, candidate) : updatedItem;
      await onSyncSave(toSave);
      setSyncCandidates([]);
      setSyncMsg(
        needsStampOnly
          ? candidateCvId
            ? `Marked as synced (Comic Vine ID ${candidateCvId}).`
            : 'Marked as synced.'
          : `Synced ${changedFields.join(', ')}.`
      );
    } catch {
      setSyncError('Could not save synced metadata.');
    } finally {
      setSyncing(false);
    }
  };

  const handleClearSyncFlag = async () => {
    if (!item || !onSyncSave) return;
    setSyncing(true);
    setSyncError('');
    setSyncMsg('');
    try {
      await onSyncSave(clearItemSyncFlag(item));
      setSyncMsg('Sync flag cleared. This item will be included in batch syncs.');
    } catch {
      setSyncError('Could not clear sync flag.');
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleWishlist = async () => {
    if (!item || !onSyncSave || item.loanedTo) return;
    setStatusBusy(true);
    try {
      const nextStatus = item.status === 'wishlist' ? 'owned' : 'wishlist';
      await onSyncSave({
        ...item,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setStatusBusy(false);
    }
  };

  const handleFetchMarketValue = async () => {
    if (!item) return;
    setMarketOpen(true);
    setMarketLoading(true);
    setMarketError('');
    setMarketMsg('');
    try {
      const qParts = [item.title, item.subtitle].filter(Boolean);
      const query = qParts.length > 0 ? qParts.join(' ') : item.creator || '';
      const rawGrade = item.customFields?.grade;
      const grade =
        typeof rawGrade === 'string' || typeof rawGrade === 'number'
          ? String(rawGrade)
          : undefined;
      const result = await fetchMarketValuation({
        type: item.collectionType,
        query,
        barcode: item.barcode || '',
        condition: item.condition,
        format: item.format || '',
        grade,
        releaseYear: item.releaseYear || new Date().getFullYear(),
        purchasePrice: item.purchasePrice,
      });
      setMarketResult(result);
    } catch (err) {
      setMarketError(
        err instanceof Error ? err.message : 'Unable to fetch market valuation quotes right now.'
      );
    } finally {
      setMarketLoading(false);
    }
  };

  const handleApplyMarketValue = async (value: number, sourceLabel: string) => {
    if (!item || !onSyncSave) return;
    setMarketApplying(true);
    setMarketError('');
    setMarketMsg('');
    try {
      await onSyncSave(
        {
          ...item,
          currentValue: Math.max(0, value),
          updatedAt: new Date().toISOString(),
        },
        sourceLabel
      );
      setMarketMsg(`Updated value to ${formatMoney(value, currency)} (${sourceLabel}).`);
    } catch {
      setMarketError('Could not save updated value.');
    } finally {
      setMarketApplying(false);
    }
  };

  if (!item) return null;

  const meta = COLLECTION_META[item.collectionType];
  const gain = item.currentValue - item.purchasePrice;
  const gainPct = item.purchasePrice > 0 ? Math.round((gain / item.purchasePrice) * 100) : null;
  const relevantDefs = customFieldDefs.filter(
    (d) => d.collectionType === 'all' || d.collectionType === item.collectionType
  );
  const syncedAtRaw = getItemSyncedAt(item);
  const syncedDateLabel = (() => {
    if (!syncedAtRaw) return '';
    const d = new Date(syncedAtRaw);
    if (Number.isNaN(d.getTime())) return syncedAtRaw;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  })();
  const comicVineId = getItemComicVineId(item);
  const comicVineUrl = comicVineId ? getComicVineUrl(comicVineId) : undefined;
  const covrPriceId = getItemCovrPriceId(item);
  const covrPriceUrl = covrPriceId ? getCovrPriceUrl(covrPriceId) : undefined;
  const sourceLink = resolveItemSourceLink(item);

  const handleLoanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!borrowerName.trim()) return;
    setLoanBusy(true);
    try {
      await onLoanItem(item, borrowerName.trim(), borrowerContact.trim(), dueDate);
      setShowLoanForm(false);
    } finally {
      setLoanBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65" onClick={onClose}>
      <aside
        className="w-full max-w-lg h-full overflow-y-auto bg-[#111419] border-l border-[#252B36] p-6 space-y-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${item.title} details`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs text-[#98A2B3]">
              {meta.label} · {STATUS_LABELS[item.status]} · {CONDITION_LABELS[item.condition]}
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#F1F3F5] leading-tight">
              {item.title}
            </h2>
            {item.subtitle && <p className="text-sm text-[#98A2B3]">{item.subtitle}</p>}
            {sourceLink && (
              <div className="pt-0.5">
                <a
                  href={sourceLink.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#98A2B3] hover:text-[#D99B26] transition-colors"
                >
                  {sourceLink.label}
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close item details"
            className="p-2 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Tabs */}
        {(() => {
          const itemLoanCount = loans.filter((l) => l.itemId === item.id).length;
          return (
            <div
              role="tablist"
              aria-label="Item detail sections"
              className="flex items-center gap-5 border-b border-[#252B36] -mt-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'details'}
                onClick={() => setActiveTab('details')}
                className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'details'
                    ? 'border-[#D99B26] text-[#F1F3F5]'
                    : 'border-transparent text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                Details
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'loans'}
                onClick={() => setActiveTab('loans')}
                className={`pb-2.5 inline-flex items-center gap-1.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'loans'
                    ? 'border-[#D99B26] text-[#F1F3F5]'
                    : 'border-transparent text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Loan History
                {itemLoanCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px] text-[#D99B26]">
                    ({itemLoanCount})
                  </span>
                )}
              </button>
            </div>
          );
        })()}

        {activeTab === 'loans' ? (
          <ItemLoanHistoryTab
            item={item}
            loans={loans}
            canEdit={canEdit}
            onLoanItem={onLoanItem}
            onReturnLoan={onReturnLoan}
          />
        ) : (
        <>
        <div className="grid grid-cols-12 gap-5 items-start">
          <div className="col-span-5 space-y-2">
            {(() => {
              const backUrl =
                item.collectionType === 'cards' && typeof item.customFields?.backCoverUrl === 'string'
                  ? item.customFields.backCoverUrl.trim()
                  : '';
              const hasBothSides =
                item.collectionType === 'cards' &&
                Boolean(item.coverUrl && isValidCoverUrl(item.coverUrl)) &&
                Boolean(backUrl && isValidCoverUrl(backUrl));

              const hasExternalTcdbImg =
                item.collectionType === 'cards' &&
                (isExternalTcdbImageUrl(item.coverUrl) || isExternalTcdbImageUrl(backUrl));

              const hintNode = hasExternalTcdbImg ? (
                <p className="text-[10px] leading-snug text-[#D99B26]/90 px-1">
                  Images hosted on tcdb.com may be blocked. Use Edit → Paste Bookmarklet (updated) or Upload to save them locally.
                </p>
              ) : null;

              const frontValid =
                item.collectionType === 'cards' &&
                Boolean(item.coverUrl && isValidCoverUrl(item.coverUrl));
              const backValid =
                item.collectionType === 'cards' &&
                Boolean(backUrl && isValidCoverUrl(backUrl));
              const hasAnyCardImg = frontValid || backValid;

              if (hasBothSides) {
                return (
                  <>
                    <div
                      className="group relative [perspective:1200px] cursor-pointer"
                      onClick={() => setEnlargedOpen(true)}
                      role="button"
                      tabIndex={0}
                      aria-label={`Enlarge ${item.title} (${cardFlipped ? 'back' : 'front'})`}
                      title="Click to enlarge"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setEnlargedOpen(true);
                        }
                      }}
                    >
                      <div
                        className={`relative aspect-[2/3] w-full transition-transform duration-500 [transform-style:preserve-3d] ${
                          cardFlipped ? '[transform:rotateY(180deg)]' : ''
                        }`}
                      >
                        <div className="absolute inset-0 rounded-xl overflow-hidden border border-[#252B36] group-hover:border-[#D99B26]/60 transition-colors [backface-visibility:hidden]">
                          <CoverArtwork
                            title={item.title}
                            creator={item.creator}
                            collectionType="cards"
                            coverUrl={item.coverUrl}
                            aspect="portrait"
                          />
                        </div>
                        <div className="absolute inset-0 rounded-xl overflow-hidden border border-[#D99B26]/50 group-hover:border-[#D99B26] transition-colors [backface-visibility:hidden] [transform:rotateY(180deg)]">
                          <CoverArtwork
                            title={`${item.title} (Back)`}
                            creator={item.creator}
                            collectionType="cards"
                            coverUrl={backUrl}
                            aspect="portrait"
                          />
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-[#0D0F12]/80 border border-[#252B36] text-[#F1F3F5] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#D99B26]" />
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCardFlipped((f) => !f)}
                        className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <RotateCw className="w-3.5 h-3.5 text-[#D99B26] shrink-0" />
                        {cardFlipped ? 'Front' : 'Flip'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEnlargedOpen(true)}
                        className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#D99B26] shrink-0" />
                        Enlarge
                      </button>
                    </div>
                    {hintNode}
                  </>
                );
              }

              return (
                <>
                  {hasAnyCardImg ? (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setEnlargedOpen(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setEnlargedOpen(true);
                        }
                      }}
                      aria-label={`Enlarge ${item.title}`}
                      title="Click to enlarge"
                      className="group relative rounded-xl overflow-hidden border border-[#252B36] hover:border-[#D99B26]/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D99B26]"
                    >
                      <CoverArtwork
                        title={item.title}
                        creator={item.creator}
                        collectionType="cards"
                        coverUrl={item.coverUrl || backUrl}
                        aspect="portrait"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-[#0D0F12]/80 border border-[#252B36] text-[#F1F3F5] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#D99B26]" />
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-xl overflow-hidden border border-[#252B36]">
                      <CoverArtwork
                        title={item.title}
                        creator={item.creator}
                        collectionType={item.collectionType}
                        coverUrl={item.coverUrl || backUrl}
                        aspect={item.collectionType === 'music' ? 'square' : 'portrait'}
                      />
                    </div>
                  )}
                  {hasAnyCardImg && (
                    <button
                      type="button"
                      onClick={() => setEnlargedOpen(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5 text-[#D99B26]" />
                      Enlarge Image
                    </button>
                  )}
                  {item.collectionType === 'books' && canEdit && onSyncSave && (
                    <div className="space-y-1.5">
                      <p className="inline-flex items-center gap-1 text-[10px] font-medium text-[#98A2B3] px-0.5">
                        <ImageDown className="w-3 h-3 text-[#D99B26]" />
                        Pull cover from
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void handleFetchSync('amazon')}
                          className="px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors cursor-pointer truncate"
                        >
                          Amazon
                        </button>
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void handleFetchSync('googlebooks')}
                          className="px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors cursor-pointer truncate"
                        >
                          Google
                        </button>
                      </div>
                    </div>
                  )}
                  {hintNode}
                </>
              );
            })()}
          </div>
          <div className="col-span-7 space-y-4">
            <div className="space-y-1">
              <p className="text-xs text-[#98A2B3]">{meta.creatorLabel}</p>
              {item.collectionType === 'music' && item.creator?.trim() && onOpenMusicGroup ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenMusicGroup('artist', item.creator!.trim(), item.status === 'wishlist')
                  }
                  className="text-sm font-medium text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                >
                  {item.creator}
                </button>
              ) : item.collectionType === 'books' && onOpenSeries && getBookAuthors(item).length > 0 ? (
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm font-medium">
                  {getBookAuthors(item).map((author, idx) => (
                    <span key={author} className="inline-flex items-center gap-1.5">
                      {idx > 0 && <span className="text-[#667085]" aria-hidden="true">·</span>}
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSeries('books', author, item.status === 'wishlist', 'author')
                        }
                        className="text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                      >
                        {author}
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm font-medium text-[#F1F3F5]">{item.creator || '—'}</p>
              )}
            </div>
            <div className="space-y-1">
              <p className="text-xs text-[#98A2B3]">{meta.publisherLabel}</p>
              <p className="text-sm text-[#F1F3F5]">
                {[item.publisher, item.releaseYear || ''].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
            {item.collectionType === 'music' && (() => {
              const styles = getMusicStyles(item);
              if (styles.length === 0) return null;
              return (
                <div className="space-y-1">
                  <p className="text-xs text-[#98A2B3]">Style</p>
                  {onOpenMusicGroup ? (
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
                      {styles.map((styleName, idx) => (
                        <span key={styleName} className="inline-flex items-center gap-1.5">
                          {idx > 0 && <span className="text-[#667085]" aria-hidden="true">·</span>}
                          <button
                            type="button"
                            onClick={() =>
                              onOpenMusicGroup('style', styleName, item.status === 'wishlist')
                            }
                            className="text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                          >
                            {styleName}
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-[#F1F3F5]">{styles.join(' · ')}</p>
                  )}
                </div>
              );
            })()}
            {item.collectionType === 'games' && (
              <>
                <div className="space-y-1">
                  <p className="text-xs text-[#98A2B3]">Platform</p>
                  <p className="text-sm text-[#F1F3F5]">
                    {typeof item.customFields?.platform === 'string' && item.customFields.platform.trim()
                      ? item.customFields.platform
                      : '—'}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-[#98A2B3]">Series</p>
                  {typeof item.customFields?.series === 'string' && item.customFields.series.trim() ? (
                    onOpenSeries ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenSeries(
                            'games',
                            String(item.customFields!.series).trim(),
                            item.status === 'wishlist'
                          )
                        }
                        className="text-sm text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                      >
                        {item.customFields.series}
                      </button>
                    ) : (
                      <p className="text-sm text-[#F1F3F5]">{item.customFields.series}</p>
                    )
                  ) : (
                    <p className="text-sm text-[#F1F3F5]">—</p>
                  )}
                </div>
              </>
            )}
            {(item.collectionType === 'books' || item.collectionType === 'movies') &&
              typeof item.customFields?.series === 'string' &&
              item.customFields.series.trim() && (
                <div className="space-y-1">
                  <p className="text-xs text-[#98A2B3]">Series</p>
                  {onOpenSeries ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSeries(
                          item.collectionType,
                          String(item.customFields!.series).trim(),
                          item.status === 'wishlist'
                        )
                      }
                      className="text-sm text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                    >
                      {item.customFields.series}
                    </button>
                  ) : (
                    <p className="text-sm text-[#F1F3F5]">{item.customFields.series}</p>
                  )}
                </div>
              )}
            {item.collectionType === 'comics' && (() => {
              const comicSeries = extractComicSeries(item);
              if (!comicSeries) return null;
              return (
                <div className="space-y-1">
                  <p className="text-xs text-[#98A2B3]">Series</p>
                  {onOpenSeries ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSeries('comics', comicSeries, item.status === 'wishlist')
                      }
                      className="text-sm text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                    >
                      {comicSeries}
                    </button>
                  ) : (
                    <p className="text-sm text-[#F1F3F5]">{comicSeries}</p>
                  )}
                </div>
              );
            })()}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[#98A2B3]">Location</p>
                {canEdit && onSyncSave && !locationEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setLocationInput(item.location || '');
                      setLocationError('');
                      setLocationEditing(true);
                    }}
                    className="text-[11px] text-[#98A2B3] hover:text-[#E6AC3C] underline underline-offset-2 cursor-pointer"
                  >
                    {item.location ? 'Change' : 'Assign'}
                  </button>
                )}
              </div>
              {locationEditing && canEdit && onSyncSave ? (
                <form
                  onSubmit={(e) => void handleSaveLocation(e)}
                  className="space-y-2 rounded-lg bg-[#151920] border border-[#252B36] p-2.5"
                >
                  <AutocompleteInput
                    value={locationInput}
                    onChange={(v) => {
                      setLocationInput(v);
                      if (locationError) setLocationError('');
                    }}
                    options={locationOptions}
                    placeholder="e.g. Shelf A · Long Box 2"
                    ariaLabel="Storage Location"
                    compact
                    disabled={locationSaving}
                    maxResults={60}
                  />
                  {locationError && (
                    <p className="text-[11px] text-rose-400">{locationError}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={locationSaving}
                      className="px-2.5 py-1 rounded-md bg-[#D99B26] hover:bg-[#E6AC3C] text-[#0D0F12] text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {locationSaving ? 'Saving…' : 'Save'}
                    </button>
                    {item.location && (
                      <button
                        type="button"
                        disabled={locationSaving}
                        onClick={() => void handleSaveLocation(undefined, '')}
                        className="px-2 py-1 rounded-md bg-[#1C212A] border border-[#2C3340] text-[11px] text-rose-300 hover:border-rose-400/50 disabled:opacity-50 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={locationSaving}
                      onClick={() => {
                        setLocationEditing(false);
                        setLocationError('');
                        setLocationInput(item.location || '');
                      }}
                      className="px-2 py-1 rounded-md text-[11px] text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  {item.location && onOpenLocation ? (
                    <button
                      type="button"
                      onClick={() => onOpenLocation(item.location!)}
                      className="text-sm text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left truncate"
                    >
                      {item.location}
                    </button>
                  ) : (
                    <p className={`text-sm truncate ${item.location ? 'text-[#F1F3F5]' : 'text-[#667085]'}`}>
                      {item.location || 'Unassigned'}
                    </p>
                  )}
                  {item.location && onOpenLocationQr && (
                    <button
                      type="button"
                      onClick={() => onOpenLocationQr(item.location!)}
                      title={`QR label for ${item.location}`}
                      aria-label={`QR label for ${item.location}`}
                      className="p-1 rounded text-[#98A2B3] hover:text-[#D99B26] hover:bg-[#1C212A] transition-colors shrink-0 cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs text-[#98A2B3]">Quantity</p>
              {canEdit && onSyncSave ? (
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#151920] border border-[#252B36] p-0.5">
                    <button
                      type="button"
                      disabled={qtyBusy || (item.quantity || 1) <= 1}
                      onClick={() => void handleQuickQuantityUpdate((item.quantity || 1) - 1)}
                      aria-label="Decrease quantity"
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    {qtyEditing ? (
                      <form onSubmit={(e) => void handleQuantityFormSubmit(e)} className="inline-flex">
                        <input
                          type="number"
                          min={1}
                          max={9999}
                          value={qtyInput}
                          onChange={(e) => {
                            setQtyInput(e.target.value);
                            if (qtyError) setQtyError('');
                          }}
                          onBlur={() => void handleQuantityFormSubmit()}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setQtyEditing(false);
                              setQtyInput(String(Math.max(1, Number(item.quantity) || 1)));
                              setQtyError('');
                            }
                          }}
                          aria-label="Quantity"
                          autoFocus
                          className="w-14 h-7 px-1.5 text-center rounded bg-[#0D0F12] border border-[#D99B26] font-mono tabular-nums text-xs text-[#F1F3F5] focus:outline-none"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        disabled={qtyBusy}
                        onClick={() => {
                          setQtyInput(String(Math.max(1, Number(item.quantity) || 1)));
                          setQtyError('');
                          setQtyEditing(true);
                        }}
                        title="Click to enter exact quantity"
                        aria-label={`Quantity ${item.quantity || 1}. Click to edit`}
                        className="min-w-[2.5rem] h-7 px-2 rounded-md font-mono tabular-nums text-xs font-semibold text-[#F1F3F5] hover:bg-[#1C212A] hover:text-[#E6AC3C] transition-colors cursor-pointer inline-flex items-center justify-center"
                      >
                        {qtyBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" /> : item.quantity || 1}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={qtyBusy || (item.quantity || 1) >= 9999}
                      onClick={() => void handleQuickQuantityUpdate((item.quantity || 1) + 1)}
                      aria-label="Increase quantity"
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {qtyError && <p className="text-[11px] text-rose-400">{qtyError}</p>}
                </div>
              ) : (
                <p className="text-sm font-mono tabular-nums text-[#F1F3F5]">{item.quantity || 1}</p>
              )}
            </div>
            {item.barcode && (
              <div className="space-y-1">
                <p className="text-xs text-[#98A2B3]">Barcode / ISBN</p>
                <p className="text-sm font-mono tabular-nums text-[#F1F3F5]">{item.barcode}</p>
              </div>
            )}
          </div>
        </div>

        {/* Valuation Strip */}
        <div className="space-y-3 border-y border-[#252B36] py-4">
          <div className="grid grid-cols-3 divide-x divide-[#252B36]">
            <div className="pr-3">
              <p className="text-xs text-[#98A2B3]">Purchase</p>
              <p className="font-mono tabular-nums text-base font-medium text-[#F1F3F5] mt-1">
                {formatMoney(item.purchasePrice, currency)}
              </p>
            </div>
            <div className="px-3">
              <p className="text-xs text-[#98A2B3]">Est. Value</p>
              <p className="font-mono tabular-nums text-base font-semibold text-[#D99B26] mt-1">
                {formatMoney(item.currentValue, currency)}
              </p>
            </div>
            <div className="pl-3">
              <p className="text-xs text-[#98A2B3]">Change</p>
              <p
                className={`font-mono tabular-nums text-base font-medium mt-1 ${
                  gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {gain >= 0 ? '+' : ''}
                {formatMoney(gain, currency)}
                {gainPct !== null ? (
                  <span className="text-xs text-[#98A2B3] ml-1">({gainPct}%)</span>
                ) : null}
              </p>
            </div>
          </div>

          <ItemValuationTrend
            item={item}
            history={valuationHistory}
            loading={valuationHistoryLoading}
            currency={currency}
          />

          {canEdit && onSyncSave && (
            <div className="space-y-2 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {marketMsg ? (
                  <p className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {marketMsg}
                  </p>
                ) : (
                  <span className="text-[11px] text-[#667085]">
                    {item.collectionType === 'cards'
                      ? 'Live quotes via eBay · Reload from TCDB to update value'
                      : item.collectionType === 'comics' && covrPriceUrl
                        ? 'Live quotes via eBay · Open CovrPrice to update FMV'
                        : 'Live quotes via PriceCharting, Discogs & eBay'}
                  </span>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  {item.collectionType === 'comics' && covrPriceUrl && (
                    <a
                      href={covrPriceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#98A2B3] hover:text-[#D99B26] whitespace-nowrap shrink-0 transition-colors"
                    >
                      Update via CovrPrice
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={marketLoading}
                    onClick={() => void handleFetchMarketValue()}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D99B26] hover:text-[#E6AC3C] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {marketLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <TrendingUp className="w-3.5 h-3.5" />
                    )}
                    Check Market Value
                  </button>
                </div>
              </div>
            </div>
          )}

          {canEdit && onSyncSave && marketOpen && (
            <MarketValuationPanel
              loading={marketLoading}
              error={marketError}
              result={marketResult}
              currency={currency}
              applying={marketApplying}
              onApply={(val, label) => void handleApplyMarketValue(val, label)}
              onClose={() => setMarketOpen(false)}
              applyButtonLabel="Apply Value"
            />
          )}
        </div>

        {/* Acquisition & Loan Status */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">
              {item.status === 'wishlist' ? 'Wishlist Status' : 'Loan Status'}
            </h3>
            <div className="flex items-center gap-3">
              {canEdit && onSyncSave && !item.loanedTo && (
                <button
                  type="button"
                  disabled={statusBusy}
                  onClick={() => void handleToggleWishlist()}
                  className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    item.status === 'wishlist'
                      ? 'text-emerald-400 hover:text-emerald-300'
                      : 'text-[#D99B26] hover:text-[#E6AC3C]'
                  }`}
                >
                  {statusBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        item.status === 'wishlist' ? 'fill-emerald-400' : ''
                      }`}
                    />
                  )}
                  {item.status === 'wishlist' ? 'Mark as Owned' : 'Add to Wishlist'}
                </button>
              )}
              {loans.some((l) => l.itemId === item.id) && (
                <button
                  type="button"
                  onClick={() => setActiveTab('loans')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#98A2B3] hover:text-[#D99B26] cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  View history
                </button>
              )}
              {canEdit && !item.loanedTo && item.status !== 'wishlist' && (
                <button
                  onClick={() => setShowLoanForm((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Lend item
                </button>
              )}
            </div>
          </div>

          {item.loanedTo ? (
            <div className="flex items-center justify-between gap-4 rounded-xl bg-[#151920] border border-[#252B36] p-4">
              <div>
                <p className="text-sm font-medium text-[#F1F3F5]">Loaned to {item.loanedTo}</p>
                <p className="text-xs text-[#98A2B3] mt-0.5 font-mono tabular-nums">
                  Out {item.loanDate || '—'}
                  {item.loanDueDate ? ` · Due ${item.loanDueDate}` : ''}
                </p>
              </div>
              {canEdit && (
                <button
                  onClick={() => onReturnLoan(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-emerald-500/60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Mark Returned
                </button>
              )}
            </div>
          ) : showLoanForm ? (
            <form
              onSubmit={handleLoanSubmit}
              className="rounded-xl bg-[#151920] border border-[#252B36] p-4 space-y-3"
            >
              <input
                type="text"
                required
                value={borrowerName}
                onChange={(e) => setBorrowerName(e.target.value)}
                placeholder="Borrower name"
                className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={borrowerContact}
                  onChange={(e) => setBorrowerContact(e.target.value)}
                  placeholder="Email or phone"
                  className="px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLoanForm(false)}
                  className="px-3 py-1.5 text-xs text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loanBusy}
                  className="px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer"
                >
                  Confirm Loan
                </button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-[#98A2B3]">
              {item.status === 'wishlist'
                ? 'On your wishlist — not yet acquired.'
                : 'Available in vault.'}
            </p>
          )}
        </div>

        {/* Metadata Table */}
        <div className="space-y-2.5 pt-2 border-t border-[#252B36]">
          <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">Specifications</h3>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
            <div>
              <dt className="text-xs text-[#98A2B3]">Format</dt>
              <dd className="text-[#F1F3F5]">{item.format || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Genre</dt>
              <dd className="text-[#F1F3F5]">
                {item.collectionType === 'music' && item.genre?.trim() && onOpenMusicGroup ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenMusicGroup('genre', item.genre!.trim(), item.status === 'wishlist')
                    }
                    className="text-sm text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                  >
                    {item.genre}
                  </button>
                ) : item.collectionType === 'movies' && onOpenSeries && getMovieGenres(item).length > 0 ? (
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
                    {getMovieGenres(item).map((g, idx) => (
                      <span key={g} className="inline-flex items-center gap-1.5">
                        {idx > 0 && <span className="text-[#667085]" aria-hidden="true">·</span>}
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSeries('movies', g, item.status === 'wishlist', 'genre')
                          }
                          className="text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                        >
                          {g}
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  item.genre || '—'
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Rating</dt>
              <dd className="font-mono tabular-nums text-[#F1F3F5]">
                {item.rating > 0 ? `${item.rating} / 5` : 'Unrated'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Purchase Date</dt>
              <dd className="font-mono tabular-nums text-[#F1F3F5]">{item.purchaseDate || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Catalog Source</dt>
              <dd className="text-[#F1F3F5]">{item.metadataSource || 'Manual'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Sync Status</dt>
              <dd className="flex flex-wrap items-center gap-2 text-[#F1F3F5]">
                {syncedAtRaw ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-emerald-400 text-xs font-mono">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      Synced · {syncedDateLabel}
                    </span>
                    {canEdit && onSyncSave && (
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => void handleClearSyncFlag()}
                        className="text-[11px] text-[#98A2B3] hover:text-[#E6AC3C] underline underline-offset-2 disabled:opacity-50 cursor-pointer"
                      >
                        Clear flag
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-xs text-[#667085]">Not synced</span>
                )}
              </dd>
            </div>
            {(comicVineId || (item.collectionType === 'comics' && canEdit && onSyncSave)) && (
              <div>
                <dt className="text-xs text-[#98A2B3]">Comic Vine ID</dt>
                <dd className="flex flex-wrap items-center gap-2 font-mono text-xs">
                  {comicVineId ? (
                    comicVineUrl ? (
                      <a
                        href={comicVineUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#D99B26] hover:text-[#E6AC3C] transition-colors"
                      >
                        {comicVineId}
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-[#F1F3F5]">{comicVineId}</span>
                    )
                  ) : (
                    <span className="text-[#667085] font-sans">Not linked</span>
                  )}
                  {item.collectionType === 'comics' && canEdit && onSyncSave && (
                    <button
                      type="button"
                      onClick={() => {
                        setComicVineInput(comicVineId);
                        setSyncOpen(true);
                        setSyncError('');
                        setSyncMsg('');
                      }}
                      className="text-[11px] font-sans text-[#98A2B3] hover:text-[#E6AC3C] underline underline-offset-2 cursor-pointer"
                    >
                      {comicVineId ? 'Change' : 'Enter ID'}
                    </button>
                  )}
                </dd>
              </div>
            )}
            {(covrPriceId || (item.collectionType === 'comics' && canEdit && onSyncSave)) && (
              <div className={covrPriceEditing ? 'col-span-2' : undefined}>
                <dt className="text-xs text-[#98A2B3]">CovrPrice</dt>
                <dd className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 font-mono">
                    {covrPriceId ? (
                      covrPriceUrl ? (
                        <a
                          href={covrPriceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#D99B26] hover:text-[#E6AC3C] transition-colors truncate max-w-full"
                        >
                          <span className="truncate">{covrPriceId}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-[#F1F3F5] truncate">{covrPriceId}</span>
                      )
                    ) : (
                      <span className="text-[#667085] font-sans">Not linked</span>
                    )}
                    {item.collectionType === 'comics' && canEdit && onSyncSave && !covrPriceEditing && (
                      <button
                        type="button"
                        onClick={() => {
                          setCovrPriceInput(covrPriceUrl || covrPriceId);
                          setCovrPriceEditing(true);
                          setCovrPriceError('');
                          setCovrPriceMsg('');
                        }}
                        className="text-[11px] font-sans text-[#98A2B3] hover:text-[#E6AC3C] underline underline-offset-2 cursor-pointer"
                      >
                        {covrPriceId ? 'Change' : 'Add URL'}
                      </button>
                    )}
                  </div>

                  {covrPriceEditing && item.collectionType === 'comics' && canEdit && onSyncSave && (
                    <form
                      onSubmit={(e) => void handleSaveCovrPrice(e)}
                      className="rounded-lg bg-[#151920] border border-[#252B36] p-3 space-y-2"
                    >
                      <input
                        type="text"
                        value={covrPriceInput}
                        onChange={(e) => {
                          setCovrPriceInput(e.target.value);
                          if (covrPriceError) setCovrPriceError('');
                        }}
                        placeholder="https://covrprice.com/issue/... or issue slug"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                        autoFocus
                      />
                      <p className="text-[11px] text-[#667085]">
                        Paste a CovrPrice issue URL or slug. Open the saved link to update FMV valuation via Auto-Importer.
                      </p>
                      {covrPriceError && (
                        <p className="inline-flex items-center gap-1.5 text-[11px] text-rose-400">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          {covrPriceError}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="submit"
                          disabled={covrPriceSaving}
                          className="px-2.5 py-1 rounded-lg bg-[#D99B26] hover:bg-[#E6AC3C] text-[#0D0F12] text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                        >
                          {covrPriceSaving ? 'Saving...' : 'Save'}
                        </button>
                        {covrPriceId && (
                          <button
                            type="button"
                            disabled={covrPriceSaving}
                            onClick={() => void handleRemoveCovrPrice()}
                            className="px-2.5 py-1 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] text-rose-300 hover:border-rose-400/50 disabled:opacity-50 cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={covrPriceSaving}
                          onClick={() => {
                            setCovrPriceEditing(false);
                            setCovrPriceError('');
                            setCovrPriceInput(covrPriceId);
                          }}
                          className="px-2.5 py-1 rounded-lg text-[11px] text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {!covrPriceEditing && covrPriceMsg && (
                    <p className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 font-sans">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      {covrPriceMsg}
                    </p>
                  )}
                </dd>
              </div>
            )}
            {item.collectionType === 'cards' && (
              <>
                {typeof item.customFields?.series === 'string' && item.customFields.series.trim() && (
                  <div>
                    <dt className="text-xs text-[#98A2B3]">Set / Series</dt>
                    <dd>
                      {onOpenSeries ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSeries(
                              'cards',
                              String(item.customFields!.series).trim(),
                              item.status === 'wishlist'
                            )
                          }
                          className="text-sm text-[#D99B26] hover:text-[#E6AC3C] hover:underline underline-offset-2 transition-colors cursor-pointer text-left"
                        >
                          {item.customFields.series}
                        </button>
                      ) : (
                        <span className="text-[#F1F3F5]">{item.customFields.series}</span>
                      )}
                    </dd>
                  </div>
                )}
                {item.customFields?.cardNumber !== undefined && String(item.customFields.cardNumber).trim() !== '' && (
                  <div>
                    <dt className="text-xs text-[#98A2B3]">Card #</dt>
                    <dd className="font-mono tabular-nums text-[#F1F3F5]">#{String(item.customFields.cardNumber)}</dd>
                  </div>
                )}
              </>
            )}
            {relevantDefs.map((def) => {
              const val = item.customFields?.[def.fieldKey];
              if (val === undefined || val === '') return null;
              return (
                <div key={def.id}>
                  <dt className="text-xs text-[#98A2B3]">{def.label}</dt>
                  <dd className="text-[#F1F3F5]">
                    {typeof val === 'boolean' ? (val ? 'Yes' : 'No') : String(val)}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>

        {/* Tags */}
        {item.tags && item.tags.length > 0 && (
          <div className="pt-2 border-t border-[#252B36] space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs text-[#98A2B3]">
              <Tag className="w-3.5 h-3.5 text-[#D99B26]" />
              Tags
            </p>
            <div className="flex flex-wrap gap-1.5">
              {item.tags.map((tag) =>
                onOpenTag ? (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onOpenTag(tag, item.collectionType, item.status === 'wishlist')}
                    title={`Filter by tag "${tag}"`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#151920] border border-[#2C3340] text-xs font-medium text-[#E6AC3C] hover:bg-[#D99B26]/15 hover:border-[#D99B26] transition-colors cursor-pointer"
                  >
                    {tag}
                  </button>
                ) : (
                  <span
                    key={tag}
                    className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#151920] border border-[#2C3340] text-xs font-medium text-[#F1F3F5]"
                  >
                    {tag}
                  </span>
                )
              )}
            </div>
          </div>
        )}

        {/* Notes */}
        {item.notes && (
          <div className="pt-2 border-t border-[#252B36] space-y-1">
            <h3 className="text-xs text-[#98A2B3]">Archival Notes</h3>
            <p className="text-sm text-[#F1F3F5] leading-relaxed whitespace-pre-wrap">{item.notes}</p>
          </div>
        )}

        {/* Encrypted Private Notes */}
        {noteStatus !== 'idle' && (
          <div className="pt-2 border-t border-[#252B36] space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs text-[#D99B26]">
              <Lock className="w-3.5 h-3.5" />
              Encrypted Private Note
            </p>
            {noteStatus === 'ok' ? (
              <p className="text-sm text-[#F1F3F5] bg-[#151920] border border-[#252B36] rounded-lg p-3 whitespace-pre-wrap">
                {decryptedNote}
              </p>
            ) : (
              <p className="text-xs text-[#98A2B3] bg-[#151920] border border-[#252B36] rounded-lg p-3">
                Locked with a custom passphrase. Unlock your vault passphrase in Settings to view.
              </p>
            )}
          </div>
        )}

        {/* Inline Manual Metadata Sync Panel */}
        {canEdit && onSyncSave && syncOpen && (
          <div className="rounded-xl bg-[#151920] border border-[#252B36] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F3F5]">
                <RefreshCw className={`w-3.5 h-3.5 text-[#D99B26] ${syncing ? 'animate-spin' : ''}`} />
                Metadata & Cover Sync
              </p>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {item.collectionType === 'books' && (
                  <select
                    value={bookCoverSource}
                    disabled={syncing}
                    onChange={(e) => {
                      const next = e.target.value as BookCoverSource;
                      setBookCoverSource(next);
                      void handleFetchSync(next);
                    }}
                    aria-label="Book cover source"
                    className="px-2 py-1 rounded bg-[#0D0F12] border border-[#252B36] text-[11px] text-[#F1F3F5]"
                  >
                    <option value="auto">All Sources</option>
                    <option value="amazon">Amazon</option>
                    <option value="googlebooks">Google Books</option>
                    <option value="openlibrary">Open Library</option>
                  </select>
                )}
                <select
                  value={syncMode}
                  disabled={syncing}
                  onChange={(e) => setSyncMode(e.target.value as SyncMergeMode)}
                  className="px-2 py-1 rounded bg-[#0D0F12] border border-[#252B36] text-[11px] text-[#F1F3F5]"
                >
                  <option value="fill_missing">Fill missing</option>
                  <option value="overwrite">Replace metadata</option>
                </select>
                <button
                  type="button"
                  onClick={() => setSyncOpen(false)}
                  aria-label="Close sync panel"
                  className="text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {item.collectionType === 'comics' && (
              <form
                onSubmit={(e) => void handleSyncByComicVineId(e)}
                className="space-y-1.5 pt-2 border-t border-[#252B36]/70"
              >
                <label className="block text-[11px] text-[#98A2B3]">
                  Sync by Comic Vine ID or URL
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={comicVineInput}
                    onChange={(e) => setComicVineInput(e.target.value)}
                    placeholder="4000-33282 or comicvine URL"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                  />
                  <button
                    type="submit"
                    disabled={syncing || !comicVineInput.trim()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sync by ID
                  </button>
                </div>
              </form>
            )}

            {syncing && (
              <p className="inline-flex items-center gap-2 text-xs text-[#E6AC3C]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {syncMsg || 'Searching external catalogs…'}
              </p>
            )}
            {!syncing && syncError && (
              <p className="inline-flex items-center gap-1.5 text-xs text-rose-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {syncError}
              </p>
            )}
            {!syncing && syncMsg && (
              <p className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {syncMsg}
              </p>
            )}

            {syncCandidates.length > 0 && (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {syncCandidates.slice(0, 5).map((cand, idx) => (
                  <div
                    key={`${cand.title}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-lg bg-[#0D0F12] border border-[#252B36] p-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-12 rounded overflow-hidden shrink-0 border border-[#252B36]">
                        <CoverArtwork
                          title={cand.title}
                          collectionType={item.collectionType}
                          coverUrl={cand.coverUrl}
                          aspect="portrait"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#F1F3F5] truncate">{cand.title}</p>
                        <p className="text-[11px] text-[#98A2B3] truncate">
                          {[cand.creator, cand.releaseYear || '', cand.metadataSource, cand.externalId]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.collectionType === 'books' && cand.coverUrl?.trim() && (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void handleApplyCoverOnly(cand)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                        >
                          Cover Only
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => void handleApplyCandidate(cand)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-[11px] font-semibold hover:bg-[#E6AC3C] cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        </>
        )}

        {/* Actions */}
        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#252B36]">
            <button
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {onSellItem && item.status !== 'wishlist' && (
                <button
                  type="button"
                  onClick={() => onSellItem(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C212A] border border-[#D99B26]/40 text-xs font-medium text-[#E6AC3C] hover:border-[#D99B26] hover:bg-[#D99B26]/10 transition-colors cursor-pointer"
                >
                  <BadgeDollarSign className="w-3.5 h-3.5" />
                  Sell
                </button>
              )}
              {onSyncSave && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void handleFetchSync()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#D99B26] ${syncing ? 'animate-spin' : ''}`} />
                  Sync Metadata
                </button>
              )}
              <button
                onClick={() => onEdit(item)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
                Edit Item
              </button>
            </div>
          </div>
        )}
      </aside>

      <ConfirmActionModal
        open={confirmDeleteOpen}
        title={`Delete "${item.title}"?`}
        description="This permanently removes this item and any associated loan records from your vault. This action cannot be undone."
        confirmLabel="Delete Item"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={async () => {
          await onDelete(item);
        }}
      />

      {item.collectionType === 'cards' && (
        <CardImageLightbox
          open={enlargedOpen}
          title={item.title}
          subtitle={[item.creator, item.releaseYear || ''].filter(Boolean).join(' · ') || undefined}
          frontUrl={item.coverUrl}
          backUrl={typeof item.customFields?.backCoverUrl === 'string' ? item.customFields.backCoverUrl : undefined}
          initialFlipped={cardFlipped}
          onFlippedChange={setCardFlipped}
          onClose={() => setEnlargedOpen(false)}
        />
      )}
    </div>
  );
}
