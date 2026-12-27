import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react';
import { COLLECTION_META, CollectionItem, CollectionType } from '../types';
import {
  lookupMetadataWithBackoff,
  mergeCandidateIntoItem,
  needsMetadataSync,
  partitionSyncCandidates,
  pickBestSyncCandidate,
  sleepAbortable,
  SYNC_PACING_LABELS,
  SYNC_PACING_MS,
  SyncMergeMode,
  SyncPacing,
  SyncScope,
} from '../lib/metadataSync';

interface SyncLogEntry {
  id: string;
  title: string;
  status: 'updated' | 'skipped' | 'no_match' | 'error';
  detail: string;
}

export interface AutoSyncRequest {
  token: number;
  itemIds: string[];
}

interface MetadataSyncPanelProps {
  items: CollectionItem[];
  canEdit: boolean;
  onSaveItem: (item: CollectionItem, isNew: boolean) => Promise<void>;
  autoSyncRequest?: AutoSyncRequest | null;
  onAutoSyncHandled?: () => void;
}

export function MetadataSyncPanel({
  items,
  canEdit,
  onSaveItem,
  autoSyncRequest,
  onAutoSyncHandled,
}: MetadataSyncPanelProps) {
  const [collectionFilter, setCollectionFilter] = useState<'all' | CollectionType>('all');
  const [scope, setScope] = useState<SyncScope>('missing_any');
  const [mergeMode, setMergeMode] = useState<SyncMergeMode>('fill_missing');
  const [pacing, setPacing] = useState<SyncPacing>('balanced');
  const [batchCap, setBatchCap] = useState<number>(50);

  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [currentTitle, setCurrentTitle] = useState('');
  const [waitBanner, setWaitBanner] = useState('');
  const [stats, setStats] = useState({
    counted: 0,
    target: 0,
    updated: 0,
    skipped: 0,
    preSkipped: 0,
    noMatch: 0,
    errors: 0,
  });
  const [log, setLog] = useState<SyncLogEntry[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);
  const lastHandledTokenRef = useRef<number | null>(null);

  const coverage = useMemo(() => {
    const missingCover = items.filter((i) => !i.coverUrl?.trim()).length;
    const missingAny = items.filter((i) => needsMetadataSync(i, 'missing_any')).length;
    return { missingCover, missingAny, total: items.length };
  }, [items]);

  const partition = useMemo(
    () =>
      partitionSyncCandidates(
        items,
        collectionFilter,
        scope,
        mergeMode,
        batchCap === 0 ? null : batchCap
      ),
    [items, collectionFilter, scope, mergeMode, batchCap]
  );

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

  const pushLog = (entry: SyncLogEntry) => {
    setLog((prev) => [entry, ...prev].slice(0, 10));
  };

  const runSync = async (
    eligiblePool: CollectionItem[],
    activeMergeMode: SyncMergeMode,
    activePacing: SyncPacing,
    limitCount: number | null,
    initialPreSkipped: number
  ) => {
    if (eligiblePool.length === 0 || running) return;
    const batchGoal = limitCount && limitCount > 0 ? Math.min(limitCount, eligiblePool.length) : eligiblePool.length;
    const controller = new AbortController();
    abortRef.current = controller;
    pausedRef.current = false;
    setPaused(false);
    setRunning(true);
    setWaitBanner('');
    setLog([]);

    let counted = 0;
    let updated = 0;
    let runtimeSkipped = 0;
    let noMatch = 0;
    let errors = 0;

    setStats({
      counted: 0,
      target: batchGoal,
      updated: 0,
      skipped: initialPreSkipped,
      preSkipped: initialPreSkipped,
      noMatch: 0,
      errors: 0,
    });

    const delayMs = SYNC_PACING_MS[activePacing];

    for (let i = 0; i < eligiblePool.length; i++) {
      if (counted >= batchGoal) break;
      if (controller.signal.aborted) break;

      while (pausedRef.current && !controller.signal.aborted) {
        await sleepAbortable(250, controller.signal);
      }
      if (controller.signal.aborted) break;

      const item = eligiblePool[i];
      setCurrentTitle(item.title);
      setWaitBanner('');

      const res = await lookupMetadataWithBackoff(
        item,
        controller.signal,
        (_secs, reason) => setWaitBanner(reason)
      );
      setWaitBanner('');

      if (controller.signal.aborted) break;

      if (res.status === 'rate_limited') {
        counted += 1;
        errors += 1;
        setStats({
          counted,
          target: batchGoal,
          updated,
          skipped: initialPreSkipped + runtimeSkipped,
          preSkipped: initialPreSkipped,
          noMatch,
          errors,
        });
        pushLog({
          id: `${item.id}-${i}`,
          title: item.title,
          status: 'error',
          detail: res.error || 'Rate limit reached — stopped safely.',
        });
        setWaitBanner('Paused due to provider rate limit. Wait a moment and run again or choose Conservative pacing.');
        break;
      }

      if (res.status === 'error') {
        counted += 1;
        errors += 1;
        pushLog({
          id: `${item.id}-${i}`,
          title: item.title,
          status: 'error',
          detail: res.error || 'Lookup error',
        });
      } else if (res.candidates.length === 0) {
        counted += 1;
        noMatch += 1;
        pushLog({
          id: `${item.id}-${i}`,
          title: item.title,
          status: 'no_match',
          detail: 'No match found',
        });
      } else {
        const best = pickBestSyncCandidate(item, res.candidates);
        if (!best) {
          counted += 1;
          noMatch += 1;
          pushLog({
            id: `${item.id}-${i}`,
            title: item.title,
            status: 'no_match',
            detail: 'No exact series/issue match',
          });
        } else {
          const { updatedItem, changedFields } = mergeCandidateIntoItem(
            item,
            best,
            activeMergeMode
          );
          if (changedFields.length > 0) {
            try {
              await onSaveItem(updatedItem, false);
              counted += 1;
              updated += 1;
              pushLog({
                id: `${item.id}-${i}`,
                title: item.title,
                status: 'updated',
                detail: `Updated ${changedFields.join(', ')}`,
              });
            } catch {
              counted += 1;
              errors += 1;
              pushLog({
                id: `${item.id}-${i}`,
                title: item.title,
                status: 'error',
                detail: 'Could not save update',
              });
            }
          } else {
            // Item does not require an update — skip without counting toward batch limit
            runtimeSkipped += 1;
            pushLog({
              id: `${item.id}-${i}`,
              title: item.title,
              status: 'skipped',
              detail: 'Skipped (no update needed)',
            });
          }
        }
      }

      setStats({
        counted,
        target: batchGoal,
        updated,
        skipped: initialPreSkipped + runtimeSkipped,
        preSkipped: initialPreSkipped,
        noMatch,
        errors,
      });

      if (counted < batchGoal && i < eligiblePool.length - 1 && !controller.signal.aborted) {
        await sleepAbortable(delayMs, controller.signal);
      }
    }

    // If the eligible pool ran out before hitting batchLimit due to runtime skips, complete the bar cleanly
    if (!controller.signal.aborted && counted < batchGoal) {
      setStats({
        counted,
        target: counted || batchGoal,
        updated,
        skipped: initialPreSkipped + runtimeSkipped,
        preSkipped: initialPreSkipped,
        noMatch,
        errors,
      });
    }

    abortRef.current = null;
    pausedRef.current = false;
    setPaused(false);
    setRunning(false);
    setCurrentTitle('');
  };

  useEffect(() => {
    if (!autoSyncRequest || !canEdit || running) return;
    if (lastHandledTokenRef.current === autoSyncRequest.token) return;
    const idSet = new Set(autoSyncRequest.itemIds);
    const autoPart = partitionSyncCandidates(items, 'all', 'missing_any', 'fill_missing', null, idSet);
    if (autoPart.eligible.length === 0) return;
    lastHandledTokenRef.current = autoSyncRequest.token;
    onAutoSyncHandled?.();
    void runSync(autoPart.eligible, 'fill_missing', 'balanced', null, autoPart.skipped.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSyncRequest, items, canEdit, running]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const pct = stats.target > 0 ? Math.min(100, Math.round((stats.counted / stats.target) * 100)) : 0;

  return (
    <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="inline-flex items-center gap-2 font-display text-base font-semibold text-[#F1F3F5]">
            <RefreshCw className="w-4 h-4 text-[#D99B26]" />
            Metadata & Cover Sync
          </h2>
          <p className="text-xs text-[#98A2B3] max-w-2xl leading-relaxed">
            Fetch missing cover artwork and catalog details for imported items through Cache&apos;s server proxy. Requests are automatically paced and backed off on HTTP 429 rate limits to keep external providers happy.
          </p>
        </div>

        <div className="text-right font-mono tabular-nums text-xs shrink-0 space-y-0.5">
          <p className="text-[#F1F3F5]">
            {coverage.missingCover.toLocaleString()} missing covers
          </p>
          <p className="text-[#98A2B3]">
            {coverage.missingAny.toLocaleString()} of {coverage.total.toLocaleString()} need metadata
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
            {(['comics', 'books', 'movies', 'music', 'games'] as CollectionType[]).map((t) => (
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

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[#98A2B3]">
          {running ? (
            <span className="inline-flex items-center gap-2 text-[#E6AC3C]">
              <Loader2 className={`w-3.5 h-3.5 ${paused ? '' : 'animate-spin'}`} />
              {paused ? 'Paused' : `Syncing: ${currentTitle || '…'}`}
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
          ) : (
            preSkippedCount > 0
              ? `All ${preSkippedCount.toLocaleString()} matching items are already complete — nothing to sync.`
              : 'All items matching the current filter already have covers and metadata.'
          )}
        </p>

        {canEdit && (
          <div className="flex items-center gap-2">
            {running ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = !pausedRef.current;
                    pausedRef.current = next;
                    setPaused(next);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                >
                  {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {paused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-rose-400 hover:border-rose-400 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={queuePreview.length === 0}
                onClick={() =>
                  void runSync(
                    partition.eligible,
                    mergeMode,
                    pacing,
                    batchCap === 0 ? null : batchCap,
                    preSkippedCount
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Sync Now ({queuePreview.length.toLocaleString()})
              </button>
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
        <div className="divide-y divide-[#1E232C] border border-[#252B36] rounded-lg bg-[#0D0F12] max-h-52 overflow-y-auto">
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
