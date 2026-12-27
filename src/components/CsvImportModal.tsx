import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { BarcodeBatchImporter } from './BarcodeBatchImporter';
import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CONDITION_LABELS,
  CurrencyCode,
  CustomFieldDef,
  formatMoney,
} from '../types';
import {
  analyzeImportFile,
  buildDiagnosticsForMapping,
  buildImportResultWithMapping,
  CORE_FIELDS,
  CsvSchemaAnalysis,
  MappableField,
  MatchConfidence,
  SECONDARY_FIELDS,
} from '../lib/csvAutoMapper';
import { parseCsvRecords } from '../lib/exportImport';

interface CsvImportModalProps {
  open: boolean;
  currency: CurrencyCode;
  familyId: string;
  ownerId: string;
  existingItems: CollectionItem[];
  onClose: () => void;
  onImportItems: (
    items: CollectionItem[],
    customFieldDefs?: CustomFieldDef[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<void>;
  onSuccess: (message: string) => void;
  onRequestPostImportSync?: (itemIds: string[]) => void;
}

const CONFIDENCE_STYLE: Record<MatchConfidence, { label: string; className: string }> = {
  high: { label: 'Exact', className: 'text-emerald-400' },
  medium: { label: 'Header', className: 'text-[#E6AC3C]' },
  heuristic: { label: 'Pattern', className: 'text-sky-400' },
  none: { label: 'None', className: 'text-[#667085]' },
};

export function CsvImportModal({
  open,
  currency,
  familyId,
  ownerId,
  existingItems,
  onClose,
  onImportItems,
  onSuccess,
  onRequestPostImportSync,
}: CsvImportModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'file' | 'barcodes'>('file');
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [analysis, setAnalysis] = useState<CsvSchemaAnalysis | null>(null);
  const [mapping, setMapping] = useState<Record<MappableField, number | null> | null>(null);
  const [collectionType, setCollectionType] = useState<CollectionType>('books');
  const [mappingCustomized, setMappingCustomized] = useState(false);
  const [showSecondary, setShowSecondary] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(false);
  const [syncAfterImport, setSyncAfterImport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');

  const sampleRows = useMemo(() => {
    if (!rawText || analysis?.kind !== 'csv') return [];
    const records = parseCsvRecords(rawText.replace(/^\uFEFF/, '').trim());
    return records.slice(1, 26);
  }, [rawText, analysis?.kind]);

  const diagnostics = useMemo(() => {
    if (!analysis || !mapping) return null;
    if (analysis.kind !== 'csv') return analysis.diagnostics;
    return buildDiagnosticsForMapping(
      analysis.headers,
      analysis.columnSamples,
      mapping,
      sampleRows,
      analysis.detectedFormat
    );
  }, [analysis, mapping, sampleRows]);

  const parseResult = useMemo(() => {
    if (!rawText || !analysis || !mapping || analysis.kind === 'empty') return null;
    try {
      const usePresetFastPath =
        analysis.isStructuredPreset &&
        !mappingCustomized &&
        collectionType === analysis.detectedCollectionType;
      return buildImportResultWithMapping(
        rawText,
        fileName,
        analysis,
        mapping,
        collectionType,
        familyId,
        ownerId,
        existingItems,
        usePresetFastPath
      );
    } catch {
      return null;
    }
  }, [
    rawText,
    fileName,
    analysis,
    mapping,
    collectionType,
    mappingCustomized,
    familyId,
    ownerId,
    existingItems,
  ]);

  if (!open) return null;

  const resetFile = () => {
    setRawText('');
    setFileName('');
    setAnalysis(null);
    setMapping(null);
    setMappingCustomized(false);
    setShowSecondary(false);
    setSkipDuplicates(false);
    setSyncAfterImport(false);
    setProgress(null);
    setError('');
  };

  const handleClose = () => {
    if (importing || barcodeBusy) return;
    resetFile();
    setActiveTab('file');
    onClose();
  };

  const processFile = async (file: File) => {
    setError('');
    try {
      const text = await file.text();
      const analyzed = analyzeImportFile(text, file.name);
      if (analyzed.kind === 'empty' || analyzed.rowCount === 0) {
        setError('No valid rows found in that file. Choose a CSV with a header row or a Cache JSON backup.');
        return;
      }
      setRawText(text);
      setFileName(file.name);
      setAnalysis(analyzed);
      setMapping({ ...analyzed.mapping });
      setCollectionType(analyzed.detectedCollectionType);
      setMappingCustomized(false);
      setShowSecondary(false);
      setSkipDuplicates(false);
      setProgress(null);
    } catch {
      setError('Could not read file. Use a valid CSV spreadsheet or Cache JSON backup.');
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await processFile(file);
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await processFile(file);
  };

  const updateFieldMapping = (field: MappableField, nextVal: string) => {
    if (!mapping) return;
    const colIndex = nextVal === '' ? null : Number(nextVal);
    setMapping({ ...mapping, [field]: Number.isFinite(colIndex) ? colIndex : null });
    setMappingCustomized(true);
  };

  const handleResetAutoMap = () => {
    if (!analysis) return;
    setMapping({ ...analysis.mapping });
    setCollectionType(analysis.detectedCollectionType);
    setMappingCustomized(false);
  };

  const totalDuplicates = parseResult
    ? parseResult.inFileDuplicateCount + parseResult.existingDuplicateCount
    : 0;

  const itemsToImport = parseResult
    ? skipDuplicates
      ? parseResult.items.filter((item) => !parseResult.duplicateIds.has(item.id))
      : parseResult.items
    : [];

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  const detectedCoreCount = diagnostics
    ? CORE_FIELDS.filter((f) => diagnostics[f.key]?.columnIndex !== null).length
    : 0;

  const handleConfirmImport = async () => {
    if (!parseResult || itemsToImport.length === 0) return;
    setImporting(true);
    setError('');
    setProgress({ done: 0, total: itemsToImport.length });
    try {
      await onImportItems(itemsToImport, parseResult.customFieldDefs, (done, total) => {
        setProgress({ done, total });
      });
      const countLabel = itemsToImport.length.toLocaleString();
      const shouldSync = syncAfterImport;
      const importedIds = itemsToImport.map((i) => i.id);
      resetFile();
      onClose();
      onSuccess(
        shouldSync
          ? `Imported ${countLabel} item${itemsToImport.length === 1 ? '' : 's'}. Starting rate-limited metadata & cover sync…`
          : `Imported ${countLabel} item${itemsToImport.length === 1 ? '' : 's'}.`
      );
      if (shouldSync) {
        onRequestPostImportSync?.(importedIds);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed. Please try again.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import Collection CSV or JSON"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-[#111419] border border-[#252B36] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 pt-4 border-b border-[#252B36] shrink-0 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {activeTab === 'file' ? (
                <FileSpreadsheet className="w-5 h-5 text-[#D99B26] shrink-0" />
              ) : (
                <Barcode className="w-5 h-5 text-[#D99B26] shrink-0" />
              )}
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-[#F1F3F5] truncate">
                  Import Collection Items
                </h2>
                <p className="text-xs text-[#98A2B3] truncate">
                  {activeTab === 'file'
                    ? 'Automatically detects title, creator, barcode/ISBN, format, and condition columns.'
                    : 'Paste ISBN-10, ISBN-13, UPC, or EAN codes to look up metadata automatically.'}
                </p>
              </div>
            </div>
            <button
              onClick={handleClose}
              disabled={importing || barcodeBusy}
              aria-label="Close import modal"
              className="p-2 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] disabled:opacity-40 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-6" role="tablist" aria-label="Import source">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'file'}
              disabled={importing || barcodeBusy}
              onClick={() => setActiveTab('file')}
              className={`pb-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer disabled:opacity-50 ${
                activeTab === 'file'
                  ? 'border-[#D99B26] text-[#F1F3F5]'
                  : 'border-transparent text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              CSV / JSON File
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'barcodes'}
              disabled={importing || barcodeBusy}
              onClick={() => setActiveTab('barcodes')}
              className={`pb-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer disabled:opacity-50 ${
                activeTab === 'barcodes'
                  ? 'border-[#D99B26] text-[#F1F3F5]'
                  : 'border-transparent text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              ISBN / UPC List
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'barcodes' ? (
            <BarcodeBatchImporter
              familyId={familyId}
              ownerId={ownerId}
              existingItems={existingItems}
              onImportItems={onImportItems}
              onClose={handleClose}
              onSuccess={onSuccess}
              onBusyChange={setBarcodeBusy}
            />
          ) : (
            <>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.json"
            onChange={handleFileInput}
            className="hidden"
          />

          {error && (
            <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!analysis ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileRef.current?.click()}
              className={`rounded-xl border-2 border-dashed py-14 px-6 text-center transition-colors cursor-pointer space-y-3 ${
                dragging
                  ? 'border-[#D99B26] bg-[#D99B26]/5'
                  : 'border-[#2C3340] bg-[#151920]/60 hover:border-[#667085]'
              }`}
            >
              <Upload className="w-8 h-8 text-[#D99B26] mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#F1F3F5]">
                  Drop a CSV or JSON file here, or click to browse
                </p>
                <p className="text-xs text-[#98A2B3] max-w-md mx-auto">
                  Supports CLZ exports (Comics, Books, Albums, Games, Movies), custom comic & book spreadsheets, and Cache JSON backups. No manual column setup required.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Detected file summary bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#151920] border border-[#252B36] p-4">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-medium text-[#F1F3F5] truncate">
                    {fileName}
                    <span className="text-[#667085] mx-2">·</span>
                    <span className="text-[#D99B26]">{parseResult?.formatLabel || analysis.formatLabel}</span>
                  </p>
                  <p className="text-xs text-[#98A2B3] font-mono tabular-nums">
                    {analysis.rowCount.toLocaleString()} row{analysis.rowCount === 1 ? '' : 's'} ·{' '}
                    {detectedCoreCount}/5 core fields detected
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {analysis.kind === 'csv' && analysis.detectedFormat !== 'cache_csv' && (
                    <label className="inline-flex items-center gap-2 text-xs text-[#98A2B3]">
                      <span>Import as</span>
                      <select
                        value={collectionType}
                        disabled={importing}
                        onChange={(e) => setCollectionType(e.target.value as CollectionType)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-medium text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                      >
                        {(['comics', 'books', 'movies', 'music', 'games'] as CollectionType[]).map((t) => (
                          <option key={t} value={t}>
                            {COLLECTION_META[t].label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => fileRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 cursor-pointer"
                  >
                    Choose Different File
                  </button>
                </div>
              </div>

              {/* Core Auto-Mapper */}
              {analysis.kind === 'csv' && diagnostics && mapping && (
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">
                        Auto-Detected Column Mapping
                      </h3>
                      <p className="text-xs text-[#98A2B3]">
                        Detected automatically from headers and cell values. Adjust any dropdown only if needed.
                      </p>
                    </div>
                    {mappingCustomized && (
                      <button
                        type="button"
                        onClick={handleResetAutoMap}
                        className="inline-flex items-center gap-1.5 text-xs text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Reset auto-map
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto border border-[#252B36] rounded-xl bg-[#0D0F12]">
                    <table className="w-full text-left border-collapse min-w-[600px]">
                      <thead>
                        <tr className="border-b border-[#252B36] text-[11px] font-medium text-[#98A2B3]">
                          <th className="py-2.5 px-4">Cache Field</th>
                          <th className="py-2.5 px-3">CSV Column</th>
                          <th className="py-2.5 px-3">Detection</th>
                          <th className="py-2.5 px-4">Sample Values</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E232C] text-xs">
                        {CORE_FIELDS.map((def) => {
                          const info = diagnostics[def.key];
                          const conf = CONFIDENCE_STYLE[info.confidence];
                          return (
                            <tr key={def.key}>
                              <td className="py-2.5 px-4 align-middle">
                                <p className="font-medium text-[#F1F3F5]">{def.label}</p>
                                <p className="text-[11px] text-[#667085]">{def.description}</p>
                              </td>
                              <td className="py-2.5 px-3 align-middle">
                                <select
                                  value={mapping[def.key] === null ? '' : String(mapping[def.key])}
                                  disabled={importing}
                                  aria-label={`Map column for ${def.label}`}
                                  onChange={(e) => updateFieldMapping(def.key, e.target.value)}
                                  className="w-full min-w-[160px] px-2.5 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                                >
                                  <option value="">— Skip / Default —</option>
                                  {analysis.headers.map((h, idx) => (
                                    <option key={`${h}-${idx}`} value={idx}>
                                      {h || `Column ${idx + 1}`}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3 align-middle">
                                <p className={`font-medium ${conf.className}`}>{conf.label}</p>
                                <p className="text-[11px] text-[#667085]">{info.reason}</p>
                              </td>
                              <td className="py-2.5 px-4 align-middle text-[#98A2B3] max-w-[220px] truncate">
                                {info.samples.length > 0 ? info.samples.join(' · ') : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Secondary fields accordion */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowSecondary((s) => !s)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                    >
                      {showSecondary ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                      Additional detected fields (
                      {SECONDARY_FIELDS.filter((f) => mapping[f.key] !== null).length} of{' '}
                      {SECONDARY_FIELDS.length})
                    </button>

                    {showSecondary && (
                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {SECONDARY_FIELDS.map((def) => (
                          <div
                            key={def.key}
                            className="rounded-lg bg-[#0D0F12] border border-[#252B36] p-2.5 space-y-1.5"
                          >
                            <label className="block text-[11px] font-medium text-[#98A2B3]">
                              {def.label}
                            </label>
                            <select
                              value={mapping[def.key] === null ? '' : String(mapping[def.key])}
                              disabled={importing}
                              aria-label={`Map column for ${def.label}`}
                              onChange={(e) => updateFieldMapping(def.key, e.target.value)}
                              className="w-full px-2 py-1 rounded bg-[#151920] border border-[#252B36] text-xs text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                            >
                              <option value="">— Skip —</option>
                              {analysis.headers.map((h, idx) => (
                                <option key={`${h}-${idx}`} value={idx}>
                                  {h || `Column ${idx + 1}`}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Live preview table */}
              {parseResult && parseResult.items.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">
                      Preview (first {Math.min(5, parseResult.items.length)} rows)
                    </h3>
                    {parseResult.format === 'clz_comics_csv' && !parseResult.hasValuationColumnsPopulated && (
                      <p className="text-[11px] text-[#98A2B3]">
                        Valuation columns are empty, so Cover Price is used as initial Estimated Value.
                      </p>
                    )}
                  </div>

                  <div className="overflow-x-auto border border-[#252B36] rounded-xl bg-[#0D0F12]">
                    <table className="w-full text-left border-collapse min-w-[600px]">
                      <thead>
                        <tr className="border-b border-[#252B36] text-[11px] font-medium text-[#98A2B3]">
                          <th className="py-2 px-3">Title</th>
                          <th className="py-2 px-3">Creator</th>
                          <th className="py-2 px-3">Barcode / ISBN</th>
                          <th className="py-2 px-3">Format</th>
                          <th className="py-2 px-3">Condition</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E232C] text-xs">
                        {parseResult.items.slice(0, 5).map((item) => {
                          const isDupe = parseResult.duplicateIds.has(item.id);
                          return (
                            <tr key={item.id}>
                              <td className="py-2 px-3 font-medium text-[#F1F3F5] max-w-[220px] truncate">
                                {item.title}
                                {isDupe && (
                                  <span className="ml-2 text-[10px] text-[#E6AC3C]">Duplicate</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-[#98A2B3] max-w-[160px] truncate">
                                {item.creator || '—'}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-[#98A2B3] whitespace-nowrap">
                                {item.barcode || '—'}
                              </td>
                              <td className="py-2 px-3 text-[#98A2B3] whitespace-nowrap">
                                {item.format || '—'}
                              </td>
                              <td className="py-2 px-3 text-[#F1F3F5] whitespace-nowrap">
                                {CONDITION_LABELS[item.condition]}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Duplicate toggle */}
              {totalDuplicates > 0 && parseResult && (
                <label className="flex items-center gap-2.5 text-xs text-[#F1F3F5] rounded-lg bg-[#151920] border border-[#252B36] px-4 py-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    disabled={importing}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#D99B26]"
                  />
                  <span>
                    Skip duplicates ({totalDuplicates.toLocaleString()} detected:{' '}
                    {parseResult.inFileDuplicateCount > 0
                      ? `${parseResult.inFileDuplicateCount.toLocaleString()} within file`
                      : ''}
                    {parseResult.inFileDuplicateCount > 0 && parseResult.existingDuplicateCount > 0
                      ? ', '
                      : ''}
                    {parseResult.existingDuplicateCount > 0
                      ? `${parseResult.existingDuplicateCount.toLocaleString()} already in vault`
                      : ''}
                    )
                  </span>
                </label>
              )}

              {/* Post-import metadata & cover sync opt-in */}
              {onRequestPostImportSync && parseResult && itemsToImport.length > 0 && (
                <label className="flex items-start gap-2.5 text-xs text-[#F1F3F5] rounded-lg bg-[#151920] border border-[#252B36] px-4 py-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncAfterImport}
                    disabled={importing}
                    onChange={(e) => setSyncAfterImport(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#D99B26] mt-0.5 shrink-0"
                  />
                  <span className="space-y-0.5">
                    <span className="block">
                      Sync missing covers & metadata after import (rate-limited)
                    </span>
                    <span className="block text-[11px] text-[#98A2B3]">
                      {itemsToImport.length > 100
                        ? `Estimated ${Math.ceil(itemsToImport.length / 60)} min at ~1s/item. You can also sync in smaller batches anytime from Settings.`
                        : `Fetches missing artwork and catalog details safely at ~1s/item (~${itemsToImport.length}s).`}
                    </span>
                  </span>
                </label>
              )}

              {importing && progress && (
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-[#1C212A] overflow-hidden">
                    <div
                      className="h-full bg-[#D99B26] transition-all duration-150"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono tabular-nums text-[#98A2B3]">
                    Imported {progress.done.toLocaleString()} of {progress.total.toLocaleString()} items ({pct}%)
                  </p>
                </div>
              )}
            </>
          )}
            </>
          )}
        </div>

        {/* Footer (file tab only; barcode tab renders its own action bar) */}
        {activeTab === 'file' && (
        <div className="px-6 py-4 border-t border-[#252B36] flex flex-wrap items-center justify-between gap-4 shrink-0 bg-[#151920]">
          <div className="text-xs text-[#98A2B3]">
            {parseResult ? (
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="font-mono font-semibold text-[#F1F3F5]">
                  {itemsToImport.length.toLocaleString()}
                </span>{' '}
                item{itemsToImport.length === 1 ? '' : 's'} ready
                {parseResult.skippedRows > 0
                  ? ` · ${parseResult.skippedRows.toLocaleString()} skipped`
                  : ''}
                {parseResult.format === 'clz_comics_csv' && parseResult.totalCoverPrice > 0
                  ? ` · Cover total ${formatMoney(parseResult.totalCoverPrice, currency)}`
                  : ''}
              </span>
            ) : (
              'Select a CSV or JSON file to preview auto-mapped columns.'
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={importing}
              onClick={handleClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] disabled:opacity-40 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || !parseResult || itemsToImport.length === 0}
              onClick={handleConfirmImport}
              className="px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {importing
                ? `Importing ${pct}%…`
                : `Confirm Import${parseResult ? ` (${itemsToImport.length.toLocaleString()})` : ''}`}
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
