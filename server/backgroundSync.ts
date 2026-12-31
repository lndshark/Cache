import crypto from 'crypto';
import type { CollectionItem, CollectionType, MetadataCandidate } from '../src/types.ts';
import {
  ComicVineQuotaSnapshot,
  formatWaitDuration,
  isItemMetadataSynced,
  mergeCandidateIntoItem,
  needsMetadataSync,
  partitionSyncCandidates,
  pickBestSyncCandidate,
  stampItemSynced,
  SYNC_PACING_MS,
  SyncMergeMode,
  SyncPacing,
  BookCoverSource,
  SyncScope,
} from '../src/lib/metadataSync.ts';
import { storageManager } from './db.ts';
import { ComicVineRateLimitError, defaultComicVineLimiter } from './comicVineLimiter.ts';

export interface BackgroundSyncLogEntry {
  id: string;
  title: string;
  status: 'updated' | 'skipped' | 'no_match' | 'error';
  detail: string;
}

export interface BackgroundSyncStats {
  counted: number;
  target: number;
  updated: number;
  skipped: number;
  preSkipped: number;
  noMatch: number;
  errors: number;
}

export interface BackgroundSyncStartOptions {
  familyId: string;
  collectionFilter: 'all' | CollectionType;
  scope: SyncScope;
  mergeMode: SyncMergeMode;
  pacing: SyncPacing;
  batchCap: number | null;
  excludeSynced: boolean;
  bookSource?: BookCoverSource;
  onlyIds?: string[] | null;
}

export interface BackgroundSyncSnapshot {
  running: boolean;
  paused: boolean;
  currentTitle: string;
  waitBanner: string;
  waitUntilMs: number | null;
  waitRemainingSeconds: number;
  stats: BackgroundSyncStats;
  log: BackgroundSyncLogEntry[];
  completedNotice: string;
  comicVineQuota: ComicVineQuotaSnapshot & { configured: boolean };
  updatedRevision: number;
  version: number;
}

export interface LookupHandlerResult {
  candidates: MetadataCandidate[];
  rateLimited?: {
    provider?: string;
    retryAfterSeconds: number;
    message?: string;
  };
  error?: string;
}

export type ServerItemLookupFn = (
  item: CollectionItem,
  options?: { bookSource?: BookCoverSource }
) => Promise<LookupHandlerResult>;

interface FamilySyncState {
  running: boolean;
  paused: boolean;
  stopRequested: boolean;
  currentTitle: string;
  waitReasonPrefix: 'comicvine' | 'generic' | null;
  waitUntilMs: number | null;
  stats: BackgroundSyncStats;
  log: BackgroundSyncLogEntry[];
  completedNotice: string;
  updatedRevision: number;
  version: number;
  pendingAutoIds: Set<string>;
  taskPromise: Promise<void> | null;
  wakeWaiters: Set<() => void>;
}

const MAX_LOG_ENTRIES = 25;

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

const LOCAL_UPLOAD_RE = /^\/api\/uploads\/cover_[a-f0-9]{24,64}\.(?:jpg|jpeg|png|webp|gif)$/;

function cleanCoverUrl(val: unknown): string {
  const s = cleanStr(val, 580);
  if (!s) return '';
  if (s.startsWith('/src/assets/') || s.startsWith('/assets/')) return s;
  if (LOCAL_UPLOAD_RE.test(s)) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function cleanCustomFields(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 20)) {
    const key = k.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64);
    if (!key) continue;
    if (typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else if (key === 'sourceUrl') {
      const rawUrl = cleanStr(v, 580);
      if (rawUrl) {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            parsed.protocol = 'https:';
            out[key] = parsed.toString();
          }
        } catch {
          // ignore invalid URL
        }
      }
    } else if (key === 'backCoverUrl') {
      const cleaned = cleanCoverUrl(v);
      if (cleaned) out[key] = cleaned;
    } else {
      out[key] = cleanStr(String(v ?? ''), 240);
    }
  }
  return out;
}

function mapRowToItem(row: Record<string, unknown>): CollectionItem {
  let tags: string[] = [];
  let customFields: Record<string, string | number | boolean> = {};
  try {
    const t = JSON.parse(String(row.tags_json || '[]'));
    if (Array.isArray(t)) tags = t.map(String);
  } catch {
    tags = [];
  }
  try {
    const cf = JSON.parse(String(row.custom_fields_json || '{}'));
    if (cf && typeof cf === 'object' && !Array.isArray(cf)) customFields = cf;
  } catch {
    customFields = {};
  }

  return {
    id: String(row.id),
    familyId: String(row.family_id),
    ownerId: String(row.owner_id),
    collectionType: String(row.collection_type) as CollectionType,
    title: String(row.title),
    subtitle: String(row.subtitle || ''),
    creator: String(row.creator || ''),
    publisher: String(row.publisher || ''),
    releaseYear: Number(row.release_year || 0),
    barcode: String(row.barcode || ''),
    format: String(row.format || ''),
    genre: String(row.genre || ''),
    condition: String(row.item_condition || 'near_mint') as CollectionItem['condition'],
    status: String(row.status || 'owned') as CollectionItem['status'],
    location: String(row.location || ''),
    purchasePrice: Number(row.purchase_price || 0),
    currentValue: Number(row.current_value || 0),
    purchaseDate: String(row.purchase_date || ''),
    rating: Number(row.rating || 0),
    coverUrl: String(row.cover_url || ''),
    notes: String(row.notes || ''),
    quantity: Number(row.quantity || 1),
    tags,
    customFields,
    loanedTo: String(row.loaned_to || ''),
    loanDate: String(row.loan_date || ''),
    loanDueDate: String(row.loan_due_date || ''),
    metadataSource: String(row.metadata_source || 'Manual Entry'),
    encryptedPrivateNotes: String(row.encrypted_private_notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function emptyStats(): BackgroundSyncStats {
  return {
    counted: 0,
    target: 0,
    updated: 0,
    skipped: 0,
    preSkipped: 0,
    noMatch: 0,
    errors: 0,
  };
}

export class BackgroundSyncManager {
  private readonly states = new Map<string, FamilySyncState>();
  private readonly lookupFn: ServerItemLookupFn;
  private readonly isComicVineConfiguredFn: () => Promise<boolean>;

  constructor(
    lookupFn: ServerItemLookupFn,
    isComicVineConfiguredFn: () => Promise<boolean>
  ) {
    this.lookupFn = lookupFn;
    this.isComicVineConfiguredFn = isComicVineConfiguredFn;
  }

  private getState(familyId: string): FamilySyncState {
    let state = this.states.get(familyId);
    if (!state) {
      state = {
        running: false,
        paused: false,
        stopRequested: false,
        currentTitle: '',
        waitReasonPrefix: null,
        waitUntilMs: null,
        stats: emptyStats(),
        log: [],
        completedNotice: '',
        updatedRevision: 0,
        version: 0,
        pendingAutoIds: new Set(),
        taskPromise: null,
        wakeWaiters: new Set(),
      };
      this.states.set(familyId, state);
    }
    return state;
  }

  private wakeState(state: FamilySyncState): void {
    for (const fn of Array.from(state.wakeWaiters)) {
      fn();
    }
    state.wakeWaiters.clear();
  }

  private sleepInterruptible(state: FamilySyncState, ms: number): Promise<void> {
    if (ms <= 0 || state.stopRequested) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        state.wakeWaiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      state.wakeWaiters.add(done);
    });
  }

  private buildWaitBanner(state: FamilySyncState, nowMs = Date.now()): {
    banner: string;
    remainingSeconds: number;
  } {
    if (!state.waitUntilMs || state.waitUntilMs <= nowMs) {
      return { banner: '', remainingSeconds: 0 };
    }
    const remainingSeconds = Math.max(1, Math.ceil((state.waitUntilMs - nowMs) / 1000));
    const banner =
      state.waitReasonPrefix === 'comicvine'
        ? `Comic Vine limit reached — waiting ${formatWaitDuration(remainingSeconds)} and resuming automatically…`
        : `Rate limit active — waiting ${formatWaitDuration(remainingSeconds)} and continuing automatically…`;
    return { banner, remainingSeconds };
  }

  private pushLog(state: FamilySyncState, entry: BackgroundSyncLogEntry): void {
    state.log = [entry, ...state.log].slice(0, MAX_LOG_ENTRIES);
    state.version += 1;
  }

  public async getStatus(familyId: string): Promise<BackgroundSyncSnapshot> {
    const state = this.getState(familyId);
    const configured = await this.isComicVineConfiguredFn().catch(() => false);
    const quota = defaultComicVineLimiter.getQuotaSnapshot();
    const { banner, remainingSeconds } = this.buildWaitBanner(state);

    return {
      running: state.running,
      paused: state.paused,
      currentTitle: state.currentTitle,
      waitBanner: banner,
      waitUntilMs: state.waitUntilMs && state.waitUntilMs > Date.now() ? state.waitUntilMs : null,
      waitRemainingSeconds: remainingSeconds,
      stats: { ...state.stats },
      log: state.log.slice(),
      completedNotice: state.completedNotice,
      comicVineQuota: {
        configured,
        ...quota,
      },
      updatedRevision: state.updatedRevision,
      version: state.version,
    };
  }

  public async start(options: BackgroundSyncStartOptions): Promise<{
    started: boolean;
    queued: number;
    snapshot: BackgroundSyncSnapshot;
  }> {
    const state = this.getState(options.familyId);

    // If a sync is already running and this is a targeted auto-sync (e.g. post-CSV import),
    // queue those item IDs to run automatically right after the current run finishes.
    if (state.running) {
      if (options.onlyIds && options.onlyIds.length > 0) {
        for (const id of options.onlyIds) {
          state.pendingAutoIds.add(id);
        }
        state.version += 1;
      }
      return {
        started: false,
        queued: options.onlyIds?.length ?? 0,
        snapshot: await this.getStatus(options.familyId),
      };
    }

    const db = await storageManager.getAdapter();
    const rows = await db.all('SELECT * FROM items WHERE family_id = ? ORDER BY updated_at DESC LIMIT 25000', [
      options.familyId,
    ]);
    const items = rows.map(mapRowToItem);
    const onlySet = options.onlyIds && options.onlyIds.length > 0 ? new Set(options.onlyIds) : null;
    const part = partitionSyncCandidates(
      items,
      options.collectionFilter,
      options.scope,
      options.mergeMode,
      options.batchCap && options.batchCap > 0 ? options.batchCap : null,
      onlySet,
      options.excludeSynced
    );

    if (part.eligible.length === 0) {
      return {
        started: false,
        queued: 0,
        snapshot: await this.getStatus(options.familyId),
      };
    }

    const batchGoal =
      options.batchCap && options.batchCap > 0
        ? Math.min(options.batchCap, part.eligible.length)
        : part.eligible.length;

    state.running = true;
    state.paused = false;
    state.stopRequested = false;
    state.currentTitle = '';
    state.waitReasonPrefix = null;
    state.waitUntilMs = null;
    state.completedNotice = '';
    state.log = [];
    state.stats = {
      counted: 0,
      target: batchGoal,
      updated: 0,
      skipped: part.skipped.length,
      preSkipped: part.skipped.length,
      noMatch: 0,
      errors: 0,
    };
    state.version += 1;

    const runOptions: BackgroundSyncStartOptions = { ...options };
    state.taskPromise = this.executeJob(state, part.eligible, part.skipped.length, batchGoal, runOptions)
      .catch((err) => {
        console.error('[BackgroundSync] unexpected error:', err);
        state.running = false;
        state.paused = false;
        state.stopRequested = false;
        state.currentTitle = '';
        state.waitReasonPrefix = null;
        state.waitUntilMs = null;
        state.completedNotice = 'Metadata sync encountered an unexpected error.';
        state.version += 1;
      });

    return {
      started: true,
      queued: batchGoal,
      snapshot: await this.getStatus(options.familyId),
    };
  }

  public async pause(familyId: string): Promise<BackgroundSyncSnapshot> {
    const state = this.getState(familyId);
    if (state.running && !state.paused) {
      state.paused = true;
      state.version += 1;
      this.wakeState(state);
    }
    return this.getStatus(familyId);
  }

  public async resume(familyId: string): Promise<BackgroundSyncSnapshot> {
    const state = this.getState(familyId);
    if (state.running && state.paused) {
      state.paused = false;
      state.version += 1;
      this.wakeState(state);
    }
    return this.getStatus(familyId);
  }

  public async stop(familyId: string): Promise<BackgroundSyncSnapshot> {
    const state = this.getState(familyId);
    if (state.running) {
      state.stopRequested = true;
      state.paused = false;
      state.pendingAutoIds.clear();
      state.version += 1;
      this.wakeState(state);
    }
    return this.getStatus(familyId);
  }

  public async dismissNotice(familyId: string): Promise<BackgroundSyncSnapshot> {
    const state = this.getState(familyId);
    if (state.completedNotice) {
      state.completedNotice = '';
      state.version += 1;
    }
    return this.getStatus(familyId);
  }

  private async persistUpdatedItem(
    familyId: string,
    prevItem: CollectionItem,
    nextItem: CollectionItem
  ): Promise<void> {
    const db = await storageManager.getAdapter();
    const now = new Date().toISOString();
    const nextVal = Number.isFinite(nextItem.currentValue)
      ? Math.min(10000000, Math.max(0, Math.round(nextItem.currentValue * 100) / 100))
      : prevItem.currentValue;

    await db.run(
      `UPDATE items SET
        subtitle = ?,
        creator = ?,
        publisher = ?,
        release_year = ?,
        barcode = ?,
        format = ?,
        genre = ?,
        current_value = ?,
        cover_url = ?,
        notes = ?,
        custom_fields_json = ?,
        metadata_source = ?,
        updated_at = ?
       WHERE id = ? AND family_id = ?`,
      [
        cleanStr(nextItem.subtitle || '', 240),
        cleanStr(nextItem.creator || '', 200),
        cleanStr(nextItem.publisher || '', 160),
        Math.round(Number.isFinite(nextItem.releaseYear) ? Math.min(2100, Math.max(0, nextItem.releaseYear || 0)) : 0),
        cleanStr(nextItem.barcode || '', 64),
        cleanStr(nextItem.format || '', 80),
        cleanStr(nextItem.genre || '', 100),
        nextVal,
        cleanCoverUrl(nextItem.coverUrl),
        cleanStr(nextItem.notes || '', 2000),
        JSON.stringify(cleanCustomFields(nextItem.customFields)),
        cleanStr(nextItem.metadataSource || prevItem.metadataSource || 'Metadata Sync', 80),
        now,
        prevItem.id,
        familyId,
      ]
    );

    if (Math.abs(nextVal - (prevItem.currentValue || 0)) > 0.001) {
      const existingCountRow = await db.get<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM item_valuation_history WHERE family_id = ? AND item_id = ?',
        [familyId, prevItem.id]
      );
      if (Number(existingCountRow?.cnt || 0) === 0 && (prevItem.currentValue || 0) > 0) {
        const baselineTime =
          prevItem.updatedAt && prevItem.updatedAt < now
            ? prevItem.updatedAt
            : new Date(Date.now() - 1000).toISOString();
        await db.run(
          `INSERT INTO item_valuation_history (id, family_id, item_id, value, source, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            `vh_${crypto.randomBytes(8).toString('hex')}`,
            familyId,
            prevItem.id,
            Math.round((prevItem.currentValue || 0) * 100) / 100,
            cleanStr(prevItem.metadataSource || 'Prior Value', 80),
            baselineTime,
          ]
        );
      }
      await db.run(
        `INSERT INTO item_valuation_history (id, family_id, item_id, value, source, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          `vh_${crypto.randomBytes(8).toString('hex')}`,
          familyId,
          prevItem.id,
          nextVal,
          cleanStr(nextItem.metadataSource || 'Metadata Sync', 80),
          now,
        ]
      );
    }
  }

  private async runLookupWithRetry(
    state: FamilySyncState,
    item: CollectionItem,
    bookSource?: BookCoverSource
  ): Promise<LookupHandlerResult> {
    let attempt = 0;
    while (!state.stopRequested) {
      attempt += 1;
      try {
        return await this.lookupFn(item, { bookSource });
      } catch (err) {
        if (err instanceof ComicVineRateLimitError) {
          return {
            candidates: [],
            rateLimited: {
              provider: 'comicvine',
              retryAfterSeconds: err.retryAfterSeconds,
              message: err.message,
            },
          };
        }
        if (attempt < 3 && !state.stopRequested) {
          await this.sleepInterruptible(state, 2000 * attempt);
          continue;
        }
        return {
          candidates: [],
          error: err instanceof Error ? err.message : 'Unable to reach metadata provider.',
        };
      }
    }
    return { candidates: [] };
  }

  private async waitForCooldownDeadline(
    state: FamilySyncState,
    waitSec: number,
    isComicVine: boolean
  ): Promise<void> {
    // Always compute against the real wall-clock deadline so countdown stays accurate regardless of client tabs/focus.
    const serverCooldownUntil = isComicVine
      ? defaultComicVineLimiter.getQuotaSnapshot().cooldownUntilMs
      : null;
    const deadlineMs =
      serverCooldownUntil && serverCooldownUntil > Date.now()
        ? Math.max(serverCooldownUntil, Date.now() + 1000)
        : Date.now() + Math.max(1, waitSec) * 1000;

    state.waitReasonPrefix = isComicVine ? 'comicvine' : 'generic';
    state.waitUntilMs = deadlineMs;
    state.version += 1;

    while (!state.stopRequested) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) break;
      // Sleep up to 1s per chunk so stop/pause wakeups respond immediately while Node tracks real wall-clock time.
      await this.sleepInterruptible(state, Math.min(1000, remainingMs));
    }

    state.waitReasonPrefix = null;
    state.waitUntilMs = null;
    state.version += 1;
  }

  private async waitWhilePaused(state: FamilySyncState): Promise<void> {
    while (state.paused && !state.stopRequested) {
      await this.sleepInterruptible(state, 500);
    }
  }

  private async executeJob(
    state: FamilySyncState,
    eligiblePool: CollectionItem[],
    initialPreSkipped: number,
    batchGoal: number,
    options: BackgroundSyncStartOptions
  ): Promise<void> {
    const delayMs = SYNC_PACING_MS[options.pacing] ?? 1000;
    let counted = 0;
    let updated = 0;
    let runtimeSkipped = 0;
    let noMatch = 0;
    let errors = 0;
    let consecutiveRateLimits = 0;

    const publishStats = (targetVal = batchGoal) => {
      state.stats = {
        counted,
        target: targetVal,
        updated,
        skipped: initialPreSkipped + runtimeSkipped,
        preSkipped: initialPreSkipped,
        noMatch,
        errors,
      };
      state.version += 1;
    };

    for (let i = 0; i < eligiblePool.length; i++) {
      if (counted >= batchGoal || state.stopRequested) break;

      await this.waitWhilePaused(state);
      if (state.stopRequested) break;

      const queuedItem = eligiblePool[i];
      const db = await storageManager.getAdapter();
      const liveRow = await db.get('SELECT * FROM items WHERE id = ? AND family_id = ?', [
        queuedItem.id,
        options.familyId,
      ]);
      const liveItem = liveRow ? mapRowToItem(liveRow) : null;

      if (
        !liveItem ||
        !needsMetadataSync(liveItem, options.scope, options.mergeMode, options.excludeSynced)
      ) {
        runtimeSkipped += 1;
        publishStats();
        continue;
      }

      state.currentTitle = liveItem.title;
      state.waitReasonPrefix = null;
      state.waitUntilMs = null;
      state.version += 1;

      let lookupRes = await this.runLookupWithRetry(state, liveItem, options.bookSource);

      while (lookupRes.rateLimited && !state.stopRequested) {
        consecutiveRateLimits += 1;
        const isComicVine = lookupRes.rateLimited.provider === 'comicvine';
        const rawWait = lookupRes.rateLimited.retryAfterSeconds;
        const waitSec = isComicVine
          ? Math.min(3600, Math.max(5, rawWait || 60 * Math.min(5, consecutiveRateLimits)))
          : Math.min(120, Math.max(5, rawWait || 10 * consecutiveRateLimits));

        await this.waitForCooldownDeadline(state, waitSec, isComicVine);
        if (state.stopRequested) break;
        await this.waitWhilePaused(state);
        if (state.stopRequested) break;

        lookupRes = await this.runLookupWithRetry(state, liveItem, options.bookSource);
      }

      state.waitReasonPrefix = null;
      state.waitUntilMs = null;
      if (state.stopRequested) break;
      consecutiveRateLimits = 0;

      if (lookupRes.error) {
        counted += 1;
        errors += 1;
        this.pushLog(state, {
          id: `${liveItem.id}-${i}`,
          title: liveItem.title,
          status: 'error',
          detail: lookupRes.error,
        });
      } else if (lookupRes.candidates.length === 0) {
        counted += 1;
        noMatch += 1;
        this.pushLog(state, {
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
          this.pushLog(state, {
            id: `${liveItem.id}-${i}`,
            title: liveItem.title,
            status: 'no_match',
            detail: 'No exact series/issue match',
          });
        } else {
          const { updatedItem, changedFields } = mergeCandidateIntoItem(
            liveItem,
            best,
            options.mergeMode
          );
          if (changedFields.length > 0) {
            try {
              await this.persistUpdatedItem(options.familyId, liveItem, updatedItem);
              state.updatedRevision += 1;
              counted += 1;
              updated += 1;
              this.pushLog(state, {
                id: `${liveItem.id}-${i}`,
                title: liveItem.title,
                status: 'updated',
                detail: `Updated ${changedFields.join(', ')}`,
              });
            } catch {
              counted += 1;
              errors += 1;
              this.pushLog(state, {
                id: `${liveItem.id}-${i}`,
                title: liveItem.title,
                status: 'error',
                detail: 'Could not save update',
              });
            }
          } else {
            if (
              !isItemMetadataSynced(liveItem) ||
              (best.externalIdSource === 'Comic Vine' && best.externalId) ||
              (best.sourceUrl && best.sourceUrl !== liveItem.customFields?.sourceUrl)
            ) {
              try {
                const stamped = stampItemSynced(liveItem, best);
                await this.persistUpdatedItem(options.familyId, liveItem, stamped);
                state.updatedRevision += 1;
              } catch {
                // Non-fatal
              }
            }
            runtimeSkipped += 1;
            this.pushLog(state, {
              id: `${liveItem.id}-${i}`,
              title: liveItem.title,
              status: 'skipped',
              detail: 'Flagged synced (no update needed)',
            });
          }
        }
      }

      publishStats();

      if (counted < batchGoal && i < eligiblePool.length - 1 && !state.stopRequested) {
        await this.sleepInterruptible(state, delayMs);
      }
    }

    const wasStopped = state.stopRequested;
    const finalTarget = !wasStopped && counted < batchGoal ? counted || batchGoal : batchGoal;
    state.stats = {
      counted,
      target: finalTarget,
      updated,
      skipped: initialPreSkipped + runtimeSkipped,
      preSkipped: initialPreSkipped,
      noMatch,
      errors,
    };
    state.running = false;
    state.paused = false;
    state.stopRequested = false;
    state.currentTitle = '';
    state.waitReasonPrefix = null;
    state.waitUntilMs = null;
    state.taskPromise = null;
    state.completedNotice = wasStopped
      ? `Metadata sync stopped — ${updated} updated, ${initialPreSkipped + runtimeSkipped} skipped.`
      : `Metadata sync complete — ${updated} updated, ${initialPreSkipped + runtimeSkipped} skipped, ${noMatch} no match${
          errors > 0 ? `, ${errors} errors` : ''
        }.`;
    state.version += 1;

    // Chain any newly imported items queued while this sync was running
    if (!wasStopped && state.pendingAutoIds.size > 0) {
      const queuedIds = Array.from(state.pendingAutoIds);
      state.pendingAutoIds.clear();
      setTimeout(() => {
        void this.start({
          familyId: options.familyId,
          collectionFilter: 'all',
          scope: 'missing_any',
          mergeMode: 'fill_missing',
          pacing: 'balanced',
          batchCap: null,
          excludeSynced: true,
          onlyIds: queuedIds,
        });
      }, 250);
    }
  }
}
