import { lookupComicVineAccurate } from './comicVine.ts';
import { fetchIgdbGameBySlug } from './igdb.ts';
import { getEffectiveProviderKey } from './secrets.ts';

export interface ServerImportedItem {
  provider: 'tmdb' | 'imdb' | 'amazon' | 'discogs' | 'googlebooks' | 'comicvine' | 'openlibrary' | 'igdb' | 'covrprice';
  collectionType: 'books' | 'movies' | 'comics' | 'cards' | 'music' | 'games';
  title: string;
  subtitle?: string;
  creator?: string;
  publisher?: string;
  releaseYear?: number;
  barcode?: string;
  format?: string;
  genre?: string;
  style?: string;
  series?: string;
  platform?: string;
  issueNumber?: string;
  volume?: string;
  rating?: number;
  estimatedValue?: number;
  coverUrl?: string;
  notes?: string;
  sourceUrl?: string;
  externalId?: string;
  externalIdSource?: string;
  metadataSource: string;
  asin?: string;
}

export class AutoImportError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const AMAZON_HOST_RE = /^(?:www\.|smile\.)?amazon\.(?:com|co\.uk|ca|de|fr|co\.jp|com\.au|es|it|com\.mx|in)$/i;
const GOOGLE_BOOKS_HOST_RE = /^(?:books\.google\.(?:com|co\.uk|ca|com\.au|de|fr|es|it|co\.jp)|play\.google\.com)$/i;

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanYear(raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const m = String(raw).match(/\b(18\d{2}|19\d{2}|20[0-3]\d)\b/);
  if (!m) return undefined;
  const y = Number(m[1]);
  return Number.isFinite(y) && y >= 1800 && y <= 2100 ? y : undefined;
}

function safeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (!s) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    u.protocol = 'https:';
    const out = u.toString();
    return out.length <= 580 ? out : undefined;
  } catch {
    return undefined;
  }
}

async function fetchJsonStrict(url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'CacheCollectionManager/2.0 (+https://openlibrary.org)',
      ...headers,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new AutoImportError(`Upstream service returned HTTP ${res.status}.`, res.status === 404 ? 404 : 502);
  }
  return res.json();
}

function parseInputUrl(raw: string): URL {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new AutoImportError('Paste a URL from TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, or CovrPrice.', 400);
  }
  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new AutoImportError('Enter a valid URL starting with https://', 400);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AutoImportError('Only http and https URLs are supported.', 400);
  }
  if (parsed.username || parsed.password) {
    throw new AutoImportError('URLs with embedded credentials are not allowed.', 400);
  }
  return parsed;
}

async function importFromTmdb(parsed: URL): Promise<ServerImportedItem> {
  const match = parsed.pathname.match(/^\/(movie|tv)\/(\d{1,12})\b/i);
  if (!match) {
    throw new AutoImportError('Paste a TMDB movie or TV URL (e.g. https://www.themoviedb.org/movie/550).', 400);
  }
  const mediaType = match[1].toLowerCase() === 'tv' ? 'tv' : 'movie';
  const id = match[2];
  const apiKey = await getEffectiveProviderKey('TMDB_API_KEY');
  if (!apiKey) {
    throw new AutoImportError(
      'TMDB API key is not configured on the server. Add TMDB_API_KEY in Settings, or use the browser Auto-Importer directly on themoviedb.org.',
      422
    );
  }

  const canonicalUrl = `https://api.themoviedb.org/3/${mediaType}/${encodeURIComponent(id)}?api_key=${encodeURIComponent(apiKey)}&append_to_response=credits,external_ids`;
  const data = await fetchJsonStrict(canonicalUrl);
  const title = cleanText(mediaType === 'tv' ? data?.name : data?.title, 240);
  if (!title) {
    throw new AutoImportError('TMDB did not return a title for that ID.', 404);
  }

  const genres = Array.isArray(data?.genres)
    ? data.genres.map((g: any) => cleanText(g?.name, 40)).filter(Boolean).slice(0, 5).join(', ')
    : '';

  let creator = '';
  if (mediaType === 'tv' && Array.isArray(data?.created_by) && data.created_by.length > 0) {
    creator = data.created_by.map((p: any) => cleanText(p?.name, 80)).filter(Boolean).slice(0, 3).join(', ');
  } else if (Array.isArray(data?.credits?.crew)) {
    creator = data.credits.crew
      .filter((p: any) => p?.job === 'Director')
      .map((p: any) => cleanText(p?.name, 80))
      .filter(Boolean)
      .slice(0, 3)
      .join(', ');
  }

  const studio =
    mediaType === 'tv'
      ? cleanText(data?.networks?.[0]?.name || data?.production_companies?.[0]?.name, 140)
      : cleanText(data?.production_companies?.[0]?.name, 140);

  const vote = Number(data?.vote_average);
  const rating = Number.isFinite(vote) && vote > 0 ? Math.min(5, Math.max(0.5, Math.round((vote / 2) * 2) / 2)) : undefined;
  const posterPath = typeof data?.poster_path === 'string' && /^\/[A-Za-z0-9_.\-]+$/.test(data.poster_path)
    ? data.poster_path
    : '';

  return {
    provider: 'tmdb',
    collectionType: 'movies',
    title,
    subtitle: cleanText(data?.tagline, 200) || undefined,
    creator: creator || undefined,
    publisher: studio || undefined,
    releaseYear: cleanYear(mediaType === 'tv' ? data?.first_air_date : data?.release_date),
    format: mediaType === 'tv' ? 'TV Series' : 'Feature Film',
    genre: genres || undefined,
    series: cleanText(data?.belongs_to_collection?.name, 180) || undefined,
    rating,
    coverUrl: posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : undefined,
    notes: cleanText(data?.overview, 1500) || undefined,
    sourceUrl: `https://www.themoviedb.org/${mediaType}/${id}`,
    externalId: `${mediaType}:${id}`,
    externalIdSource: 'TMDB',
    metadataSource: 'TMDB Auto-Importer',
  };
}

async function importFromDiscogs(parsed: URL): Promise<ServerImportedItem> {
  const match = parsed.pathname.match(/\/(release|master)\/(\d{1,12})\b/i);
  if (!match) {
    throw new AutoImportError('Paste a Discogs release or master URL (e.g. https://www.discogs.com/release/249504).', 400);
  }
  const kind = match[1].toLowerCase() === 'master' ? 'masters' : 'releases';
  const id = match[2];
  const token = await getEffectiveProviderKey('DISCOGS_TOKEN');
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Discogs token=${token}`;
  }

  const canonicalUrl = `https://api.discogs.com/${kind}/${encodeURIComponent(id)}`;
  const data = await fetchJsonStrict(canonicalUrl, headers);
  const title = cleanText(data?.title, 240);
  if (!title) {
    throw new AutoImportError('Discogs did not return a release title.', 404);
  }

  const artists = Array.isArray(data?.artists)
    ? data.artists
        .map((a: any) => cleanText(String(a?.name || '').replace(/\s*\(\d+\)$/, ''), 100))
        .filter(Boolean)
        .slice(0, 3)
        .join(', ')
    : '';
  const labels = Array.isArray(data?.labels) && data.labels[0]
    ? cleanText(data.labels[0].name, 140)
    : '';
  const formats = Array.isArray(data?.formats)
    ? data.formats
        .flatMap((f: any) => [cleanText(f?.name, 40), ...(Array.isArray(f?.descriptions) ? f.descriptions.map((d: any) => cleanText(d, 40)) : [])])
        .filter(Boolean)
        .slice(0, 4)
        .join(', ')
    : '';
  const genres = Array.isArray(data?.genres)
    ? data.genres.map((g: any) => cleanText(g, 40)).filter(Boolean).slice(0, 4).join(', ')
    : '';
  const styles = Array.isArray(data?.styles)
    ? data.styles.map((s: any) => cleanText(s, 40)).filter(Boolean).slice(0, 4).join(', ')
    : '';
  const barcodeObj = Array.isArray(data?.identifiers)
    ? data.identifiers.find((i: any) => /barcode/i.test(String(i?.type || '')) && i?.value)
    : null;
  const barcode = barcodeObj ? String(barcodeObj.value).replace(/[^0-9A-Za-z\-]/g, '').slice(0, 40) : '';

  const coverUrl = Array.isArray(data?.images)
    ? safeHttpsUrl(data.images.find((im: any) => im?.type === 'primary')?.uri || data.images[0]?.uri)
    : undefined;

  const trackSummary = Array.isArray(data?.tracklist) && data.tracklist.length > 0
    ? data.tracklist
        .slice(0, 12)
        .map((t: any) => `${cleanText(t?.position, 8)} ${cleanText(t?.title, 80)}`.trim())
        .filter(Boolean)
        .join('\n')
    : '';

  const lowestPrice = Number(data?.lowest_price);
  const estimatedValue = Number.isFinite(lowestPrice) && lowestPrice > 0 ? Math.round(lowestPrice * 100) / 100 : 0;

  return {
    provider: 'discogs',
    collectionType: 'music',
    title,
    creator: artists || undefined,
    publisher: labels || undefined,
    releaseYear: cleanYear(data?.year),
    barcode: barcode || undefined,
    format: formats || undefined,
    genre: genres || undefined,
    style: styles || undefined,
    estimatedValue,
    coverUrl,
    notes: trackSummary ? `Tracklist:\n${trackSummary}` : undefined,
    sourceUrl: `https://www.discogs.com/${kind === 'masters' ? 'master' : 'release'}/${id}`,
    externalId: `${kind === 'masters' ? 'master' : 'release'}:${id}`,
    externalIdSource: 'Discogs',
    metadataSource: 'Discogs Auto-Importer',
  };
}

async function importFromGoogleBooks(parsed: URL): Promise<ServerImportedItem> {
  const idParam = parsed.searchParams.get('id') || '';
  const pathMatch = parsed.pathname.match(/\/(?:edition|books)\/[^/]+\/([A-Za-z0-9_\-]{6,24})\b/);
  const volumeId = /^[A-Za-z0-9_\-]{6,24}$/.test(idParam)
    ? idParam
    : pathMatch
    ? pathMatch[1]
    : '';
  if (!volumeId) {
    throw new AutoImportError('Paste a Google Books URL containing a volume ID (e.g. ?id=...).', 400);
  }

  const apiKey = await getEffectiveProviderKey('GOOGLE_BOOKS_API_KEY');
  const keyQs = apiKey ? `?key=${encodeURIComponent(apiKey)}` : '';
  const data = await fetchJsonStrict(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(volumeId)}${keyQs}`);
  const info = data?.volumeInfo || {};
  const title = cleanText(info?.title, 240);
  if (!title) {
    throw new AutoImportError('Google Books did not return details for that volume.', 404);
  }

  const ids = Array.isArray(info?.industryIdentifiers) ? info.industryIdentifiers : [];
  const isbn13 = ids.find((x: any) => x?.type === 'ISBN_13')?.identifier;
  const isbn10 = ids.find((x: any) => x?.type === 'ISBN_10')?.identifier;
  const barcode = cleanText(isbn13 || isbn10 || '', 32).replace(/[^0-9Xx]/g, '');

  const rawThumb =
    info?.imageLinks?.large ||
    info?.imageLinks?.medium ||
    info?.imageLinks?.thumbnail ||
    info?.imageLinks?.smallThumbnail ||
    '';
  const coverUrl = safeHttpsUrl(String(rawThumb).replace(/^http:/i, 'https:').replace(/&edge=curl/gi, ''));

  const avgRating = Number(info?.averageRating);
  const rating = Number.isFinite(avgRating) && avgRating > 0 ? Math.min(5, Math.max(0.5, Math.round(avgRating * 2) / 2)) : undefined;

  return {
    provider: 'googlebooks',
    collectionType: 'books',
    title,
    subtitle: cleanText(info?.subtitle, 200) || undefined,
    creator: Array.isArray(info?.authors) ? info.authors.map((a: any) => cleanText(a, 80)).filter(Boolean).slice(0, 3).join(', ') : undefined,
    publisher: cleanText(info?.publisher, 160) || undefined,
    releaseYear: cleanYear(info?.publishedDate),
    barcode: barcode || undefined,
    format: info?.pageCount ? `Book (${Number(info.pageCount)} pp.)` : undefined,
    genre: Array.isArray(info?.categories) ? info.categories.map((c: any) => cleanText(c, 50)).filter(Boolean).slice(0, 3).join(', ') : undefined,
    rating,
    coverUrl,
    notes: cleanText(info?.description, 1500) || undefined,
    sourceUrl: `https://books.google.com/books?id=${volumeId}`,
    externalId: volumeId,
    externalIdSource: 'Google Books',
    metadataSource: 'Google Books Auto-Importer',
  };
}

async function importFromOpenLibrary(parsed: URL): Promise<ServerImportedItem> {
  const isbnMatch = parsed.pathname.match(/\/isbn\/([0-9Xx\-]{10,17})\b/i);
  const bookMatch = parsed.pathname.match(/\/books\/(OL\d+M)\b/i);
  const workMatch = parsed.pathname.match(/\/works\/(OL\d+W)\b/i);

  let apiPath = '';
  let canonicalPage = '';
  let extId = '';

  if (isbnMatch) {
    const isbn = isbnMatch[1].replace(/[^0-9Xx]/g, '').toUpperCase();
    apiPath = `/isbn/${encodeURIComponent(isbn)}.json`;
    canonicalPage = `https://openlibrary.org/isbn/${isbn}`;
    extId = isbn;
  } else if (bookMatch) {
    const olid = bookMatch[1].toUpperCase();
    apiPath = `/books/${encodeURIComponent(olid)}.json`;
    canonicalPage = `https://openlibrary.org/books/${olid}`;
    extId = olid;
  } else if (workMatch) {
    const olid = workMatch[1].toUpperCase();
    apiPath = `/works/${encodeURIComponent(olid)}.json`;
    canonicalPage = `https://openlibrary.org/works/${olid}`;
    extId = olid;
  } else {
    throw new AutoImportError('Paste an Open Library /books/OL...M, /works/OL...W, or /isbn/... URL.', 400);
  }

  const data = await fetchJsonStrict(`https://openlibrary.org${apiPath}`);
  const title = cleanText(data?.title, 240);
  if (!title) {
    throw new AutoImportError('Open Library did not return a book title.', 404);
  }

  const authorRefs: Array<{ key?: string; author?: { key?: string } }> = Array.isArray(data?.authors)
    ? data.authors.slice(0, 3)
    : [];
  const authorNames: string[] = [];
  for (const ref of authorRefs) {
    const rawKey = ref?.key || ref?.author?.key || '';
    if (/^\/authors\/OL\d+A$/i.test(rawKey)) {
      try {
        const aData = await fetchJsonStrict(`https://openlibrary.org${rawKey}.json`);
        const nm = cleanText(aData?.name, 100);
        if (nm) authorNames.push(nm);
      } catch {
        // skip author fetch error
      }
    }
  }

  const isbn13 = Array.isArray(data?.isbn_13) && data.isbn_13[0] ? String(data.isbn_13[0]) : '';
  const isbn10 = Array.isArray(data?.isbn_10) && data.isbn_10[0] ? String(data.isbn_10[0]) : '';
  const barcode = (isbn13 || isbn10).replace(/[^0-9Xx]/g, '').toUpperCase();

  const coverId = Array.isArray(data?.covers) && Number(data.covers[0]) > 0 ? Number(data.covers[0]) : 0;
  const coverUrl = coverId > 0
    ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`
    : barcode
    ? `https://covers.openlibrary.org/b/isbn/${barcode}-L.jpg`
    : undefined;

  const rawDesc = typeof data?.description === 'string' ? data.description : data?.description?.value;
  const subjects = Array.isArray(data?.subjects)
    ? data.subjects.map((s: any) => cleanText(typeof s === 'string' ? s : s?.name, 40)).filter(Boolean).slice(0, 4).join(', ')
    : '';
  const publisher = Array.isArray(data?.publishers) ? cleanText(data.publishers[0], 140) : '';
  const format = cleanText(data?.physical_format, 60) || (data?.number_of_pages ? `Book (${Number(data.number_of_pages)} pp.)` : '');

  return {
    provider: 'openlibrary',
    collectionType: 'books',
    title,
    subtitle: cleanText(data?.subtitle, 200) || undefined,
    creator: authorNames.join(', ') || undefined,
    publisher: publisher || undefined,
    releaseYear: cleanYear(data?.publish_date || data?.first_publish_date),
    barcode: barcode || undefined,
    format: format || undefined,
    genre: subjects || undefined,
    coverUrl,
    notes: cleanText(rawDesc, 1500) || undefined,
    sourceUrl: canonicalPage,
    externalId: extId,
    externalIdSource: 'Open Library',
    metadataSource: 'Open Library Auto-Importer',
  };
}

async function importFromComicVine(parsed: URL): Promise<ServerImportedItem> {
  const match = parsed.pathname.match(/\b(4000|4050)-(\d{1,12})\b/);
  if (!match) {
    throw new AutoImportError('Paste a Comic Vine issue (4000-...) or volume (4050-...) URL.', 400);
  }
  const cvId = `${match[1]}-${match[2]}`;
  const apiKey = await getEffectiveProviderKey('COMICVINE_API_KEY');
  if (!apiKey) {
    throw new AutoImportError(
      'Comic Vine API key is not configured on the server. Add COMICVINE_API_KEY in Settings, or use the browser Auto-Importer directly on comicvine.gamespot.com.',
      422
    );
  }
  const candidates = await lookupComicVineAccurate(
    cvId,
    '',
    apiKey,
    { comicVineId: cvId },
    (url) => fetchJsonStrict(url)
  );
  const first = candidates[0];
  if (!first) {
    throw new AutoImportError(`No Comic Vine record found for ${cvId}.`, 404);
  }
  const rawTitle = cleanText(first.title, 240) || `Comic Vine ${cvId}`;
  const hashMatch = rawTitle.match(/^(.+?)\s+#\s*([A-Za-z0-9./\-]+)(?:\s*[-–—:]\s*(.+))?$/);
  let series = hashMatch ? cleanText(hashMatch[1], 200) : '';
  const issueNumber = hashMatch ? cleanText(hashMatch[2], 40) : '';
  const parsedSub = hashMatch && hashMatch[3] ? cleanText(hashMatch[3], 200) : '';
  let volume = '';
  if (series) {
    const volM = series.match(/\b(?:vol\.?|volume)\s*(\d+)\b/i);
    if (volM) {
      volume = volM[1];
      series = series.replace(/[,\s]*\(?\b(?:vol\.?|volume)\s*\d+\b\)?/i, '').trim();
    }
    series = series.replace(/\s*\((?:19|20)\d{2}(?:\s*[-–]\s*(?:(?:19|20)\d{2}|present)?)?\)\s*$/i, '').trim();
  }
  const title = hashMatch && parsedSub ? `${series || hashMatch[1].trim()} #${issueNumber}` : rawTitle;
  return {
    provider: 'comicvine',
    collectionType: 'comics',
    title,
    subtitle: cleanText(first.subtitle, 200) || parsedSub || undefined,
    creator: cleanText(first.creator, 240) || undefined,
    publisher: cleanText(first.publisher, 160) || undefined,
    releaseYear: cleanYear(first.releaseYear),
    barcode: cleanText(first.barcode, 64) || undefined,
    format: cleanText(first.format, 120) || undefined,
    genre: cleanText(first.genre, 180) || undefined,
    series: series || undefined,
    issueNumber: issueNumber || undefined,
    volume: volume || undefined,
    coverUrl: safeHttpsUrl(first.coverUrl),
    sourceUrl: safeHttpsUrl(first.sourceUrl) || `https://comicvine.gamespot.com/c/${cvId}/`,
    externalId: cvId,
    externalIdSource: 'Comic Vine',
    metadataSource: 'Comic Vine Auto-Importer',
  };
}

async function importFromIgdb(parsed: URL): Promise<ServerImportedItem> {
  const match = parsed.pathname.match(/^\/games\/([a-z0-9-]+)(?:\/|$)/i);
  if (!match) {
    throw new AutoImportError(
      'Paste an IGDB game URL (e.g. https://www.igdb.com/games/the-legend-of-zelda-breath-of-the-wild).',
      400
    );
  }
  const slug = match[1].toLowerCase();
  const [clientId, clientSecret] = await Promise.all([
    getEffectiveProviderKey('TWITCH_CLIENT_ID'),
    getEffectiveProviderKey('TWITCH_CLIENT_SECRET'),
  ]);
  if (!clientId || !clientSecret) {
    throw new AutoImportError(
      'IGDB credentials (TWITCH_CLIENT_ID & TWITCH_CLIENT_SECRET) are not configured on the server. Add them in Settings, or use the browser Auto-Importer directly on igdb.com.',
      422
    );
  }

  const found = await fetchIgdbGameBySlug(slug, clientId, clientSecret);
  if (!found) {
    throw new AutoImportError(`No IGDB game found for "${slug}".`, 404);
  }

  return {
    provider: 'igdb',
    collectionType: 'games',
    title: cleanText(found.title, 240),
    creator: cleanText(found.creator, 240) || undefined,
    publisher: cleanText(found.publisher, 160) || undefined,
    releaseYear: cleanYear(found.releaseYear),
    format: cleanText(found.format, 120) || 'Physical Edition',
    genre: cleanText(found.genre, 180) || undefined,
    platform: cleanText(found.platform, 100) || undefined,
    series: cleanText(found.series, 200) || undefined,
    rating: found.rating,
    estimatedValue: 0,
    coverUrl: safeHttpsUrl(found.coverUrl),
    notes: cleanText(found.notes, 1500) || undefined,
    sourceUrl: safeHttpsUrl(found.sourceUrl) || `https://www.igdb.com/games/${slug}`,
    externalId: cleanText(found.externalId, 64) || slug,
    externalIdSource: 'IGDB',
    metadataSource: 'IGDB Auto-Importer',
  };
}

/**
 * Resolves a pasted URL from a supported catalog service using strictly validated
 * hostnames and canonical upstream API endpoints (never fetches arbitrary user URLs).
 */
export async function importItemFromUrl(rawUrl: string): Promise<ServerImportedItem> {
  const parsed = parseInputUrl(rawUrl);
  const host = parsed.hostname.toLowerCase();

  if (host === 'themoviedb.org' || host === 'www.themoviedb.org') {
    return importFromTmdb(parsed);
  }
  if (host === 'discogs.com' || host === 'www.discogs.com') {
    return importFromDiscogs(parsed);
  }
  if (GOOGLE_BOOKS_HOST_RE.test(host)) {
    return importFromGoogleBooks(parsed);
  }
  if (host === 'openlibrary.org' || host === 'www.openlibrary.org') {
    return importFromOpenLibrary(parsed);
  }
  if (host === 'comicvine.gamespot.com') {
    return importFromComicVine(parsed);
  }
  if (host === 'igdb.com' || host === 'www.igdb.com') {
    return importFromIgdb(parsed);
  }
  if (host === 'imdb.com' || host === 'www.imdb.com' || host === 'm.imdb.com') {
    throw new AutoImportError(
      'IMDb blocks direct server lookups. Open that IMDb page in your browser and click "Send to Cache" on the Auto-Importer bar (or use Copy JSON).',
      422
    );
  }
  if (AMAZON_HOST_RE.test(host)) {
    throw new AutoImportError(
      'Amazon blocks direct server lookups. Open that Amazon product page in your browser and click "Send to Cache" on the Auto-Importer bar (or use Copy JSON).',
      422
    );
  }

  if (host === 'covrprice.com' || host === 'www.covrprice.com') {
    throw new AutoImportError(
      'CovrPrice blocks direct server lookups and keeps FMV pricing in your browser session. Open that CovrPrice issue page in your browser and click "Send to Cache" on the Auto-Importer bar (or use Copy JSON).',
      422
    );
  }

  throw new AutoImportError(
    'Unsupported URL. Supported sites: TMDB, IMDb, Amazon, Discogs, Google Books, Comic Vine, Open Library, IGDB, and CovrPrice (plus TCDB for trading cards).',
    400
  );
}
