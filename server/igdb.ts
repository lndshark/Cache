import crypto from 'crypto';

export interface IgdbCandidate {
  title: string;
  subtitle?: string;
  creator?: string;
  publisher?: string;
  releaseYear?: number;
  barcode?: string;
  format?: string;
  genre?: string;
  platform?: string;
  platforms?: string[];
  series?: string;
  coverUrl?: string;
  estimatedValue?: number;
  metadataSource: 'IGDB';
  externalId?: string;
  externalIdSource?: 'IGDB';
  sourceUrl?: string;
  notes?: string;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedToken>();

function makeCacheKey(clientId: string, clientSecret: string): string {
  const secretHash = crypto.createHash('sha256').update(clientSecret).digest('hex').slice(0, 12);
  return `${clientId}:${secretHash}`;
}

export function clearTwitchTokenCache(clientId?: string, clientSecret?: string): void {
  if (clientId && clientSecret) {
    tokenCache.delete(makeCacheKey(clientId, clientSecret));
    return;
  }
  tokenCache.clear();
}

function sanitizeText(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Strips quotes, backslashes, semicolons, and control characters so user search text
 * cannot break out of an Apicalypse `search "...";` clause.
 */
export function sanitizeApicalypseSearch(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F"\\;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

const SAFE_IMAGE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function buildIgdbCoverUrl(imageId: unknown): string {
  if (typeof imageId !== 'string') return '';
  const trimmed = imageId.trim();
  if (!SAFE_IMAGE_ID_RE.test(trimmed)) return '';
  return `https://images.igdb.com/igdb/image/upload/t_cover_big/${trimmed}.jpg`;
}

function parseUnixYear(unixSeconds: unknown): number | undefined {
  if (typeof unixSeconds !== 'number' || !Number.isFinite(unixSeconds)) return undefined;
  const year = new Date(unixSeconds * 1000).getUTCFullYear();
  if (year >= 1950 && year <= 2100) return year;
  return undefined;
}

function normalizeToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function pickPreferredPlatform(platforms: string[], preferred?: string): string {
  if (platforms.length === 0) return '';
  const hint = preferred ? normalizeToken(preferred) : '';
  if (hint) {
    const exact = platforms.find((p) => normalizeToken(p) === hint);
    if (exact) return exact;
    const partial = platforms.find((p) => {
      const np = normalizeToken(p);
      return np.includes(hint) || hint.includes(np);
    });
    if (partial) return partial;
  }
  return platforms[0];
}

export function mapIgdbGameToCandidate(
  game: any,
  barcode = '',
  preferredPlatform?: string
): IgdbCandidate | null {
  if (!game || typeof game !== 'object') return null;
  const title = sanitizeText(game.name, 200);
  if (!title) return null;

  const platformsRaw: string[] = Array.isArray(game.platforms)
    ? game.platforms
        .map((p: any) => sanitizeText(p?.name, 80))
        .filter(Boolean)
    : [];
  const platforms = Array.from(new Set(platformsRaw)).slice(0, 12);
  const platform = pickPreferredPlatform(platforms, preferredPlatform);

  const genres = Array.isArray(game.genres)
    ? game.genres
        .map((g: any) => sanitizeText(g?.name, 60))
        .filter(Boolean)
        .slice(0, 2)
        .join(', ')
    : '';

  const involved = Array.isArray(game.involved_companies) ? game.involved_companies : [];
  const developers: string[] = [];
  const publishers: string[] = [];
  const fallbackCompanies: string[] = [];

  for (const entry of involved) {
    const name = sanitizeText(entry?.company?.name, 100);
    if (!name) continue;
    fallbackCompanies.push(name);
    if (entry?.developer === true) developers.push(name);
    if (entry?.publisher === true) publishers.push(name);
  }

  const studioList = developers.length > 0 ? developers : fallbackCompanies;
  const creator = Array.from(new Set(studioList)).slice(0, 2).join(', ').slice(0, 180);
  const publisher = Array.from(new Set(publishers)).slice(0, 2).join(', ').slice(0, 140);

  const rawId = game.id;
  const externalId =
    typeof rawId === 'number' && Number.isInteger(rawId) && rawId > 0
      ? String(rawId)
      : typeof rawId === 'string' && /^\d{1,12}$/.test(rawId.trim())
      ? rawId.trim()
      : undefined;

  const summary = sanitizeText(game.summary, 1200);

  const seriesFromCollections = Array.isArray(game.collections)
    ? game.collections.map((c: any) => sanitizeText(c?.name, 140)).find(Boolean)
    : '';
  const seriesFromFranchises = Array.isArray(game.franchises)
    ? game.franchises.map((f: any) => sanitizeText(f?.name, 140)).find(Boolean)
    : '';
  const seriesFromFranchise = sanitizeText(game.franchise?.name, 140);
  const series = seriesFromCollections || seriesFromFranchises || seriesFromFranchise || '';

  const slug =
    typeof game.slug === 'string' && /^[a-z0-9-]+$/i.test(game.slug.trim())
      ? game.slug.trim()
      : '';
  let sourceUrl = '';
  if (typeof game.url === 'string' && game.url.trim().length <= 580) {
    try {
      const parsedUrl = new URL(game.url.trim());
      if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') {
        parsedUrl.protocol = 'https:';
        sourceUrl = parsedUrl.toString();
      }
    } catch {
      sourceUrl = '';
    }
  }
  if (!sourceUrl && slug) {
    sourceUrl = `https://www.igdb.com/games/${encodeURIComponent(slug)}`;
  }

  return {
    title,
    creator,
    publisher,
    releaseYear: parseUnixYear(game.first_release_date),
    barcode,
    format: 'Physical Edition',
    genre: genres,
    platform: platform || undefined,
    platforms: platforms.length > 0 ? platforms : undefined,
    series: series || undefined,
    coverUrl: buildIgdbCoverUrl(game.cover?.image_id),
    estimatedValue: 59,
    metadataSource: 'IGDB',
    externalId,
    externalIdSource: externalId ? 'IGDB' : undefined,
    sourceUrl: sourceUrl || undefined,
    notes: summary || undefined,
  };
}

export async function fetchTwitchAppToken(
  clientId: string,
  clientSecret: string,
  timeoutMs = 8000
): Promise<string> {
  const key = makeCacheKey(clientId, clientSecret);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.token;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    });
    const res = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Twitch OAuth token request failed (${res.status})`);
    }
    const data: any = await res.json();
    const token = typeof data?.access_token === 'string' ? data.access_token.trim() : '';
    if (!token) {
      throw new Error('Twitch OAuth response missing access token');
    }
    const expiresInSec =
      typeof data?.expires_in === 'number' && Number.isFinite(data.expires_in)
        ? data.expires_in
        : 3600;
    const ttlMs = Math.max(60, expiresInSec - 60) * 1000;
    tokenCache.set(key, { token, expiresAt: Date.now() + ttlMs });
    return token;
  } finally {
    clearTimeout(timer);
  }
}

async function queryIgdbGamesOnce(
  safeQuery: string,
  clientId: string,
  accessToken: string,
  timeoutMs = 8000
): Promise<{ status: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const apicalypse =
      `search "${safeQuery}"; ` +
      'fields name,slug,url,summary,first_release_date,cover.image_id,platforms.name,genres.name,' +
      'collections.name,franchises.name,franchise.name,' +
      'involved_companies.developer,involved_companies.publisher,involved_companies.company.name; ' +
      'limit 8;';

    const res = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'text/plain',
      },
      body: apicalypse,
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const data = await res.json();
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function searchIgdbGames(
  query: string,
  clientId: string,
  clientSecret: string,
  opts?: { barcode?: string; platform?: string }
): Promise<IgdbCandidate[]> {
  const safeQuery = sanitizeApicalypseSearch(query);
  if (!safeQuery || !clientId.trim() || !clientSecret.trim()) return [];

  const cid = clientId.trim();
  const secret = clientSecret.trim();

  let token = await fetchTwitchAppToken(cid, secret);
  let response = await queryIgdbGamesOnce(safeQuery, cid, token);

  // If cached token was revoked early, clear and retry once
  if (response.status === 401) {
    clearTwitchTokenCache(cid, secret);
    token = await fetchTwitchAppToken(cid, secret);
    response = await queryIgdbGamesOnce(safeQuery, cid, token);
  }

  if (response.status < 200 || response.status >= 300 || !Array.isArray(response.data)) {
    return [];
  }

  const out: IgdbCandidate[] = [];
  for (const row of response.data) {
    const candidate = mapIgdbGameToCandidate(row, opts?.barcode || '', opts?.platform);
    if (candidate) out.push(candidate);
  }
  return out.slice(0, 8);
}

const SAFE_IGDB_SLUG_RE = /^[a-z0-9-]{1,160}$/i;

async function queryIgdbBySlugOnce(
  slug: string,
  clientId: string,
  accessToken: string,
  timeoutMs = 8000
): Promise<{ status: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const apicalypse =
      `where slug = "${slug}"; ` +
      'fields name,slug,url,summary,first_release_date,cover.image_id,platforms.name,genres.name,' +
      'collections.name,franchises.name,franchise.name,total_rating,' +
      'involved_companies.developer,involved_companies.publisher,involved_companies.company.name; ' +
      'limit 1;';

    const res = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'text/plain',
      },
      body: apicalypse,
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const data = await res.json();
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchIgdbGameBySlug(
  rawSlug: string,
  clientId: string,
  clientSecret: string
): Promise<(IgdbCandidate & { rating?: number }) | null> {
  const slug = String(rawSlug || '').trim().toLowerCase();
  if (!SAFE_IGDB_SLUG_RE.test(slug) || !clientId.trim() || !clientSecret.trim()) {
    return null;
  }

  const cid = clientId.trim();
  const secret = clientSecret.trim();

  let token = await fetchTwitchAppToken(cid, secret);
  let response = await queryIgdbBySlugOnce(slug, cid, token);
  if (response.status === 401) {
    clearTwitchTokenCache(cid, secret);
    token = await fetchTwitchAppToken(cid, secret);
    response = await queryIgdbBySlugOnce(slug, cid, token);
  }
  if (response.status < 200 || response.status >= 300 || !Array.isArray(response.data)) {
    return null;
  }
  const row = response.data[0];
  if (!row) return null;
  const candidate = mapIgdbGameToCandidate(row);
  if (!candidate) return null;
  const totalRating = Number(row.total_rating);
  const rating =
    Number.isFinite(totalRating) && totalRating > 0
      ? Math.min(5, Math.max(0.5, Math.round((totalRating / 20) * 2) / 2))
      : undefined;
  return { ...candidate, rating };
}

