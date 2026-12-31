import { useEffect } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import { ALL_COLLECTION_TYPES, COLLECTION_META, CollectionType } from '../types';
import {
  BookCoverSource,
  formatWaitDuration,
  SYNC_PACING_LABELS,
  SYNC_PACING_MS,
  SyncMergeMode,
  SyncPacing,
  SyncScope,
} from '../lib/metadataSync';
import { useMetadataSync } from './MetadataSyncContext';

interface MetadataSyncPanelProps {
  canEdit: boolean;
  enabledCollections?: CollectionType[];
}

export function MetadataSyncPanel({
  canEdit,
  enabledCollections = ALL_COLLECTION_TYPES,
}: MetadataSyncPanelProps) {
  const {
    collectionFilter,
    setCollectionFilter,
    scope,
    setScope,
    mergeMode,
    setMergeMode,
    pacing,
    setPacing,
    batchCap,
    setBatchCap,
    excludeSynced,
    setExcludeSynced,
    bookSource,
    setBookSource,
    partition,
    coverage,
    comicVineQuota,
    running,
    paused,
    currentTitle,
    waitBanner,
    stats,
    pct,
    log,
    startSync,
    startRefreshAll,
    togglePause,
    stopSync,
  } = useMetadataSync();

  useEffect(() => {
    if (collectionFilter !== 'all' && !enabledCollections.includes(collectionFilter)) {
      setCollectionFilter('all');
    }
  }, [collectionFilter, enabledCollections, setCollectionFilter]);

  const queuePreview = partition.queued;
  const totalMatching = partition.eligible.length;
  const preSkippedCount = partition.skipped.length;

  const estimatedSeconds = Math.round(
    (queuePreview.length * SYNC_PACING_MS[pacing]) / 1000
  );
  const formatEta = (secs: number) => {
    if (secs < 60) return `~${secs}s`;
    const mins = Math.ceil(secs / 60);
    return `~${mins} min`;
  };

  return (
    <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="inline-flex items-center gap-2 font-display text-base font-semibold text-[#F1F3F5]">
            <RefreshCw className={`w-4 h-4 text-[#D99B26] ${running && !paused ? 'animate-spin' : ''}`} />
            Metadata &amp; Cover Sync
          </h2>
          <p className="text-xs text-[#98A2B3] max-w-2xl leading-relaxed">
            Fetch missing cover artwork and catalog details through Cache&apos;s server proxy. Comics are automatically grouped by series and cached server-side to stay within Comic Vine&apos;s 200 req/resource/hr limit; syncs and rate-limit cooldowns run continuously in the background until finished or manually paused or stopped.
          </p>
        </div>

        <div className="text-right font-mono tabular-nums text-xs shrink-0 space-y-0.5">
          <p className="text-[#F1F3F5]">
            {coverage.missingCover.toLocaleString()} missing covers
          </p>
          <p className="text-[#98A2B3]">
            {coverage.missingAny.toLocaleString()} of {coverage.total.toLocaleString()} need metadata
          </p>
          <p className="text-emerald-400">
            {coverage.synced.toLocaleString()} synced
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="block text-[11px] text-[#98A2B3] mb-1">Collection</label>
          <select
            value={collectionFilter}
            disabled={running}
            onChange={(e) => setCollectionFilter(e.target.value as 'all' | CollectionType)}
            className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
          >
            <option value="all">All Collections</option>
            {enabledCollections.map((t) => (
              <option key={t} value={t}>
                {COLLECTION_META[t].label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[#98A2B3] mb-1">Target Items</label>
          <select
            value={scope}
            disabled={running}
            onChange={(e) => setScope(e.target.value as SyncScope)}
            className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
          >
            <option value="missing_any">Missing cover or metadata</option>
            <option value="missing_cover">Missing cover only</option>
            <option value="all">All items</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[#98A2B3] mb-1">Update Mode</label>
          <select
            value={mergeMode}
            disabled={running}
            onChange={(e) => setMergeMode(e.target.value as SyncMergeMode)}
            className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
          >
            <option value="fill_missing">Fill missing only</option>
            <option value="overwrite">Overwrite existing</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[#98A2B3] mb-1">Rate Pacing</label>
          <select
            value={pacing}
            disabled={running}
            onChange={(e) => setPacing(e.target.value as SyncPacing)}
            className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
          >
            {(['conservative', 'balanced', 'fast'] as SyncPacing[]).map((p) => (
              <option key={p} value={p}>
                {SYNC_PACING_LABELS[p]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-[#98A2B3] mb-1">Batch Limit</label>
          <select
            value={batchCap}
            disabled={running}
            onChange={(e) => setBatchCap(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
          >
            <option value={25}>25 items</option>
            <option value={50}>50 items</option>
            <option value={100}>100 items</option>
            <option value={250}>250 items</option>
            <option value={0}>All matching ({totalMatching.toLocaleString()})</option>
          </select>
        </div>
      </div>

      {/* Sync Flag Filter & Book Source */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2.5 text-xs text-[#F1F3F5] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={excludeSynced}
              disabled={running}
              onChange={(e) => setExcludeSynced(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-[#D99B26] disabled:opacity-50"
            />
            <span>Exclude already synced items</span>
            <span className="text-[11px] text-[#667085]">
              (manual sync and Refresh All still run)
            </span>
          </label>
          {(collectionFilter === 'all' || collectionFilter === 'books') && (
            <label className="inline-flex items-center gap-2 text-xs text-[#98A2B3]">
              <span>Book Source</span>
              <select
                value={bookSource}
                disabled={running}
                onChange={(e) => setBookSource(e.target.value as BookCoverSource)}
                className="px-2.5 py-1 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
              >
                <option value="auto">All Sources</option>
                <option value="amazon">Amazon</option>
                <option value="googlebooks">Google Books</option>
                <option value="openlibrary">Open Library</option>
              </select>
            </label>
          )}
        </div>

        {comicVineQuota?.configured && (collectionFilter === 'all' || collectionFilter === 'comics') && (
          <p className="text-[11px] font-mono tabular-nums text-[#98A2B3]">
            Comic Vine budget: {comicVineQuota.resources.volumes.remaining}/{comicVineQuota.resources.volumes.limit} vol ·{' '}
            {comicVineQuota.resources.issues.remaining}/{comicVineQuota.resources.issues.limit} issues
            {comicVineQuota.cache.cacheHits > 0
              ? ` · ${comicVineQuota.cache.cacheHits} cached`
              : ''}
            {comicVineQuota.cooldownSeconds > 0
              ? ` · cooldown ${formatWaitDuration(comicVineQuota.cooldownSeconds)}`
              : ''}
          </p>
        )}
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[#98A2B3]">
          {running ? (
            <span className="inline-flex items-center gap-2 text-[#E6AC3C]">
              <Loader2 className={`w-3.5 h-3.5 ${paused ? '' : 'animate-spin'}`} />
              {paused ? 'Paused' : `Syncing in background: ${currentTitle || '…'}`}
            </span>
          ) : queuePreview.length > 0 ? (
            <span>
              <span className="font-mono font-semibold text-[#F1F3F5]">
                {queuePreview.length.toLocaleString()}
              </span>{' '}
              queued ({formatEta(estimatedSeconds)} at {SYNC_PACING_MS[pacing] / 1000}s/item)
              {preSkippedCount > 0
                ? ` · ${preSkippedCount.toLocaleString()} skipped (not counted)`
                : ''}
              {totalMatching > queuePreview.length
                ? ` · ${totalMatching.toLocaleString()} need update`
                : ''}
            </span>
          ) : preSkippedCount > 0 ? (
            `All ${preSkippedCount.toLocaleString()} matching items are already synced or complete — nothing to sync.`
          ) : (
            'All items matching the current filter already have covers and metadata.'
          )}
        </p>

        {canEdit && (
          <div className="flex items-center gap-2">
            {running ? (
              <>
                <button
                  type="button"
                  onClick={togglePause}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                >
                  {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {paused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={stopSync}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-rose-400 hover:border-rose-400 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={coverage.total === 0}
                  onClick={() => void startRefreshAll()}
                  title="Re-fetch and overwrite metadata for all items in the selected collection, including previously synced items"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#D99B26]" />
                  Refresh All
                </button>
                <button
                  type="button"
                  disabled={queuePreview.length === 0}
                  onClick={() => void startSync()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync Now ({queuePreview.length.toLocaleString()})
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {waitBanner && (
        <div className="flex items-center gap-2 rounded-lg bg-[#D99B26]/10 border border-[#D99B26]/30 px-3.5 py-2 text-xs text-[#E6AC3C]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{waitBanner}</span>
        </div>
      )}

      {/* Progress & Stats */}
      {(stats.target > 0 || stats.skipped > 0) && (
        <div className="space-y-2.5 pt-2 border-t border-[#252B36]">
          <div className="h-1.5 w-full rounded-full bg-[#0D0F12] overflow-hidden">
            <div
              className="h-full bg-[#D99B26] transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#98A2B3]">
            <span>
              {stats.counted.toLocaleString()} / {stats.target.toLocaleString()} ({pct}%)
            </span>
            <span className="flex flex-wrap items-center gap-3">
              <span className="text-emerald-400">{stats.updated} updated</span>
              <span>{stats.skipped} skipped</span>
              <span>{stats.noMatch} no match</span>
              {stats.errors > 0 && <span className="text-rose-400">{stats.errors} errors</span>}
            </span>
          </div>
        </div>
      )}

      {/* Activity Log */}
      {log.length > 0 && (
        <div className="divide-y divide-[#1E232C] border border-[#252B36] rounded-lg bg-[#0D0F12] max-h-56 overflow-y-auto">
          {log.map((entry) => (
            <div key={entry.id} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {entry.status === 'updated' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : entry.status === 'error' ? (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                ) : (
                  <span className="w-3.5 h-3.5 inline-flex items-center justify-center text-[#667085] shrink-0">
                    ·
                  </span>
                )}
                <span className="text-[#F1F3F5] truncate">{entry.title}</span>
              </div>
              <span className="text-[11px] text-[#98A2B3] whitespace-nowrap shrink-0">
                {entry.detail}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
