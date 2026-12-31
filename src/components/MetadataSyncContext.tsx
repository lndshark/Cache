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
  BookCoverSource,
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
import {
  dismissBackgroundSyncNotice,
  fetchBackgroundSyncStatus,
  pauseBackgroundSync,
  resumeBackgroundSync,
  ServerSyncSnapshot,
  startBackgroundSync,
  stopBackgroundSync,
} from '../lib/localSqlClient';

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
  bookSource: BookCoverSource;
  setBookSource: (val: BookCoverSource) => void;

  partition: SyncCandidatePartition;
  coverage: { missingCover: number; missingAny: number; synced: number; total: number };
  comicVineQuota: ComicVineQuotaSnapshot | null;

  running: boolean;
  paused: boolean;
  serverBacked: boolean;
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
  isSqlMode?: boolean;
  onSaveItem: (item: CollectionItem, isNew: boolean) => Promise<void>;
  onRefreshVault?: () => Promise<void>;
  children: ReactNode;
}

/**
 * Sleeps using a real wall-clock deadline (`Date.now()`) and an inline Web Worker
 * timer when available so background browser tabs cannot freeze cooldowns or sync loops.
 */
function sleepWallClock(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted || ms <= 0) {
      resolve();
      return;
    }

    let settled = false;
    let worker: Worker | null = null;
    let workerUrl: string | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        worker = null;
      }
      if (workerUrl) {
        try {
          URL.revokeObjectURL(workerUrl);
        } catch {
          // ignore
        }
        workerUrl = null;
      }
      signal?.removeEventListener('abort', finish);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onWake);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onWake);
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const targetMs = Date.now() + ms;
    const onWake = () => {
      if (Date.now() >= targetMs) {
        finish();
      }
    };

    signal?.addEventListener('abort', finish, { once: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onWake);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onWake);
    }

    // Always attach a regular timer as a safety net
    fallbackTimer = setTimeout(finish, ms);

    // Also schedule via an inline Worker so Chrome/Safari tab throttling does not stall waits
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      try {
        const blob = new Blob([`setTimeout(function(){postMessage(1);},${Math.max(1, Math.round(ms))});`], {
          type: 'application/javascript',
        });
        workerUrl = URL.createObjectURL(blob);
        worker = new Worker(workerUrl);
        worker.onmessage = finish;
        worker.onerror = () => {
          // Fallback timer already active
        };
      } catch {
        // CSP or environment blocked blob Worker; fallback timer handles wake
      }
    }
  });
}

function formatWaitBannerText(kind: 'comicvine' | 'generic', remainingSeconds: number): string {
  return kind === 'comicvine'
    ? `Comic Vine limit reached — waiting ${formatWaitDuration(remainingSeconds)} and resuming automatically…`
    : `Rate limit active — waiting ${formatWaitDuration(remainingSeconds)} and continuing automatically…`;
}

export function MetadataSyncProvider({
  items,
  canEdit,
  sessionActive,
  isSqlMode = false,
  onSaveItem,
  onRefreshVault,
  children,
}: MetadataSyncProviderProps) {
  const [collectionFilter, setCollectionFilter] = useState<'all' | CollectionType>('all');
  const [scope, setScope] = useState<SyncScope>('missing_any');
  const [mergeMode, setMergeMode] = useState<SyncMergeMode>('fill_missing');
  const [pacing, setPacing] = useState<SyncPacing>('balanced');
  const [batchCap, setBatchCap] = useState<number>(50);
  const [excludeSynced, setExcludeSynced] = useState<boolean>(true);
  const [bookSource, setBookSource] = useState<BookCoverSource>('auto');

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

  // Wall-clock deadline for active cooldown display (never relies on counting ticks!)
  const waitStateRef = useRef<{ untilMs: number | null; kind: 'comicvine' | 'generic' }>({
    untilMs: null,
    kind: 'comicvine',
  });

  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);
  const runningRef = useRef(false);
  const itemsRef = useRef<CollectionItem[]>(items);
  const onSaveItemRef = useRef(onSaveItem);
  const onRefreshVaultRef = useRef(onRefreshVault);
  const pendingAutoSyncIdsRef = useRef<string[] | null>(null);
  const lastSeenRevisionRef = useRef<number>(-1);
  const lastVaultRefreshAtRef = useRef<number>(0);
  const wasServerRunningRef = useRef<boolean>(false);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    onSaveItemRef.current = onSaveItem;
  }, [onSaveItem]);

  useEffect(() => {
    onRefreshVaultRef.current = onRefreshVault;
  }, [onRefreshVault]);

  const updateWaitDisplayFromDeadline = useCallback(() => {
    const { untilMs, kind } = waitStateRef.current;
    if (!untilMs) return;
    const remSec = Math.ceil((untilMs - Date.now()) / 1000);
    if (remSec <= 0) {
      waitStateRef.current.untilMs = null;
      setWaitBanner('');
      return;
    }
    setWaitBanner(formatWaitBannerText(kind, remSec));
  }, []);

  // Recompute displayed countdown from real wall-clock `Date.now()` (never decrements a counter!)
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => {
      if (waitStateRef.current.untilMs) {
        updateWaitDisplayFromDeadline();
      }
    }, 1000);
    const onWake = () => {
      if (waitStateRef.current.untilMs) {
        updateWaitDisplayFromDeadline();
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [running, updateWaitDisplayFromDeadline]);

  const applyServerSnapshot = useCallback(
    (snap: ServerSyncSnapshot) => {
      const prevRunning = wasServerRunningRef.current;
      wasServerRunningRef.current = snap.running;
      runningRef.current = snap.running;
      pausedRef.current = snap.paused;

      setRunning(snap.running);
      setPaused(snap.paused);
      setCurrentTitle(snap.currentTitle);
      setStats(snap.stats);
      setLog(snap.log);
      setCompletedNotice(snap.completedNotice);

      if (snap.comicVineQuota) {
        setComicVineQuota(snap.comicVineQuota as ComicVineQuotaSnapshot);
      }

      if (snap.waitUntilMs && snap.waitUntilMs > Date.now()) {
        const isCv = snap.waitBanner.toLowerCase().includes('comic vine');
        waitStateRef.current = {
          untilMs: snap.waitUntilMs,
          kind: isCv ? 'comicvine' : 'generic',
        };
        updateWaitDisplayFromDeadline();
      } else {
        waitStateRef.current.untilMs = null;
        setWaitBanner(snap.waitBanner || '');
      }

      // Refresh vault items when server writes updates (throttled while actively syncing, immediate on finish)
      const revision = snap.updatedRevision;
      const shouldRefreshNow =
        lastSeenRevisionRef.current >= 0 &&
        revision > lastSeenRevisionRef.current &&
        (Date.now() - lastVaultRefreshAtRef.current >= 4000 || !snap.running || snap.paused);
      const justFinished = prevRunning && !snap.running && revision > lastSeenRevisionRef.current;

      if (lastSeenRevisionRef.current === -1) {
        lastSeenRevisionRef.current = revision;
      } else if (shouldRefreshNow || justFinished) {
        lastSeenRevisionRef.current = revision;
        lastVaultRefreshAtRef.current = Date.now();
        void onRefreshVaultRef.current?.();
      }
    },
    [updateWaitDisplayFromDeadline]
  );

  // SQL mode: connect immediately to server-side background sync & keep polling accurately
  useEffect(() => {
    if (!sessionActive || !isSqlMode) return;
    let active = true;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = (isRunningNow: boolean) => {
      if (!active) return;
      if (pollTimer !== null) clearTimeout(pollTimer);
      pollTimer = setTimeout(poll, isRunningNow ? 1500 : 12000);
    };

    const poll = async () => {
      if (!active) return;
      try {
        const snap = await fetchBackgroundSyncStatus();
        if (!active) return;
        applyServerSnapshot(snap);
        scheduleNext(snap.running);
      } catch {
        scheduleNext(runningRef.current);
      }
    };

    const onWake = () => {
      if (active && (!document.hidden || runningRef.current)) {
        void poll();
      }
    };

    void poll();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);

    return () => {
      active = false;
      if (pollTimer !== null) clearTimeout(pollTimer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [sessionActive, isSqlMode, applyServerSnapshot]);

  // Browser-vault mode: fetch Comic Vine hourly budget status once signed in
  useEffect(() => {
    if (!sessionActive || isSqlMode) return;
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
  }, [sessionActive, isSqlMode]);

  // Only abort the client-side browser loop on sign-out or unmount (never aborts server SQL sync!)
  useEffect(() => {
    if (!sessionActive && !isSqlMode && runningRef.current) {
      abortRef.current?.abort();
    }
  }, [sessionActive, isSqlMode]);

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

  // Client-side sync loop used ONLY for Browser Encrypted Vault (non-SQL) mode.
  // Uses real wall-clock deadlines + Web Worker timers so background tabs do not freeze cooldowns.
  const runBrowserSyncPool = useCallback(
    async (
      eligiblePool: CollectionItem[],
      activeMergeMode: SyncMergeMode,
      activePacing: SyncPacing,
      limitCount: number | null,
      initialPreSkipped: number,
      activeScope: SyncScope,
      activeExcludeSynced: boolean,
      activeBookSource: BookCoverSource = 'auto'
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
      waitStateRef.current.untilMs = null;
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

        const queuedItem = eligiblePool[i];
        const liveItem = itemsRef.current.find((x) => x.id === queuedItem.id);
        if (!liveItem || !needsMetadataSync(liveItem, activeScope, activeMergeMode, activeExcludeSynced)) {
          runtimeSkipped += 1;
          publishStats();
          continue;
        }

        setCurrentTitle(liveItem.title);
        waitStateRef.current.untilMs = null;
        setWaitBanner('');

        let lookupRes = await lookupMetadataWithBackoff(
          liveItem,
          controller.signal,
          (_secs, reason) => setWaitBanner(reason),
          liveItem.collectionType === 'books' ? { source: activeBookSource } : undefined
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
          const fallbackWaitSec = isComicVine
            ? Math.min(3600, Math.max(5, rawWait || 60 * Math.min(5, consecutiveRateLimits)))
            : Math.min(120, Math.max(10, rawWait || 10 * consecutiveRateLimits));
          const serverUntilMs = isComicVine ? lookupRes.comicVineQuota?.cooldownUntilMs : null;
          const deadlineMs =
            serverUntilMs && serverUntilMs > Date.now()
              ? Math.max(serverUntilMs, Date.now() + 1000)
              : Date.now() + fallbackWaitSec * 1000;

          waitStateRef.current = {
            untilMs: deadlineMs,
            kind: isComicVine ? 'comicvine' : 'generic',
          };
          updateWaitDisplayFromDeadline();

          // Sleep in wall-clock chunks using Web Worker timers so inactive tabs keep advancing accurately
          while (!controller.signal.aborted) {
            const remainingMs = deadlineMs - Date.now();
            if (remainingMs <= 0) break;
            await sleepWallClock(Math.min(1000, remainingMs), controller.signal);
          }

          waitStateRef.current.untilMs = null;
          setWaitBanner('');
          if (controller.signal.aborted) break;

          // If user manually paused during the cooldown, hold here until resumed (cooldown already elapsed in real time)
          while (pausedRef.current && !controller.signal.aborted) {
            await sleepAbortable(250, controller.signal);
          }
          if (controller.signal.aborted) break;

          lookupRes = await lookupMetadataWithBackoff(
            liveItem,
            controller.signal,
            (_secs, reason) => setWaitBanner(reason),
            liveItem.collectionType === 'books' ? { source: activeBookSource } : undefined
          );
          if (lookupRes.comicVineQuota) {
            setComicVineQuota((prev) => ({
              ...lookupRes.comicVineQuota!,
              configured: prev?.configured ?? true,
            }));
          }
        }

        waitStateRef.current.untilMs = null;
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
              if (!isItemMetadataSynced(liveItem) || (best.externalIdSource === 'Comic Vine' && best.externalId)) {
                try {
                  await onSaveItemRef.current(stampItemSynced(liveItem, best), false);
                } catch {
                  // Non-fatal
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
          await sleepWallClock(delayMs, controller.signal);
        }
      }

      const wasAborted = controller.signal.aborted;
      const finalTarget = !wasAborted && counted < batchGoal ? counted || batchGoal : batchGoal;
      publishStats(finalTarget);

      abortRef.current = null;
      pausedRef.current = false;
      runningRef.current = false;
      waitStateRef.current.untilMs = null;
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
    [pushLog, updateWaitDisplayFromDeadline]
  );

  const startSync = useCallback(async () => {
    if (!canEdit || runningRef.current) return;
    if (isSqlMode) {
      try {
        const res = await startBackgroundSync({
          collectionFilter,
          scope,
          mergeMode,
          pacing,
          batchCap: batchCap === 0 ? null : batchCap,
          excludeSynced,
          bookSource,
        });
        applyServerSnapshot(res.snapshot);
      } catch {
        setCompletedNotice('Could not start background metadata sync.');
      }
      return;
    }
    await runBrowserSyncPool(
      partition.eligible,
      mergeMode,
      pacing,
      batchCap === 0 ? null : batchCap,
      partition.skipped.length,
      scope,
      excludeSynced,
      bookSource
    );
  }, [
    canEdit,
    isSqlMode,
    collectionFilter,
    scope,
    mergeMode,
    pacing,
    batchCap,
    excludeSynced,
    bookSource,
    partition,
    applyServerSnapshot,
    runBrowserSyncPool,
  ]);

  const startRefreshAll = useCallback(async () => {
    if (!canEdit || runningRef.current) return;
    if (isSqlMode) {
      setScope('all');
      setMergeMode('overwrite');
      setExcludeSynced(false);
      setBatchCap(0);
      try {
        const res = await startBackgroundSync({
          collectionFilter,
          scope: 'all',
          mergeMode: 'overwrite',
          pacing,
          batchCap: null,
          excludeSynced: false,
          bookSource,
        });
        applyServerSnapshot(res.snapshot);
      } catch {
        setCompletedNotice('Could not start Refresh All sync.');
      }
      return;
    }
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
    await runBrowserSyncPool(
      refreshPart.eligible,
      'overwrite',
      pacing,
      null,
      refreshPart.skipped.length,
      'all',
      false,
      bookSource
    );
  }, [canEdit, isSqlMode, collectionFilter, pacing, bookSource, applyServerSnapshot, runBrowserSyncPool]);

  const startAutoSync = useCallback(
    (itemIds: string[]) => {
      if (!canEdit || itemIds.length === 0) return;
      if (isSqlMode) {
        window.setTimeout(() => {
          void startBackgroundSync({
            collectionFilter: 'all',
            scope: 'missing_any',
            mergeMode: 'fill_missing',
            pacing: 'balanced',
            batchCap: null,
            excludeSynced: true,
            onlyIds: itemIds,
          })
            .then((res) => applyServerSnapshot(res.snapshot))
            .catch(() => {
              // Non-fatal
            });
        }, 300);
        return;
      }
      if (runningRef.current) {
        pendingAutoSyncIdsRef.current = Array.from(
          new Set([...(pendingAutoSyncIdsRef.current || []), ...itemIds])
        );
        return;
      }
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
        void runBrowserSyncPool(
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
    [canEdit, isSqlMode, applyServerSnapshot, runBrowserSyncPool]
  );

  // Browser mode only: drain any newly imported items queued while a sync was running
  useEffect(() => {
    if (isSqlMode || running || !canEdit || !pendingAutoSyncIdsRef.current?.length) return;
    const queued = pendingAutoSyncIdsRef.current;
    pendingAutoSyncIdsRef.current = null;
    startAutoSync(queued);
  }, [isSqlMode, running, canEdit, startAutoSync]);

  const togglePause = useCallback(() => {
    if (isSqlMode) {
      const action = pausedRef.current ? resumeBackgroundSync() : pauseBackgroundSync();
      void action.then(applyServerSnapshot).catch(() => {});
      return;
    }
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
  }, [isSqlMode, applyServerSnapshot]);

  const stopSync = useCallback(() => {
    if (isSqlMode) {
      void stopBackgroundSync().then(applyServerSnapshot).catch(() => {});
      return;
    }
    abortRef.current?.abort();
  }, [isSqlMode, applyServerSnapshot]);

  const dismissNotice = useCallback(() => {
    setCompletedNotice('');
    if (isSqlMode) {
      void dismissBackgroundSyncNotice().then(applyServerSnapshot).catch(() => {});
    }
  }, [isSqlMode, applyServerSnapshot]);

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
      bookSource,
      setBookSource,
      partition,
      coverage,
      comicVineQuota,
      running,
      paused,
      serverBacked: isSqlMode,
      currentTitle,
      waitBanner,
      stats,
      pct,
      log,
      completedNotice,
      dismissCompletedNotice: dismissNotice,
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
      bookSource,
      partition,
      coverage,
      comicVineQuota,
      running,
      paused,
      isSqlMode,
      currentTitle,
      waitBanner,
      stats,
      pct,
      log,
      completedNotice,
      dismissNotice,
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
