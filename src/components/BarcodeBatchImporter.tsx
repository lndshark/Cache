import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  Loader2,
  Search,
  Square,
  Upload,
} from 'lucide-react';
import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CONDITION_LABELS,
  ConditionGrade,
  CustomFieldDef,
  MetadataCandidate,
} from '../types';
import {
  buildItemFromBarcodeResult,
  MAX_BARCODE_BATCH,
  parseBarcodeList,
  ParsedBarcodeEntry,
} from '../lib/barcodeListParser';
import {
  lookupMetadataWithBackoff,
  sleepAbortable,
  SYNC_PACING_MS,
} from '../lib/metadataSync';
import { getUserStorageLocations } from '../lib/autocompleteOptions';
import { AutocompleteInput } from './AutocompleteInput';

type LookupStatus = 'pending' | 'loading' | 'matched' | 'not_found' | 'error';

interface LookupRow {
  entry: ParsedBarcodeEntry;
  status: LookupStatus;
  candidate: MetadataCandidate | null;
  selected: boolean;
}

interface BarcodeBatchImporterProps {
  familyId: string;
  ownerId: string;
  existingItems: CollectionItem[];
  onImportItems: (
    items: CollectionItem[],
    customFieldDefs?: CustomFieldDef[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<void>;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

export function BarcodeBatchImporter({
  familyId,
  ownerId,
  existingItems,
  onImportItems,
  onClose,
  onSuccess,
  onBusyChange,
}: BarcodeBatchImporterProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const locationOptions = useMemo(
    () => getUserStorageLocations(existingItems),
    [existingItems]
  );

  const [rawInput, setRawInput] = useState('');
  const [collectionType, setCollectionType] = useState<CollectionType>('books');
  const [condition, setCondition] = useState<ConditionGrade>('very_good');
  const [location, setLocation] = useState('');
  const [skipExisting, setSkipExisting] = useState(true);
  const [includeUnmatched, setIncludeUnmatched] = useState(false);

  const [rows, setRows] = useState<LookupRow[]>([]);
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupDone, setLookupDone] = useState(0);
  const [rateWaitNotice, setRateWaitNotice] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');

  const summary = useMemo(
    () => parseBarcodeList(rawInput, existingItems),
    [rawInput, existingItems]
  );

  const setBusy = (b: boolean) => {
    onBusyChange?.(b);
  };

  const handleLoadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawInput(text);
      setRows([]);
      setLookupDone(0);
      setImportError('');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleStartLookup = async () => {
    const targets = skipExisting
      ? summary.valid.filter((v) => !v.alreadyInVault)
      : summary.valid;
    if (targets.length === 0) return;

    setImportError('');
    setRateWaitNotice('');
    setLookingUp(true);
    setBusy(true);
    setLookupDone(0);

    const initial: LookupRow[] = targets.map((entry) => ({
      entry,
      status: 'pending',
      candidate: null,
      selected: true,
    }));
    setRows(initial);

    const controller = new AbortController();
    abortRef.current = controller;

    // Respect provider limits: music/comics run sequentially with gentle pacing
    const pacingMs =
      collectionType === 'music'
        ? 1100
        : collectionType === 'comics'
          ? 1100
          : SYNC_PACING_MS.fast;

    for (let idx = 0; idx < initial.length; idx++) {
      if (controller.signal.aborted) break;
      const entry = initial[idx].entry;

      setRows((prev) =>
        prev.map((r, i) => (i === idx ? { ...r, status: 'loading' } : r))
      );

      const probeItem: CollectionItem = {
        id: `probe_${idx}`,
        familyId,
        ownerId,
        collectionType,
        title: '',
        creator: '',
        barcode: entry.normalized,
        format: '',
        condition,
        status: 'owned',
        location,
        purchasePrice: 0,
        currentValue: 0,
        rating: 0,
        quantity: 1,
        genre: '',
        notes: '',
        coverUrl: '',
        createdAt: '',
        updatedAt: '',
      };

      const outcome = await lookupMetadataWithBackoff(
        probeItem,
        controller.signal,
        (_secs, reason) => setRateWaitNotice(reason)
      );
      setRateWaitNotice('');

      if (controller.signal.aborted) break;

      if (outcome.status === 'ok') {
        const best = outcome.candidates[0] || null;
        setRows((prev) =>
          prev.map((r, i) =>
            i === idx
              ? {
                  ...r,
                  status: best ? 'matched' : 'not_found',
                  candidate: best,
                  selected: Boolean(best),
                }
              : r
          )
        );
      } else {
        setRows((prev) =>
          prev.map((r, i) =>
            i === idx
              ? {
                  ...r,
                  status: 'error',
                  candidate: null,
                  selected: false,
                }
              : r
          )
        );
      }

      setLookupDone(idx + 1);
      if (idx < initial.length - 1 && !controller.signal.aborted) {
        await sleepAbortable(pacingMs, controller.signal);
      }
    }

    abortRef.current = null;
    setRateWaitNotice('');
    setLookingUp(false);
    setBusy(false);
  };

  const handleStopLookup = () => {
    abortRef.current?.abort();
  };

  const toggleRow = (idx: number) => {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, selected: !r.selected } : r))
    );
  };

  const matchedCount = rows.filter((r) => r.status === 'matched').length;
  const notFoundCount = rows.filter((r) => r.status === 'not_found' || r.status === 'error').length;

  const readyRows = rows.filter((r) => {
    if (r.status === 'matched') return r.selected;
    if (r.status === 'not_found' || r.status === 'error') {
      return includeUnmatched || r.selected;
    }
    return false;
  });

  const handleImport = async () => {
    if (readyRows.length === 0) return;
    setImporting(true);
    setBusy(true);
    setImportError('');
    try {
      const items = readyRows.map((row) =>
        buildItemFromBarcodeResult({
          barcode: row.entry.normalized,
          collectionType,
          condition,
          location,
          familyId,
          ownerId,
          candidate: row.candidate,
        })
      );
      await onImportItems(items, []);
      onClose();
      onSuccess(
        `Imported ${items.length.toLocaleString()} item${items.length === 1 ? '' : 's'} from barcodes.`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to import items.');
    } finally {
      setImporting(false);
      setBusy(false);
    }
  };

  const targetCount = skipExisting
    ? summary.valid.filter((v) => !v.alreadyInVault).length
    : summary.valid.length;

  return (
    <div className="space-y-5">
      {importError && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-400">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{importError}</span>
        </div>
      )}

      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-[#98A2B3] mb-1.5">Collection Type</label>
          <select
            value={collectionType}
            disabled={lookingUp || importing}
            onChange={(e) => {
              setCollectionType(e.target.value as CollectionType);
              setRows([]);
            }}
            className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
          >
            {(['books', 'comics', 'music', 'movies', 'games'] as CollectionType[]).map((t) => (
              <option key={t} value={t}>
                {COLLECTION_META[t].label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-[#98A2B3] mb-1.5">Default Condition</label>
          <select
            value={condition}
            disabled={lookingUp || importing}
            onChange={(e) => setCondition(e.target.value as ConditionGrade)}
            className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
          >
            {(Object.keys(CONDITION_LABELS) as ConditionGrade[]).map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABELS[c]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-[#98A2B3] mb-1.5">Default Location (Optional)</label>
          <AutocompleteInput
            value={location}
            onChange={setLocation}
            options={locationOptions}
            disabled={lookingUp || importing}
            placeholder="e.g. Shelf A, Box 3"
            ariaLabel="Default Location"
            compact
            maxResults={50}
          />
        </div>
      </div>

      {/* Textarea */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs text-[#98A2B3]">
            Paste ISBN-10, ISBN-13, UPC, or EAN codes (one per line, comma-, or space-separated)
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.csv"
              onChange={handleLoadFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={lookingUp || importing}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 text-xs text-[#D99B26] hover:text-[#E6AC3C] disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Load .txt / .csv
            </button>
          </div>
        </div>

        <textarea
          rows={5}
          value={rawInput}
          disabled={lookingUp || importing}
          onChange={(e) => {
            setRawInput(e.target.value);
            if (rows.length > 0) setRows([]);
          }}
          placeholder={`9781250899651\n978-0-553-29335-7\n071486024576`}
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0F12] border border-[#252B36] text-xs font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26] resize-y"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#98A2B3]">
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span className="text-[#F1F3F5]">
              {summary.valid.length} valid code{summary.valid.length === 1 ? '' : 's'}
            </span>
            {summary.duplicateInListCount > 0 && (
              <span>{summary.duplicateInListCount} duplicate in list</span>
            )}
            {summary.existingInVaultCount > 0 && (
              <span className="text-[#E6AC3C]">{summary.existingInVaultCount} already in vault</span>
            )}
            {summary.invalid.length > 0 && (
              <span className="text-rose-400">{summary.invalid.length} unrecognized</span>
            )}
            {summary.truncatedCount > 0 && (
              <span className="text-[#E6AC3C]">
                Capped at {MAX_BARCODE_BATCH} per batch ({summary.truncatedCount} extra)
              </span>
            )}
          </div>

          {summary.existingInVaultCount > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#F1F3F5] cursor-pointer">
              <input
                type="checkbox"
                checked={skipExisting}
                disabled={lookingUp || importing}
                onChange={(e) => setSkipExisting(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-[#D99B26]"
              />
              Skip existing barcodes
            </label>
          )}
        </div>
      </div>

      {/* Lookup Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#98A2B3]">
          {lookingUp ? (
            <span className="inline-flex items-center gap-2 text-[#E6AC3C] font-mono tabular-nums">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {rateWaitNotice || `Looking up ${lookupDone} of ${rows.length}…`}
            </span>
          ) : rows.length > 0 ? (
            <span className="font-mono tabular-nums">
              <span className="text-emerald-400">{matchedCount} matched</span>
              {notFoundCount > 0 ? ` · ${notFoundCount} not found` : ''}
            </span>
          ) : (
            'Metadata is fetched securely through the server catalog proxy.'
          )}
        </div>

        <div className="flex items-center gap-2">
          {lookingUp ? (
            <button
              type="button"
              onClick={handleStopLookup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-rose-400 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              Stop Lookup
            </button>
          ) : (
            <button
              type="button"
              disabled={targetCount === 0 || importing}
              onClick={handleStartLookup}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[#D99B26]" />
              Look Up {targetCount > 0 ? `(${targetCount})` : ''}
            </button>
          )}
        </div>
      </div>

      {/* Results Table */}
      {rows.length > 0 && (
        <div className="space-y-3">
          {notFoundCount > 0 && (
            <label className="inline-flex items-center gap-2 text-xs text-[#F1F3F5] cursor-pointer">
              <input
                type="checkbox"
                checked={includeUnmatched}
                disabled={lookingUp || importing}
                onChange={(e) => setIncludeUnmatched(e.target.checked)}
                className="w-4 h-4 rounded accent-[#D99B26]"
              />
              Include unmatched barcodes as placeholders so you can edit them later
            </label>
          )}

          <div className="max-h-72 overflow-y-auto overflow-x-auto border border-[#252B36] rounded-xl bg-[#0D0F12]">
            <table className="w-full text-left border-collapse min-w-[560px]">
              <thead className="sticky top-0 bg-[#151920] z-10">
                <tr className="border-b border-[#252B36] text-[11px] font-medium text-[#98A2B3]">
                  <th className="py-2 px-3 w-10">Add</th>
                  <th className="py-2 px-3">Code</th>
                  <th className="py-2 px-3">Matched Title</th>
                  <th className="py-2 px-3">Creator / Year</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E232C] text-xs">
                {rows.map((row, idx) => {
                  const checked =
                    row.status === 'matched'
                      ? row.selected
                      : includeUnmatched || row.selected;
                  return (
                    <tr key={row.entry.normalized}>
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={row.status === 'loading' || row.status === 'pending' || importing}
                          onChange={() => toggleRow(idx)}
                          aria-label={`Include ${row.entry.normalized}`}
                          className="w-3.5 h-3.5 rounded accent-[#D99B26]"
                        />
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#98A2B3] whitespace-nowrap">
                        {row.entry.normalized}
                        <span className="ml-1.5 text-[10px] text-[#667085] uppercase">
                          {row.entry.kind}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-medium text-[#F1F3F5] max-w-[220px] truncate">
                        {row.candidate ? row.candidate.title : '—'}
                      </td>
                      <td className="py-2 px-3 text-[#98A2B3] max-w-[170px] truncate">
                        {row.candidate
                          ? [row.candidate.creator, row.candidate.releaseYear || '']
                              .filter(Boolean)
                              .join(' · ') || '—'
                          : '—'}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {row.status === 'loading' ? (
                          <span className="inline-flex items-center gap-1 text-[#E6AC3C]">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Searching
                          </span>
                        ) : row.status === 'matched' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            {row.candidate?.metadataSource || 'Found'}
                          </span>
                        ) : row.status === 'not_found' ? (
                          <span className="text-[#667085]">No match</span>
                        ) : row.status === 'error' ? (
                          <span className="text-rose-400">Error</span>
                        ) : (
                          <span className="text-[#667085]">Queued</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Import Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#252B36]">
            <p className="text-xs text-[#98A2B3]">
              <Barcode className="w-3.5 h-3.5 inline mr-1.5 text-[#D99B26]" />
              <span className="font-mono font-semibold text-[#F1F3F5]">
                {readyRows.length.toLocaleString()}
              </span>{' '}
              item{readyRows.length === 1 ? '' : 's'} selected to import
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={lookingUp || importing}
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] disabled:opacity-40 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={lookingUp || importing || readyRows.length === 0}
                onClick={handleImport}
                className="px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {importing
                  ? 'Importing…'
                  : `Import ${readyRows.length.toLocaleString()} Item${readyRows.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
