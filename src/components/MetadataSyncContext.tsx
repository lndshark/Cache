import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CollectionItem, CollectionType } from '../types';
import {
  ComicVineQuotaSnapshot,
  formatWaitDuration,
  isItemMetadataSynced,
  lookupMetadataWithBackoff,
  mergeCandidateIntoItem,
  needsMetadataSync,
  partitionSyncCandidates,
  pickBestSyncCandidate,
  sleepAbortable,
  stampItemSynced,
  SYNC_PACING_MS,
  SyncCandidatePartition,
  SyncMergeMode,
  SyncPacing,
  SyncScope,
} from '../lib/metadataSync';

export interface SyncLogEntry {
  id: string;
  title: string;
  status: 'updated' | 'skipped' | 'no_match' | 'error';
  detail: string;
}

export interface SyncStats {
  counted: number;
  target: number;
  updated: number;
  skipped: number;
  preSkipped: number;
  noMatch: number;
  errors: number;
}

interface MetadataSyncContextValue {
  collectionFilter: 'all' | CollectionType;
  setCollectionFilter: (val: 'all' | CollectionType) => void;
  scope: SyncScope;
  setScope: (val: SyncScope) => void;
  mergeMode: SyncMergeMode;
  setMergeMode: (val: SyncMergeMode) => void;
  pacing: SyncPacing;
  setPacing: (val: SyncPacing) => void;
  batchCap: number;
  setBatchCap: (val: number) => void;
  excludeSynced: boolean;
  setExcludeSynced: (val: boolean) => void;

  partition: SyncCandidatePartition;
  coverage: { missingCover: number; missingAny: number; synced: number; total: number };
  comicVineQuota: ComicVineQuotaSnapshot | null;

  running: boolean;
  paused: boolean;
  currentTitle: string;
  waitBanner: string;
  stats: SyncStats;
  pct: number;
  log: SyncLogEntry[];
  completedNotice: string;
  dismissCompletedNotice: () => void;

  startSync: () => Promise<void>;
  startRefreshAll: () => Promise<void>;
  startAutoSync: (itemIds: string[]) => void;
  togglePause: () => void;
  stopSync: () => void;
}

const MetadataSyncContext = createContext<MetadataSyncContextValue | null>(null);

interface MetadataSyncProviderProps {
  items: CollectionItem[];
  canEdit: boolean;
  sessionActive: boolean;
  onSaveItem: (item: CollectionItem, isNew: boolean) => Promise<void>;
  children: ReactNode;
}

export function MetadataSyncProvider({
  items,
  canEdit,
  sessionActive,
  onSaveItem,
  children,
}: MetadataSyncProviderProps) {
  const [collectionFilter, setCollectionFilter] = useState<'all' | CollectionType>('all');
  const [scope, setScope] = useState<SyncScope>('missing_any');
  const [mergeMode, setMergeMode] = useState<SyncMergeMode>('fill_missing');
  const [pacing, setPacing] = useState<SyncPacing>('balanced');
  const [batchCap, setBatchCap] = useState<number>(50);
  const [excludeSynced, setExcludeSynced] = useState<boolean>(true);

  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [currentTitle, setCurrentTitle] = useState('');
  const [waitBanner, setWaitBanner] = useState('');
  const [completedNotice, setCompletedNotice] = useState('');
  const [stats, setStats] = useState<SyncStats>({
    counted: 0,
    target: 0,
    updated: 0,
    skipped: 0,
    preSkipped: 0,
    noMatch: 0,
    errors: 0,
  });
  const [log, setLog] = useState<SyncLogEntry[]>([]);
  const [comicVineQuota, setComicVineQuota] = useState<ComicVineQuotaSnapshot | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);
  const runningRef = useRef(false);
  const itemsRef = useRef<CollectionItem[]>(items);
  const onSaveItemRef = useRef(onSaveItem);
  const pendingAutoSyncIdsRef = useRef<string[] | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    onSaveItemRef.current = onSaveItem;
  }, [onSaveItem]);

  // Fetch Comic Vine hourly budget status once signed in
  useEffect(() => {
    if (!sessionActive) return;
    let active = true;
    fetch('/api/metadata/comicvine/quota')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && data.resources) {
          setComicVineQuota(data as ComicVineQuotaSnapshot);
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, [sessionActive]);

  // Stop background sync cleanly only on sign-out or full page unload
  useEffect(() => {
    if (!sessionActive && runningRef.current) {
      abortRef.current?.abort();
    }
  }, [sessionActive]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const coverage = useMemo(() => {
    const missingCover = items.filter((i) => !i.coverUrl?.trim()).length;
    const missingAny = items.filter((i) => needsMetadataSync(i, 'missing_any', 'fill_missing', false)).length;
    const synced = items.filter((i) => isItemMetadataSynced(i)).length;
    return { missingCover, missingAny, synced, total: items.length };
  }, [items]);

  const partition = useMemo(
    () =>
      partitionSyncCandidates(
        items,
        collectionFilter,
        scope,
        mergeMode,
        batchCap === 0 ? null : batchCap,
        null,
        excludeSynced
      ),
    [items, collectionFilter, scope, mergeMode, batchCap, excludeSynced]
  );

  const pushLog = useCallback((entry: SyncLogEntry) => {
    setLog((prev) => [entry, ...prev].slice(0, 20));
  }, []);

  const runSyncPool = useCallback(
    async (
      eligiblePool: CollectionItem[],
      activeMergeMode: SyncMergeMode,
      activePacing: SyncPacing,
      limitCount: number | null,
      initialPreSkipped: number,
      activeScope: SyncScope,
      activeExcludeSynced: boolean
    ) => {
      if (eligiblePool.length === 0 || runningRef.current) return;

      const batchGoal =
        limitCount && limitCount > 0
          ? Math.min(limitCount, eligiblePool.length)
          : eligiblePool.length;
      const controller = new AbortController();
      abortRef.current = controller;
      pausedRef.current = false;
      runningRef.current = true;
      setPaused(false);
      setRunning(true);
      setWaitBanner('');
      setCompletedNotice('');
      setLog([]);

      let counted = 0;
      let updated = 0;
      let runtimeSkipped = 0;
      let noMatch = 0;
      let errors = 0;
      let consecutiveRateLimits = 0;

      const publishStats = (targetVal = batchGoal) => {
        setStats({
          counted,
          target: targetVal,
          updated,
          skipped: initialPreSkipped + runtimeSkipped,
          preSkipped: initialPreSkipped,
          noMatch,
          errors,
        });
      };

      publishStats(batchGoal);
      const delayMs = SYNC_PACING_MS[activePacing];

      for (let i = 0; i < eligiblePool.length; i++) {
        if (counted >= batchGoal) break;
        if (controller.signal.aborted) break;

        while (pausedRef.current && !controller.signal.aborted) {
          await sleepAbortable(250, controller.signal);
        }
        if (controller.signal.aborted) break;

        // Re-read the latest version of the item in case user edited/deleted it mid-sync
        const queuedItem = eligiblePool[i];
        const liveItem = itemsRef.current.find((x) => x.id === queuedItem.id);
        if (!liveItem || !needsMetadataSync(liveItem, activeScope, activeMergeMode, activeExcludeSynced)) {
          runtimeSkipped += 1;
          publishStats();
          continue;
        }

        setCurrentTitle(liveItem.title);
        setWaitBanner('');

        // Keep retrying on HTTP 429 / Comic Vine hourly limits until quota resets or user pauses/stops
        let lookupRes = await lookupMetadataWithBackoff(
          liveItem,
          controller.signal,
          (_secs, reason) => setWaitBanner(reason)
        );
        if (lookupRes.comicVineQuota) {
          setComicVineQuota((prev) => ({
            ...lookupRes.comicVineQuota!,
            configured: prev?.configured ?? true,
          }));
        }
        while (lookupRes.status === 'rate_limited' && !controller.signal.aborted) {
          consecutiveRateLimits += 1;
          const isComicVine = lookupRes.provider === 'comicvine';
          const rawWait = lookupRes.retryAfterSeconds;
          const waitSec = isComicVine
            ? Math.min(3600, Math.max(5, rawWait || 60 * Math.min(5, consecutiveRateLimits)))
            : Math.min(120, Math.max(10, rawWait || 10 * consecutiveRateLimits));
          for (let rem = waitSec; rem > 0 && !controller.signal.aborted; rem--) {
            while (pausedRef.current && !controller.signal.aborted) {
              await sleepAbortable(250, controller.signal);
            }
            if (controller.signal.aborted) break;
            setWaitBanner(
              isComicVine
                ? `Comic Vine limit reached — waiting ${formatWaitDuration(rem)} and resuming automatically…`
                : `Rate limit active — waiting ${formatWaitDuration(rem)} and continuing automatically…`
            );
            await sleepAbortable(1000, controller.signal);
          }
          if (controller.signal.aborted) break;
          while (pausedRef.current && !controller.signal.aborted) {
            await sleepAbortable(250, controller.signal);
          }
          if (controller.signal.aborted) break;
          setWaitBanner('');
          lookupRes = await lookupMetadataWithBackoff(
            liveItem,
            controller.signal,
            (_secs, reason) => setWaitBanner(reason)
          );
          if (lookupRes.comicVineQuota) {
            setComicVineQuota((prev) => ({
              ...lookupRes.comicVineQuota!,
              configured: prev?.configured ?? true,
            }));
          }
        }

        setWaitBanner('');
        if (controller.signal.aborted) break;
        consecutiveRateLimits = 0;

        if (lookupRes.status === 'error') {
          counted += 1;
          errors += 1;
          pushLog({
            id: `${liveItem.id}-${i}`,
            title: liveItem.title,
            status: 'error',
            detail: lookupRes.error || 'Lookup error',
          });
        } else if (lookupRes.candidates.length === 0) {
          counted += 1;
          noMatch += 1;
          pushLog({
            id: `${liveItem.id}-${i}`,
            title: liveItem.title,
            status: 'no_match',
            detail: 'No match found',
          });
        } else {
          const best = pickBestSyncCandidate(liveItem, lookupRes.candidates);
          if (!best) {
            counted += 1;
            noMatch += 1;
            pushLog({
              id: `${liveItem.id}-${i}`,
              title: liveItem.title,
              status: 'no_match',
              detail: 'No exact series/issue match',
            });
          } else {
            const { updatedItem, changedFields } = mergeCandidateIntoItem(
              liveItem,
              best,
              activeMergeMode
            );
            if (changedFields.length > 0) {
              try {
                await onSaveItemRef.current(updatedItem, false);
                counted += 1;
                updated += 1;
                pushLog({
                  id: `${liveItem.id}-${i}`,
                  title: liveItem.title,
                  status: 'updated',
                  detail: `Updated ${changedFields.join(', ')}`,
                });
              } catch {
                counted += 1;
                errors += 1;
                pushLog({
                  id: `${liveItem.id}-${i}`,
                  title: liveItem.title,
                  status: 'error',
                  detail: 'Could not save update',
                });
              }
            } else {
              // Item already matches catalog — stamp as synced so future batch syncs skip it
              if (!isItemMetadataSynced(liveItem) || (best.externalIdSource === 'Comic Vine' && best.externalId)) {
                try {
                  await onSaveItemRef.current(stampItemSynced(liveItem, best), false);
                } catch {
                  // Non-fatal: still count as skipped
                }
              }
              runtimeSkipped += 1;
              pushLog({
                id: `${liveItem.id}-${i}`,
                title: liveItem.title,
                status: 'skipped',
                detail: 'Flagged synced (no update needed)',
              });
            }
          }
        }

        publishStats();

        if (counted < batchGoal && i < eligiblePool.length - 1 && !controller.signal.aborted) {
          await sleepAbortable(delayMs, controller.signal);
        }
      }

      const wasAborted = controller.signal.aborted;
      const finalTarget = !wasAborted && counted < batchGoal ? counted || batchGoal : batchGoal;
      publishStats(finalTarget);

      abortRef.current = null;
      pausedRef.current = false;
      runningRef.current = false;
      setPaused(false);
      setRunning(false);
      setCurrentTitle('');
      setWaitBanner('');

      if (wasAborted) {
        setCompletedNotice(
          `Metadata sync stopped — ${updated} updated, ${initialPreSkipped + runtimeSkipped} skipped.`
        );
      } else {
        setCompletedNotice(
          `Metadata sync complete — ${updated} updated, ${initialPreSkipped + runtimeSkipped} skipped, ${noMatch} no match${
            errors > 0 ? `, ${errors} errors` : ''
          }.`
        );
      }
    },
    [pushLog]
  );

  const startSync = useCallback(async () => {
    if (!canEdit || runningRef.current) return;
    await runSyncPool(
      partition.eligible,
      mergeMode,
      pacing,
      batchCap === 0 ? null : batchCap,
      partition.skipped.length,
      scope,
      excludeSynced
    );
  }, [canEdit, partition, mergeMode, pacing, batchCap, scope, excludeSynced, runSyncPool]);

  const startRefreshAll = useCallback(async () => {
    if (!canEdit || runningRef.current) return;
    const refreshPart = partitionSyncCandidates(
      itemsRef.current,
      collectionFilter,
      'all',
      'overwrite',
      null,
      null,
      false
    );
    if (refreshPart.eligible.length === 0) return;
    setScope('all');
    setMergeMode('overwrite');
    setExcludeSynced(false);
    setBatchCap(0);
    await runSyncPool(
      refreshPart.eligible,
      'overwrite',
      pacing,
      null,
      refreshPart.skipped.length,
      'all',
      false
    );
  }, [canEdit, collectionFilter, pacing, runSyncPool]);

  const startAutoSync = useCallback(
    (itemIds: string[]) => {
      if (!canEdit || itemIds.length === 0) return;
      if (runningRef.current) {
        pendingAutoSyncIdsRef.current = Array.from(
          new Set([...(pendingAutoSyncIdsRef.current || []), ...itemIds])
        );
        return;
      }
      // Defer one tick so newly imported items finish landing in React state
      window.setTimeout(() => {
        const idSet = new Set(itemIds);
        const autoPart = partitionSyncCandidates(
          itemsRef.current,
          'all',
          'missing_any',
          'fill_missing',
          null,
          idSet,
          true
        );
        if (autoPart.eligible.length === 0) return;
        void runSyncPool(
          autoPart.eligible,
          'fill_missing',
          'balanced',
          null,
          autoPart.skipped.length,
          'missing_any',
          true
        );
      }, 250);
    },
    [canEdit, runSyncPool]
  );

  // If items were imported while a sync was already running, run them automatically once current sync finishes
  useEffect(() => {
    if (running || !canEdit || !pendingAutoSyncIdsRef.current?.length) return;
    const queued = pendingAutoSyncIdsRef.current;
    pendingAutoSyncIdsRef.current = null;
    startAutoSync(queued);
  }, [running, canEdit, startAutoSync]);

  const togglePause = useCallback(() => {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
  }, []);

  const stopSync = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const pct =
    stats.target > 0 ? Math.min(100, Math.round((stats.counted / stats.target) * 100)) : 0;

  const value = useMemo<MetadataSyncContextValue>(
    () => ({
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
      completedNotice,
      dismissCompletedNotice: () => setCompletedNotice(''),
      startSync,
      startRefreshAll,
      startAutoSync,
      togglePause,
      stopSync,
    }),
    [
      collectionFilter,
      scope,
      mergeMode,
      pacing,
      batchCap,
      excludeSynced,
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
      completedNotice,
      startSync,
      startRefreshAll,
      startAutoSync,
      togglePause,
      stopSync,
    ]
  );

  return (
    <MetadataSyncContext.Provider value={value}>{children}</MetadataSyncContext.Provider>
  );
}

export function useMetadataSync(): MetadataSyncContextValue {
  const ctx = useContext(MetadataSyncContext);
  if (!ctx) {
    throw new Error('useMetadataSync must be used inside MetadataSyncProvider');
  }
  return ctx;
}
