import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Calculator,
  ClipboardPaste,
  ExternalLink,
  FileCode2,
  Heart,
  ImageDown,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  Maximize2,
  Puzzle,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_COLLECTION_TYPES,
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CONDITION_LABELS,
  ConditionGrade,
  CURRENCY_SYMBOLS,
  CurrencyCode,
  CustomFieldDef,
  FIELD_LIMITS,
  ItemStatus,
  MetadataCandidate,
  STATUS_LABELS,
  getSafeExternalSourceHref,
  isValidCoverUrl,
  isValidTcdbUrl,
  makeSafeId,
  matchGamePlatform,
} from '../types';
import { decryptString, encryptString, isEncryptedEnvelope } from '../lib/crypto';
import {
  BOOK_COVER_SOURCE_LABELS,
  BookCoverSource,
  COMIC_VINE_ID_KEY,
  COVRPRICE_ID_KEY,
  METADATA_SYNCED_AT_KEY,
  SOURCE_URL_KEY,
  getCovrPriceUrl,
  lookupByComicVineId,
  parseComicVineIdInput,
  parseCovrPriceIdInput,
} from '../lib/metadataSync';
import { prepareCoverDataUrl } from '../lib/imageUpload';
import {
  importItemFromUrlClient,
  scrapeTcdbCardClient,
  uploadCoverImage,
} from '../lib/localSqlClient';
import {
  ImportedCardData,
  parseBookmarkletJson,
  parseTcdbCardHtmlClient,
} from '../lib/cardImport';
import {
  ImportMatchCandidate,
  ImportedUniversalItem,
  evaluateImportMatches,
  parseAutoImportJson,
} from '../lib/autoImporter';
import {
  CardMatchCandidate,
  evaluateCardImportMatches,
} from '../lib/checklistMatch';
import {
  getAutocompleteOptions,
  getUserSeriesOptions,
  getUserStorageLocations,
} from '../lib/autocompleteOptions';
import { dedupeTags, getVaultTagStats } from '../lib/tags';
import { AutocompleteInput } from './AutocompleteInput';
import { TagPicker } from './TagPicker';
import { CoverArtwork } from './CoverArtwork';
import { CardImageLightbox } from './CardImageLightbox';
import { ImportMatchModal } from './ImportMatchModal';
import { PhotoIdentifyPanel } from './PhotoIdentifyPanel';
import { TcdbCompanionSetup } from './TcdbCompanionPanel';
import {
  fetchMarketValuation,
  MarketValuationPanel,
  MarketValuationResult,
} from './MarketValuationPanel';

interface ItemFormModalProps {
  open: boolean;
  initialItem: Partial<CollectionItem> | null;
  existingItems?: CollectionItem[];
  matchedExistingOnOpen?: boolean;
  matchedReasonLabel?: string;
  skipAutoMatchOnOpen?: boolean;
  defaultType: CollectionType;
  enabledCollections?: CollectionType[];
  familyId: string;
  ownerId: string;
  currency: CurrencyCode;
  customFieldDefs: CustomFieldDef[];
  encryptionPassphrase?: string;
  isSqlMode?: boolean;
  onClose: () => void;
  onSave: (item: CollectionItem, isNew: boolean, valuationSource?: string) => Promise<void>;
  incomingTcdbCard?: { id: number; card: ImportedCardData } | null;
  onConsumedIncomingCard?: () => void;
  incomingImportedItem?: { id: number; item: ImportedUniversalItem } | null;
  onConsumedIncomingImportedItem?: () => void;
}

export function ItemFormModal({
  open,
  initialItem,
  existingItems = [],
  matchedExistingOnOpen = false,
  matchedReasonLabel = '',
  skipAutoMatchOnOpen = false,
  defaultType,
  enabledCollections = ALL_COLLECTION_TYPES,
  familyId,
  ownerId,
  currency,
  customFieldDefs,
  encryptionPassphrase,
  isSqlMode = false,
  onClose,
  onSave,
  incomingTcdbCard,
  onConsumedIncomingCard,
  incomingImportedItem,
  onConsumedIncomingImportedItem,
}: ItemFormModalProps) {
  const [matchedExistingCard, setMatchedExistingCard] = useState<CollectionItem | null>(null);
  const [matchedReason, setMatchedReason] = useState('');
  const [pendingMatchPrompt, setPendingMatchPrompt] = useState<
    | {
        kind: 'item';
        imported: ImportedUniversalItem;
        sourceLabel: string;
        candidates: ImportMatchCandidate[];
      }
    | {
        kind: 'card';
        card: ImportedCardData;
        sourceLabel: string;
        candidates: CardMatchCandidate[];
      }
    | null
  >(null);
  const [forceCreateNew, setForceCreateNew] = useState(false);
  const effectiveExisting: Partial<CollectionItem> | null = forceCreateNew
    ? null
    : initialItem?.id
      ? initialItem
      : matchedExistingCard;
  const isNew = !effectiveExisting?.id;
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);
  const backCoverFileInputRef = useRef<HTMLInputElement | null>(null);
  const tcdbHtmlInputRef = useRef<HTMLInputElement | null>(null);
  const lastIncomingTcdbIdRef = useRef<number | null>(null);
  const lastIncomingUniversalIdRef = useRef<number | null>(null);

  const [collectionType, setCollectionType] = useState<CollectionType>(defaultType);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [creator, setCreator] = useState('');
  const [publisher, setPublisher] = useState('');
  const [platform, setPlatform] = useState('');
  const [gameSeries, setGameSeries] = useState('');
  const [musicStyle, setMusicStyle] = useState('');
  const [releaseYear, setReleaseYear] = useState<string>('');
  const [barcode, setBarcode] = useState('');
  const [format, setFormat] = useState('');
  const [genre, setGenre] = useState('');
  const [condition, setCondition] = useState<ConditionGrade>('near_mint');
  const [status, setStatus] = useState<ItemStatus>('owned');
  const [location, setLocation] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [currentValue, setCurrentValue] = useState('0');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [rating, setRating] = useState('0');
  const [quantity, setQuantity] = useState('1');
  const [coverUrl, setCoverUrl] = useState('');
  const [pendingImportedCover, setPendingImportedCover] = useState<{ url: string; label: string } | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [privateNote, setPrivateNote] = useState('');
  const [metadataSource, setMetadataSource] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});

  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [bookSource, setBookSource] = useState<BookCoverSource>('auto');
  const [pullingCover, setPullingCover] = useState<BookCoverSource | null>(null);
  const [coverCandidates, setCoverCandidates] = useState<MetadataCandidate[]>([]);
  const [lookupCandidates, setLookupCandidates] = useState<MetadataCandidate[]>([]);
  const [lookupQueryLabel, setLookupQueryLabel] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingBackCover, setUploadingBackCover] = useState(false);
  const [backCoverUrl, setBackCoverUrl] = useState('');
  const [lightboxSide, setLightboxSide] = useState<'front' | 'back' | null>(null);
  const [tcdbUrlInput, setTcdbUrlInput] = useState('');
  const [fetchingTcdb, setFetchingTcdb] = useState(false);
  const [showCardBookmarkletPaste, setShowCardBookmarkletPaste] = useState(false);
  const [cardBookmarkletText, setCardBookmarkletText] = useState('');
  const [showCompanionSetup, setShowCompanionSetup] = useState(false);
  const [autoImportUrl, setAutoImportUrl] = useState('');
  const [fetchingAutoImportUrl, setFetchingAutoImportUrl] = useState(false);
  const [showUniversalPaste, setShowUniversalPaste] = useState(false);
  const [universalPasteText, setUniversalPasteText] = useState('');
  const [cardSeries, setCardSeries] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [comicVineInput, setComicVineInput] = useState('');
  const [covrPriceInput, setCovrPriceInput] = useState('');
  const [fetchingComicVine, setFetchingComicVine] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const [marketResult, setMarketResult] = useState<MarketValuationResult | null>(null);
  const [marketError, setMarketError] = useState('');
  const [showPhotoLookup, setShowPhotoLookup] = useState(false);
  const [valuationSourceOverride, setValuationSourceOverride] = useState<string | undefined>(undefined);
  const [feedback, setFeedback] = useState('');
  const [lockedEditionFields, setLockedEditionFields] = useState<{
    barcode: boolean;
    format: boolean;
    platform: boolean;
  }>({ barcode: false, format: false, platform: false });

  const hasEditionBarcode = Boolean(barcode.trim());
  const toggleEditionLock = (field: 'barcode' | 'format' | 'platform') => {
    setLockedEditionFields((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const formatOptions = useMemo(
    () => getAutocompleteOptions(collectionType, 'format', existingItems),
    [collectionType, existingItems]
  );
  const genreOptions = useMemo(
    () => getAutocompleteOptions(collectionType, 'genre', existingItems),
    [collectionType, existingItems]
  );
  const styleOptions = useMemo(
    () => getAutocompleteOptions('music', 'style', existingItems),
    [existingItems]
  );
  const platformOptions = useMemo(
    () => getAutocompleteOptions('games', 'platform', existingItems),
    [existingItems]
  );
  const locationOptions = useMemo(
    () => getUserStorageLocations(existingItems),
    [existingItems]
  );
  const seriesOptions = useMemo(
    () => getUserSeriesOptions(collectionType, existingItems),
    [collectionType, existingItems]
  );
  const availableVaultTags = useMemo(
    () => getVaultTagStats(existingItems),
    [existingItems]
  );

  useEffect(() => {
    if (!open) return;
    const t = initialItem?.collectionType || defaultType;
    setCollectionType(t);
    setTitle(initialItem?.title || '');
    setSubtitle(initialItem?.subtitle || '');
    setCreator(initialItem?.creator || '');
    setPublisher(initialItem?.publisher || '');
    setReleaseYear(initialItem?.releaseYear ? String(initialItem.releaseYear) : '');
    setBarcode(initialItem?.barcode || '');
    setFormat(initialItem?.format || COLLECTION_META[t].defaultFormat);
    setGenre(initialItem?.genre || '');
    setCondition(initialItem?.condition || 'near_mint');
    setStatus(initialItem?.status || 'owned');
    setLocation(initialItem?.location || '');
    setPurchasePrice(String(initialItem?.purchasePrice ?? 0));
    setCurrentValue(String(initialItem?.currentValue ?? 0));
    setPurchaseDate(initialItem?.purchaseDate || '');
    setRating(String(initialItem?.rating ?? 0));
    setQuantity(String(initialItem?.quantity ?? 1));
    setCoverUrl(initialItem?.coverUrl || '');
    setPendingImportedCover(null);
    setTags(dedupeTags(initialItem?.tags || []));
    setNotes(initialItem?.notes || '');
    setMetadataSource(initialItem?.metadataSource || '');
    setCustomFields({ ...(initialItem?.customFields || {}) });
    const initialPlatform = initialItem?.customFields?.platform;
    setPlatform(typeof initialPlatform === 'string' ? initialPlatform : '');
    const initialBack = initialItem?.customFields?.backCoverUrl;
    setBackCoverUrl(typeof initialBack === 'string' ? initialBack : '');
    setLightboxSide(null);
    const initialTcdb = initialItem?.customFields?.tcdbUrl;
    setTcdbUrlInput(typeof initialTcdb === 'string' ? initialTcdb : '');
    const initialSeries = initialItem?.customFields?.series;
    setCardSeries(t === 'cards' && typeof initialSeries === 'string' ? initialSeries : '');
    setGameSeries(
      (t === 'games' || t === 'books' || t === 'movies') && typeof initialSeries === 'string'
        ? initialSeries
        : ''
    );
    const initialStyle = initialItem?.customFields?.style;
    setMusicStyle(t === 'music' && typeof initialStyle === 'string' ? initialStyle : '');
    const initialCardNum = initialItem?.customFields?.cardNumber;
    setCardNumber(
      initialCardNum !== undefined && initialCardNum !== null ? String(initialCardNum) : ''
    );
    const initialCvId = initialItem?.customFields?.[COMIC_VINE_ID_KEY];
    setComicVineInput(typeof initialCvId === 'string' ? initialCvId : '');
    const initialCpId = initialItem?.customFields?.[COVRPRICE_ID_KEY];
    setCovrPriceInput(typeof initialCpId === 'string' ? initialCpId : '');
    const initialHasBarcode = Boolean(initialItem?.barcode?.trim());
    setLockedEditionFields({
      barcode: initialHasBarcode,
      format: initialHasBarcode && Boolean(initialItem?.format?.trim()),
      platform:
        initialHasBarcode &&
        t === 'games' &&
        Boolean(typeof initialPlatform === 'string' && initialPlatform.trim()),
    });
    setMatchedExistingCard(null);
    setMatchedReason(matchedReasonLabel || '');
    setPendingMatchPrompt(null);
    setForceCreateNew(false);
    setShowPhotoLookup(false);
    setShowCardBookmarkletPaste(false);
    setCardBookmarkletText('');
    setShowCompanionSetup(false);
    setAutoImportUrl('');
    setFetchingAutoImportUrl(false);
    setShowUniversalPaste(false);
    setUniversalPasteText('');
    setMarketOpen(false);
    setMarketResult(null);
    setMarketError('');
    setValuationSourceOverride(undefined);
    setPullingCover(null);
    setCoverCandidates([]);
    setLookupCandidates([]);
    setLookupQueryLabel('');
    setFeedback('');
    setPrivateNote('');

    if (initialItem?.encryptedPrivateNotes && isEncryptedEnvelope(initialItem.encryptedPrivateNotes)) {
      decryptString(initialItem.encryptedPrivateNotes, encryptionPassphrase)
        .then((plain) => setPrivateNote(plain))
        .catch(() => setPrivateNote(''));
    }
  }, [open, initialItem, defaultType, encryptionPassphrase]);

  useEffect(() => {
    if (lookupCandidates.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLookupCandidates([]);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lookupCandidates.length]);

  const relevantCustomFields = customFieldDefs.filter(
    (d) => d.collectionType === 'all' || d.collectionType === collectionType
  );

  const applySyncCustomFields = (
    prev: Record<string, string | number | boolean>,
    candidate: Partial<MetadataCandidate>
  ): Record<string, string | number | boolean> => {
    const next = { ...prev };
    const nowIso = new Date().toISOString();
    if (
      METADATA_SYNCED_AT_KEY in next ||
      Object.keys(next).length < FIELD_LIMITS.customFieldsMax
    ) {
      next[METADATA_SYNCED_AT_KEY] = nowIso;
    }
    const extId =
      candidate.externalIdSource === 'Comic Vine' &&
      typeof candidate.externalId === 'string' &&
      /^(4000|4050)-(\d{1,12})$/.test(candidate.externalId.trim())
        ? candidate.externalId.trim()
        : '';
    if (
      extId &&
      (COMIC_VINE_ID_KEY in next || Object.keys(next).length < FIELD_LIMITS.customFieldsMax)
    ) {
      next[COMIC_VINE_ID_KEY] = extId;
    }
    const safeSourceUrl = getSafeExternalSourceHref(candidate.sourceUrl);
    if (
      safeSourceUrl &&
      (SOURCE_URL_KEY in next || Object.keys(next).length < FIELD_LIMITS.customFieldsMax)
    ) {
      next[SOURCE_URL_KEY] = safeSourceUrl;
    }
    return next;
  };

  const applyCandidateFields = (
    first: Partial<MetadataCandidate>,
    opts?: { preserveTitle?: boolean; message?: string }
  ) => {
    if ((!opts?.preserveTitle || !title.trim()) && first.title) setTitle(first.title);
    if (first.subtitle) setSubtitle(first.subtitle);
    if (first.creator) setCreator(first.creator);
    if (first.publisher) setPublisher(first.publisher);
    let nextBarcode = barcode;
    let nextFormat = format;
    let nextPlatform = platform;
    if (collectionType === 'games') {
      if (first.platform || first.platforms?.length) {
        const normalized = matchGamePlatform(first.platform || first.platforms?.[0]);
        if (
          normalized &&
          (!lockedEditionFields.platform || !platform.trim()) &&
          (!platform.trim() || !first.platforms?.some((p) => matchGamePlatform(p) === platform))
        ) {
          setPlatform(normalized);
          nextPlatform = normalized;
        }
      }
      if (first.series) setGameSeries(first.series);
    }
    if ((collectionType === 'books' || collectionType === 'movies') && first.series) {
      setGameSeries(first.series);
    }
    if (collectionType === 'music' && first.style) {
      setMusicStyle(first.style);
    }
    if (first.releaseYear) setReleaseYear(String(first.releaseYear));
    if (first.barcode && (!lockedEditionFields.barcode || !barcode.trim())) {
      setBarcode(first.barcode);
      nextBarcode = first.barcode;
    }
    if (first.genre) setGenre(first.genre);
    if (first.format && (!lockedEditionFields.format || !format.trim())) {
      setFormat(first.format);
      nextFormat = first.format;
    }
    if (nextBarcode.trim()) {
      setLockedEditionFields((prev) => ({
        barcode: prev.barcode || Boolean(first.barcode?.trim()),
        format: prev.format || Boolean(first.format?.trim() && nextFormat.trim()),
        platform:
          prev.platform ||
          (collectionType === 'games' && Boolean((first.platform || first.platforms?.length) && nextPlatform.trim())),
      }));
    }
    if (first.coverUrl) setCoverUrl(first.coverUrl);
    if (collectionType === 'cards') {
      if (first.backCoverUrl) setBackCoverUrl(first.backCoverUrl);
      if (first.series) setCardSeries(first.series);
      if (first.cardNumber) setCardNumber(first.cardNumber);
    }
    if (first.metadataSource) setMetadataSource(first.metadataSource);
    if (first.estimatedValue && Number(currentValue) === 0) {
      setCurrentValue(String(first.estimatedValue));
    }
    if (!notes.trim() && first.notes) setNotes(first.notes);
    setCustomFields((prev) => applySyncCustomFields(prev, first));
    if (
      first.externalIdSource === 'Comic Vine' &&
      typeof first.externalId === 'string' &&
      /^(4000|4050)-(\d{1,12})$/.test(first.externalId.trim())
    ) {
      setComicVineInput(first.externalId.trim());
    }
    setFeedback(opts?.message || `Loaded details from ${first.metadataSource || 'catalog'}.`);
  };

  const handleCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCover(true);
    setFeedback('');
    try {
      const dataUrl = await prepareCoverDataUrl(file);
      if (isSqlMode) {
        const uploadedUrl = await uploadCoverImage(dataUrl);
        setCoverUrl(uploadedUrl);
        setFeedback('Cover image uploaded. Save to apply it to this item.');
      } else {
        setCoverUrl(dataUrl);
        setFeedback('Cover photo attached to this item. Save to store it in your encrypted vault.');
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not upload cover image.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleBackCoverFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingBackCover(true);
    setFeedback('');
    try {
      const dataUrl = await prepareCoverDataUrl(file);
      if (isSqlMode) {
        const uploadedUrl = await uploadCoverImage(dataUrl);
        setBackCoverUrl(uploadedUrl);
        setFeedback('Back card image uploaded. Save to apply it to this card.');
      } else {
        setBackCoverUrl(dataUrl);
        setFeedback('Back card photo attached. Save to store it in your encrypted vault.');
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not upload back image.');
    } finally {
      setUploadingBackCover(false);
    }
  };

  const hydrateFromExistingItem = (matched: CollectionItem, reason?: string) => {
    setMatchedExistingCard(matched);
    if (reason) setMatchedReason(reason);
    setCollectionType(matched.collectionType);
    setTitle((prev) => (prev.trim() ? prev : matched.title || ''));
    setSubtitle((prev) => (prev.trim() ? prev : matched.subtitle || ''));
    setCreator((prev) => (prev.trim() ? prev : matched.creator || ''));
    setPublisher((prev) => (prev.trim() ? prev : matched.publisher || ''));
    setReleaseYear((prev) => (prev.trim() ? prev : matched.releaseYear ? String(matched.releaseYear) : ''));
    setBarcode((prev) => (prev.trim() ? prev : matched.barcode || ''));
    setFormat((prev) => (prev.trim() ? prev : matched.format || ''));
    setGenre((prev) => (prev.trim() ? prev : matched.genre || ''));
    setLocation((prev) => (prev.trim() ? prev : matched.location || ''));
    setPurchasePrice((prev) => (Number(prev) > 0 ? prev : String(matched.purchasePrice ?? 0)));
    setCurrentValue((prev) => (Number(prev) > 0 ? prev : String(matched.currentValue ?? 0)));
    setPurchaseDate((prev) => (prev.trim() ? prev : matched.purchaseDate || ''));
    setRating((prev) => (Number(prev) > 0 ? prev : String(matched.rating ?? 0)));
    setQuantity((prev) => (Number(prev) > 1 ? prev : String(matched.quantity ?? 1)));
    setCondition(matched.condition || 'near_mint');
    setStatus(matched.status || 'owned');
    setTags((prev) => (prev.length > 0 ? prev : dedupeTags(matched.tags || [])));
    setNotes((prev) => (prev.trim() ? prev : matched.notes || ''));
    setCoverUrl((prev) => (prev.trim() ? prev : matched.coverUrl || ''));
    const cf = matched.customFields || {};
    if (typeof cf.backCoverUrl === 'string' && cf.backCoverUrl) {
      setBackCoverUrl((prev) => (prev.trim() ? prev : String(cf.backCoverUrl)));
    }
    if (typeof cf.platform === 'string' && cf.platform) {
      setPlatform((prev) => (prev.trim() ? prev : String(cf.platform)));
    }
    if (typeof cf.style === 'string' && cf.style) {
      setMusicStyle((prev) => (prev.trim() ? prev : String(cf.style)));
    }
    if (typeof cf.series === 'string' && cf.series) {
      if (matched.collectionType === 'cards') {
        setCardSeries((prev) => (prev.trim() ? prev : String(cf.series)));
      } else if (
        matched.collectionType === 'games' ||
        matched.collectionType === 'books' ||
        matched.collectionType === 'movies'
      ) {
        setGameSeries((prev) => (prev.trim() ? prev : String(cf.series)));
      }
    }
    if (cf.cardNumber !== undefined && cf.cardNumber !== null && String(cf.cardNumber).trim()) {
      setCardNumber((prev) => (prev.trim() ? prev : String(cf.cardNumber)));
    }
    if (typeof cf.tcdbUrl === 'string' && cf.tcdbUrl) {
      setTcdbUrlInput((prev) => (prev.trim() ? prev : String(cf.tcdbUrl)));
    }
    if (typeof cf[COMIC_VINE_ID_KEY] === 'string' && cf[COMIC_VINE_ID_KEY]) {
      setComicVineInput((prev) => (prev.trim() ? prev : String(cf[COMIC_VINE_ID_KEY])));
    }
    if (typeof cf[COVRPRICE_ID_KEY] === 'string' && cf[COVRPRICE_ID_KEY]) {
      setCovrPriceInput((prev) => (prev.trim() ? prev : String(cf[COVRPRICE_ID_KEY])));
    }
    setCustomFields((prev) => ({ ...cf, ...prev }));
    if (matched.encryptedPrivateNotes && isEncryptedEnvelope(matched.encryptedPrivateNotes)) {
      decryptString(matched.encryptedPrivateNotes, encryptionPassphrase)
        .then((plain) => setPrivateNote((prev) => (prev.trim() ? prev : plain)))
        .catch(() => {});
    }
  };

  const applyImportedCard = async (
    card: ImportedCardData,
    sourceLabel: string,
    options?: {
      matchedOverride?: CollectionItem;
      reasonOverride?: string;
      skipMatchCheck?: boolean;
    }
  ) => {
    let matched: CollectionItem | null = options?.matchedOverride || null;
    if (!matched && !initialItem?.id && !forceCreateNew && !options?.skipMatchCheck && existingItems.length > 0) {
      const evalResult = evaluateCardImportMatches(existingItems, card);
      if (evalResult.confidence === 'ambiguous') {
        setPendingMatchPrompt({
          kind: 'card',
          card,
          sourceLabel,
          candidates: evalResult.candidates,
        });
        return;
      }
      if (evalResult.confidence === 'exact' && evalResult.bestMatch) {
        matched = evalResult.bestMatch;
        const reason = evalResult.candidates[0]?.reasons.join(' · ') || '';
        hydrateFromExistingItem(matched, reason);
      }
    } else if (matched) {
      hydrateFromExistingItem(matched, options?.reasonOverride);
    }

    const previousValue =
      initialItem?.id && !forceCreateNew
        ? Number(initialItem.currentValue ?? 0)
        : matched
          ? Number(matched.currentValue ?? 0)
          : Number(currentValue) || 0;

    if (card.title) setTitle(card.title);
    if (card.player) setCreator(card.player);
    if (card.publisher) setPublisher(card.publisher);
    if (card.releaseYear) setReleaseYear(String(card.releaseYear));
    if (card.sport) setGenre(card.sport);
    if (card.format) setFormat(card.format);
    if (card.series) setCardSeries(card.series);
    if (card.cardNumber) setCardNumber(card.cardNumber);
    if (card.tcdbUrl) setTcdbUrlInput(card.tcdbUrl);
    if (card.team) setSubtitle((prev) => (prev.trim() ? prev : card.team));
    if (card.estimatedValue > 0) {
      setCurrentValue(String(card.estimatedValue));
      setValuationSourceOverride('TCDB Valuation');
    }
    if (card.notes) {
      setNotes((prev) => (prev.trim() ? prev : card.notes));
    }
    setMetadataSource('TCDB');

    let frontFinal = card.frontImageUrl;
    let backFinal = card.backImageUrl;
    let savedLocally = false;
    const uploadErrors: string[] = [];

    if (isSqlMode && frontFinal.startsWith('data:image/')) {
      try {
        frontFinal = await uploadCoverImage(frontFinal);
        savedLocally = true;
      } catch (err) {
        uploadErrors.push(`front image upload failed: ${err instanceof Error ? err.message : 'unknown error'}`);
        frontFinal = '';
      }
    } else if (frontFinal.startsWith('data:image/')) {
      savedLocally = true;
    }

    if (isSqlMode && backFinal.startsWith('data:image/')) {
      try {
        backFinal = await uploadCoverImage(backFinal);
        savedLocally = true;
      } catch (err) {
        uploadErrors.push(`back image upload failed: ${err instanceof Error ? err.message : 'unknown error'}`);
        backFinal = '';
      }
    } else if (backFinal.startsWith('data:image/')) {
      savedLocally = true;
    }

    if (frontFinal) setCoverUrl(frontFinal);
    if (backFinal) setBackCoverUrl(backFinal);

    const sides = [frontFinal ? 'front' : '', backFinal ? 'back' : '']
      .filter(Boolean)
      .join(' & ');
    const updatingExisting = Boolean((initialItem?.id || matched) && !forceCreateNew);
    const valuationNote =
      card.estimatedValue > 0
        ? updatingExisting && previousValue > 0 && previousValue !== card.estimatedValue
          ? ` · Value updated ${CURRENCY_SYMBOLS[currency]}${previousValue} → ${CURRENCY_SYMBOLS[currency]}${card.estimatedValue}`
          : ` · Est. ${CURRENCY_SYMBOLS[currency]}${card.estimatedValue}`
        : '';
    setFeedback(
      `${updatingExisting ? 'Matched existing card & loaded' : 'Loaded'} ${card.title} from ${sourceLabel}${
        sides ? ` (${sides} image${savedLocally ? ' saved locally' : ''})` : ''
      }${valuationNote}.${
        uploadErrors.length > 0 ? ` Warning: ${uploadErrors.join('; ')}.` : ''
      }`
    );
  };

  const handleFetchTcdbCard = async () => {
    const raw = tcdbUrlInput.trim();
    if (!raw) {
      setFeedback('Paste a tcdb.com card URL first.');
      return;
    }
    if (!isValidTcdbUrl(raw)) {
      setFeedback('Enter a valid tcdb.com card URL (e.g. https://www.tcdb.com/ViewCard.cfm/...).');
      return;
    }
    setFetchingTcdb(true);
    setFeedback('');
    try {
      const card = await scrapeTcdbCardClient(raw);
      await applyImportedCard(card, 'TCDB');
    } catch (err) {
      setFeedback(
        `${err instanceof Error ? err.message : 'Unable to fetch card from TCDB.'} Try "Import Saved HTML" or "Paste Bookmarklet" below instead.`
      );
    } finally {
      setFetchingTcdb(false);
    }
  };

  const handleTcdbHtmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const jsonFile = fileList.find((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
    if (jsonFile) {
      if (jsonFile.size > 5 * 1024 * 1024) {
        setFeedback('Bookmarklet JSON file must be under 5 MB.');
        return;
      }
      try {
        await handleImportCardBookmarklet(await jsonFile.text());
      } catch (err) {
        setFeedback(err instanceof Error ? err.message : 'Could not read bookmarklet JSON file.');
      }
      return;
    }

    const htmlFile = fileList.find((f) => /\.(html?|xhtml)$/i.test(f.name) || f.type === 'text/html');
    const imageFiles = fileList.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(f.name));

    if (!htmlFile) {
      setFeedback('Select a saved .html page (with optional _files images) or a .json file saved by the bookmarklet.');
      return;
    }
    if (htmlFile.size > 5 * 1024 * 1024) {
      setFeedback('Saved HTML file must be under 5 MB. Use "Webpage, HTML Only" when saving.');
      return;
    }
    try {
      const html = await htmlFile.text();
      const card = parseTcdbCardHtmlClient(html, tcdbUrlInput.trim() || undefined);

      // Attach any matching local image files selected from a "Webpage, Complete" _files folder
      const frontFile =
        imageFiles.find((f) => /Fr\.(jpe?g|png|webp|gif)$/i.test(f.name)) || imageFiles[0];
      const backFile = imageFiles.find(
        (f) => f !== frontFile && /Bk\.(jpe?g|png|webp|gif)$/i.test(f.name)
      );
      if (frontFile) card.frontImageUrl = await prepareCoverDataUrl(frontFile);
      if (backFile) card.backImageUrl = await prepareCoverDataUrl(backFile);

      await applyImportedCard(card, 'saved TCDB HTML');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not parse card details from that HTML file.');
    }
  };

  const handleImportCardBookmarklet = async (rawJson: string) => {
    try {
      const parsed = parseBookmarkletJson(rawJson);
      if (parsed.kind !== 'card') {
        setFeedback('That clipboard JSON is a checklist—import it under Cards → Checklists → New Checklist → Bookmarklet.');
        return;
      }
      await applyImportedCard(parsed.card, 'TCDB bookmarklet');
      setCardBookmarkletText('');
      setShowCardBookmarkletPaste(false);
    } catch (err) {
      setShowCardBookmarkletPaste(true);
      setFeedback(err instanceof Error ? err.message : 'Invalid bookmarklet JSON.');
    }
  };

  const handlePasteCardBookmarklet = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        await handleImportCardBookmarklet(clip);
        return;
      }
    } catch {
      // fall through to manual paste box
    }
    setShowCardBookmarkletPaste(true);
  };

  useEffect(() => {
    if (!open || !incomingTcdbCard) return;
    if (lastIncomingTcdbIdRef.current === incomingTcdbCard.id) return;
    lastIncomingTcdbIdRef.current = incomingTcdbCard.id;
    void applyImportedCard(incomingTcdbCard.card, 'TCDB Auto-Importer');
    onConsumedIncomingCard?.();
  }, [open, incomingTcdbCard]);

  const applyImportedUniversalItem = async (
    imported: ImportedUniversalItem,
    sourceLabel?: string,
    options?: {
      matchedOverride?: CollectionItem;
      reasonOverride?: string;
      skipMatchCheck?: boolean;
    }
  ) => {
    const resolvedLabel = sourceLabel || imported.metadataSource;
    let existingMatch: CollectionItem | null = options?.matchedOverride || null;
    if (
      !existingMatch &&
      !initialItem?.id &&
      !forceCreateNew &&
      !options?.skipMatchCheck &&
      existingItems.length > 0
    ) {
      const evalResult = evaluateImportMatches(existingItems, imported);
      if (evalResult.confidence === 'ambiguous') {
        setPendingMatchPrompt({
          kind: 'item',
          imported,
          sourceLabel: resolvedLabel,
          candidates: evalResult.candidates,
        });
        return;
      }
      if (evalResult.confidence === 'exact' && evalResult.bestMatch) {
        existingMatch = evalResult.bestMatch;
        const reason = evalResult.candidates[0]?.reasons.join(' · ') || '';
        hydrateFromExistingItem(existingMatch, reason);
      }
    } else if (existingMatch) {
      hydrateFromExistingItem(existingMatch, options?.reasonOverride);
    }

    const updatingExisting = Boolean((initialItem?.id || existingMatch || matchedExistingCard) && !forceCreateNew);
    const activeTarget: Partial<CollectionItem> | null = existingMatch || matchedExistingCard || (initialItem?.id ? initialItem : null);

    // Switch collection type only when adding a brand new item from a specific catalog
    if (!updatingExisting && imported.collectionType && imported.collectionType !== collectionType) {
      setCollectionType(imported.collectionType);
    }

    // Preserve user's existing title/personal fields on update; fill blanks from catalog
    if (imported.title) {
      setTitle((prev) =>
        updatingExisting && (prev.trim() || activeTarget?.title?.trim())
          ? prev.trim() || activeTarget?.title || imported.title
          : imported.title
      );
    }
    if (imported.subtitle) {
      setSubtitle((prev) =>
        updatingExisting && (prev.trim() || activeTarget?.subtitle?.trim())
          ? prev.trim() || activeTarget?.subtitle || imported.subtitle || ''
          : imported.subtitle || ''
      );
    }
    if (imported.creator) {
      setCreator((prev) =>
        updatingExisting && (prev.trim() || activeTarget?.creator?.trim())
          ? prev.trim() || activeTarget?.creator || imported.creator || ''
          : imported.creator || ''
      );
    }
    if (imported.publisher) {
      setPublisher((prev) =>
        updatingExisting && (prev.trim() || activeTarget?.publisher?.trim())
          ? prev.trim() || activeTarget?.publisher || imported.publisher || ''
          : imported.publisher || ''
      );
    }
    if (imported.releaseYear) {
      setReleaseYear((prev) =>
        updatingExisting && (prev.trim() || (activeTarget?.releaseYear && activeTarget.releaseYear > 0))
          ? prev.trim() || (activeTarget?.releaseYear ? String(activeTarget.releaseYear) : '')
          : String(imported.releaseYear)
      );
    }
    if (imported.genre) {
      setGenre((prev) =>
        updatingExisting && (prev.trim() || activeTarget?.genre?.trim())
          ? prev.trim() || activeTarget?.genre || imported.genre || ''
          : imported.genre || ''
      );
    }
    if (imported.style && (imported.collectionType === 'music' || activeTarget?.collectionType === 'music')) {
      setMusicStyle((prev) => (updatingExisting && prev.trim() ? prev : imported.style || ''));
    }
    if (imported.series) {
      if (imported.collectionType === 'cards' || activeTarget?.collectionType === 'cards') {
        setCardSeries((prev) => (updatingExisting && prev.trim() ? prev : imported.series || ''));
      } else {
        setGameSeries((prev) => (updatingExisting && prev.trim() ? prev : imported.series || ''));
      }
    }
    if (imported.platform && (imported.collectionType === 'games' || activeTarget?.collectionType === 'games')) {
      const normalized = matchGamePlatform(imported.platform);
      if (normalized && (!lockedEditionFields.platform || !platform.trim())) {
        setPlatform((prev) => (updatingExisting && prev.trim() ? prev : normalized));
      }
    }
    let nextBarcode = activeTarget?.barcode || barcode;
    if (imported.barcode && (!lockedEditionFields.barcode || !nextBarcode.trim())) {
      setBarcode((prev) => (updatingExisting && prev.trim() ? prev : imported.barcode || ''));
      nextBarcode = (updatingExisting && nextBarcode.trim()) ? nextBarcode : imported.barcode;
    }
    if (imported.format && (!lockedEditionFields.format || !format.trim())) {
      setFormat((prev) =>
        updatingExisting && (prev.trim() || activeTarget?.format?.trim())
          ? prev.trim() || activeTarget?.format || imported.format || ''
          : imported.format || ''
      );
    }
    if (nextBarcode.trim()) {
      setLockedEditionFields((prev) => ({
        barcode: prev.barcode || Boolean(imported.barcode?.trim() || activeTarget?.barcode?.trim()),
        format: prev.format || Boolean(imported.format?.trim() || activeTarget?.format?.trim()),
        platform:
          prev.platform ||
          ((imported.collectionType === 'games' || activeTarget?.collectionType === 'games') &&
            Boolean(imported.platform?.trim())),
      }));
    }
    if (imported.rating) {
      setRating((prev) =>
        updatingExisting && (Number(prev) > 0 || Number(activeTarget?.rating || 0) > 0)
          ? prev
          : String(imported.rating)
      );
    }
    const previousValue =
      activeTarget?.id && !forceCreateNew
        ? Number(activeTarget.currentValue ?? 0)
        : Number(currentValue) || 0;
    const isCovrPriceValuation =
      imported.provider === 'covrprice' &&
      Boolean(imported.estimatedValue && imported.estimatedValue > 0);
    if (isCovrPriceValuation && imported.estimatedValue) {
      setCurrentValue(String(imported.estimatedValue));
      setValuationSourceOverride('CovrPrice Valuation');
    } else if (
      imported.estimatedValue &&
      Number(currentValue) === 0 &&
      Number(activeTarget?.currentValue || 0) === 0
    ) {
      setCurrentValue(String(imported.estimatedValue));
    }
    if (imported.notes && !notes.trim() && !activeTarget?.notes?.trim()) {
      setNotes(imported.notes);
    }
    let coverNote = '';
    if (imported.coverUrl) {
      const existingCover = (coverUrl.trim() || activeTarget?.coverUrl?.trim() || '');
      const alreadyHasCover = Boolean(updatingExisting && existingCover);
      if (!alreadyHasCover) {
        setPendingImportedCover(null);
        if (imported.coverUrl.startsWith('data:image/') && isSqlMode) {
          try {
            const uploadedUrl = await uploadCoverImage(imported.coverUrl);
            setCoverUrl(uploadedUrl);
            coverNote = ' · Cover saved';
          } catch {
            setCoverUrl(imported.coverUrl);
            coverNote = ' · Cover attached';
          }
        } else {
          setCoverUrl(imported.coverUrl);
          coverNote = ' · Cover imported';
        }
      } else if (imported.coverUrl !== existingCover) {
        setPendingImportedCover({
          url: imported.coverUrl,
          label: imported.provider === 'covrprice' ? 'CovrPrice' : (imported.externalIdSource || 'Imported'),
        });
        coverNote = ` · New ${imported.provider === 'covrprice' ? 'CovrPrice' : 'imported'} cover available`;
      }
    }
    setMetadataSource(resolvedLabel);
    setCustomFields((prev) => {
      const next: Record<string, string | number | boolean> = { ...prev };
      if (imported.sourceUrl) next[SOURCE_URL_KEY] = imported.sourceUrl;
      if (imported.series && (!updatingExisting || !String(next.series || '').trim())) {
        next.series = imported.series;
      }
      if (imported.style && (!updatingExisting || !String(next.style || '').trim())) {
        next.style = imported.style;
      }
      if (imported.issueNumber && (!updatingExisting || !String(next.issueNumber || '').trim())) {
        next.issueNumber = imported.issueNumber;
      }
      if (imported.volume && (!updatingExisting || !String(next.volume || '').trim())) {
        next.volume = imported.volume;
      }
      if (imported.asin) next.asin = imported.asin;
      if (isCovrPriceValuation && imported.estimatedValue) {
        next.covrPriceValue = imported.estimatedValue;
      }
      if (imported.externalId) {
        next.externalId = imported.externalId;
        next.externalIdSource = imported.externalIdSource || imported.provider;
        if (
          imported.provider === 'comicvine' &&
          /^(4000|4050)-\d+$/.test(imported.externalId)
        ) {
          next[COMIC_VINE_ID_KEY] = imported.externalId;
          setComicVineInput(imported.externalId);
        } else if (imported.provider === 'covrprice') {
          const normalizedCp = imported.externalId.trim().toLowerCase();
          next[COVRPRICE_ID_KEY] = normalizedCp;
          setCovrPriceInput(normalizedCp);
        }
      }
      return next;
    });
    const matchedTitle = existingMatch?.title || activeTarget?.title || imported.title;
    const valuationNote =
      isCovrPriceValuation && imported.estimatedValue
        ? updatingExisting && previousValue > 0 && previousValue !== imported.estimatedValue
          ? ` · Value updated ${CURRENCY_SYMBOLS[currency]}${previousValue} → ${CURRENCY_SYMBOLS[currency]}${imported.estimatedValue}`
          : ` · CovrPrice FMV ${CURRENCY_SYMBOLS[currency]}${imported.estimatedValue}`
        : '';
    setFeedback(
      updatingExisting
        ? `Matched existing item "${matchedTitle}" — personal details preserved and missing fields filled from ${resolvedLabel}${valuationNote}${coverNote}.`
        : `Imported "${imported.title}" from ${resolvedLabel}${valuationNote}${coverNote}.`
    );
  };

  useEffect(() => {
    if (!open || !incomingImportedItem) return;
    if (lastIncomingUniversalIdRef.current === incomingImportedItem.id) return;
    lastIncomingUniversalIdRef.current = incomingImportedItem.id;
    void applyImportedUniversalItem(
      incomingImportedItem.item,
      incomingImportedItem.item.metadataSource,
      { skipMatchCheck: skipAutoMatchOnOpen }
    );
    onConsumedIncomingImportedItem?.();
  }, [open, incomingImportedItem, skipAutoMatchOnOpen]);

  const handleImportUniversalUrl = async () => {
    const trimmed = autoImportUrl.trim();
    if (!trimmed) {
      setFeedback('Paste a URL from TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, or CovrPrice.');
      return;
    }
    setFetchingAutoImportUrl(true);
    setFeedback('');
    try {
      const imported = await importItemFromUrlClient(trimmed);
      await applyImportedUniversalItem(imported, imported.metadataSource);
      setAutoImportUrl('');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to import from that URL.');
    } finally {
      setFetchingAutoImportUrl(false);
    }
  };

  const handleImportUniversalJson = async (rawJson: string) => {
    try {
      const parsed = parseAutoImportJson(rawJson);
      if (parsed.kind === 'card') {
        await applyImportedCard(parsed.card, 'TCDB Auto-Importer');
      } else if (parsed.kind === 'item') {
        await applyImportedUniversalItem(parsed.item, parsed.item.metadataSource);
      } else {
        setFeedback('That clipboard JSON is a card checklist — import it under Cards → Checklists.');
        return;
      }
      setUniversalPasteText('');
      setShowUniversalPaste(false);
    } catch (err) {
      setShowUniversalPaste(true);
      setFeedback(err instanceof Error ? err.message : 'Invalid Auto-Importer JSON.');
    }
  };

  const handlePasteUniversalAutoImport = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        await handleImportUniversalJson(clip);
        return;
      }
    } catch {
      // fall through to manual paste box
    }
    setShowUniversalPaste(true);
  };

  const handleFetchComicVineId = async () => {
    const normalized = parseComicVineIdInput(comicVineInput);
    if (!normalized) {
      setFeedback('Enter a valid Comic Vine ID (e.g. 4000-12345 or 4050-6789) or paste a Comic Vine URL.');
      return;
    }
    setFetchingComicVine(true);
    setFeedback('');
    try {
      const res = await lookupByComicVineId(normalized);
      if (res.status !== 'ok') {
        setFeedback(res.error || 'Unable to reach Comic Vine right now.');
        return;
      }
      const match = res.candidates[0];
      if (!match) {
        setFeedback(`No Comic Vine record found for ${normalized}.`);
        return;
      }
      setComicVineInput(normalized);
      applyCandidateFields(
        { ...match, externalId: match.externalId || normalized, externalIdSource: 'Comic Vine' },
        { preserveTitle: false, message: `Loaded ${match.title} from Comic Vine (${normalized}).` }
      );
    } finally {
      setFetchingComicVine(false);
    }
  };

  const handleQuickLookup = async () => {
    const rawCvCandidate =
      comicVineInput.trim() ||
      (typeof customFields[COMIC_VINE_ID_KEY] === 'string'
        ? String(customFields[COMIC_VINE_ID_KEY]).trim()
        : '');
    const parsedCvId = parseComicVineIdInput(rawCvCandidate);
    if (!barcode.trim() && !title.trim() && !parsedCvId) {
      setFeedback('Enter a title, barcode, or Comic Vine ID to fetch metadata.');
      return;
    }
    setLookingUp(true);
    setFeedback('');
    try {
      const params = new URLSearchParams({ type: collectionType });
      if (barcode.trim()) params.set('barcode', barcode.trim());
      if (title.trim()) params.set('q', title.trim());
      if (collectionType === 'comics') {
        if (releaseYear.trim()) params.set('year', releaseYear.trim());
        if (publisher.trim()) params.set('publisher', publisher.trim());
        if (typeof customFields.series === 'string' && customFields.series.trim()) {
          params.set('series', customFields.series.trim());
        }
        if (customFields.issue !== undefined && String(customFields.issue).trim()) {
          params.set('issue', String(customFields.issue).trim());
        }
        if (parsedCvId) {
          params.set('comicVineId', parsedCvId);
        }
      } else if (collectionType === 'games' && platform.trim()) {
        params.set('platform', platform.trim());
      } else if (collectionType === 'books' && bookSource !== 'auto') {
        params.set('source', bookSource);
      }
      const res = await fetch(`/api/metadata/lookup?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data?.error || 'Unable to reach metadata catalog right now.');
        return;
      }
      const results: MetadataCandidate[] = Array.isArray(data?.results) ? data.results : [];
      if (results.length === 0) {
        setFeedback('No catalog match found.');
        return;
      }
      if (results.length === 1) {
        const first = results[0];
        applyCandidateFields(first, {
          preserveTitle: !isNew,
          message: `Loaded details from ${first.metadataSource}.`,
        });
        return;
      }
      setLookupQueryLabel(title.trim() || barcode.trim() || parsedCvId);
      setLookupCandidates(results);
    } catch {
      setFeedback('Unable to reach metadata catalog right now.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleSelectLookupCandidate = (cand: MetadataCandidate) => {
    applyCandidateFields(cand, {
      preserveTitle: !isNew,
      message: `Loaded ${cand.title} from ${cand.metadataSource || 'catalog'}.`,
    });
    setLookupCandidates([]);
    setLookupQueryLabel('');
  };

  const handlePullBookCover = async (source: BookCoverSource) => {
    const q = [title.trim(), creator.trim()].filter(Boolean).join(' ');
    const cleanBarcode = barcode.trim();
    if (!q && !cleanBarcode) {
      setFeedback('Enter a book title, author, or ISBN before pulling a cover.');
      return;
    }
    setPullingCover(source);
    setCoverCandidates([]);
    setFeedback('');
    try {
      const params = new URLSearchParams({ type: 'books', source });
      if (cleanBarcode) params.set('barcode', cleanBarcode);
      if (q) params.set('q', q);
      const res = await fetch(`/api/metadata/lookup?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data?.error || `Could not reach ${BOOK_COVER_SOURCE_LABELS[source]}.`);
        return;
      }
      const hits: MetadataCandidate[] = Array.isArray(data?.results)
        ? data.results.filter((c: MetadataCandidate) => Boolean(c.coverUrl?.trim()))
        : [];
      if (hits.length === 0) {
        setFeedback(`No cover found on ${BOOK_COVER_SOURCE_LABELS[source]}. Try adding an ISBN or trying the other source.`);
        return;
      }
      if (hits.length === 1 && hits[0].coverUrl) {
        setCoverUrl(hits[0].coverUrl);
        setCoverCandidates(hits);
        setFeedback(`Applied cover from ${hits[0].metadataSource || BOOK_COVER_SOURCE_LABELS[source]}.`);
        return;
      }
      setCoverCandidates(hits.slice(0, 6));
      setFeedback(`Found ${hits.length} matches on ${BOOK_COVER_SOURCE_LABELS[source]} — click a cover or fill all details.`);
    } catch {
      setFeedback(`Unable to pull covers from ${BOOK_COVER_SOURCE_LABELS[source]} right now.`);
    } finally {
      setPullingCover(null);
    }
  };

  const applyPhotoCandidate = (candidate: MetadataCandidate, detectedType: CollectionType) => {
    setCollectionType(detectedType);
    if (candidate.title) setTitle(candidate.title);
    if (candidate.subtitle) setSubtitle(candidate.subtitle);
    if (candidate.creator) setCreator(candidate.creator);
    if (candidate.publisher) setPublisher(candidate.publisher);
    let nextBarcode = barcode;
    let nextFormat = format;
    let nextPlatform = platform;
    if (detectedType === 'games' && (candidate.platform || candidate.platforms?.length)) {
      const normalized = matchGamePlatform(candidate.platform || candidate.platforms?.[0]);
      if (normalized && (!lockedEditionFields.platform || !platform.trim())) {
        setPlatform(normalized);
        nextPlatform = normalized;
      }
    }
    if (candidate.releaseYear) setReleaseYear(String(candidate.releaseYear));
    if (candidate.barcode && (!lockedEditionFields.barcode || !barcode.trim())) {
      setBarcode(candidate.barcode);
      nextBarcode = candidate.barcode;
    }
    if (candidate.format && (!lockedEditionFields.format || !format.trim())) {
      setFormat(candidate.format);
      nextFormat = candidate.format;
    }
    if (nextBarcode.trim()) {
      setLockedEditionFields((prev) => ({
        barcode: prev.barcode || Boolean(candidate.barcode?.trim()),
        format: prev.format || Boolean(candidate.format?.trim() && nextFormat.trim()),
        platform:
          prev.platform ||
          (detectedType === 'games' && Boolean((candidate.platform || candidate.platforms?.length) && nextPlatform.trim())),
      }));
    }
    if (candidate.genre) setGenre(candidate.genre);
    if (candidate.coverUrl) setCoverUrl(candidate.coverUrl);
    if (candidate.metadataSource) setMetadataSource(candidate.metadataSource);
    if (candidate.estimatedValue && Number(currentValue) === 0) {
      setCurrentValue(String(candidate.estimatedValue));
    }
    if (!notes.trim() && candidate.notes) setNotes(candidate.notes);
    setCustomFields((prev) => applySyncCustomFields(prev, candidate));
    setShowPhotoLookup(false);
    setFeedback(`Pre-filled details from ${candidate.metadataSource || 'AI Photo Match'}.`);
  };

  const handleEstimateValue = async () => {
    setMarketOpen(true);
    setEstimating(true);
    setMarketError('');
    setFeedback('');
    try {
      const qParts = [title.trim(), subtitle.trim()].filter(Boolean);
      const query = qParts.length > 0 ? qParts.join(' ') : creator.trim();
      const gradeVal =
        typeof customFields.grade === 'string' || typeof customFields.grade === 'number'
          ? String(customFields.grade)
          : '';
      const result = await fetchMarketValuation({
        type: collectionType,
        query,
        barcode: barcode.trim(),
        condition,
        format,
        grade: gradeVal,
        purchasePrice: purchasePrice || '0',
        releaseYear: releaseYear || String(new Date().getFullYear()),
      });
      setMarketResult(result);
    } catch (err) {
      setMarketError(
        err instanceof Error ? err.message : 'Market valuation unavailable offline.'
      );
    } finally {
      setEstimating(false);
    }
  };

  const handleApplyMarketValue = (value: number, sourceLabel: string) => {
    setCurrentValue(String(value));
    setValuationSourceOverride(sourceLabel);
    setFeedback(
      `Applied ${CURRENCY_SYMBOLS[currency]}${value.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })} from ${sourceLabel}.`
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFeedback('Please enter a title.');
      return;
    }
    const nextCustomFields: Record<string, string | number | boolean> = { ...customFields };
    if (collectionType === 'comics') {
      const trimmedCv = comicVineInput.trim();
      if (trimmedCv) {
        const parsedCv = parseComicVineIdInput(trimmedCv);
        if (!parsedCv) {
          setFeedback('Comic Vine ID must be like 4000-12345, 4050-6789, or a Comic Vine URL.');
          return;
        }
        nextCustomFields[COMIC_VINE_ID_KEY] = parsedCv;
      } else {
        delete nextCustomFields[COMIC_VINE_ID_KEY];
      }
      const trimmedCp = covrPriceInput.trim();
      if (trimmedCp) {
        const parsedCp = parseCovrPriceIdInput(trimmedCp);
        if (!parsedCp) {
          setFeedback('CovrPrice link must be a valid covrprice.com/issue/... URL or issue slug.');
          return;
        }
        nextCustomFields[COVRPRICE_ID_KEY] = parsedCp;
      } else {
        delete nextCustomFields[COVRPRICE_ID_KEY];
      }
    }
    if (collectionType === 'games') {
      const trimmedPlatform = platform.trim();
      if (trimmedPlatform) {
        nextCustomFields.platform = trimmedPlatform;
      } else {
        delete nextCustomFields.platform;
      }
    }
    if (collectionType === 'games' || collectionType === 'books' || collectionType === 'movies') {
      const trimmedSeries = gameSeries.trim();
      if (trimmedSeries) {
        nextCustomFields.series = trimmedSeries;
      } else {
        delete nextCustomFields.series;
      }
    }
    if (collectionType === 'music') {
      const trimmedStyle = musicStyle.trim();
      if (trimmedStyle) {
        nextCustomFields.style = trimmedStyle;
      } else {
        delete nextCustomFields.style;
      }
    }
    if (collectionType === 'cards') {
      const trimmedBack = backCoverUrl.trim();
      if (trimmedBack) nextCustomFields.backCoverUrl = trimmedBack;
      else delete nextCustomFields.backCoverUrl;

      const trimmedTcdb = tcdbUrlInput.trim();
      if (trimmedTcdb) {
        if (!isValidTcdbUrl(trimmedTcdb)) {
          setFeedback('TCDB URL must be a valid tcdb.com address.');
          return;
        }
        nextCustomFields.tcdbUrl = trimmedTcdb;
      } else {
        delete nextCustomFields.tcdbUrl;
      }

      const trimmedSeries = cardSeries.trim();
      if (trimmedSeries) nextCustomFields.series = trimmedSeries;
      else delete nextCustomFields.series;

      const trimmedNum = cardNumber.trim();
      if (trimmedNum) nextCustomFields.cardNumber = trimmedNum;
      else delete nextCustomFields.cardNumber;
    }
    setSaving(true);
    setFeedback('');
    try {
      let encryptedPrivateNotes = '';
      if (privateNote.trim()) {
        encryptedPrivateNotes = await encryptString(privateNote.trim(), encryptionPassphrase);
      }

      const cleanTagsList = dedupeTags(tags);

      const item: CollectionItem = {
        id: effectiveExisting?.id || makeSafeId('item'),
        familyId,
        ownerId: isNew ? ownerId : effectiveExisting?.ownerId || ownerId,
        collectionType,
        title: title.trim(),
        subtitle: subtitle.trim(),
        creator: creator.trim(),
        publisher: publisher.trim(),
        releaseYear: releaseYear ? Math.max(0, Math.min(2100, Number(releaseYear) || 0)) : 0,
        barcode: barcode.trim(),
        format: format.trim(),
        genre: genre.trim(),
        condition,
        status,
        location: location.trim(),
        purchasePrice: Math.max(0, Number(purchasePrice) || 0),
        currentValue: Math.max(0, Number(currentValue) || 0),
        purchaseDate: purchaseDate.trim(),
        rating: Math.max(0, Math.min(5, Number(rating) || 0)),
        quantity: Math.max(1, Math.round(Number(quantity) || 1)),
        coverUrl: coverUrl.trim(),
        notes: notes.trim(),
        tags: cleanTagsList,
        customFields: nextCustomFields,
        loanedTo: isNew ? '' : effectiveExisting?.loanedTo || '',
        loanDate: isNew ? '' : effectiveExisting?.loanDate || '',
        loanDueDate: isNew ? '' : effectiveExisting?.loanDueDate || '',
        metadataSource: metadataSource.trim() || 'Manual Entry',
        encryptedPrivateNotes,
        createdAt: isNew ? undefined : effectiveExisting?.createdAt,
        updatedAt: new Date().toISOString(),
      };
      await onSave(item, isNew, valuationSourceOverride);
      onClose();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not save item.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const meta = COLLECTION_META[collectionType];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? 'Add collection item' : 'Edit collection item'}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-[#151920] border border-[#252B36] rounded-xl p-6 space-y-6"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F1F3F5]">
              {isNew ? `Add ${meta.singular}` : `Edit ${meta.singular}`}
            </h2>
            <p className="text-sm text-[#98A2B3] mt-0.5">
              Catalog physical or digital items with valuation, location, and encrypted notes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(matchedExistingOnOpen || matchedExistingCard) && !forceCreateNew && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2 text-xs text-emerald-300">
            <span>
              Matched existing {COLLECTION_META[collectionType].singular.toLowerCase()}
              {effectiveExisting?.title ? ` “${effectiveExisting.title}”` : ''} in your vault
              {matchedReason ? ` (${matchedReason})` : ''} — saving will update it instead of creating a duplicate.
            </span>
            <button
              type="button"
              onClick={() => setForceCreateNew(true)}
              className="text-[11px] font-medium text-[#F1F3F5] underline underline-offset-2 hover:text-[#E6AC3C] cursor-pointer shrink-0"
            >
              Save as separate copy
            </button>
          </div>
        )}

        {/* Collection type switcher */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0D0F12] border border-[#252B36] rounded-lg">
          {ALL_COLLECTION_TYPES.filter(
            (t) => enabledCollections.includes(t) || t === collectionType
          ).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setCollectionType(t);
                setLookupCandidates([]);
                setLookupQueryLabel('');
                if (isNew && !format) setFormat(COLLECTION_META[t].defaultFormat);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                collectionType === t
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              {COLLECTION_META[t].label}
            </button>
          ))}
        </div>

        {/* Preview + Core Identity */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className={`${collectionType === 'cards' ? 'md:col-span-4' : 'md:col-span-3'} space-y-2.5`}>
            {collectionType === 'cards' ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#98A2B3]">Front</p>
                  <div
                    role={isValidCoverUrl(coverUrl) ? 'button' : undefined}
                    tabIndex={isValidCoverUrl(coverUrl) ? 0 : undefined}
                    onClick={() => {
                      if (isValidCoverUrl(coverUrl)) setLightboxSide('front');
                    }}
                    onKeyDown={(e) => {
                      if (isValidCoverUrl(coverUrl) && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setLightboxSide('front');
                      }
                    }}
                    title={isValidCoverUrl(coverUrl) ? 'Click to enlarge front image' : undefined}
                    aria-label={isValidCoverUrl(coverUrl) ? 'Enlarge card front image' : undefined}
                    className={`group relative rounded-lg overflow-hidden border border-[#252B36] ${
                      isValidCoverUrl(coverUrl) ? 'hover:border-[#D99B26]/60 cursor-pointer transition-colors' : ''
                    }`}
                  >
                    <CoverArtwork
                      title={title || 'Card Front'}
                      creator={creator}
                      collectionType="cards"
                      coverUrl={coverUrl}
                      aspect="portrait"
                    />
                    {isValidCoverUrl(coverUrl) && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-1.5 right-1.5 p-1 rounded bg-[#0D0F12]/80 border border-[#252B36] text-[#D99B26] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <input
                    ref={coverFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(e) => void handleCoverFileChange(e)}
                    className="hidden"
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={uploadingCover}
                      onClick={() => coverFileInputRef.current?.click()}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {uploadingCover ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[#D99B26]" />
                      ) : (
                        <Upload className="w-3 h-3 text-[#D99B26]" />
                      )}
                      {coverUrl ? 'Replace' : 'Upload'}
                    </button>
                    {coverUrl && (
                      <button
                        type="button"
                        onClick={() => setCoverUrl('')}
                        aria-label="Remove front image"
                        className="p-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[#98A2B3] hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={coverUrl.startsWith('data:image/') ? '' : coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder={coverUrl.startsWith('data:image/') ? 'Attached' : 'Front URL'}
                    className="w-full px-2 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-[11px] text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                  />
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#98A2B3]">Back</p>
                  <div
                    role={isValidCoverUrl(backCoverUrl) ? 'button' : undefined}
                    tabIndex={isValidCoverUrl(backCoverUrl) ? 0 : undefined}
                    onClick={() => {
                      if (isValidCoverUrl(backCoverUrl)) setLightboxSide('back');
                    }}
                    onKeyDown={(e) => {
                      if (isValidCoverUrl(backCoverUrl) && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setLightboxSide('back');
                      }
                    }}
                    title={isValidCoverUrl(backCoverUrl) ? 'Click to enlarge back image' : undefined}
                    aria-label={isValidCoverUrl(backCoverUrl) ? 'Enlarge card back image' : undefined}
                    className={`group relative rounded-lg overflow-hidden border border-[#252B36] ${
                      isValidCoverUrl(backCoverUrl) ? 'hover:border-[#D99B26]/60 cursor-pointer transition-colors' : ''
                    }`}
                  >
                    <CoverArtwork
                      title={title ? `${title} (Back)` : 'Card Back'}
                      creator={cardSeries || creator}
                      collectionType="cards"
                      coverUrl={backCoverUrl}
                      aspect="portrait"
                    />
                    {isValidCoverUrl(backCoverUrl) && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-1.5 right-1.5 p-1 rounded bg-[#0D0F12]/80 border border-[#252B36] text-[#D99B26] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <input
                    ref={backCoverFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(e) => void handleBackCoverFileChange(e)}
                    className="hidden"
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={uploadingBackCover}
                      onClick={() => backCoverFileInputRef.current?.click()}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {uploadingBackCover ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[#D99B26]" />
                      ) : (
                        <Upload className="w-3 h-3 text-[#D99B26]" />
                      )}
                      {backCoverUrl ? 'Replace' : 'Upload'}
                    </button>
                    {backCoverUrl && (
                      <button
                        type="button"
                        onClick={() => setBackCoverUrl('')}
                        aria-label="Remove back image"
                        className="p-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[#98A2B3] hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={backCoverUrl.startsWith('data:image/') ? '' : backCoverUrl}
                    onChange={(e) => setBackCoverUrl(e.target.value)}
                    placeholder={backCoverUrl.startsWith('data:image/') ? 'Attached' : 'Back URL'}
                    className="w-full px-2 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-[11px] text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="rounded-lg overflow-hidden border border-[#252B36]">
                  <CoverArtwork
                    title={title || `New ${meta.singular}`}
                    creator={creator}
                    collectionType={collectionType}
                    coverUrl={coverUrl}
                    aspect={collectionType === 'music' ? 'square' : 'portrait'}
                  />
                </div>
                <input
                  ref={coverFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => void handleCoverFileChange(e)}
                  className="hidden"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => coverFileInputRef.current?.click()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {uploadingCover ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-[#D99B26]" />
                    )}
                    {uploadingCover ? 'Uploading…' : coverUrl ? 'Replace' : 'Upload Photo'}
                  </button>
                  {coverUrl && (
                    <button
                      type="button"
                      onClick={() => setCoverUrl('')}
                      aria-label="Remove cover image"
                      title="Remove cover"
                      className="px-2.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[#98A2B3] hover:text-rose-400 hover:border-rose-500/40 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={coverUrl.startsWith('data:image/') ? '' : coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder={
                    coverUrl.startsWith('data:image/')
                      ? 'Uploaded photo attached'
                      : 'Or paste image URL'
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                />
                {pendingImportedCover && (
                  <button
                    type="button"
                    onClick={async () => {
                      const next = pendingImportedCover;
                      setPendingImportedCover(null);
                      if (next.url.startsWith('data:image/') && isSqlMode) {
                        try {
                          const uploadedUrl = await uploadCoverImage(next.url);
                          setCoverUrl(uploadedUrl);
                          setFeedback(`Replaced cover with ${next.label} cover (saved locally).`);
                          return;
                        } catch {
                          // fallback to data URL
                        }
                      }
                      setCoverUrl(next.url);
                      setFeedback(`Replaced cover with ${next.label} cover.`);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D99B26]/15 border border-[#D99B26]/40 text-[11px] font-medium text-[#E6AC3C] hover:bg-[#D99B26]/25 transition-colors cursor-pointer"
                  >
                    <ImageDown className="w-3.5 h-3.5" />
                    Use {pendingImportedCover.label} cover
                  </button>
                )}
                {collectionType === 'books' && (
                  <div className="space-y-2 pt-1">
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#98A2B3]">
                      <ImageDown className="w-3.5 h-3.5 text-[#D99B26]" />
                      Pull Cover
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={pullingCover !== null}
                        onClick={() => void handlePullBookCover('amazon')}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {pullingCover === 'amazon' && <Loader2 className="w-3 h-3 animate-spin text-[#D99B26]" />}
                        Amazon
                      </button>
                      <button
                        type="button"
                        disabled={pullingCover !== null}
                        onClick={() => void handlePullBookCover('googlebooks')}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {pullingCover === 'googlebooks' && <Loader2 className="w-3 h-3 animate-spin text-[#D99B26]" />}
                        Google
                      </button>
                    </div>
                    {coverCandidates.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="grid grid-cols-3 gap-1.5">
                          {coverCandidates.map((cand, idx) => (
                            <button
                              key={`${cand.barcode || cand.title}-${idx}`}
                              type="button"
                              onClick={() => {
                                if (cand.coverUrl) {
                                  setCoverUrl(cand.coverUrl);
                                  setFeedback(`Applied cover from ${cand.metadataSource || 'catalog'}.`);
                                }
                              }}
                              title={[cand.title, cand.releaseYear, cand.barcode].filter(Boolean).join(' · ')}
                              className={`rounded-md overflow-hidden border transition-colors cursor-pointer ${
                                coverUrl === cand.coverUrl
                                  ? 'border-[#D99B26]'
                                  : 'border-[#252B36] hover:border-[#D99B26]'
                              }`}
                            >
                              <CoverArtwork
                                title={cand.title}
                                collectionType="books"
                                coverUrl={cand.coverUrl}
                                aspect="portrait"
                              />
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const selected =
                              coverCandidates.find((c) => c.coverUrl && c.coverUrl === coverUrl) ||
                              coverCandidates[0];
                            if (selected) {
                              applyCandidateFields(selected, {
                                preserveTitle: true,
                                message: `Filled metadata & cover from ${selected.metadataSource || 'catalog'}.`,
                              });
                              setCoverCandidates([]);
                            }
                          }}
                          className="w-full px-2 py-1 rounded-md bg-[#1C212A] border border-[#2C3340] text-[10px] font-medium text-[#E6AC3C] hover:border-[#D99B26] transition-colors cursor-pointer"
                        >
                          Fill metadata from selected match
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <div className={`${collectionType === 'cards' ? 'md:col-span-8' : 'md:col-span-9'} grid grid-cols-1 sm:grid-cols-2 gap-4`}>
            {collectionType !== 'cards' && (
              <div className="sm:col-span-2 rounded-xl bg-[#10141B] border border-[#252B36] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E6AC3C]">
                    <Link2 className="w-3.5 h-3.5" />
                    Auto-Import from URL or Browser
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePasteUniversalAutoImport()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#D0D5DD] hover:border-[#D99B26] cursor-pointer"
                    >
                      <ClipboardPaste className="w-3 h-3 text-[#D99B26]" />
                      Paste JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCompanionSetup((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                        showCompanionSetup
                          ? 'bg-[#D99B26]/15 border-[#D99B26] text-[#F1F3F5]'
                          : 'bg-[#1C212A] border-[#2C3340] text-[#D0D5DD] hover:border-[#D99B26]'
                      }`}
                    >
                      <Puzzle className="w-3 h-3 text-[#D99B26]" />
                      {showCompanionSetup ? 'Hide Setup' : 'Install Auto-Importer'}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="url"
                    value={autoImportUrl}
                    onChange={(e) => setAutoImportUrl(e.target.value)}
                    placeholder="Paste TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, or CovrPrice URL…"
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                  />
                  <button
                    type="button"
                    disabled={fetchingAutoImportUrl || !autoImportUrl.trim()}
                    onClick={() => void handleImportUniversalUrl()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#D99B26]/70 text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {fetchingAutoImportUrl ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#D99B26]" />
                    )}
                    Import URL
                  </button>
                </div>
                {showUniversalPaste && (
                  <div className="flex gap-2 items-start pt-0.5">
                    <textarea
                      rows={2}
                      value={universalPasteText}
                      onChange={(e) => setUniversalPasteText(e.target.value)}
                      placeholder="Paste JSON copied by the Cache Auto-Importer…"
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26] resize-y"
                    />
                    <button
                      type="button"
                      disabled={!universalPasteText.trim()}
                      onClick={() => void handleImportUniversalJson(universalPasteText)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-40 cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                )}
                {showCompanionSetup && (
                  <div className="pt-1">
                    <TcdbCompanionSetup
                      compact
                      onClose={() => setShowCompanionSetup(false)}
                      onStatusMessage={setFeedback}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Title *</label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter title"
                  className="flex-1 min-w-[160px] px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                />
                {collectionType === 'books' && (
                  <select
                    value={bookSource}
                    onChange={(e) => setBookSource(e.target.value as BookCoverSource)}
                    aria-label="Book metadata source"
                    className="px-2.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26] shrink-0"
                  >
                    <option value="auto">All Sources</option>
                    <option value="amazon">Amazon</option>
                    <option value="googlebooks">Google Books</option>
                    <option value="openlibrary">Open Library</option>
                  </select>
                )}
                <button
                  type="button"
                  onClick={handleQuickLookup}
                  disabled={lookingUp}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {lookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5 text-[#D99B26]" />}
                  Auto-fill
                </button>
                <button
                  type="button"
                  onClick={() => setShowPhotoLookup((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showPhotoLookup
                      ? 'bg-[#D99B26]/15 border-[#D99B26] text-[#E6AC3C]'
                      : 'bg-[#1C212A] border-[#2C3340] text-[#F1F3F5] hover:border-[#D99B26]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D99B26]" />
                  Photo Lookup
                </button>
              </div>
              {showPhotoLookup && (
                <div className="mt-3 p-4 rounded-xl bg-[#0D0F12]/70 border border-[#252B36]">
                  <PhotoIdentifyPanel
                    compact
                    defaultHint={collectionType}
                    enabledCollections={enabledCollections}
                    onSelectCandidate={applyPhotoCandidate}
                  />
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Subtitle / Edition</label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="e.g. Collector’s Hardcover, Director’s Cut"
                className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">{meta.creatorLabel}</label>
              <input
                type="text"
                value={creator}
                onChange={(e) => setCreator(e.target.value)}
                placeholder={collectionType === 'games' ? 'e.g. FromSoftware, Nintendo EPD' : meta.creatorLabel}
                className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">{meta.publisherLabel}</label>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder={meta.publisherLabel}
                className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
              />
            </div>

            {collectionType === 'games' && (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-medium text-[#98A2B3]">Platform</label>
                    {(lockedEditionFields.platform || (hasEditionBarcode && platform.trim())) && (
                      <button
                        type="button"
                        onClick={() => toggleEditionLock('platform')}
                        aria-label={lockedEditionFields.platform ? 'Unlock Platform' : 'Lock Platform'}
                        title={
                          lockedEditionFields.platform
                            ? 'Tied to barcode — click to unlock and edit'
                            : 'Click to lock Platform to this barcode'
                        }
                        className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          lockedEditionFields.platform
                            ? 'text-[#D99B26] hover:text-[#E6AC3C]'
                            : 'text-[#667085] hover:text-[#F1F3F5]'
                        }`}
                      >
                        {lockedEditionFields.platform ? (
                          <>
                            <Lock className="w-3 h-3" />
                            Unlock
                          </>
                        ) : (
                          <>
                            <LockOpen className="w-3 h-3" />
                            Lock
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <AutocompleteInput
                    value={platform}
                    onChange={setPlatform}
                    options={platformOptions}
                    placeholder="e.g. PlayStation 5, Nintendo Switch"
                    ariaLabel="Platform"
                    disabled={lockedEditionFields.platform}
                    maxResults={60}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Series</label>
                  <AutocompleteInput
                    value={gameSeries}
                    onChange={setGameSeries}
                    options={seriesOptions}
                    placeholder="e.g. The Legend of Zelda"
                    ariaLabel="Series"
                    maxResults={60}
                  />
                </div>
              </>
            )}

            {(collectionType === 'books' || collectionType === 'movies') && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Series</label>
                <AutocompleteInput
                  value={gameSeries}
                  onChange={setGameSeries}
                  options={seriesOptions}
                  placeholder={
                    collectionType === 'books'
                      ? 'e.g. Dune, Harry Potter'
                      : 'e.g. The Lord of the Rings, Star Wars'
                  }
                  ariaLabel="Series"
                  maxResults={60}
                />
              </div>
            )}

            {collectionType === 'music' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Style</label>
                <AutocompleteInput
                  value={musicStyle}
                  onChange={setMusicStyle}
                  options={styleOptions}
                  placeholder="e.g. Cool Jazz, Hard Bop, Post-Punk"
                  ariaLabel="Style"
                  multiValue
                  maxResults={60}
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-medium text-[#98A2B3]">Barcode / ISBN / UPC</label>
                {(lockedEditionFields.barcode || hasEditionBarcode) && (
                  <button
                    type="button"
                    onClick={() => toggleEditionLock('barcode')}
                    aria-label={
                      lockedEditionFields.barcode
                        ? 'Unlock Barcode / ISBN / UPC'
                        : 'Lock Barcode / ISBN / UPC'
                    }
                    title={
                      lockedEditionFields.barcode
                        ? 'Barcode is locked — click to unlock and edit'
                        : 'Click to lock this barcode'
                    }
                    className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      lockedEditionFields.barcode
                        ? 'text-[#D99B26] hover:text-[#E6AC3C]'
                        : 'text-[#667085] hover:text-[#F1F3F5]'
                    }`}
                  >
                    {lockedEditionFields.barcode ? (
                      <>
                        <Lock className="w-3 h-3" />
                        Unlock
                      </>
                    ) : (
                      <>
                        <LockOpen className="w-3 h-3" />
                        Lock
                      </>
                    )}
                  </button>
                )}
              </div>
              <input
                type="text"
                value={barcode}
                disabled={lockedEditionFields.barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="978..."
                className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26] disabled:opacity-65 disabled:cursor-not-allowed disabled:bg-[#0D0F12]/60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Year</label>
                <input
                  type="number"
                  min={0}
                  max={2100}
                  value={releaseYear}
                  onChange={(e) => setReleaseYear(e.target.value)}
                  placeholder="2024"
                  className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Qty</label>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
              </div>
            </div>

            {collectionType === 'comics' && (
              <>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">
                    Comic Vine ID or URL
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={comicVineInput}
                      onChange={(e) => setComicVineInput(e.target.value)}
                      placeholder="e.g. 4000-33282 or paste Comic Vine issue URL"
                      className="flex-1 min-w-[200px] px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                    />
                    <button
                      type="button"
                      disabled={fetchingComicVine || !comicVineInput.trim()}
                      onClick={() => void handleFetchComicVineId()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {fetchingComicVine ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
                      ) : (
                        <Search className="w-3.5 h-3.5 text-[#D99B26]" />
                      )}
                      Fetch by ID
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">
                    CovrPrice URL or ID
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={covrPriceInput}
                      onChange={(e) => setCovrPriceInput(e.target.value)}
                      placeholder="https://covrprice.com/issue/... or issue slug"
                      className="flex-1 min-w-[200px] px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                    />
                    {(() => {
                      const parsedCp = parseCovrPriceIdInput(covrPriceInput);
                      const cpHref = parsedCp ? getCovrPriceUrl(parsedCp) : undefined;
                      if (!cpHref) return null;
                      return (
                        <a
                          href={cpHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-[#D99B26]" />
                          Open Page
                        </a>
                      );
                    })()}
                  </div>
                  <p className="mt-1 text-[11px] text-[#667085]">
                    Linked separately from Comic Vine so Auto-Importer can match and update valuation from CovrPrice.
                  </p>
                </div>
              </>
            )}

            {collectionType === 'cards' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Set / Series</label>
                  <AutocompleteInput
                    value={cardSeries}
                    onChange={setCardSeries}
                    options={seriesOptions}
                    placeholder="e.g. 1989 Upper Deck"
                    ariaLabel="Set / Series"
                    maxResults={60}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Card #</label>
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    placeholder="e.g. 1, RC-15, US100"
                    className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                  />
                </div>
                <div className="sm:col-span-2 space-y-2">
                  <label className="block text-xs font-medium text-[#98A2B3]">
                    TCDB Card URL (saved for future valuations)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="url"
                      value={tcdbUrlInput}
                      onChange={(e) => setTcdbUrlInput(e.target.value)}
                      placeholder="https://www.tcdb.com/ViewCard.cfm/sid/.../cid/..."
                      className="flex-1 min-w-[200px] px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] placeholder:font-sans focus:outline-none focus:border-[#D99B26]"
                    />
                    <button
                      type="button"
                      disabled={fetchingTcdb || !tcdbUrlInput.trim()}
                      onClick={() => void handleFetchTcdbCard()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {fetchingTcdb ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
                      ) : (
                        <Search className="w-3.5 h-3.5 text-[#D99B26]" />
                      )}
                      Fetch from TCDB
                    </button>
                  </div>

                  <input
                    ref={tcdbHtmlInputRef}
                    type="file"
                    multiple
                    accept=".html,.htm,.json,text/html,application/json,image/jpeg,image/png,image/webp,image/gif"
                    onChange={(e) => void handleTcdbHtmlFile(e)}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setShowCompanionSetup((v) => !v)}
                      title="Install the Tampermonkey script or Chrome Extension for 1-click Send to Cache"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        showCompanionSetup
                          ? 'bg-[#D99B26]/15 border-[#D99B26] text-[#F1F3F5]'
                          : 'bg-[#0D0F12] border-[#D99B26]/60 text-[#F1F3F5] hover:border-[#D99B26]'
                      }`}
                    >
                      <Puzzle className="w-3.5 h-3.5 text-[#D99B26]" />
                      {showCompanionSetup ? 'Hide Auto-Importer' : 'Install Auto-Importer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePasteCardBookmarklet()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-[11px] font-medium text-[#D0D5DD] hover:border-[#D99B26] cursor-pointer"
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[#D99B26]" />
                      Paste from TCDB
                    </button>
                    <button
                      type="button"
                      onClick={() => tcdbHtmlInputRef.current?.click()}
                      title="Select a saved .html file (with optional _files images) or a .json file exported from TCDB"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-[11px] font-medium text-[#D0D5DD] hover:border-[#D99B26] cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-[#D99B26]" />
                      Import HTML / JSON
                    </button>
                  </div>
                  <p className="text-[11px] text-[#667085]">
                    Install the one-time <strong className="text-[#98A2B3]">Auto-Importer</strong> (Tampermonkey or Chrome Extension) so a floating Cache bar opens automatically on <span className="font-mono">tcdb.com</span> and sends cards with front &amp; back images in one click.
                  </p>

                  {showCompanionSetup && (
                    <div className="pt-1">
                      <TcdbCompanionSetup
                        compact
                        onClose={() => setShowCompanionSetup(false)}
                        onStatusMessage={setFeedback}
                      />
                    </div>
                  )}

                  {showCardBookmarkletPaste && (
                    <div className="flex gap-2 items-start pt-1">
                      <textarea
                        rows={2}
                        value={cardBookmarkletText}
                        onChange={(e) => setCardBookmarkletText(e.target.value)}
                        placeholder="Paste JSON copied by the Cache TCDB bookmarklet (or select the saved .json file above)…"
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26] resize-y"
                      />
                      <button
                        type="button"
                        disabled={!cardBookmarkletText.trim()}
                        onClick={() => void handleImportCardBookmarklet(cardBookmarkletText)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-40 cursor-pointer"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        Apply
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Classification, Valuation & Storage */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#252B36]">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-medium text-[#98A2B3]">Format</label>
              {(lockedEditionFields.format || (hasEditionBarcode && format.trim())) && (
                <button
                  type="button"
                  onClick={() => toggleEditionLock('format')}
                  aria-label={lockedEditionFields.format ? 'Unlock Format' : 'Lock Format'}
                  title={
                    lockedEditionFields.format
                      ? 'Tied to barcode — click to unlock and edit'
                      : 'Click to lock Format to this barcode'
                  }
                  className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    lockedEditionFields.format
                      ? 'text-[#D99B26] hover:text-[#E6AC3C]'
                      : 'text-[#667085] hover:text-[#F1F3F5]'
                  }`}
                >
                  {lockedEditionFields.format ? (
                    <>
                      <Lock className="w-3 h-3" />
                      Unlock
                    </>
                  ) : (
                    <>
                      <LockOpen className="w-3 h-3" />
                      Lock
                    </>
                  )}
                </button>
              )}
            </div>
            <AutocompleteInput
              value={format}
              onChange={setFormat}
              options={formatOptions}
              placeholder={
                collectionType === 'movies'
                  ? 'e.g. 4K UHD Blu-ray, Steelbook'
                  : collectionType === 'books'
                  ? 'e.g. Hardcover, First Edition'
                  : meta.defaultFormat
              }
              ariaLabel="Format"
              disabled={lockedEditionFields.format}
              multiValue={collectionType === 'movies' || collectionType === 'books'}
              maxResults={40}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Genre</label>
            <AutocompleteInput
              value={genre}
              onChange={setGenre}
              options={genreOptions}
              placeholder="e.g. Science Fiction"
              ariaLabel="Genre"
              multiValue
              maxResults={50}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Storage Location</label>
            <AutocompleteInput
              value={location}
              onChange={setLocation}
              options={locationOptions}
              placeholder="e.g. Study · Shelf A2"
              ariaLabel="Storage Location"
              maxResults={50}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Condition</label>
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as ConditionGrade)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              {(Object.keys(CONDITION_LABELS) as ConditionGrade[]).map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[#98A2B3]">Ownership Status</label>
              <button
                type="button"
                onClick={() => setStatus((s) => (s === 'wishlist' ? 'owned' : 'wishlist'))}
                className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  status === 'wishlist'
                    ? 'text-[#E6AC3C]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                <Heart
                  className={`w-3 h-3 ${status === 'wishlist' ? 'fill-[#D99B26] text-[#D99B26]' : ''}`}
                />
                {status === 'wishlist' ? 'On Wishlist' : 'Add to Wishlist'}
              </button>
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ItemStatus)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              {(Object.keys(STATUS_LABELS) as ItemStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Rating (0–5)</label>
            <input
              type="number"
              step="0.5"
              min={0}
              max={5}
              value={rating}
              onChange={(e) => setRating(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">
              Purchase Price ({CURRENCY_SYMBOLS[currency]})
            </label>
            <input
              type="number"
              step="0.01"
              min={0}
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[#98A2B3]">
                Current Value ({CURRENCY_SYMBOLS[currency]})
              </label>
              <button
                type="button"
                onClick={handleEstimateValue}
                disabled={estimating}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
              >
                {estimating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Calculator className="w-3 h-3" />}
                Estimate
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              min={0}
              value={currentValue}
              onChange={(e) => {
                setCurrentValue(e.target.value);
                setValuationSourceOverride(undefined);
              }}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Purchase Date</label>
            <input
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
          </div>

          {marketOpen && (
            <div className="sm:col-span-3">
              <MarketValuationPanel
                loading={estimating}
                error={marketError}
                result={marketResult}
                currency={currency}
                onApply={handleApplyMarketValue}
                onClose={() => setMarketOpen(false)}
                applyButtonLabel="Apply"
              />
            </div>
          )}
        </div>

        {/* Custom Fields */}
        {relevantCustomFields.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-[#252B36]">
            <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">Custom Fields</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {relevantCustomFields.map((def) => {
                const val = customFields[def.fieldKey];
                return (
                  <div key={def.id}>
                    <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">
                      {def.label}
                    </label>
                    {def.fieldType === 'boolean' ? (
                      <label className="inline-flex items-center gap-2.5 text-sm text-[#F1F3F5] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) =>
                            setCustomFields((prev) => ({ ...prev, [def.fieldKey]: e.target.checked }))
                          }
                          className="w-4 h-4 rounded accent-[#D99B26]"
                        />
                        Yes
                      </label>
                    ) : def.fieldType === 'select' ? (
                      <select
                        value={String(val ?? '')}
                        onChange={(e) =>
                          setCustomFields((prev) => ({ ...prev, [def.fieldKey]: e.target.value }))
                        }
                        className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                      >
                        <option value="">Select…</option>
                        {(def.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : def.fieldType === 'text' && def.fieldKey.toLowerCase() === 'series' ? (
                      <AutocompleteInput
                        value={String(val ?? '')}
                        onChange={(next) =>
                          setCustomFields((prev) => ({
                            ...prev,
                            [def.fieldKey]: next,
                          }))
                        }
                        options={seriesOptions}
                        placeholder={`Select or type ${def.label.toLowerCase()}…`}
                        ariaLabel={def.label}
                        maxResults={60}
                      />
                    ) : (
                      <input
                        type={def.fieldType === 'number' ? 'number' : def.fieldType === 'date' ? 'date' : 'text'}
                        value={String(val ?? '')}
                        onChange={(e) =>
                          setCustomFields((prev) => ({
                            ...prev,
                            [def.fieldKey]:
                              def.fieldType === 'number'
                                ? e.target.value === ''
                                  ? ''
                                  : Number(e.target.value)
                                : e.target.value,
                          }))
                        }
                        className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tags & Notes */}
        <div className="space-y-4 pt-4 border-t border-[#252B36]">
          <TagPicker
            tags={tags}
            onChange={setTags}
            availableTags={availableVaultTags}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#98A2B3] mb-1.5">Archival Notes</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Edition provenance, sleeve condition, restoration details…"
                className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
              />
            </div>

            <div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#98A2B3] mb-1.5">
                <Lock className="w-3.5 h-3.5 text-[#D99B26]" />
                Encrypted Private Note (AES-GCM)
              </label>
              <textarea
                rows={3}
                value={privateNote}
                onChange={(e) => setPrivateNote(e.target.value)}
                placeholder="Receipt numbers, insurance policy details, seller info…"
                className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
              />
            </div>
          </div>
        </div>

        {feedback && (
          <p className="text-xs text-[#E6AC3C] bg-[#D99B26]/10 border border-[#D99B26]/30 rounded-lg px-3.5 py-2">
            {feedback}
          </p>
        )}

        {/* Footer actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#252B36]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {isNew ? 'Add to Vault' : 'Save Changes'}
          </button>
        </div>
      </form>

      {lookupCandidates.length > 0 && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLookupCandidates([]);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Select autofill match"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-2xl bg-[#111419] border border-[#252B36] shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#252B36]">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">
                  Select a Match
                </h3>
                <p className="text-xs text-[#98A2B3] mt-0.5 truncate">
                  {lookupCandidates.length} results found
                  {lookupQueryLabel ? ` for “${lookupQueryLabel}”` : ''} — pick the exact {meta.singular.toLowerCase()} to auto-fill.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLookupCandidates([])}
                aria-label="Close selection screen"
                className="p-1.5 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#252B36]/80">
              {lookupCandidates.map((cand, idx) => {
                const sourceHref = getSafeExternalSourceHref(cand.sourceUrl);
                const detailsLine = [
                  cand.creator,
                  cand.publisher,
                  cand.releaseYear || '',
                  cand.series,
                  cand.style,
                  cand.platform,
                  cand.format,
                  cand.barcode,
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div
                    key={`${cand.metadataSource}-${cand.externalId || cand.barcode || cand.title}-${idx}`}
                    onClick={() => handleSelectLookupCandidate(cand)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectLookupCandidate(cand);
                      }
                    }}
                    className="group flex items-start gap-4 px-5 py-3.5 hover:bg-[#151920] transition-colors cursor-pointer"
                  >
                    <div
                      className={`w-12 ${
                        collectionType === 'music' ? 'h-12' : 'h-[72px]'
                      } rounded-lg overflow-hidden shrink-0 border border-[#252B36] bg-[#0D0F12]`}
                    >
                      <CoverArtwork
                        title={cand.title}
                        creator={cand.creator}
                        collectionType={collectionType}
                        coverUrl={cand.coverUrl}
                        aspect={collectionType === 'music' ? 'square' : 'portrait'}
                      />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F1F3F5] group-hover:text-[#E6AC3C] transition-colors leading-snug">
                            {cand.title}
                          </p>
                          {cand.subtitle && (
                            <p className="text-xs text-[#98A2B3] truncate">{cand.subtitle}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectLookupCandidate(cand);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Select
                        </button>
                      </div>
                      {detailsLine && (
                        <p className="text-xs text-[#98A2B3] line-clamp-1">{detailsLine}</p>
                      )}
                      {cand.notes && (
                        <p className="text-[11px] text-[#667085] line-clamp-2 leading-relaxed">
                          {cand.notes}
                        </p>
                      )}
                      <div className="flex items-center gap-3 pt-0.5 text-[11px] text-[#98A2B3]">
                        <span>{cand.metadataSource || 'Catalog'}</span>
                        {cand.externalId && (
                          <span className="font-mono text-[#667085]">{cand.externalId}</span>
                        )}
                        {sourceHref && (
                          <a
                            href={sourceHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[#D99B26] hover:text-[#E6AC3C] transition-colors"
                          >
                            View Source
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-[#252B36] bg-[#0D0F12]/60">
              <button
                type="button"
                onClick={() => setLookupCandidates([])}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <ImportMatchModal
        open={Boolean(pendingMatchPrompt)}
        incoming={
          pendingMatchPrompt
            ? pendingMatchPrompt.kind === 'card'
              ? {
                  title: pendingMatchPrompt.card.title || pendingMatchPrompt.card.player || 'Trading Card',
                  collectionType: 'cards',
                  releaseYear: pendingMatchPrompt.card.releaseYear,
                  creator: pendingMatchPrompt.card.player,
                  series: pendingMatchPrompt.card.series,
                  cardNumber: pendingMatchPrompt.card.cardNumber,
                  format: pendingMatchPrompt.card.format,
                  coverUrl: pendingMatchPrompt.card.frontImageUrl,
                  sourceLabel: pendingMatchPrompt.sourceLabel,
                }
              : {
                  title: pendingMatchPrompt.imported.title,
                  collectionType: pendingMatchPrompt.imported.collectionType,
                  releaseYear: pendingMatchPrompt.imported.releaseYear,
                  creator: pendingMatchPrompt.imported.creator,
                  series: pendingMatchPrompt.imported.series,
                  issueNumber: pendingMatchPrompt.imported.issueNumber,
                  format: pendingMatchPrompt.imported.format,
                  platform: pendingMatchPrompt.imported.platform,
                  barcode: pendingMatchPrompt.imported.barcode,
                  coverUrl: pendingMatchPrompt.imported.coverUrl,
                  sourceLabel: pendingMatchPrompt.sourceLabel,
                }
            : null
        }
        candidates={pendingMatchPrompt?.candidates || []}
        onSelectExisting={(existing, reason) => {
          if (!pendingMatchPrompt) return;
          const prompt = pendingMatchPrompt;
          setPendingMatchPrompt(null);
          if (prompt.kind === 'card') {
            void applyImportedCard(prompt.card, prompt.sourceLabel, {
              matchedOverride: existing,
              reasonOverride: reason,
            });
          } else {
            void applyImportedUniversalItem(prompt.imported, prompt.sourceLabel, {
              matchedOverride: existing,
              reasonOverride: reason,
            });
          }
        }}
        onCreateNew={() => {
          if (!pendingMatchPrompt) return;
          const prompt = pendingMatchPrompt;
          setPendingMatchPrompt(null);
          setMatchedExistingCard(null);
          setMatchedReason('');
          setForceCreateNew(true);
          if (prompt.kind === 'card') {
            void applyImportedCard(prompt.card, prompt.sourceLabel, {
              skipMatchCheck: true,
            });
          } else {
            void applyImportedUniversalItem(prompt.imported, prompt.sourceLabel, {
              skipMatchCheck: true,
            });
          }
        }}
        onCancel={() => setPendingMatchPrompt(null)}
      />

      {collectionType === 'cards' && (
        <CardImageLightbox
          open={lightboxSide !== null}
          title={title || 'Card Preview'}
          subtitle={[cardSeries || creator, releaseYear || ''].filter(Boolean).join(' · ') || undefined}
          frontUrl={coverUrl}
          backUrl={backCoverUrl}
          initialFlipped={lightboxSide === 'back'}
          onClose={() => setLightboxSide(null)}
        />
      )}
    </div>
  );
}
