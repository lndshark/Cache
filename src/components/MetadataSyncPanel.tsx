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
  filterSyncCandidates,
  lookupMetadataWithBackoff,
  mergeCandidateIntoItem,
  needsMetadataSync,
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
  status: 'updated' | 'unchanged' | 'no_match' | 'error';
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
    done: 0,
    total: 0,
    updated: 0,
    unchanged: 0,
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

  const queuePreview = useMemo(
    () =>
      filterSyncCandidates(
        items,
        collectionFilter,
        scope,
        batchCap === 0 ? null : batchCap
      ),
    [items, collectionFilter, scope, batchCap]
  );

  const totalMatching = useMemo(
    () => filterSyncCandidates(items, collectionFilter, scope, null).length,
    [items, collectionFilter, scope]
  );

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

  const runSync = async (targets: CollectionItem[], activeMergeMode: SyncMergeMode, activePacing: SyncPacing) => {
    if (targets.length === 0 || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    pausedRef.current = false;
    setPaused(false);
    setRunning(true);
    setWaitBanner('');
    setLog([]);
    setStats({
      done: 0,
      total: targets.length,
      updated: 0,
      unchanged: 0,
      noMatch: 0,
      errors: 0,
    });

    const delayMs = SYNC_PACING_MS[activePacing];

    for (let i = 0; i < targets.length; i++) {
      if (controller.signal.aborted) break;

      while (pausedRef.current && !controller.signal.aborted) {
        await sleepAbortable(250, controller.signal);
      }
      if (controller.signal.aborted) break;

      const item = targets[i];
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
        setStats((s) => ({ ...s, done: i + 1, errors: s.errors + 1 }));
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
        setStats((s) => ({ ...s, done: i + 1, errors: s.errors + 1 }));
        pushLog({
          id: `${item.id}-${i}`,
          title: item.title,
          status: 'error',
          detail: res.error || 'Lookup error',
        });
      } else if (res.candidates.length === 0) {
        setStats((s) => ({ ...s, done: i + 1, noMatch: s.noMatch + 1 }));
        pushLog({
          id: `${item.id}-${i}`,
          title: item.title,
          status: 'no_match',
          detail: 'No match found',
        });
      } else {
        // Prefer first candidate that includes cover artwork when missing cover
        const best =
          (!item.coverUrl?.trim() && res.candidates.find((c) => Boolean(c.coverUrl?.trim()))) ||
          res.candidates[0];
        const { updatedItem, changedFields } = mergeCandidateIntoItem(
          item,
          best,
          activeMergeMode
        );
        if (changedFields.length > 0) {
          try {
            await onSaveItem(updatedItem, false);
            setStats((s) => ({ ...s, done: i + 1, updated: s.updated + 1 }));
            pushLog({
              id: `${item.id}-${i}`,
              title: item.title,
              status: 'updated',
              detail: `Updated ${changedFields.join(', ')}`,
            });
          } catch {
            setStats((s) => ({ ...s, done: i + 1, errors: s.errors + 1 }));
            pushLog({
              id: `${item.id}-${i}`,
              title: item.title,
              status: 'error',
              detail: 'Could not save update',
            });
          }
        } else {
          setStats((s) => ({ ...s, done: i + 1, unchanged: s.unchanged + 1 }));
          pushLog({
            id: `${item.id}-${i}`,
            title: item.title,
            status: 'unchanged',
            detail: 'Already up to date',
          });
        }
      }

      if (i < targets.length - 1 && !controller.signal.aborted) {
        await sleepAbortable(delayMs, controller.signal);
      }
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
    const targets = filterSyncCandidates(items, 'all', 'missing_any', null, idSet);
    if (targets.length === 0) return;
    lastHandledTokenRef.current = autoSyncRequest.token;
    onAutoSyncHandled?.();
    void runSync(targets, 'fill_missing', 'balanced');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSyncRequest, items, canEdit, running]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const pct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;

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
              {totalMatching > queuePreview.length
                ? ` · ${totalMatching.toLocaleString()} total match filter`
                : ''}
            </span>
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
                onClick={() => void runSync(queuePreview, mergeMode, pacing)}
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
      {stats.total > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-[#252B36]">
          <div className="h-1.5 w-full rounded-full bg-[#0D0F12] overflow-hidden">
            <div
              className="h-full bg-[#D99B26] transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#98A2B3]">
            <span>
              {stats.done.toLocaleString()} / {stats.total.toLocaleString()} ({pct}%)
            </span>
            <span className="flex flex-wrap items-center gap-3">
              <span className="text-emerald-400">{stats.updated} updated</span>
              <span>{stats.unchanged} unchanged</span>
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
