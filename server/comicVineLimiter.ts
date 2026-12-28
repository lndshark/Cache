/**
 * Server-side rate limiter, rolling hourly quota tracker, in-flight deduplicator,
 * and bounded TTL cache for the Comic Vine API.
 *
 * Comic Vine enforces a strict 200 requests/resource/hour limit (and can return
 * HTTP 420 / 429 or JSON status_code 107 when exceeded). We keep a conservative
 * 180 req/resource/hour cap and serialize real outbound requests with >=1.1s
 * spacing so large background collection syncs run steadily without tripping bans.
 */

export type ComicVineResource = 'volumes' | 'issues' | 'volume' | 'issue' | 'search';

export const COMICVINE_RESOURCES: ComicVineResource[] = [
  'volumes',
  'issues',
  'volume',
  'issue',
  'search',
];

export const COMICVINE_WINDOW_MS = 60 * 60 * 1000; // 1 hour rolling window
export const COMICVINE_MAX_PER_HOUR = 180; // Headroom below Comic Vine's 200/hr limit
export const COMICVINE_MIN_SPACING_MS = 1100; // Serialized pacing between real HTTP calls

const VOLUME_SEARCH_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const VOLUME_ISSUES_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const DIRECT_ENTITY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const MAX_VOLUME_SEARCH_CACHE = 500;
const MAX_VOLUME_ISSUES_CACHE = 250;
const MAX_DIRECT_ENTITY_CACHE = 2000;

export class ComicVineRateLimitError extends Error {
  public readonly retryAfterSeconds: number;
  public readonly resource: ComicVineResource;

  constructor(resource: ComicVineResource, retryAfterSeconds: number, message?: string) {
    const safeRetry = Math.max(1, Math.min(3600, Math.ceil(retryAfterSeconds)));
    super(
      message ||
        `Comic Vine ${resource} limit reached. Waiting ${safeRetry}s before resuming.`
    );
    this.name = 'ComicVineRateLimitError';
    this.resource = resource;
    this.retryAfterSeconds = safeRetry;
  }
}

export interface ResourceQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  resetInSeconds: number;
}

export interface ComicVineQuotaSnapshot {
  resources: Record<ComicVineResource, ResourceQuotaStatus>;
  cooldownSeconds: number;
  cooldownUntilMs: number | null;
  cache: {
    volumeSearches: number;
    volumeIssues: number;
    directEntities: number;
    cacheHits: number;
    apiCalls: number;
  };
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface CachedVolumeIssues<TIssue = any> {
  totalResults: number;
  bulkLoaded: boolean;
  /** Keyed by normalized base issue number (or empty string if missing) */
  byIssueBase: Map<string, TIssue[]>;
  /** Tracks which individual issueBase keys were queried and confirmed empty/present */
  queriedIssues: Set<string>;
}

function setBounded<T>(
  map: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
  maxSize: number,
  now: number
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: now + ttlMs });
}

function getFresh<T>(map: Map<string, CacheEntry<T>>, key: string, now: number): T | undefined {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    map.delete(key);
    return undefined;
  }
  // Touch for simple LRU ordering
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

export interface ComicVineLimiterOptions {
  maxPerHour?: number;
  windowMs?: number;
  minSpacingMs?: number;
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
}

export class ComicVineLimiter {
  private readonly maxPerHour: number;
  private readonly windowMs: number;
  private readonly minSpacingMs: number;
  private readonly nowFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;

  private readonly resourceTimestamps: Record<ComicVineResource, number[]> = {
    volumes: [],
    issues: [],
    volume: [],
    issue: [],
    search: [],
  };

  private lastRequestAt = 0;
  private cooldownUntil = 0;
  private consecutiveUpstreamLimits = 0;
  private queueChain: Promise<void> = Promise.resolve();

  private readonly volumeSearchCache = new Map<string, CacheEntry<any[]>>();
  private readonly volumeIssuesCache = new Map<string, CacheEntry<CachedVolumeIssues>>();
  private readonly directEntityCache = new Map<string, CacheEntry<any>>();
  private readonly inFlight = new Map<string, Promise<any>>();

  private cacheHits = 0;
  private apiCalls = 0;

  constructor(options: ComicVineLimiterOptions = {}) {
    this.maxPerHour = options.maxPerHour ?? COMICVINE_MAX_PER_HOUR;
    this.windowMs = options.windowMs ?? COMICVINE_WINDOW_MS;
    this.minSpacingMs = options.minSpacingMs ?? COMICVINE_MIN_SPACING_MS;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.sleepFn =
      options.sleepFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private pruneResource(resource: ComicVineResource, now: number): number[] {
    const list = this.resourceTimestamps[resource];
    const cutoff = now - this.windowMs;
    while (list.length > 0 && list[0] <= cutoff) {
      list.shift();
    }
    return list;
  }

  private checkCanSpend(resource: ComicVineResource, now: number): void {
    if (this.cooldownUntil > now) {
      const remSec = Math.max(1, Math.ceil((this.cooldownUntil - now) / 1000));
      throw new ComicVineRateLimitError(
        resource,
        remSec,
        `Comic Vine rate-limit cooldown active. Resuming in ${remSec}s.`
      );
    }
    const list = this.pruneResource(resource, now);
    if (list.length >= this.maxPerHour) {
      const oldest = list[0];
      const remSec = Math.max(1, Math.ceil((this.windowMs - (now - oldest)) / 1000));
      throw new ComicVineRateLimitError(
        resource,
        remSec,
        `Comic Vine hourly ${resource} budget (${this.maxPerHour}/hr) reached. Resuming in ${remSec}s.`
      );
    }
  }

  public recordUpstreamRateLimit(
    resource: ComicVineResource,
    retryAfterSeconds?: number
  ): ComicVineRateLimitError {
    const now = this.nowFn();
    this.consecutiveUpstreamLimits += 1;
    const backoffSec = Math.min(
      900,
      60 * Math.pow(2, Math.min(4, this.consecutiveUpstreamLimits - 1))
    );
    const waitSec =
      typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.min(3600, Math.ceil(retryAfterSeconds))
        : backoffSec;
    this.cooldownUntil = Math.max(this.cooldownUntil, now + waitSec * 1000);
    return new ComicVineRateLimitError(
      resource,
      waitSec,
      `Comic Vine returned a rate limit on ${resource}. Waiting ${waitSec}s before resuming.`
    );
  }

  /**
   * Executes an upstream Comic Vine HTTP request through a serialized spacing queue,
   * rolling hourly per-resource budget, and in-flight URL deduplication.
   */
  public async runRequest<T>(
    resource: ComicVineResource,
    url: string,
    execute: (url: string) => Promise<T>
  ): Promise<T> {
    const existing = this.inFlight.get(url);
    if (existing) {
      this.cacheHits += 1;
      return existing as Promise<T>;
    }

    const work = async (): Promise<T> => {
      // Wait for our turn in the serialized queue so calls never burst in parallel
      let release!: () => void;
      const prev = this.queueChain;
      this.queueChain = new Promise<void>((res) => {
        release = res;
      });
      await prev;

      try {
        const nowBefore = this.nowFn();
        this.checkCanSpend(resource, nowBefore);

        const elapsed = nowBefore - this.lastRequestAt;
        if (this.lastRequestAt > 0 && elapsed < this.minSpacingMs) {
          await this.sleepFn(this.minSpacingMs - elapsed);
        }

        const nowAfter = this.nowFn();
        this.checkCanSpend(resource, nowAfter);

        this.lastRequestAt = nowAfter;
        this.resourceTimestamps[resource].push(nowAfter);
        this.apiCalls += 1;

        try {
          const data = await execute(url);
          const statusCode = Number((data as any)?.status_code);
          if (statusCode === 107) {
            throw this.recordUpstreamRateLimit(resource);
          }
          this.consecutiveUpstreamLimits = 0;
          return data;
        } catch (err) {
          if (err instanceof ComicVineRateLimitError) {
            // Ensure cooldown is active even if thrown directly by caller's fetchJson
            const nowErr = this.nowFn();
            if (this.cooldownUntil <= nowErr) {
              this.cooldownUntil = nowErr + err.retryAfterSeconds * 1000;
            }
            throw err;
          }
          throw err;
        }
      } finally {
        release();
      }
    };

    const promise = work().finally(() => {
      this.inFlight.delete(url);
    });
    this.inFlight.set(url, promise);
    return promise;
  }

  public getCachedVolumeSearch<T = any>(key: string): T[] | undefined {
    const hit = getFresh(this.volumeSearchCache, key, this.nowFn());
    if (hit !== undefined) this.cacheHits += 1;
    return hit as T[] | undefined;
  }

  public setCachedVolumeSearch<T = any>(key: string, volumes: T[]): void {
    setBounded(
      this.volumeSearchCache,
      key,
      volumes,
      VOLUME_SEARCH_TTL_MS,
      MAX_VOLUME_SEARCH_CACHE,
      this.nowFn()
    );
  }

  public getCachedVolumeIssues<TIssue = any>(volumeId: number): CachedVolumeIssues<TIssue> | undefined {
    return getFresh(this.volumeIssuesCache, String(volumeId), this.nowFn()) as
      | CachedVolumeIssues<TIssue>
      | undefined;
  }

  public getOrCreateVolumeIssues<TIssue = any>(volumeId: number): CachedVolumeIssues<TIssue> {
    const key = String(volumeId);
    const now = this.nowFn();
    const existing = getFresh(this.volumeIssuesCache, key, now);
    if (existing) return existing as CachedVolumeIssues<TIssue>;

    const created: CachedVolumeIssues<TIssue> = {
      totalResults: 0,
      bulkLoaded: false,
      byIssueBase: new Map(),
      queriedIssues: new Set(),
    };
    setBounded(
      this.volumeIssuesCache,
      key,
      created,
      VOLUME_ISSUES_TTL_MS,
      MAX_VOLUME_ISSUES_CACHE,
      now
    );
    return created;
  }

  public recordCacheHit(): void {
    this.cacheHits += 1;
  }

  public getCachedDirectEntity<T = any>(comicVineId: string): T | undefined {
    const hit = getFresh(this.directEntityCache, comicVineId, this.nowFn());
    if (hit !== undefined) this.cacheHits += 1;
    return hit as T | undefined;
  }

  public setCachedDirectEntity<T = any>(comicVineId: string, record: T): void {
    setBounded(
      this.directEntityCache,
      comicVineId,
      record,
      DIRECT_ENTITY_TTL_MS,
      MAX_DIRECT_ENTITY_CACHE,
      this.nowFn()
    );
  }

  public getQuotaSnapshot(): ComicVineQuotaSnapshot {
    const now = this.nowFn();
    const resources = {} as Record<ComicVineResource, ResourceQuotaStatus>;
    for (const res of COMICVINE_RESOURCES) {
      const list = this.pruneResource(res, now);
      const used = list.length;
      const remaining = Math.max(0, this.maxPerHour - used);
      const resetInSeconds =
        list.length > 0 ? Math.max(0, Math.ceil((this.windowMs - (now - list[0])) / 1000)) : 0;
      resources[res] = {
        used,
        limit: this.maxPerHour,
        remaining,
        resetInSeconds,
      };
    }
    const cooldownUntilMs = this.cooldownUntil > now ? this.cooldownUntil : null;
    const cooldownSeconds =
      cooldownUntilMs !== null ? Math.max(1, Math.ceil((cooldownUntilMs - now) / 1000)) : 0;
    return {
      resources,
      cooldownSeconds,
      cooldownUntilMs,
      cache: {
        volumeSearches: this.volumeSearchCache.size,
        volumeIssues: this.volumeIssuesCache.size,
        directEntities: this.directEntityCache.size,
        cacheHits: this.cacheHits,
        apiCalls: this.apiCalls,
      },
    };
  }

  public reset(): void {
    for (const res of COMICVINE_RESOURCES) {
      this.resourceTimestamps[res].length = 0;
    }
    this.lastRequestAt = 0;
    this.cooldownUntil = 0;
    this.consecutiveUpstreamLimits = 0;
    this.volumeSearchCache.clear();
    this.volumeIssuesCache.clear();
    this.directEntityCache.clear();
    this.inFlight.clear();
    this.cacheHits = 0;
    this.apiCalls = 0;
    this.queueChain = Promise.resolve();
  }
}

export const defaultComicVineLimiter = new ComicVineLimiter();
