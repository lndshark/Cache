import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  KeyRound,
  Lock,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BackupSchedule,
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  CustomFieldDef,
  CustomFieldType,
  ProviderStatus,
  ViewLayout,
  formatMoney,
  makeSafeId,
  sanitizeFieldKey,
} from '../types';
import { ImportParseResult, parseImportFileDetailed } from '../lib/exportImport';
import { deleteProviderApiKey, saveProviderApiKey } from '../lib/localSqlClient';

interface SettingsViewProps {
  isCloudMode: boolean;
  displayName: string;
  currency: CurrencyCode;
  defaultView: ViewLayout;
  backupSchedule: BackupSchedule;
  lastBackupAt: string | null;
  encryptionEnabled: boolean;
  hasCustomPassphrase: boolean;
  customFieldDefs: CustomFieldDef[];
  existingItems: CollectionItem[];
  canEdit: boolean;
  familyId: string;
  ownerId: string;
  onUpdatePreferences: (updates: {
    displayName?: string;
    currency?: CurrencyCode;
    defaultView?: ViewLayout;
    backupSchedule?: BackupSchedule;
    encryptionEnabled?: boolean;
  }) => Promise<void>;
  onRunBackupNow: () => Promise<void>;
  onSetPassphrase: (passphrase: string) => void;
  onAddCustomField: (def: CustomFieldDef) => Promise<void>;
  onDeleteCustomField: (fieldId: string) => Promise<void>;
  onExportCsv: () => void;
  onExportCollectionClzCsv: (type: CollectionType) => void;
  onExportJson: () => void;
  onImportItems: (
    items: CollectionItem[],
    customFieldDefs?: CustomFieldDef[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<void>;
  databasePanel?: ReactNode;
  storageModeLabel?: string;
  canManageProviderKeys?: boolean;
}

export function SettingsView({
  isCloudMode,
  displayName,
  currency,
  defaultView,
  backupSchedule,
  lastBackupAt,
  encryptionEnabled,
  hasCustomPassphrase,
  customFieldDefs,
  existingItems,
  canEdit,
  familyId,
  ownerId,
  onUpdatePreferences,
  onRunBackupNow,
  onSetPassphrase,
  onAddCustomField,
  onDeleteCustomField,
  onExportCsv,
  onExportCollectionClzCsv,
  onExportJson,
  onImportItems,
  databasePanel,
  storageModeLabel,
  canManageProviderKeys = false,
}: SettingsViewProps) {
  const [nameDraft, setNameDraft] = useState(displayName);
  const [passDraft, setPassDraft] = useState('');
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [keyBusy, setKeyBusy] = useState<Record<string, boolean>>({});
  const [keyError, setKeyError] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Custom field builder
  const [cfLabel, setCfLabel] = useState('');
  const [cfScope, setCfScope] = useState<'all' | CollectionType>('all');
  const [cfType, setCfType] = useState<CustomFieldType>('text');
  const [cfOptions, setCfOptions] = useState('');

  // Import state
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<ImportParseResult | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [importError, setImportError] = useState('');
  const typeCounts: Record<CollectionType, number> = {
    comics: existingItems.filter((i) => i.collectionType === 'comics').length,
    books: existingItems.filter((i) => i.collectionType === 'books').length,
    movies: existingItems.filter((i) => i.collectionType === 'movies').length,
    music: existingItems.filter((i) => i.collectionType === 'music').length,
    games: existingItems.filter((i) => i.collectionType === 'games').length,
  };

  useEffect(() => {
    setNameDraft(displayName);
  }, [displayName]);

  const refreshProviders = () => {
    fetch('/api/providers/status')
      .then((r) => r.json())
      .then((d) => setProviders(Array.isArray(d?.providers) ? d.providers : []))
      .catch(() => setProviders([]));
  };

  useEffect(() => {
    refreshProviders();
  }, []);

  const handleSaveProviderKey = async (envVar: string, providerName: string) => {
    const draft = (keyDrafts[envVar] || '').trim();
    if (!draft) return;
    setKeyError('');
    setKeyBusy((prev) => ({ ...prev, [envVar]: true }));
    try {
      await saveProviderApiKey(envVar, draft);
      setKeyDrafts((prev) => ({ ...prev, [envVar]: '' }));
      refreshProviders();
      flash(`Saved ${providerName} API key securely on the server.`);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : `Could not save ${providerName} key.`);
    } finally {
      setKeyBusy((prev) => ({ ...prev, [envVar]: false }));
    }
  };

  const handleRemoveProviderKey = async (envVar: string, providerName: string) => {
    setKeyError('');
    setKeyBusy((prev) => ({ ...prev, [envVar]: true }));
    try {
      await deleteProviderApiKey(envVar);
      refreshProviders();
      flash(`Removed ${providerName} API key.`);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : `Could not remove ${providerName} key.`);
    } finally {
      setKeyBusy((prev) => ({ ...prev, [envVar]: false }));
    }
  };

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 4000);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    try {
      const text = await file.text();
      const parsed = parseImportFileDetailed(text, file.name, familyId, ownerId, existingItems);
      setImportFileName(file.name);
      setSkipDuplicates(false);
      setImportProgress(null);
      if (parsed.items.length === 0) {
        setImportPreview(null);
        flash('No valid rows found in file.');
      } else {
        setImportPreview(parsed);
      }
    } catch {
      setImportPreview(null);
      setImportError('Could not parse file. Use a valid CSV (including CLZ Comics exports) or Cache JSON backup.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleCreateCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = cfLabel.trim();
    const fieldKey = sanitizeFieldKey(label);
    if (!label || !fieldKey) return;
    const def: CustomFieldDef = {
      id: makeSafeId('cf'),
      familyId,
      ownerId,
      collectionType: cfScope,
      label,
      fieldKey,
      fieldType: cfType,
      options:
        cfType === 'select'
          ? cfOptions
              .split(',')
              .map((o) => o.trim())
              .filter(Boolean)
              .slice(0, 20)
          : [],
    };
    await onAddCustomField(def);
    setCfLabel('');
    setCfOptions('');
    flash(`Added custom field "${label}".`);
  };

  return (
    <div className="space-y-8 max-w-4xl">
      {statusMsg && (
        <div className="inline-flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-4 py-2.5">
          <CheckCircle2 className="w-4 h-4" />
          {statusMsg}
        </div>
      )}

      {databasePanel}

      {/* User Preferences */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-[#F1F3F5]">User Preferences</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-3 flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <label className="block text-xs text-[#98A2B3] mb-1.5">Display Name</label>
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
              />
            </div>
            <div className="sm:self-end">
              <button
                onClick={async () => {
                  if (!nameDraft.trim()) return;
                  await onUpdatePreferences({ displayName: nameDraft.trim() });
                  flash('Display name saved.');
                }}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
              >
                Save Name
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#98A2B3] mb-1.5">Valuation Currency</label>
            <select
              value={currency}
              onChange={async (e) => {
                await onUpdatePreferences({ currency: e.target.value as CurrencyCode });
                flash('Currency updated.');
              }}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
            >
              {(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'] as CurrencyCode[]).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#98A2B3] mb-1.5">Default Collection Layout</label>
            <select
              value={defaultView}
              onChange={async (e) => {
                await onUpdatePreferences({ defaultView: e.target.value as ViewLayout });
                flash('Default layout updated.');
              }}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
            >
              <option value="grid">Grid</option>
              <option value="list">List (Table)</option>
              <option value="gallery">Gallery</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#98A2B3] mb-1.5">Backup Schedule</label>
            <select
              value={backupSchedule}
              onChange={async (e) => {
                await onUpdatePreferences({ backupSchedule: e.target.value as BackupSchedule });
                flash('Backup schedule updated.');
              }}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
            >
              <option value="realtime">Real-time Cloud Sync</option>
              <option value="daily">Daily Snapshot</option>
              <option value="weekly">Weekly Snapshot</option>
              <option value="manual">Manual Only</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-[#252B36] flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-[#98A2B3]">
            {storageModeLabel || (isCloudMode ? 'Cloud sync active.' : 'Local encrypted vault mode.')} Last encrypted snapshot:{' '}
            <span className="font-mono tabular-nums text-[#F1F3F5]">
              {lastBackupAt ? new Date(lastBackupAt).toLocaleString() : 'Not yet created'}
            </span>
          </div>
          <button
            onClick={async () => {
              setBackupBusy(true);
              try {
                await onRunBackupNow();
                flash('Encrypted snapshot updated.');
              } finally {
                setBackupBusy(false);
              }
            }}
            disabled={backupBusy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer whitespace-nowrap"
          >
            <CloudUpload className="w-4 h-4" />
            {backupBusy ? 'Backing up…' : 'Back Up Now'}
          </button>
        </div>
      </section>

      {/* Local Encryption */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="inline-flex items-center gap-2 font-display text-base font-semibold text-[#F1F3F5]">
              <Lock className="w-4 h-4 text-[#D99B26]" />
              Local Vault Encryption (AES-GCM 256-bit)
            </h2>
            <p className="text-xs text-[#98A2B3]">
              Offline IndexedDB snapshots and private item notes are encrypted in your browser using Web Crypto PBKDF2 + AES-GCM before storage.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#F1F3F5] cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={encryptionEnabled}
              onChange={(e) => onUpdatePreferences({ encryptionEnabled: e.target.checked })}
              className="w-4 h-4 rounded accent-[#D99B26]"
            />
            Enabled
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSetPassphrase(passDraft.trim());
            setPassDraft('');
            flash(
              passDraft.trim()
                ? 'Custom session encryption passphrase applied.'
                : 'Reverted to automatic device-bound key.'
            );
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <input
            type="password"
            value={passDraft}
            onChange={(e) => setPassDraft(e.target.value)}
            placeholder={
              hasCustomPassphrase
                ? 'Custom passphrase active (enter new to change, blank to reset)'
                : 'Optional custom passphrase for private notes & snapshots'
            }
            className="flex-1 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer whitespace-nowrap"
          >
            Apply Passphrase
          </button>
        </form>
      </section>

      {/* Custom Fields */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Custom Fields</h2>
          <p className="text-xs text-[#98A2B3] mt-0.5">
            Define custom metadata attributes for all collections or a specific media type.
          </p>
        </div>

        {canEdit && (
          <form onSubmit={handleCreateCustomField} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="text"
              required
              value={cfLabel}
              onChange={(e) => setCfLabel(e.target.value)}
              placeholder="Field label (e.g. Signed By)"
              className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <select
              value={cfScope}
              onChange={(e) => setCfScope(e.target.value as 'all' | CollectionType)}
              className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
            >
              <option value="all">All Collections</option>
              {(['books', 'movies', 'comics', 'music', 'games'] as CollectionType[]).map((t) => (
                <option key={t} value={t}>
                  {COLLECTION_META[t].label}
                </option>
              ))}
            </select>
            <select
              value={cfType}
              onChange={(e) => setCfType(e.target.value as CustomFieldType)}
              className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
            >
              <option value="text">Text</option>
              <option value="number">Number</option>
              <option value="date">Date</option>
              <option value="boolean">Checkbox (Yes/No)</option>
              <option value="select">Dropdown Select</option>
            </select>
            <button
              type="submit"
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
            {cfType === 'select' && (
              <input
                type="text"
                value={cfOptions}
                onChange={(e) => setCfOptions(e.target.value)}
                placeholder="Dropdown options, comma-separated (e.g. PS5, Switch, PC)"
                className="sm:col-span-12 px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
              />
            )}
          </form>
        )}

        {customFieldDefs.length > 0 ? (
          <div className="divide-y divide-[#1E232C] border border-[#252B36] rounded-lg bg-[#0D0F12]">
            {customFieldDefs.map((def) => (
              <div key={def.id} className="px-4 py-3 flex items-center justify-between gap-4 text-sm">
                <div>
                  <p className="text-[#F1F3F5] font-medium">{def.label}</p>
                  <p className="text-xs text-[#98A2B3]">
                    {def.collectionType === 'all' ? 'All Collections' : COLLECTION_META[def.collectionType].label} ·{' '}
                    {def.fieldType} · <span className="font-mono">{def.fieldKey}</span>
                  </p>
                </div>
                {canEdit && (
                  <button
                    onClick={() => onDeleteCustomField(def.id)}
                    aria-label={`Delete ${def.label}`}
                    className="p-1.5 rounded-lg text-[#98A2B3] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[#98A2B3]">No custom fields defined yet.</p>
        )}
      </section>

      {/* Import & Export */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Data Import & Export</h2>
          <p className="text-xs text-[#98A2B3] mt-0.5">
            Import or export Cache CSV/JSON backups, or round-trip CLZ CSV spreadsheets for Comics, Albums, Books, Games, and Movies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={onExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            onClick={onExportJson}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export JSON Backup
          </button>
          {canEdit && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                onClick={() => fileRef.current?.click()}
                disabled={importing}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-60 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Import CSV / JSON
              </button>
            </>
          )}
        </div>

        <div className="pt-3 border-t border-[#252B36] flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#98A2B3] mr-1">CLZ Format Exports:</span>
          {(
            [
              { type: 'comics', label: 'Comics' },
              { type: 'music', label: 'Albums' },
              { type: 'books', label: 'Books' },
              { type: 'games', label: 'Games' },
              { type: 'movies', label: 'Movies' },
            ] as const
          ).map(({ type, label }) => {
            const count = typeCounts[type];
            return (
              <button
                key={type}
                onClick={() => onExportCollectionClzCsv(type)}
                disabled={count === 0}
                title={count === 0 ? `Add or import ${label.toLowerCase()} to export in CLZ CSV format` : undefined}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#98A2B3]" />
                {label}
                {count > 0 ? (
                  <span className="font-mono tabular-nums text-[#98A2B3]">({count.toLocaleString()})</span>
                ) : null}
              </button>
            );
          })}
        </div>

        {importError && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
            {importError}
          </p>
        )}

        {importPreview && (() => {
          const totalDuplicates = importPreview.inFileDuplicateCount + importPreview.existingDuplicateCount;
          const itemsToImport = skipDuplicates
            ? importPreview.items.filter((item) => !importPreview.duplicateIds.has(item.id))
            : importPreview.items;
          const pct =
            importProgress && importProgress.total > 0
              ? Math.round((importProgress.done / importProgress.total) * 100)
              : 0;

          return (
            <div className="rounded-lg bg-[#0D0F12] border border-[#252B36] p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-[#F1F3F5]">
                    Detected <span className="font-semibold text-[#D99B26]">{importPreview.formatLabel}</span>
                    {importFileName ? (
                      <span className="text-[#98A2B3]"> · {importFileName}</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-[#98A2B3]">
                    <span className="font-mono font-semibold text-[#F1F3F5]">
                      {itemsToImport.length.toLocaleString()}
                    </span>{' '}
                    item{itemsToImport.length === 1 ? '' : 's'} ready to import
                    {importPreview.skippedRows > 0
                      ? ` · ${importPreview.skippedRows.toLocaleString()} empty/invalid skipped`
                      : ''}
                    {importPreview.format === 'clz_comics_csv' && importPreview.totalCoverPrice > 0
                      ? ` · Cover total ${formatMoney(importPreview.totalCoverPrice, currency)}`
                      : ''}
                  </p>
                  {importPreview.format === 'clz_comics_csv' && !importPreview.hasValuationColumnsPopulated && (
                    <p className="text-[11px] text-[#98A2B3]">
                      CovrPrice Value, My Value, and Value columns are empty in this file, so Cover Price is used as the initial Estimated Value.
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    disabled={importing}
                    onClick={() => {
                      setImportPreview(null);
                      setImportProgress(null);
                      setImportError('');
                    }}
                    className="px-3 py-1.5 text-xs text-[#98A2B3] hover:text-[#F1F3F5] disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={importing || itemsToImport.length === 0}
                    onClick={async () => {
                      setImporting(true);
                      setImportError('');
                      setImportProgress({ done: 0, total: itemsToImport.length });
                      try {
                        await onImportItems(itemsToImport, importPreview.customFieldDefs, (done, total) => {
                          setImportProgress({ done, total });
                        });
                        flash(`Imported ${itemsToImport.length.toLocaleString()} items.`);
                        setImportPreview(null);
                        setImportProgress(null);
                      } catch (err) {
                        setImportError(err instanceof Error ? err.message : 'Import failed. Please try again.');
                      } finally {
                        setImporting(false);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 cursor-pointer"
                  >
                    {importing
                      ? `Importing ${pct}%…`
                      : `Confirm Import (${itemsToImport.length.toLocaleString()})`}
                  </button>
                </div>
              </div>

              {totalDuplicates > 0 && (
                <label className="flex items-center gap-2 text-xs text-[#F1F3F5] pt-2 border-t border-[#1E232C] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    disabled={importing}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#D99B26]"
                  />
                  <span>
                    Skip duplicates ({totalDuplicates.toLocaleString()} detected:{' '}
                    {importPreview.inFileDuplicateCount > 0
                      ? `${importPreview.inFileDuplicateCount.toLocaleString()} within file`
                      : ''}
                    {importPreview.inFileDuplicateCount > 0 && importPreview.existingDuplicateCount > 0 ? ', ' : ''}
                    {importPreview.existingDuplicateCount > 0
                      ? `${importPreview.existingDuplicateCount.toLocaleString()} already in vault`
                      : ''}
                    )
                  </span>
                </label>
              )}

              {importing && importProgress && (
                <div className="space-y-1.5 pt-1">
                  <div className="h-1.5 w-full rounded-full bg-[#1C212A] overflow-hidden">
                    <div
                      className="h-full bg-[#D99B26] transition-all duration-150"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono tabular-nums text-[#98A2B3]">
                    Imported {importProgress.done.toLocaleString()} of {importProgress.total.toLocaleString()} items
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* External Metadata Services & Server-Side Keys */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="inline-flex items-center gap-2 font-display text-base font-semibold text-[#F1F3F5]">
            <KeyRound className="w-4 h-4 text-[#D99B26]" />
            External Metadata Services
          </h2>
          <p className="text-xs text-[#98A2B3] leading-relaxed">
            All catalog lookups route securely through the server proxy. Values defined in <span className="font-mono">.env</span> always take precedence. If an optional key is not set in <span className="font-mono">.env</span>, a local SQL admin (Owner) can enter it below — it is encrypted at rest on the server and never stored in the browser.
          </p>
        </div>

        {keyError && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
            {keyError}
          </p>
        )}

        <div className="divide-y divide-[#1E232C] border border-[#252B36] rounded-lg bg-[#0D0F12]">
          {providers.map((p) => {
            const envVar = p.envVar;
            const isFromEnv = p.keySource === 'env';
            const isFromSettings = p.keySource === 'settings';
            const isKeyEditable = Boolean(envVar) && !isFromEnv && canManageProviderKeys;
            const busy = envVar ? Boolean(keyBusy[envVar]) : false;
            const draft = envVar ? keyDrafts[envVar] || '' : '';
            const statusText = isFromEnv
              ? 'Active (.env)'
              : isFromSettings
              ? `Saved (${p.maskedHint || '••••'})`
              : p.requiresKey
              ? 'Not Configured'
              : 'Active (No Key Needed)';

            return (
              <div key={p.id} className="px-4 py-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-[#F1F3F5]">{p.name}</p>
                    <p className="text-xs text-[#98A2B3]">{p.description}</p>
                    <p className="text-[11px] text-[#667085]">
                      Supports: {p.collections.map((c) => COLLECTION_META[c].label).join(', ')}
                      {envVar ? ` · Env: ${envVar}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                      isFromEnv || isFromSettings || !p.requiresKey
                        ? 'text-emerald-400'
                        : 'text-[#98A2B3]'
                    }`}
                  >
                    {statusText}
                  </span>
                </div>

                {envVar && !isFromEnv && (
                  isKeyEditable ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveProviderKey(envVar, p.name);
                      }}
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
                    >
                      <input
                        type="password"
                        autoComplete="off"
                        value={draft}
                        onChange={(e) =>
                          setKeyDrafts((prev) => ({ ...prev, [envVar]: e.target.value }))
                        }
                        placeholder={
                          isFromSettings
                            ? `Replace ${envVar} (currently saved)`
                            : `Enter ${envVar}`
                        }
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={busy || !draft.trim()}
                          className="px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          {busy ? 'Saving…' : isFromSettings ? 'Update Key' : 'Save Key'}
                        </button>
                        {isFromSettings && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRemoveProviderKey(envVar, p.name)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs text-[#98A2B3] hover:text-rose-400 hover:border-rose-500/40 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        )}
                      </div>
                    </form>
                  ) : (
                    <p className="text-[11px] text-[#667085] pt-0.5">
                      Sign in with a local SQL Admin (Owner) account to add this key from Settings, or set <span className="font-mono">{envVar}</span> in <span className="font-mono">.env</span>.
                    </p>
                  )
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
