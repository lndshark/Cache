import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardPaste,
  CopyCheck,
  ExternalLink,
  Layers,
  Loader2,
  RefreshCw,
  ScanBarcode,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_COLLECTION_TYPES,
  COLLECTION_META,
  CONDITION_LABELS,
  CollectionItem,
  CollectionType,
  ConditionGrade,
  ItemStatus,
  MetadataCandidate,
  getSafeExternalSourceHref,
} from '../types';
import {
  BATCH_BOOK_SOURCE_OPTIONS,
  BatchBookSource,
  buildBatchItemFromCandidate,
  buildBlankBatchItem,
  buildExistingBarcodeIndex,
  cleanBarcodeInput,
  extractBarcodesFromFileText,
  isLikelyBarcode,
  normalizeBarcodeKey,
  parseBarcodeList,
} from '../lib/batchAdd';
import { getUserStorageLocations } from '../lib/autocompleteOptions';
import { AutocompleteInput } from './AutocompleteInput';
import { CoverArtwork } from './CoverArtwork';

type RowStatus = 'queued' | 'loading' | 'matched' | 'not_found' | 'error';

interface BatchRow {
  key: string;
  barcode: string;
  status: RowStatus;
  candidates: MetadataCandidate[];
  selectedCandidateIdx: number;
  selected: boolean;
  error?: string;
}

interface BatchAddModalProps {
  open: boolean;
  defaultType: CollectionType;
  defaultStatus?: ItemStatus;
  enabledCollections?: CollectionType[];
  existingItems: CollectionItem[];
  familyId: string;
  ownerId: string;
  onClose: () => void;
  onImportItems: (items: CollectionItem[]) => Promise<void>;
}

const CAMERA_ELEMENT_ID = 'cache-batch-qr-reader';
const LOOKUP_DELAY_MS = 320;
const CAMERA_RESCAN_COOLDOWN_MS = 2500;

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.075);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 200);
  } catch {
    // Ignore audio errors on locked contexts
  }
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function BatchAddModal({
  open,
  defaultType,
  defaultStatus = 'owned',
  enabledCollections = ALL_COLLECTION_TYPES,
  existingItems,
  familyId,
  ownerId,
  onClose,
  onImportItems,
}: BatchAddModalProps) {
  const [collectionType, setCollectionType] = useState<CollectionType>(defaultType);
  const [bookSource, setBookSource] = useState<BatchBookSource>('auto');
  const [status, setStatus] = useState<ItemStatus>(defaultStatus === 'wishlist' ? 'wishlist' : 'owned');
  const [condition, setCondition] = useState<ConditionGrade>('near_mint');
  const [location, setLocation] = useState('');

  const [inputTab, setInputTab] = useState<'list' | 'camera'>('list');
  const [singleCode, setSingleCode] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [inputNotice, setInputNotice] = useState('');

  const [rows, setRows] = useState<BatchRow[]>([]);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupProgress, setLookupProgress] = useState({ done: 0, total: 0 });
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState('');

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [lastScannedMsg, setLastScannedMsg] = useState('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const singleInputRef = useRef<HTMLInputElement | null>(null);
  const recentScansRef = useRef<Map<string, number>>(new Map());
  const rowKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    rowKeysRef.current = new Set(rows.map((r) => r.key));
  }, [rows]);

  const existingByBarcode = useMemo(
    () => buildExistingBarcodeIndex(existingItems),
    [existingItems]
  );
  const locationOptions = useMemo(
    () => getUserStorageLocations(existingItems),
    [existingItems]
  );

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) await inst.stop();
        inst.clear();
      } catch {
        // ignore stop race
      }
    }
    setCameraActive(false);
  }, []);

  const stopLookup = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLookingUp(false);
  }, []);

  useEffect(() => {
    if (open) {
      const nextType = enabledCollections.includes(defaultType)
        ? defaultType
        : enabledCollections[0] || 'books';
      setCollectionType(nextType);
      setStatus(defaultStatus === 'wishlist' ? 'wishlist' : 'owned');
      setImportError('');
      setInputNotice('');
      setCameraError('');
      setLastScannedMsg('');
    } else {
      stopCamera();
      stopLookup();
      setInputTab('list');
      setSingleCode('');
      setPasteText('');
      setRows([]);
      setLookupProgress({ done: 0, total: 0 });
      recentScansRef.current.clear();
    }
    return () => {
      stopCamera();
      stopLookup();
    };
  }, [open, defaultType, defaultStatus, enabledCollections, stopCamera, stopLookup]);

  const appendCodes = useCallback(
    (codes: string[], sourceLabel: 'paste' | 'scan' | 'file') => {
      let added = 0;
      let skippedDupQueue = 0;
      const seenInBatch = new Set<string>();
      const newRows: BatchRow[] = [];

      for (const raw of codes) {
        const cleaned = cleanBarcodeInput(raw);
        if (!isLikelyBarcode(cleaned)) continue;
        const key = normalizeBarcodeKey(cleaned);
        if (!key) continue;
        if (rowKeysRef.current.has(key) || seenInBatch.has(key)) {
          skippedDupQueue += 1;
          continue;
        }
        seenInBatch.add(key);
        newRows.push({
          key,
          barcode: cleaned,
          status: 'queued',
          candidates: [],
          selectedCandidateIdx: 0,
          selected: false,
        });
        added += 1;
      }

      if (newRows.length > 0) {
        setRows((prev) => [...prev, ...newRows]);
      }

      if (sourceLabel === 'scan') {
        if (added > 0) {
          setInputNotice(`Added ${newRows[0].barcode} to queue.`);
        } else if (skippedDupQueue > 0) {
          setInputNotice('That barcode is already in your queue.');
        } else {
          setInputNotice('Enter a valid ISBN, UPC, or EAN (at least 8 digits).');
        }
      } else {
        const verb = sourceLabel === 'file' ? 'from file' : 'to queue';
        if (added === 0 && skippedDupQueue === 0) {
          setInputNotice('No valid ISBN or UPC barcodes found.');
        } else {
          setInputNotice(
            `Added ${added} barcode${added === 1 ? '' : 's'} ${verb}${
              skippedDupQueue > 0 ? ` (${skippedDupQueue} duplicate${skippedDupQueue === 1 ? '' : 's'} skipped)` : ''
            }.`
          );
        }
      }

      return { added, skippedDupQueue };
    },
    []
  );

  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleCode.trim()) return;
    const parsed = parseBarcodeList(singleCode);
    if (parsed.length > 0) {
      appendCodes(parsed, 'scan');
    } else {
      appendCodes([singleCode], 'scan');
    }
    setSingleCode('');
    singleInputRef.current?.focus();
  };

  const handlePasteAdd = () => {
    if (!pasteText.trim()) return;
    const parsed = parseBarcodeList(pasteText);
    const { added } = appendCodes(parsed, 'paste');
    if (added > 0) {
      setPasteText('');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = extractBarcodesFromFileText(text);
      appendCodes(parsed, 'file');
    } catch {
      setInputNotice('Unable to read the selected file.');
    }
  };

  const startCamera = async () => {
    setCameraError('');
    setLastScannedMsg('');
    try {
      await stopCamera();
      const scanner = new Html5Qrcode(CAMERA_ELEMENT_ID);
      scannerRef.current = scanner;
      setCameraActive(true);
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 260, height: 120 },
        },
        (decodedText) => {
          const cleaned = cleanBarcodeInput(decodedText);
          const key = normalizeBarcodeKey(cleaned);
          if (!key || !isLikelyBarcode(cleaned)) return;
          const now = Date.now();
          const lastAt = recentScansRef.current.get(key) || 0;
          if (now - lastAt < CAMERA_RESCAN_COOLDOWN_MS) return;
          recentScansRef.current.set(key, now);

          if (rowKeysRef.current.has(key)) {
            setLastScannedMsg(`Already queued: ${cleaned}`);
            return;
          }
          playScanBeep();
          appendCodes([cleaned], 'scan');
          const dupItem = existingByBarcode.get(key);
          setLastScannedMsg(
            dupItem
              ? `Scanned ${cleaned} (already in vault as "${dupItem.title}")`
              : `Scanned ${cleaned}`
          );
        },
        () => {
          // frame miss is normal
        }
      );
    } catch {
      setCameraActive(false);
      setCameraError(
        'Camera access was unavailable or denied. Switch to List & USB Scanner to paste or type barcodes.'
      );
    }
  };

  const lookupSingleBarcode = useCallback(
    async (
      barcode: string,
      targetType: CollectionType,
      targetBookSource: BatchBookSource,
      signal: AbortSignal
    ): Promise<{ status: RowStatus; candidates: MetadataCandidate[]; error?: string }> => {
      try {
        const params = new URLSearchParams({ type: targetType, barcode });
        if (targetType === 'books' && targetBookSource !== 'auto') {
          params.set('source', targetBookSource);
        }
        const res = await fetch(`/api/metadata/lookup?${params.toString()}`, { signal });
        const data = await res.json().catch(() => null);
        if (res.status === 429) {
          return {
            status: 'error',
            candidates: [],
            error: 'Rate limit reached. Wait a moment and retry.',
          };
        }
        if (!res.ok) {
          return {
            status: 'error',
            candidates: [],
            error: data?.error || 'Lookup failed.',
          };
        }
        const results = Array.isArray(data?.results) ? (data.results as MetadataCandidate[]) : [];
        if (results.length === 0) {
          return { status: 'not_found', candidates: [] };
        }
        return { status: 'matched', candidates: results };
      } catch (err) {
        if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return { status: 'queued', candidates: [] };
        }
        return {
          status: 'error',
          candidates: [],
          error: 'Network error while reaching metadata service.',
        };
      }
    },
    []
  );

  const runLookupForKeys = async (keysToLookup: string[]) => {
    if (keysToLookup.length === 0 || isLookingUp) return;
    setImportError('');
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLookingUp(true);
    setLookupProgress({ done: 0, total: keysToLookup.length });

    const rowMap = new Map(rows.map((r) => [r.key, r]));
    let done = 0;

    try {
      for (const key of keysToLookup) {
        if (controller.signal.aborted) break;
        const row = rowMap.get(key);
        if (!row) {
          done += 1;
          setLookupProgress({ done, total: keysToLookup.length });
          continue;
        }

        setRows((prev) =>
          prev.map((r) => (r.key === key ? { ...r, status: 'loading', error: undefined } : r))
        );

        const result = await lookupSingleBarcode(
          row.barcode,
          collectionType,
          bookSource,
          controller.signal
        );

        if (controller.signal.aborted) {
          setRows((prev) =>
            prev.map((r) => (r.key === key && r.status === 'loading' ? { ...r, status: 'queued' } : r))
          );
          break;
        }

        const isDuplicateInVault = existingByBarcode.has(key);
        setRows((prev) =>
          prev.map((r) => {
            if (r.key !== key) return r;
            return {
              ...r,
              status: result.status,
              candidates: result.candidates,
              selectedCandidateIdx: 0,
              error: result.error,
              selected: result.status === 'matched' && !isDuplicateInVault,
            };
          })
        );

        done += 1;
        setLookupProgress({ done, total: keysToLookup.length });

        // Stop early on HTTP 429 so we don't hammer the upstream catalog
        if (result.error?.startsWith('Rate limit')) {
          break;
        }

        if (done < keysToLookup.length) {
          await sleepWithAbort(LOOKUP_DELAY_MS, controller.signal);
        }
      }
    } finally {
      abortRef.current = null;
      setIsLookingUp(false);
    }
  };

  const handleCollectionTypeChange = (nextType: CollectionType) => {
    if (nextType === collectionType) return;
    stopLookup();
    setCollectionType(nextType);
    // Previous metadata matches belong to the prior collection type, so reset rows back to queued.
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        status: 'queued',
        candidates: [],
        selectedCandidateIdx: 0,
        selected: false,
        error: undefined,
      }))
    );
    setLookupProgress({ done: 0, total: 0 });
  };

  const handleRetryRow = (rowKey: string) => {
    runLookupForKeys([rowKey]);
  };

  const handleRemoveRow = (rowKey: string) => {
    setRows((prev) => prev.filter((r) => r.key !== rowKey));
  };

  const handleToggleRow = (rowKey: string) => {
    setRows((prev) =>
      prev.map((r) => (r.key === rowKey ? { ...r, selected: !r.selected } : r))
    );
  };

  const handleSelectCandidate = (rowKey: string, idx: number) => {
    setRows((prev) =>
      prev.map((r) =>
        r.key === rowKey ? { ...r, selectedCandidateIdx: idx, selected: true } : r
      )
    );
  };

  const pendingKeys = useMemo(
    () => rows.filter((r) => r.status === 'queued' || r.status === 'error').map((r) => r.key),
    [rows]
  );

  const stats = useMemo(() => {
    let matched = 0;
    let notFound = 0;
    let errors = 0;
    let duplicates = 0;
    let selected = 0;
    for (const r of rows) {
      if (r.status === 'matched') matched += 1;
      else if (r.status === 'not_found') notFound += 1;
      else if (r.status === 'error') errors += 1;
      if (existingByBarcode.has(r.key)) duplicates += 1;
      if (r.selected) selected += 1;
    }
    return { total: rows.length, matched, notFound, errors, duplicates, selected };
  }, [rows, existingByBarcode]);

  const handleSelectMatchedNonDuplicates = () => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        selected: r.status === 'matched' && !existingByBarcode.has(r.key),
      }))
    );
  };

  const handleSelectNone = () => {
    setRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  };

  const handleImport = async () => {
    const chosen = rows.filter((r) => r.selected);
    if (chosen.length === 0 || isImporting) return;

    setIsImporting(true);
    setImportError('');
    try {
      const defaults = {
        familyId,
        ownerId,
        collectionType,
        status,
        condition,
        location,
      };
      const itemsToAdd: CollectionItem[] = chosen.map((row) => {
        const cand = row.candidates[row.selectedCandidateIdx];
        if (cand) {
          return buildBatchItemFromCandidate(row.barcode, cand, defaults);
        }
        return buildBlankBatchItem(row.barcode, defaults);
      });
      await onImportItems(itemsToAdd);
      onClose();
    } catch {
      setImportError('Failed to save batch items. Please try again.');
    } finally {
      setIsImporting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Batch add items by barcode"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-[#151920] border border-[#252B36] rounded-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#252B36] shrink-0">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5] flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#D99B26]" />
              Batch Add by Barcode
            </h2>
            <p className="text-xs text-[#98A2B3] mt-0.5">
              Scan, paste, or import a list of ISBNs and UPCs to look up metadata and add items together.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              stopLookup();
              onClose();
            }}
            aria-label="Close batch add"
            className="p-2 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Defaults Bar */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pb-4 border-b border-[#252B36]">
            <div className="lg:col-span-12 flex flex-wrap items-center gap-1 p-1 bg-[#0D0F12] border border-[#252B36] rounded-lg">
              {enabledCollections.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleCollectionTypeChange(t)}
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

            {collectionType === 'books' && (
              <label className="lg:col-span-3 space-y-1">
                <span className="block text-[11px] font-medium text-[#98A2B3]">Metadata Source</span>
                <select
                  value={bookSource}
                  onChange={(e) => setBookSource(e.target.value as BatchBookSource)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                >
                  {BATCH_BOOK_SOURCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className={`${collectionType === 'books' ? 'lg:col-span-3' : 'lg:col-span-4'} space-y-1`}>
              <span className="block text-[11px] font-medium text-[#98A2B3]">Default Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ItemStatus)}
                className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
              >
                <option value="owned">Owned</option>
                <option value="wishlist">Wishlist</option>
                <option value="ordered">Ordered</option>
              </select>
            </label>

            <label className={`${collectionType === 'books' ? 'lg:col-span-3' : 'lg:col-span-4'} space-y-1`}>
              <span className="block text-[11px] font-medium text-[#98A2B3]">Default Condition</span>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as ConditionGrade)}
                className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
              >
                {(Object.keys(CONDITION_LABELS) as ConditionGrade[]).map((c) => (
                  <option key={c} value={c}>
                    {CONDITION_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>

            <div className={`${collectionType === 'books' ? 'lg:col-span-3' : 'lg:col-span-4'} space-y-1`}>
              <label className="block text-[11px] font-medium text-[#98A2B3]">Shelf / Location (optional)</label>
              <AutocompleteInput
                value={location}
                onChange={setLocation}
                options={locationOptions}
                placeholder="e.g. Living Room Shelf A"
                ariaLabel="Shelf / Location"
                compact
                maxResults={50}
              />
            </div>
          </div>

          {/* Input Mode Switcher */}
          <div className="space-y-3">
            <div className="flex items-center gap-1 p-1 bg-[#0D0F12] border border-[#252B36] rounded-lg">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setInputTab('list');
                }}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  inputTab === 'list'
                    ? 'bg-[#1C212A] text-[#F1F3F5] border border-[#2C3340]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-[#D99B26]" />
                List & USB Scanner
              </button>
              <button
                type="button"
                onClick={() => setInputTab('camera')}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  inputTab === 'camera'
                    ? 'bg-[#1C212A] text-[#F1F3F5] border border-[#2C3340]'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5]'
                }`}
              >
                <ScanBarcode className="w-3.5 h-3.5 text-[#D99B26]" />
                Camera Multi-Scan
              </button>
            </div>

            {inputTab === 'list' ? (
              <div className="space-y-3">
                {/* Rapid USB/Bluetooth Scanner input */}
                <form onSubmit={handleSingleSubmit} className="flex gap-2">
                  <input
                    ref={singleInputRef}
                    type="text"
                    value={singleCode}
                    onChange={(e) => setSingleCode(e.target.value)}
                    placeholder="Scan with USB/Bluetooth scanner or type one ISBN / UPC and press Enter"
                    className="flex-1 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
                  />
                  <button
                    type="submit"
                    disabled={!singleCode.trim()}
                    className="px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Add Code
                  </button>
                </form>

                {/* Multi-line paste area */}
                <div className="space-y-2">
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    rows={3}
                    placeholder={'Paste a list of ISBNs or UPCs (one per line, or separated by commas):\n9780441172719\n978-0-345-33970-6, 012345678905'}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26] resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePasteAdd}
                        disabled={!pasteText.trim()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Add List to Queue
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#D99B26]" />
                        Import CSV / TXT
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,.txt,text/csv,text/plain"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </div>
                    {inputNotice && (
                      <p className="text-xs text-[#98A2B3]">{inputNotice}</p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] overflow-hidden">
                  <div id={CAMERA_ELEMENT_ID} className={cameraActive ? 'min-h-[220px] w-full' : 'hidden'} />
                  {!cameraActive ? (
                    <div className="p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                      <div className="space-y-1 text-center sm:text-left">
                        <p className="text-sm font-medium text-[#F1F3F5]">Continuous camera scanner</p>
                        <p className="text-xs text-[#98A2B3]">
                          Keep the camera open and scan multiple ISBN-13, UPC-A, or EAN-13 barcodes in a row. Duplicates are ignored automatically.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-[#D99B26]" />
                        Start Multi-Scan
                      </button>
                    </div>
                  ) : (
                    <div className="px-4 py-3 flex items-center justify-between gap-3 border-t border-[#252B36]">
                      <span className="text-xs text-[#98A2B3] truncate">
                        {lastScannedMsg || 'Camera active — scan barcodes one after another…'}
                      </span>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] text-xs font-medium text-[#F1F3F5] hover:bg-[#252B36] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CameraOff className="w-3.5 h-3.5" />
                        Stop Camera
                      </button>
                    </div>
                  )}
                </div>
                {cameraError && (
                  <p className="text-xs text-[#E6AC3C] bg-[#D99B26]/10 border border-[#D99B26]/30 rounded-lg px-3 py-2">
                    {cameraError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Queue Toolbar & Progress */}
          {rows.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#98A2B3] tabular-nums">
                  <span>
                    <strong className="text-[#F1F3F5]">{stats.total}</strong> queued
                  </span>
                  {stats.matched > 0 && (
                    <span>
                      <strong className="text-emerald-400">{stats.matched}</strong> matched
                    </span>
                  )}
                  {stats.notFound > 0 && (
                    <span>
                      <strong className="text-[#E6AC3C]">{stats.notFound}</strong> not found
                    </span>
                  )}
                  {stats.duplicates > 0 && (
                    <span>
                      <strong className="text-[#D99B26]">{stats.duplicates}</strong> already in vault
                    </span>
                  )}
                  {stats.errors > 0 && (
                    <span>
                      <strong className="text-rose-400">{stats.errors}</strong> error{stats.errors === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isLookingUp ? (
                    <button
                      type="button"
                      onClick={stopLookup}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-rose-400 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 text-rose-400" />
                      Stop ({lookupProgress.done}/{lookupProgress.total})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => runLookupForKeys(pendingKeys)}
                      disabled={pendingKeys.length === 0}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Search className="w-3.5 h-3.5" />
                      Look Up Pending ({pendingKeys.length})
                    </button>
                  )}

                  {stats.matched > 0 && (
                    <button
                      type="button"
                      onClick={handleSelectMatchedNonDuplicates}
                      className="px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs text-[#F1F3F5] hover:border-[#D99B26] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Select Matched
                    </button>
                  )}
                  {stats.selected > 0 && (
                    <button
                      type="button"
                      onClick={handleSelectNone}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-[#98A2B3] hover:text-[#F1F3F5] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Select None
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopLookup();
                      setRows([]);
                      setLookupProgress({ done: 0, total: 0 });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#98A2B3] hover:text-rose-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              {lookupProgress.total > 0 && (isLookingUp || lookupProgress.done < lookupProgress.total) && (
                <div className="h-1.5 w-full rounded-full bg-[#0D0F12] overflow-hidden border border-[#252B36]">
                  <div
                    className="h-full bg-[#D99B26] transition-all duration-200"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((lookupProgress.done / Math.max(1, lookupProgress.total)) * 100)
                      )}%`,
                    }}
                  />
                </div>
              )}

              {/* Queue Rows */}
              <div className="divide-y divide-[#252B36] border border-[#252B36] rounded-xl bg-[#0D0F12] overflow-hidden">
                {rows.map((row) => {
                  const existingItem = existingByBarcode.get(row.key);
                  const activeCandidate = row.candidates[row.selectedCandidateIdx];
                  const sourceHref = getSafeExternalSourceHref(activeCandidate?.sourceUrl);
                  const detailParts = activeCandidate
                    ? [
                        activeCandidate.creator,
                        activeCandidate.releaseYear,
                        activeCandidate.series ? `Series: ${activeCandidate.series}` : '',
                        activeCandidate.platform ? activeCandidate.platform : '',
                        activeCandidate.style ? `Style: ${activeCandidate.style}` : '',
                        activeCandidate.genre,
                      ].filter(Boolean)
                    : [];

                  return (
                    <div
                      key={row.key}
                      className={`flex items-start gap-3 p-3 transition-colors ${
                        row.selected ? 'bg-[#151920]' : 'hover:bg-[#151920]/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={row.selected}
                        disabled={row.status === 'loading'}
                        onChange={() => handleToggleRow(row.key)}
                        aria-label={`Include barcode ${row.barcode}`}
                        className="mt-1.5 w-4 h-4 accent-[#D99B26] rounded shrink-0 cursor-pointer"
                      />

                      <div className="w-11 shrink-0 rounded overflow-hidden">
                        {activeCandidate ? (
                          <CoverArtwork
                            title={activeCandidate.title}
                            creator={activeCandidate.creator}
                            collectionType={collectionType}
                            coverUrl={activeCandidate.coverUrl}
                            aspect={collectionType === 'music' ? 'square' : 'portrait'}
                          />
                        ) : (
                          <div
                            className={`w-11 ${
                              collectionType === 'music' ? 'aspect-square' : 'aspect-[2/3]'
                            } bg-[#1C212A] border border-[#252B36] flex items-center justify-center`}
                          >
                            <ScanBarcode className="w-4 h-4 text-[#667085]" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-mono text-xs text-[#98A2B3] tabular-nums">
                              {row.barcode}
                            </span>
                            {row.status === 'queued' && (
                              <span className="text-[11px] text-[#667085]">Queued</span>
                            )}
                            {row.status === 'loading' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#D99B26]">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                Looking up…
                              </span>
                            )}
                            {row.status === 'matched' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" />
                                {row.candidates.length > 1
                                  ? `${row.candidates.length} matches`
                                  : 'Matched'}
                              </span>
                            )}
                            {row.status === 'not_found' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#E6AC3C]">
                                <AlertCircle className="w-3 h-3" />
                                Not found
                              </span>
                            )}
                            {row.status === 'error' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-rose-400">
                                <AlertCircle className="w-3 h-3" />
                                {row.error || 'Error'}
                              </span>
                            )}
                            {existingItem && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#D99B26]">
                                <CopyCheck className="w-3 h-3" />
                                In vault: {existingItem.title}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {(row.status === 'not_found' || row.status === 'error') && !isLookingUp && (
                              <button
                                type="button"
                                onClick={() => handleRetryRow(row.key)}
                                title="Retry lookup"
                                aria-label={`Retry lookup for ${row.barcode}`}
                                className="p-1 rounded text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {sourceHref && (
                              <a
                                href={sourceHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open metadata source"
                                aria-label={`Open source for ${activeCandidate?.title || row.barcode}`}
                                className="p-1 rounded text-[#98A2B3] hover:text-[#D99B26] hover:bg-[#1C212A]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.key)}
                              title="Remove from queue"
                              aria-label={`Remove ${row.barcode} from queue`}
                              className="p-1 rounded text-[#667085] hover:text-rose-300 hover:bg-[#1C212A] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {activeCandidate ? (
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-[#F1F3F5] truncate">
                              {activeCandidate.title}
                            </p>
                            {detailParts.length > 0 && (
                              <p className="text-xs text-[#98A2B3] truncate">
                                {detailParts.join(' · ')}
                              </p>
                            )}
                            <p className="text-[11px] text-[#667085]">
                              Source: {activeCandidate.metadataSource}
                              {activeCandidate.format ? ` · ${activeCandidate.format}` : ''}
                            </p>
                            {row.candidates.length > 1 && (
                              <select
                                value={row.selectedCandidateIdx}
                                onChange={(e) => handleSelectCandidate(row.key, Number(e.target.value))}
                                aria-label={`Select match for ${row.barcode}`}
                                className="mt-1 w-full sm:w-auto max-w-full px-2.5 py-1 rounded bg-[#151920] border border-[#2C3340] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                              >
                                {row.candidates.map((cand, idx) => (
                                  <option key={`${row.key}-${idx}`} value={idx}>
                                    {[
                                      cand.title,
                                      cand.releaseYear,
                                      cand.creator,
                                      cand.metadataSource,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-[#667085]">
                            {row.selected
                              ? 'Checked — will add as a blank draft with this barcode.'
                              : row.status === 'not_found'
                              ? 'Check the box to add as a blank draft, or remove.'
                              : 'Ready to look up metadata.'}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {rows.length === 0 && (
            <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#0D0F12]/50 py-10 px-6 text-center space-y-1.5">
              <p className="text-sm font-medium text-[#F1F3F5]">No barcodes queued yet</p>
              <p className="text-xs text-[#98A2B3]">
                Scan barcodes with a USB scanner or camera, paste a list above, or import a CSV/TXT file.
              </p>
            </div>
          )}

          {importError && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
              {importError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-[#252B36] bg-[#151920] shrink-0">
          <p className="text-xs text-[#98A2B3] tabular-nums">
            Target: <strong className="text-[#F1F3F5]">{COLLECTION_META[collectionType].label}</strong>
            {' · '}
            {stats.selected} selected to add
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                stopLookup();
                onClose();
              }}
              className="px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#667085] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={stats.selected === 0 || isImporting || isLookingUp}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Add Selected ({stats.selected})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
