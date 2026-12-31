import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createLocalSqlRouter } from './server/routes.ts';
import { getEffectiveProviderKey, getProviderKeyMeta } from './server/secrets.ts';
import {
  AiIdentifyError,
  identifyItemFromImage,
  validateImagePayload,
} from './server/aiIdentify.ts';
import {
  fetchMarketValuations,
  ValuationCollectionType,
} from './server/marketValuation.ts';
import {
  ComicLookupHints,
  lookupComicVineAccurate,
  parseComicQuery,
} from './server/comicVine.ts';
import {
  ComicVineRateLimitError,
  ComicVineResource,
  defaultComicVineLimiter,
} from './server/comicVineLimiter.ts';
import { AuthedRequest, requireEditor, requireLocalAuth } from './server/auth.ts';
import { BackgroundSyncManager } from './server/backgroundSync.ts';
import {
  decodeAndValidateCoverDataUrl,
  resolveCoverUploadFile,
  saveCoverUpload,
} from './server/uploads.ts';
import { searchIgdbGames } from './server/igdb.ts';
import { searchTcgCards } from './server/tcgApis.ts';
import { parseTcdbCardHtml, parseTcdbChecklistHtml, parseTcdbUrl } from './server/tcdb.ts';
import {
  buildSyncQuery,
  SyncMergeMode,
  SyncPacing,
  SyncScope,
} from './src/lib/metadataSync.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

type CollectionType = 'books' | 'movies' | 'comics' | 'cards' | 'music' | 'games';

interface MetadataCandidate {
  title: string;
  subtitle?: string;
  creator?: string;
  publisher?: string;
  releaseYear?: number;
  barcode?: string;
  format?: string;
  genre?: string;
  style?: string;
  platform?: string;
  platforms?: string[];
  coverUrl?: string;
  backCoverUrl?: string;
  series?: string;
  cardNumber?: string;
  estimatedValue?: number;
  metadataSource: string;
  externalId?: string;
  externalIdSource?: string;
  sourceUrl?: string;
  notes?: string;
}

const ALLOWED_TYPES = new Set<CollectionType>(['books', 'movies', 'comics', 'cards', 'music', 'games']);

const CONDITION_MULTIPLIER: Record<string, number> = {
  mint: 1.35,
  near_mint: 1.15,
  very_good: 0.95,
  good: 0.72,
  fair: 0.5,
  poor: 0.3,
};

const BASELINE_VALUES: Record<CollectionType, number> = {
  books: 22,
  movies: 24,
  comics: 18,
  cards: 12,
  music: 32,
  games: 55,
};

function sanitizeText(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeImageUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 580) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/^http:\/\//, 'https://');
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizeSourceUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 580) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function cleanSeriesName(raw: unknown, opts?: { stripCollectionSuffix?: boolean }): string {
  if (typeof raw !== 'string') return '';
  let s = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  // Strip Amazon "Book 1 of 6: Dune" / "Part 2: ..."
  s = s.replace(/^(?:Book|Part|Volume|Vol\.?)\s+\d+(?:\.\d+)?(?:\s+of\s+\d+)?\s*[:\-–—]\s*/i, '');
  // Strip Open Library "Dune chronicles -- bk. 1" / "Harry Potter, #1" / "Foundation (Book 1)"
  s = s.replace(/\s*(?:--+|;)\s*(?:bk\.?|book|vol\.?|volume|pt\.?|part|#)\s*\d+.*$/i, '');
  s = s.replace(/\s*,\s*(?:bk\.?|book|vol\.?|volume|#)\s*\d+.*$/i, '');
  s = s.replace(/\s*\(\s*(?:book|vol\.?|volume|#)\s*\d+[^)]*\)\s*$/i, '');
  if (opts?.stripCollectionSuffix) {
    s = s.replace(/\s+Collection$/i, '');
  }
  s = s.replace(/\s+/g, ' ').trim().slice(0, 140);
  return s;
}

function parseYear(raw: unknown): number | undefined {
  if (typeof raw === 'number' && raw >= 1800 && raw <= 2100) return Math.round(raw);
  if (typeof raw === 'string') {
    const match = raw.match(/\b(18|19|20)\d{2}\b/);
    if (match) return Number(match[0]);
  }
  return undefined;
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string> = {}, timeoutMs = 6500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Cache/1.0 (https://cache.local)',
        ...headers,
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function detectComicVineResourceFromUrl(url: string): ComicVineResource {
  if (url.includes('/api/volumes/')) return 'volumes';
  if (url.includes('/api/issues/')) return 'issues';
  if (url.includes('/api/volume/')) return 'volume';
  if (url.includes('/api/issue/')) return 'issue';
  return 'search';
}

async function fetchComicVineJson(url: string, timeoutMs = 8000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Cache/1.0 (https://cache.local)',
      },
    });
    if (res.status === 429 || res.status === 420) {
      const resource = detectComicVineResourceFromUrl(url);
      const retryHeader = Number(res.headers.get('Retry-After'));
      const retryAfterSec =
        Number.isFinite(retryHeader) && retryHeader > 0 ? Math.ceil(retryHeader) : undefined;
      throw defaultComicVineLimiter.recordUpstreamRateLimit(resource, retryAfterSec);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export type BookCoverSource = 'auto' | 'openlibrary' | 'googlebooks' | 'amazon';
const ALLOWED_BOOK_SOURCES = new Set<BookCoverSource>(['auto', 'openlibrary', 'googlebooks', 'amazon']);

function isbn13ToIsbn10(raw: string): string {
  const clean = String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(clean)) return clean;
  if (/^978\d{10}$/.test(clean)) {
    const body = clean.slice(3, 12);
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      sum += Number(body[i]) * (10 - i);
    }
    const rem = (11 - (sum % 11)) % 11;
    const check = rem === 10 ? 'X' : String(rem);
    return `${body}${check}`;
  }
  return '';
}

function isbn10ToIsbn13(raw: string): string {
  const clean = String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(clean)) return clean;
  if (/^\d{9}[\dX]$/.test(clean)) {
    const body = `978${clean.slice(0, 9)}`;
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return `${body}${check}`;
  }
  return '';
}

function upgradeGoogleCoverUrl(raw?: string): string {
  const safe = sanitizeImageUrl(raw);
  if (!safe) return '';
  try {
    const u = new URL(safe);
    if (/(^|\.)books\.google\.|books\.googleusercontent\.com$/i.test(u.hostname)) {
      u.searchParams.delete('edge');
      const zoom = Number(u.searchParams.get('zoom'));
      if (!Number.isFinite(zoom) || zoom < 2) {
        u.searchParams.set('zoom', '2');
      }
      return u.toString();
    }
  } catch {
    return safe;
  }
  return safe;
}

function buildAmazonCoverUrl(isbn10: string): string {
  return `https://images-na.ssl-images-amazon.com/images/P/${encodeURIComponent(isbn10)}.01.LZZZZZZZ.jpg`;
}

function buildGoogleCoverUrl(isbn: string): string {
  return `https://books.google.com/books/content?vid=ISBN${encodeURIComponent(isbn)}&printsec=frontcover&img=1&zoom=2`;
}

async function verifyRemoteCoverUrl(url: string, minBytes = 2500, timeoutMs = 3500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headRes = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      headers: { 'User-Agent': 'Cache/1.0 (https://cache.local)' },
    });
    if (!headRes.ok) return false;
    const ct = (headRes.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/') || ct.includes('gif')) return false;
    const cl = headRes.headers.get('content-length');
    if (cl !== null && cl !== '') {
      const bytes = Number(cl);
      return Number.isFinite(bytes) && bytes >= minBytes;
    }
    const getRes = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'User-Agent': 'Cache/1.0 (https://cache.local)' },
    });
    if (!getRes.ok) return false;
    const buf = await getRes.arrayBuffer();
    return buf.byteLength >= minBytes;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(raw: string): string {
  return String(raw || '')
    .replace(/&rlm;|&lrm;|&#x200[ef];|&#820[67];/gi, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 65536 ? String.fromCharCode(code) : ' ';
    });
}

function stripTagsClean(raw: string): string {
  return decodeHtmlEntities(
    String(raw || '')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[\u200E\u200F\u00A0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchAmazonBookMetadata(
  isbn10: string,
  timeoutMs = 5500
): Promise<Partial<MetadataCandidate> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://www.amazon.com/dp/${encodeURIComponent(isbn10)}`, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    if (!html || /validateCaptcha|Enter the characters you see below/i.test(html)) {
      return null;
    }

    const rawTitle = html.match(/id="productTitle"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    const title = sanitizeText(stripTagsClean(rawTitle || ''), 200);

    // Extract authors cleanly from author span / byline
    const bylineMatch = html.match(/id="bylineInfo"[^>]*>([\s\S]{0,4000}?)<\/div>/i)?.[1] || '';
    const authorNames: string[] = [];
    const authorRegex = /class="author[^"]*"[\s\S]{0,400}?<a[^>]*>([^<]+)<\/a>/gi;
    let am: RegExpExecArray | null;
    while ((am = authorRegex.exec(bylineMatch)) !== null) {
      const name = sanitizeText(stripTagsClean(am[1]), 80);
      if (name && !authorNames.includes(name)) authorNames.push(name);
    }
    const creator = authorNames.slice(0, 3).join(', ');

    // Detail bullets (strip <style>/<script> first)
    const bulletsRaw = html.match(/id="detailBullets_feature_div"[^>]*>([\s\S]{0,12000}?)<\/div>\s*<\/div>/i)?.[1]
      || html.match(/id="detailBullets_feature_div"[^>]*>([\s\S]{0,8000})/i)?.[1]
      || '';
    const detailText = stripTagsClean(bulletsRaw);

    const publisherRaw = detailText.match(/Publisher\s*:\s*([^;\n(]+?)(?:\s*\([^)]+\)|\s*;|Language|Publication date|$)/i)?.[1];
    const publisher = sanitizeText((publisherRaw || '').trim(), 140);

    const pubDateRaw = detailText.match(/Publication date\s*:\s*([A-Za-z]+\s+\d{1,2},\s+\d{4}|\d{4})/i)?.[1];
    const releaseYear = parseYear(pubDateRaw);

    const isbn13Raw = detailText.match(/ISBN-13\s*:\s*([0-9\-]{13,17})/i)?.[1];
    const isbn13 = isbn13Raw ? isbn13Raw.replace(/[^0-9]/g, '') : '';

    // Format / binding from active swatch or subtitle
    const subtitleText = stripTagsClean(html.match(/id="productSubtitle"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || '');
    const selectedSwatch = stripTagsClean(
      html.match(/class="swatchElement\s+selected"[\s\S]{0,500}?<span[^>]*>([^<]+)<\/span>/i)?.[1] || ''
    );
    const bindingHint = `${selectedSwatch} ${subtitleText}`;
    let format = '';
    if (/mass\s*market/i.test(bindingHint)) format = 'Mass Market Paperback';
    else if (/hardcover|hardback/i.test(bindingHint)) format = 'Hardcover';
    else if (/paperback|softcover/i.test(bindingHint)) format = 'Paperback';
    else if (/board\s*book/i.test(bindingHint)) format = 'Board Book';
    else if (/spiral/i.test(bindingHint)) format = 'Spiral-bound';
    else if (/kindle/i.test(bindingHint)) format = 'Kindle eBook';
    else if (/audiobook|audible/i.test(bindingHint)) format = 'Audiobook';

    // Genre from breadcrumbs (skip "Books")
    const crumbBlock = html.match(/id="wayfinding-breadcrumbs_feature_div"[^>]*>([\s\S]{0,3500}?)<\/div>/i)?.[1] || '';
    const crumbs: string[] = [];
    const crumbRe = /class="a-link-normal[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = crumbRe.exec(crumbBlock)) !== null) {
      const label = sanitizeText(stripTagsClean(cm[1]), 60);
      if (label && label.toLowerCase() !== 'books' && !crumbs.includes(label)) {
        crumbs.push(label);
      }
    }
    const genre = sanitizeText(crumbs.slice(0, 2).join(', '), 90);

    // Description
    const descBlock = html.match(/id="bookDescription_feature_div"[^>]*>([\s\S]{0,5000}?)<\/div>\s*<\/div>/i)?.[1]
      || html.match(/id="bookDescription_feature_div"[^>]*>([\s\S]{0,2500})/i)?.[1]
      || '';
    const notes = sanitizeText(
      stripTagsClean(descBlock).replace(/\bRead more\b|\bRead less\b/gi, '').trim(),
      320
    );

    // Price
    const priceMatch = html.match(/class="a-price[^"]*"[\s\S]{0,160}?class="a-offscreen">\$?([\d,]+\.\d{2})/i)?.[1];
    const parsedPrice = priceMatch ? Number(priceMatch.replace(/,/g, '')) : NaN;
    const estimatedValue =
      Number.isFinite(parsedPrice) && parsedPrice >= 0.5 && parsedPrice <= 2000
        ? Math.round(parsedPrice * 100) / 100
        : undefined;

    // Hi-res cover URL if available
    const hiRes =
      html.match(/data-old-hires="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/i)?.[1] ||
      html.match(/"hiRes"\s*:\s*"(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/i)?.[1];
    const coverUrl = hiRes ? sanitizeImageUrl(hiRes) : '';

    // Series from Amazon series widget / RPI / detail bullets
    const seriesWidgetRaw = html.match(/id="seriesBulletWidget_feature_div"[^>]*>([\s\S]{0,1200}?)<\/div>/i)?.[1] || '';
    const rpiSeriesRaw = html.match(/id="rpi-attribute-book_details-series"[^>]*>([\s\S]{0,1200}?)<\/div>\s*<\/div>/i)?.[1] || '';
    const detailSeriesMatch = detailText.match(/Series\s*:\s*([^;\n|]+?)(?:\s*\(|\s*;|Print length|Publisher|Language|$)/i)?.[1] || '';
    const seriesWidgetAnchor = seriesWidgetRaw.match(/<a[^>]*>([\s\S]*?)<\/a>/i)?.[1] || '';
    const rpiSeriesAnchor = rpiSeriesRaw.match(/<a[^>]*>([\s\S]*?)<\/a>/i)?.[1] || '';
    const series =
      cleanSeriesName(stripTagsClean(seriesWidgetAnchor || seriesWidgetRaw)) ||
      cleanSeriesName(stripTagsClean(rpiSeriesAnchor || rpiSeriesRaw)) ||
      cleanSeriesName(detailSeriesMatch);

    return {
      ...(title ? { title } : {}),
      ...(creator ? { creator } : {}),
      ...(publisher ? { publisher } : {}),
      ...(releaseYear ? { releaseYear } : {}),
      ...(isbn13 ? { barcode: isbn13 } : {}),
      ...(format ? { format } : {}),
      ...(genre ? { genre } : {}),
      ...(series ? { series } : {}),
      ...(notes ? { notes } : {}),
      ...(estimatedValue !== undefined ? { estimatedValue } : {}),
      ...(coverUrl ? { coverUrl } : {}),
      sourceUrl: `https://www.amazon.com/dp/${encodeURIComponent(isbn10)}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface BookSeed {
  title: string;
  subtitle: string;
  creator: string;
  publisher: string;
  releaseYear?: number;
  format: string;
  genre: string;
  series?: string;
  coverUrl: string;
  isbns: string[];
}

async function fetchBookSeeds(query: string, barcode: string): Promise<BookSeed[]> {
  const seeds: BookSeed[] = [];
  const cleanBarcode = barcode.replace(/[^0-9Xx]/g, '').toUpperCase();
  const isIsbnBarcode = /^\d{9}[\dX]$/.test(cleanBarcode) || /^97[89]\d{10}$/.test(cleanBarcode);

  if (isIsbnBarcode) {
    let matchedDirect = false;
    try {
      const [data, isbnJson] = await Promise.all([
        fetchJsonWithTimeout(
          `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(cleanBarcode)}&format=json&jscmd=data`
        ),
        fetchJsonWithTimeout(
          `https://openlibrary.org/isbn/${encodeURIComponent(cleanBarcode)}.json`,
          {},
          4000
        ).catch(() => null),
      ]);
      const entry = data?.[`ISBN:${cleanBarcode}`];
      if (entry && entry.title) {
        matchedDirect = true;
        const extraIsbns = [
          cleanBarcode,
          ...((entry.identifiers?.isbn_13 || []) as string[]),
          ...((entry.identifiers?.isbn_10 || []) as string[]),
        ].filter(Boolean);
        const olSeries =
          (Array.isArray(entry.series) ? cleanSeriesName(entry.series[0]) : '') ||
          (Array.isArray(isbnJson?.series) ? cleanSeriesName(isbnJson.series[0]) : '');
        seeds.push({
          title: sanitizeText(entry.title, 200),
          subtitle: sanitizeText(entry.subtitle, 200),
          creator: sanitizeText((entry.authors || []).map((a: any) => a.name).join(', '), 180),
          publisher: sanitizeText((entry.publishers || []).map((p: any) => p.name).join(', '), 140),
          releaseYear: parseYear(entry.publish_date),
          format: entry.physical_format ? sanitizeText(entry.physical_format, 60) : 'Hardcover',
          genre: sanitizeText((entry.subjects || []).slice(0, 2).map((s: any) => s.name).join(', '), 90),
          series: olSeries || undefined,
          coverUrl: sanitizeImageUrl(entry.cover?.large || entry.cover?.medium),
          isbns: Array.from(new Set(extraIsbns.map((x) => String(x).replace(/[^0-9Xx]/g, '').toUpperCase()))),
        });
      }
    } catch {
      // Fallback stub below
    }
    if (!matchedDirect) {
      seeds.push({
        title: sanitizeText(query || `ISBN ${cleanBarcode}`, 200),
        subtitle: '',
        creator: '',
        publisher: '',
        format: 'Hardcover',
        genre: '',
        coverUrl: '',
        isbns: [cleanBarcode],
      });
    }
  }

  if (query && (!isIsbnBarcode || seeds.length <= 1)) {
    try {
      const data = await fetchJsonWithTimeout(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=8&fields=title,subtitle,author_name,publisher,first_publish_year,isbn,cover_i,subject`
      );
      for (const doc of data?.docs || []) {
        const rawIsbns = Array.isArray(doc.isbn) ? doc.isbn.map((x: unknown) => String(x).replace(/[^0-9Xx]/g, '').toUpperCase()) : [];
        const preferred = rawIsbns.filter((x: string) => /^978\d{10}$/.test(x) || /^\d{9}[\dX]$/.test(x)).slice(0, 3);
        const isbns = preferred.length > 0 ? preferred : rawIsbns.slice(0, 2);
        if (isbns.length === 0 && !doc.cover_i) continue;
        seeds.push({
          title: sanitizeText(doc.title, 200),
          subtitle: sanitizeText(doc.subtitle, 200),
          creator: sanitizeText((doc.author_name || []).slice(0, 3).join(', '), 180),
          publisher: sanitizeText((doc.publisher || [])[0], 140),
          releaseYear: parseYear(doc.first_publish_year),
          format: 'Hardcover',
          genre: sanitizeText((doc.subject || [])[0], 90),
          coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${encodeURIComponent(String(doc.cover_i))}-L.jpg` : '',
          isbns,
        });
      }
    } catch {
      // Partial seeds still usable
    }
  }

  return seeds;
}

async function lookupBooks(
  query: string,
  barcode: string,
  source: BookCoverSource = 'auto'
): Promise<MetadataCandidate[]> {
  const results: MetadataCandidate[] = [];
  const searchKey = barcode || query;
  if (!searchKey) return results;

  // Amazon Cover lookup via ISBN-10 CDN with verified HEAD check
  if (source === 'amazon') {
    const seeds = await fetchBookSeeds(query, barcode);
    const probes: Array<{ seed: BookSeed; isbn10: string; isbn13: string; url: string }> = [];
    const seenIsbn10 = new Set<string>();
    const perSeedCap = barcode ? 4 : 2;
    for (const seed of seeds) {
      let addedForSeed = 0;
      for (const rawIsbn of seed.isbns) {
        if (addedForSeed >= perSeedCap || probes.length >= 12) break;
        const isbn10 = isbn13ToIsbn10(rawIsbn);
        if (!isbn10 || seenIsbn10.has(isbn10)) continue;
        seenIsbn10.add(isbn10);
        const isbn13 = isbn10ToIsbn13(rawIsbn) || rawIsbn;
        probes.push({ seed, isbn10, isbn13, url: buildAmazonCoverUrl(isbn10) });
        addedForSeed++;
      }
    }
    const checks = await Promise.all(
      probes.map(async (p) => ((await verifyRemoteCoverUrl(p.url, 2500)) ? p : null))
    );
    const seenTitleIsbn = new Set<string>();
    const rawHits: Array<{ seed: BookSeed; isbn10: string; isbn13: string; url: string }> = [];
    for (const hit of checks) {
      if (!hit) continue;
      const key = `${hit.seed.title.toLowerCase()}::${hit.isbn10}`;
      if (seenTitleIsbn.has(key)) continue;
      seenTitleIsbn.add(key);
      rawHits.push(hit);
    }

    // Enrich top hit(s) with full Amazon product metadata (publisher, year, format, genre, price, synopsis, hi-res cover)
    const enrichCount = Math.min(rawHits.length, barcode ? 1 : 2);
    const enrichedList = await Promise.all(
      rawHits.slice(0, enrichCount).map((h) => fetchAmazonBookMetadata(h.isbn10))
    );

    for (let i = 0; i < Math.min(rawHits.length, 8); i++) {
      const hit = rawHits[i];
      const amz = i < enrichedList.length ? enrichedList[i] : null;
      results.push({
        title: amz?.title || hit.seed.title,
        subtitle: hit.seed.subtitle,
        creator: amz?.creator || hit.seed.creator,
        publisher: amz?.publisher || hit.seed.publisher,
        releaseYear: amz?.releaseYear ?? hit.seed.releaseYear,
        barcode: amz?.barcode || hit.isbn13 || hit.isbn10,
        format: amz?.format || hit.seed.format,
        genre: amz?.genre || hit.seed.genre,
        series: amz?.series || hit.seed.series || undefined,
        coverUrl: amz?.coverUrl || hit.url,
        estimatedValue: amz?.estimatedValue ?? 24,
        notes: amz?.notes,
        metadataSource: 'Amazon',
        sourceUrl: amz?.sourceUrl || `https://www.amazon.com/dp/${encodeURIComponent(hit.isbn10)}`,
      });
    }
    return results;
  }

  // Google Books dedicated lookup (JSON API + key-free direct ISBN cover probe fallback)
  if (source === 'googlebooks') {
    try {
      const gQuery = barcode ? `isbn:${barcode.replace(/[^0-9Xx]/g, '')}` : query;
      const googleBooksKey = await getEffectiveProviderKey('GOOGLE_BOOKS_API_KEY');
      const keyParam = googleBooksKey
        ? `&key=${encodeURIComponent(googleBooksKey)}`
        : '';
      const data = await fetchJsonWithTimeout(
        `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(gQuery)}&maxResults=8${keyParam}`
      );
      for (const item of data?.items || []) {
        const info = item.volumeInfo || {};
        const sale = item.saleInfo || {};
        const isbnObj = (info.industryIdentifiers || []).find((i: any) => i.type === 'ISBN_13') ||
          (info.industryIdentifiers || [])[0];
        const price = typeof sale?.listPrice?.amount === 'number' ? Math.round(sale.listPrice.amount * 100) / 100 : undefined;
        const bestImg =
          info.imageLinks?.extraLarge ||
          info.imageLinks?.large ||
          info.imageLinks?.medium ||
          info.imageLinks?.thumbnail ||
          info.imageLinks?.smallThumbnail;
        results.push({
          title: sanitizeText(info.title, 200),
          subtitle: sanitizeText(info.subtitle, 200),
          creator: sanitizeText((info.authors || []).join(', '), 180),
          publisher: sanitizeText(info.publisher, 140),
          releaseYear: parseYear(info.publishedDate),
          barcode: sanitizeText(isbnObj?.identifier || barcode, 40),
          format: info.printType === 'MAGAZINE' ? 'Magazine' : 'Paperback',
          genre: sanitizeText((info.categories || [])[0], 90),
          series: cleanSeriesName(info.seriesInfo?.shortSeriesBookTitle) || undefined,
          coverUrl: upgradeGoogleCoverUrl(bestImg),
          estimatedValue: price ?? 22,
          metadataSource: 'Google Books',
          sourceUrl:
            sanitizeSourceUrl(info.canonicalVolumeLink || info.infoLink) ||
            (isbnObj?.identifier
              ? `https://books.google.com/books?vid=ISBN${encodeURIComponent(String(isbnObj.identifier).replace(/[^0-9Xx]/g, ''))}`
              : undefined),
          notes: sanitizeText(info.description, 320),
        });
      }
    } catch {
      // Fall through to key-free Google Books cover probe via ISBN
    }

    if (results.filter((r) => Boolean(r.coverUrl)).length < 2) {
      const seeds = await fetchBookSeeds(query, barcode);
      const probes: Array<{ seed: BookSeed; isbn: string; url: string }> = [];
      const seenIsbn = new Set<string>();
      for (const seed of seeds) {
        let added = 0;
        for (const rawIsbn of seed.isbns) {
          if (added >= 2 || probes.length >= 10) break;
          const isbn13 = isbn10ToIsbn13(rawIsbn) || rawIsbn;
          if (!isbn13 || seenIsbn.has(isbn13)) continue;
          seenIsbn.add(isbn13);
          probes.push({ seed, isbn: isbn13, url: buildGoogleCoverUrl(isbn13) });
          added++;
        }
      }
      const checks = await Promise.all(
        probes.map(async (p) => ((await verifyRemoteCoverUrl(p.url, 2500)) ? p : null))
      );
      for (const hit of checks) {
        if (!hit) continue;
        results.push({
          title: hit.seed.title,
          subtitle: hit.seed.subtitle,
          creator: hit.seed.creator,
          publisher: hit.seed.publisher,
          releaseYear: hit.seed.releaseYear,
          barcode: hit.isbn,
          format: hit.seed.format,
          genre: hit.seed.genre,
          series: hit.seed.series || undefined,
          coverUrl: hit.url,
          estimatedValue: 22,
          metadataSource: 'Google Books',
          sourceUrl: `https://books.google.com/books?vid=ISBN${encodeURIComponent(hit.isbn)}`,
        });
      }
    }
    return deduplicateResults(results).slice(0, 8);
  }

  // Open Library ISBN direct lookup if barcode provided
  if (barcode && /^[0-9Xx\-]{8,17}$/.test(barcode)) {
    const cleanIsbn = barcode.replace(/[^0-9Xx]/g, '');
    try {
      const [data, isbnJson] = await Promise.all([
        fetchJsonWithTimeout(
          `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(cleanIsbn)}&format=json&jscmd=data`
        ),
        fetchJsonWithTimeout(
          `https://openlibrary.org/isbn/${encodeURIComponent(cleanIsbn)}.json`,
          {},
          4000
        ).catch(() => null),
      ]);
      const entry = data?.[`ISBN:${cleanIsbn}`];
      if (entry && entry.title) {
        const olSeries =
          (Array.isArray(entry.series) ? cleanSeriesName(entry.series[0]) : '') ||
          (Array.isArray(isbnJson?.series) ? cleanSeriesName(isbnJson.series[0]) : '');
        results.push({
          title: sanitizeText(entry.title, 200),
          subtitle: sanitizeText(entry.subtitle, 200),
          creator: sanitizeText((entry.authors || []).map((a: any) => a.name).join(', '), 180),
          publisher: sanitizeText((entry.publishers || []).map((p: any) => p.name).join(', '), 140),
          releaseYear: parseYear(entry.publish_date),
          barcode: cleanIsbn,
          format: entry.physical_format ? sanitizeText(entry.physical_format, 60) : 'Hardcover',
          genre: sanitizeText((entry.subjects || []).slice(0, 2).map((s: any) => s.name).join(', '), 90),
          series: olSeries || undefined,
          coverUrl: sanitizeImageUrl(entry.cover?.large || entry.cover?.medium),
          estimatedValue: 26,
          metadataSource: 'Open Library',
          sourceUrl:
            sanitizeSourceUrl(entry.url) ||
            `https://openlibrary.org/isbn/${encodeURIComponent(cleanIsbn)}`,
        });
      }
    } catch {
      // Fallback to search below
    }
  }

  // Open Library Search
  if (results.length < 4) {
    try {
      const q = barcode ? `isbn:${barcode.replace(/[^0-9Xx]/g, '')}` : query;
      const data = await fetchJsonWithTimeout(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=6&fields=title,subtitle,author_name,publisher,first_publish_year,isbn,cover_i,subject,series`
      );
      for (const doc of data?.docs || []) {
        const isbn = Array.isArray(doc.isbn) ? doc.isbn[0] : barcode;
        const docSeries = Array.isArray(doc.series) ? cleanSeriesName(doc.series[0]) : '';
        results.push({
          title: sanitizeText(doc.title, 200),
          subtitle: sanitizeText(doc.subtitle, 200),
          creator: sanitizeText((doc.author_name || []).slice(0, 3).join(', '), 180),
          publisher: sanitizeText((doc.publisher || [])[0], 140),
          releaseYear: parseYear(doc.first_publish_year),
          barcode: sanitizeText(isbn, 40),
          format: 'Hardcover',
          genre: sanitizeText((doc.subject || [])[0], 90),
          series: docSeries || undefined,
          coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${encodeURIComponent(String(doc.cover_i))}-L.jpg` : '',
          estimatedValue: 24,
          metadataSource: 'Open Library',
          sourceUrl:
            typeof doc.key === 'string' && /^\/works\/[A-Za-z0-9]+$/.test(doc.key)
              ? `https://openlibrary.org${doc.key}`
              : isbn
                ? `https://openlibrary.org/isbn/${encodeURIComponent(String(isbn).replace(/[^0-9Xx]/g, ''))}`
                : undefined,
        });
      }
    } catch {
      // Continue to Google Books
    }
  }

  if (source === 'openlibrary') {
    return deduplicateResults(results).slice(0, 8);
  }

  // Google Books API (uses optional server key from .env or Settings)
  try {
    const gQuery = barcode ? `isbn:${barcode.replace(/[^0-9Xx]/g, '')}` : query;
    const googleBooksKey = await getEffectiveProviderKey('GOOGLE_BOOKS_API_KEY');
    const keyParam = googleBooksKey
      ? `&key=${encodeURIComponent(googleBooksKey)}`
      : '';
    const data = await fetchJsonWithTimeout(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(gQuery)}&maxResults=5${keyParam}`
    );
    for (const item of data?.items || []) {
      const info = item.volumeInfo || {};
      const sale = item.saleInfo || {};
      const isbnObj = (info.industryIdentifiers || []).find((i: any) => i.type === 'ISBN_13') ||
        (info.industryIdentifiers || [])[0];
      const price = typeof sale?.listPrice?.amount === 'number' ? Math.round(sale.listPrice.amount * 100) / 100 : undefined;
      const bestImg =
        info.imageLinks?.extraLarge ||
        info.imageLinks?.large ||
        info.imageLinks?.medium ||
        info.imageLinks?.thumbnail ||
        info.imageLinks?.smallThumbnail;
      results.push({
        title: sanitizeText(info.title, 200),
        subtitle: sanitizeText(info.subtitle, 200),
        creator: sanitizeText((info.authors || []).join(', '), 180),
        publisher: sanitizeText(info.publisher, 140),
        releaseYear: parseYear(info.publishedDate),
        barcode: sanitizeText(isbnObj?.identifier || barcode, 40),
        format: info.printType === 'MAGAZINE' ? 'Magazine' : 'Paperback',
        genre: sanitizeText((info.categories || [])[0], 90),
        series: cleanSeriesName(info.seriesInfo?.shortSeriesBookTitle) || undefined,
        coverUrl: upgradeGoogleCoverUrl(bestImg),
        estimatedValue: price ?? 22,
        metadataSource: 'Google Books',
        sourceUrl:
          sanitizeSourceUrl(info.canonicalVolumeLink || info.infoLink) ||
          (isbnObj?.identifier
            ? `https://books.google.com/books?vid=ISBN${encodeURIComponent(String(isbnObj.identifier).replace(/[^0-9Xx]/g, ''))}`
            : undefined),
        notes: sanitizeText(info.description, 320),
      });
    }
  } catch {
    // Graceful partial result return
  }

  return deduplicateResults(results).slice(0, 8);
}

const TMDB_MOVIE_GENRE_FALLBACK: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Science Fiction',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

let tmdbGenreCache: { map: Record<number, string>; fetchedAt: number } | null = null;
const TMDB_GENRE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

async function getTmdbMovieGenreMap(tmdbKey: string): Promise<Record<number, string>> {
  if (tmdbGenreCache && Date.now() - tmdbGenreCache.fetchedAt < TMDB_GENRE_CACHE_TTL_MS) {
    return tmdbGenreCache.map;
  }
  const merged: Record<number, string> = { ...TMDB_MOVIE_GENRE_FALLBACK };
  try {
    const data = await fetchJsonWithTimeout(
      `https://api.themoviedb.org/3/genre/movie/list?api_key=${encodeURIComponent(tmdbKey)}&language=en-US`,
      {},
      4000
    );
    if (Array.isArray(data?.genres)) {
      for (const g of data.genres) {
        if (typeof g?.id === 'number' && typeof g?.name === 'string' && g.name.trim()) {
          merged[g.id] = sanitizeText(g.name, 40);
        }
      }
      tmdbGenreCache = { map: merged, fetchedAt: Date.now() };
    }
  } catch {
    // Use official fallback table if genre list endpoint is unavailable
  }
  return merged;
}

function resolveTmdbGenres(
  detail: any,
  genreIds: unknown,
  genreMap: Record<number, string>
): string {
  const names: string[] = [];
  const pushUnique = (raw: unknown) => {
    const cleaned = sanitizeText(raw, 40);
    if (!cleaned) return;
    if (!names.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
      names.push(cleaned);
    }
  };

  if (Array.isArray(detail?.genres)) {
    for (const g of detail.genres) {
      pushUnique(g?.name);
    }
  }
  if (names.length === 0 && Array.isArray(genreIds)) {
    for (const id of genreIds) {
      if (typeof id === 'number' && genreMap[id]) {
        pushUnique(genreMap[id]);
      }
    }
  }
  return names.length > 0 ? sanitizeText(names.slice(0, 3).join(', '), 90) : 'Film';
}

async function lookupMovies(query: string, barcode: string): Promise<MetadataCandidate[]> {
  const results: MetadataCandidate[] = [];
  const term = query || barcode;
  if (!term) return results;

  // TMDB if server key is configured (.env or Settings)
  const tmdbKey = await getEffectiveProviderKey('TMDB_API_KEY');
  if (tmdbKey && query) {
    try {
      const [data, genreMap] = await Promise.all([
        fetchJsonWithTimeout(
          `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(query)}&page=1`
        ),
        getTmdbMovieGenreMap(tmdbKey),
      ]);
      const tmdbMovies = (data?.results || []).slice(0, 6);
      const detailsList = await Promise.all(
        tmdbMovies.slice(0, 3).map((m: any) =>
          typeof m.id === 'number' && Number.isInteger(m.id) && m.id > 0
            ? fetchJsonWithTimeout(
                `https://api.themoviedb.org/3/movie/${m.id}?api_key=${encodeURIComponent(tmdbKey)}`,
                {},
                4000
              ).catch(() => null)
            : Promise.resolve(null)
        )
      );
      for (let i = 0; i < tmdbMovies.length; i++) {
        const m = tmdbMovies[i];
        const detail = i < detailsList.length ? detailsList[i] : null;
        const collectionSeries = cleanSeriesName(detail?.belongs_to_collection?.name, {
          stripCollectionSuffix: true,
        });
        results.push({
          title: sanitizeText(m.title, 200),
          creator: '',
          publisher: 'TMDB Catalog',
          releaseYear: parseYear(m.release_date),
          barcode: barcode,
          format: '4K UHD Blu-ray',
          genre: resolveTmdbGenres(detail, m.genre_ids, genreMap),
          series: collectionSeries || undefined,
          coverUrl: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : '',
          estimatedValue: 26,
          metadataSource: 'TMDB',
          sourceUrl:
            typeof m.id === 'number' && Number.isInteger(m.id) && m.id > 0
              ? `https://www.themoviedb.org/movie/${m.id}`
              : undefined,
          notes: sanitizeText(m.overview, 320),
        });
      }
    } catch {
      // Fallback to iTunes
    }
  }

  // iTunes Movie Search (no API key required)
  try {
    const data = await fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=movie&entity=movie&limit=6`
    );
    for (const r of data?.results || []) {
      const art = typeof r.artworkUrl100 === 'string' ? r.artworkUrl100.replace('100x100bb', '600x600bb') : '';
      const trackName = sanitizeText(r.trackName || r.collectionName, 200);
      const rawCollection = sanitizeText(r.collectionName, 140);
      const itunesSeries =
        rawCollection &&
        trackName &&
        rawCollection.toLowerCase() !== trackName.toLowerCase()
          ? cleanSeriesName(rawCollection, { stripCollectionSuffix: true })
          : '';
      results.push({
        title: trackName,
        creator: sanitizeText(r.artistName, 180),
        publisher: sanitizeText(r.contentAdvisoryRating ? `Rated ${r.contentAdvisoryRating}` : 'Studio Release', 120),
        releaseYear: parseYear(r.releaseDate),
        barcode: barcode,
        format: 'Blu-ray',
        genre: sanitizeText(r.primaryGenreName, 90),
        series: itunesSeries || undefined,
        coverUrl: sanitizeImageUrl(art),
        estimatedValue: typeof r.trackPrice === 'number' && r.trackPrice > 0 ? Math.max(15, Math.round(r.trackPrice + 8)) : 22,
        metadataSource: 'iTunes Catalog',
        sourceUrl: sanitizeSourceUrl(r.trackViewUrl || r.collectionViewUrl) || undefined,
        notes: sanitizeText(r.shortDescription || r.longDescription, 320),
      });
    }
  } catch {
    // Graceful fallback
  }

  return deduplicateResults(results).slice(0, 8);
}

function formatMusicTag(raw: unknown): string {
  const s = sanitizeText(raw, 60);
  if (!s) return '';
  return s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

async function lookupMusic(query: string, barcode: string): Promise<MetadataCandidate[]> {
  const results: MetadataCandidate[] = [];
  const term = query || barcode;
  if (!term) return results;

  // Discogs if token configured (.env or Settings)
  const discogsToken = await getEffectiveProviderKey('DISCOGS_TOKEN');
  if (discogsToken) {
    try {
      const param = barcode ? `barcode=${encodeURIComponent(barcode)}` : `q=${encodeURIComponent(query)}&type=release`;
      const data = await fetchJsonWithTimeout(
        `https://api.discogs.com/database/search?${param}&per_page=5`,
        { Authorization: `Discogs token=${discogsToken}` }
      );
      for (const r of data?.results || []) {
        const parts = String(r.title || '').split(' - ');
        const styleList = Array.isArray(r.style)
          ? r.style.map((s: unknown) => sanitizeText(s, 60)).filter(Boolean).slice(0, 3)
          : [];
        results.push({
          title: sanitizeText(parts.slice(1).join(' - ') || r.title, 200),
          creator: sanitizeText(parts.length > 1 ? parts[0] : '', 180),
          publisher: sanitizeText((r.label || [])[0], 140),
          releaseYear: parseYear(r.year),
          barcode: sanitizeText((r.barcode || [])[0] || barcode, 40),
          format: sanitizeText((r.format || []).slice(0, 2).join(' ') || 'Vinyl LP', 60),
          genre: sanitizeText((r.genre || [])[0], 90),
          style: styleList.length > 0 ? sanitizeText(styleList.join(', '), 140) : undefined,
          coverUrl: sanitizeImageUrl(r.cover_image),
          estimatedValue: 34,
          metadataSource: 'Discogs',
          sourceUrl:
            typeof r.uri === 'string' && r.uri.startsWith('/')
              ? sanitizeSourceUrl(`https://www.discogs.com${r.uri}`) || undefined
              : typeof r.id === 'number' && Number.isInteger(r.id) && r.id > 0
                ? `https://www.discogs.com/${r.type === 'master' ? 'master' : 'release'}/${r.id}`
                : undefined,
        });
      }
    } catch {
      // Fallback
    }
  }

  // iTunes Album Search (real artwork + retail price, no key required)
  try {
    const data = await fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=album&limit=6`
    );
    for (const r of data?.results || []) {
      const art = typeof r.artworkUrl100 === 'string' ? r.artworkUrl100.replace('100x100bb', '600x600bb') : '';
      results.push({
        title: sanitizeText(r.collectionName, 200),
        creator: sanitizeText(r.artistName, 180),
        publisher: sanitizeText(r.copyright, 140),
        releaseYear: parseYear(r.releaseDate),
        barcode: barcode,
        format: 'Vinyl LP',
        genre: sanitizeText(r.primaryGenreName, 90),
        coverUrl: sanitizeImageUrl(art),
        estimatedValue: typeof r.collectionPrice === 'number' && r.collectionPrice > 0 ? Math.max(24, Math.round(r.collectionPrice * 2.5)) : 32,
        metadataSource: 'iTunes Catalog',
        sourceUrl: sanitizeSourceUrl(r.collectionViewUrl || r.trackViewUrl) || undefined,
      });
    }
  } catch {
    // Fallback to MusicBrainz
  }

  // MusicBrainz (supports barcode query + release-group genres/styles)
  const hasStyleResult = results.some((r) => Boolean(r.style));
  if (results.length < 4 || !hasStyleResult) {
    try {
      const mbQuery = barcode ? `barcode:${barcode.replace(/[^0-9]/g, '')}` : query;
      const data = await fetchJsonWithTimeout(
        `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(mbQuery)}&fmt=json&limit=5`
      );
      const releases = Array.isArray(data?.releases) ? data.releases : [];
      const topRgId = releases
        .map((rel: any) => rel?.['release-group']?.id)
        .find((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));

      let rgGenre = '';
      let rgStyle = '';
      if (topRgId) {
        const rg = await fetchJsonWithTimeout(
          `https://musicbrainz.org/ws/2/release-group/${topRgId}?inc=genres+tags&fmt=json`,
          {},
          4000
        ).catch(() => null);
        const rawList = Array.isArray(rg?.genres) && rg.genres.length > 0
          ? rg.genres
          : Array.isArray(rg?.tags)
            ? rg.tags
            : [];
        const sortedNames = rawList
          .filter((t: any) => typeof t?.name === 'string' && !t.name.includes('/'))
          .sort((a: any, b: any) => (Number(b.count) || 0) - (Number(a.count) || 0))
          .map((t: any) => formatMusicTag(t.name))
          .filter(Boolean);
        const deduped: string[] = [];
        for (const name of sortedNames) {
          if (!deduped.some((existing) => existing.toLowerCase() === name.toLowerCase())) {
            deduped.push(name);
          }
        }
        if (deduped.length > 0) rgGenre = sanitizeText(deduped[0], 90);
        if (deduped.length > 1) rgStyle = sanitizeText(deduped.slice(1, 4).join(', '), 140);
      }

      if (rgStyle) {
        const topRel = releases.find((rel: any) => rel?.['release-group']?.id === topRgId);
        const topTitle = String(topRel?.title || '').trim().toLowerCase();
        const topArtist = ((topRel?.['artist-credit'] || []) as any[])
          .map((a) => String(a?.name || '').trim())
          .filter(Boolean)
          .join(', ')
          .toLowerCase();
        for (const existing of results) {
          if (existing.style) continue;
          const eTitle = existing.title.trim().toLowerCase();
          const eArtist = (existing.creator || '').trim().toLowerCase();
          const titleMatches =
            Boolean(topTitle) && (eTitle === topTitle || eTitle.startsWith(`${topTitle} (`));
          const artistMatches =
            !topArtist || !eArtist || eArtist.includes(topArtist) || topArtist.includes(eArtist);
          if (titleMatches && artistMatches) {
            existing.style = rgStyle;
            if (!existing.genre && rgGenre) existing.genre = rgGenre;
          }
        }
      }

      for (const rel of releases) {
        const artist = (rel['artist-credit'] || []).map((a: any) => a.name).join(', ');
        const label = (rel['label-info'] || [])[0]?.label?.name || '';
        const format = (rel.media || [])[0]?.format || 'Vinyl LP';
        const matchesTopRg = Boolean(topRgId && rel?.['release-group']?.id === topRgId);
        results.push({
          title: sanitizeText(rel.title, 200),
          creator: sanitizeText(artist, 180),
          publisher: sanitizeText(label, 140),
          releaseYear: parseYear(rel.date),
          barcode: sanitizeText(rel.barcode || barcode, 40),
          format: sanitizeText(format, 60),
          genre: matchesTopRg ? rgGenre : '',
          style: matchesTopRg && rgStyle ? rgStyle : undefined,
          coverUrl: '',
          estimatedValue: 30,
          metadataSource: 'MusicBrainz',
          sourceUrl:
            typeof rel.id === 'string' && /^[0-9a-f-]{36}$/i.test(rel.id)
              ? `https://musicbrainz.org/release/${rel.id}`
              : undefined,
        });
      }
    } catch {
      // Graceful fallback
    }
  }

  return deduplicateResults(results).slice(0, 8);
}

async function lookupComics(
  query: string,
  barcode: string,
  hints: ComicLookupHints = {}
): Promise<MetadataCandidate[]> {
  const results: MetadataCandidate[] = [];
  const term = query || barcode;
  if (!term && !hints.series && !hints.comicVineId) return results;

  const parsed = parseComicQuery(query, hints);

  // Comic Vine if key configured (.env or Settings)
  const comicVineKey = await getEffectiveProviderKey('COMICVINE_API_KEY');
  if (comicVineKey && (query || hints.series || hints.comicVineId)) {
    const cvResults = await lookupComicVineAccurate(
      query,
      barcode,
      comicVineKey,
      hints,
      (url) => fetchComicVineJson(url),
      defaultComicVineLimiter
    );
    for (const c of cvResults) {
      results.push(c);
    }
    // Never pollute exact single-issue or direct-ID Comic Vine lookups with unrelated Open Library books
    if (results.length > 0 || parsed.issueBase || hints.comicVineId) {
      return deduplicateResults(results).slice(0, 8);
    }
  } else if (hints.comicVineId) {
    throw new Error('COMICVINE_API_KEY_MISSING');
  }

  // Open Library graphic novels / collected editions fallback (only when no specific single issue was requested)
  if (!parsed.issueBase) {
    const olBooks = await lookupBooks(query ? `${query} comic` : '', barcode);
    for (const b of olBooks) {
      results.push({
        ...b,
        format: b.format === 'Hardcover' ? 'Hardcover Omnibus' : 'Trade Paperback',
        genre: b.genre || 'Graphic Novel',
      });
    }
  }

  return deduplicateResults(results).slice(0, 8);
}

async function lookupGames(
  query: string,
  barcode: string,
  platformHint?: string
): Promise<MetadataCandidate[]> {
  const results: MetadataCandidate[] = [];
  const term = query || barcode;
  if (!term) return results;

  // IGDB API (via Twitch OAuth2 client credentials) if configured (.env or Settings)
  const [twitchClientId, twitchClientSecret] = await Promise.all([
    getEffectiveProviderKey('TWITCH_CLIENT_ID'),
    getEffectiveProviderKey('TWITCH_CLIENT_SECRET'),
  ]);
  if (twitchClientId && twitchClientSecret && query) {
    try {
      const igdbResults = await searchIgdbGames(query, twitchClientId, twitchClientSecret, {
        barcode,
        platform: platformHint,
      });
      results.push(...igdbResults);
    } catch {
      // Fall through to secondary game catalogs
    }
  }

  // RAWG API if server key configured (.env or Settings)
  const rawgKey = await getEffectiveProviderKey('RAWG_API_KEY');
  if (rawgKey && query) {
    try {
      const data = await fetchJsonWithTimeout(
        `https://api.rawg.io/api/games?key=${encodeURIComponent(rawgKey)}&search=${encodeURIComponent(query)}&page_size=6`
      );
      for (const g of data?.results || []) {
        const rawgPlatforms: string[] = Array.isArray(g.parent_platforms)
          ? g.parent_platforms
              .map((p: any) => sanitizeText(p?.platform?.name, 80))
              .filter(Boolean)
          : [];
        const matchedPlatform =
          platformHint && rawgPlatforms.length > 0
            ? rawgPlatforms.find((p) =>
                p.toLowerCase().includes(platformHint.toLowerCase()) ||
                platformHint.toLowerCase().includes(p.toLowerCase())
              ) || rawgPlatforms[0]
            : rawgPlatforms[0];
        results.push({
          title: sanitizeText(g.name, 200),
          creator: '',
          publisher: '',
          releaseYear: parseYear(g.released),
          barcode,
          format: 'Physical Edition',
          genre: sanitizeText((g.genres || []).slice(0, 2).map((x: any) => x.name).join(', '), 90),
          platform: matchedPlatform || undefined,
          platforms: rawgPlatforms.length > 0 ? rawgPlatforms : undefined,
          coverUrl: sanitizeImageUrl(g.background_image),
          estimatedValue: 59,
          metadataSource: 'RAWG',
          sourceUrl:
            typeof g.slug === 'string' && /^[a-z0-9-]+$/i.test(g.slug)
              ? `https://rawg.io/games/${encodeURIComponent(g.slug)}`
              : typeof g.id === 'number' && Number.isInteger(g.id) && g.id > 0
                ? `https://rawg.io/games/${g.id}`
                : undefined,
        });
      }
    } catch {
      // Fallback
    }
  }

  // iTunes Software/Games fallback for real titles & artwork without API keys
  try {
    const data = await fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=software&entity=software&limit=5`
    );
    for (const r of data?.results || []) {
      const art = typeof r.artworkUrl512 === 'string'
        ? r.artworkUrl512
        : typeof r.artworkUrl100 === 'string'
        ? r.artworkUrl100.replace('100x100bb', '512x512bb')
        : '';
      results.push({
        title: sanitizeText(r.trackName, 200),
        creator: sanitizeText(r.sellerName || r.artistName, 180),
        publisher: sanitizeText(r.sellerName, 140),
        releaseYear: parseYear(r.releaseDate),
        barcode,
        format: 'Standard Edition',
        genre: sanitizeText(r.primaryGenreName, 90),
        coverUrl: sanitizeImageUrl(art),
        estimatedValue: 50,
        metadataSource: 'App Catalog',
        sourceUrl: sanitizeSourceUrl(r.trackViewUrl) || undefined,
      });
    }
  } catch {
    // Graceful fallback
  }

  return deduplicateResults(results).slice(0, 8);
}

function deduplicateResults(items: MetadataCandidate[]): MetadataCandidate[] {
  const seen = new Set<string>();
  const out: MetadataCandidate[] = [];
  for (const item of items) {
    if (!item.title) continue;
    const key = `${item.title.toLowerCase()}|${(item.creator || '').toLowerCase()}|${item.releaseYear || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

async function startServer() {
  const app = express();

  // Minimal security headers compatible with iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Authenticated cover image upload (mounted before global 1mb JSON limit)
  app.post(
    '/api/local/uploads/cover',
    requireLocalAuth,
    requireEditor,
    express.json({ limit: '4mb' }),
    (req: AuthedRequest, res: Response) => {
      const validated = decodeAndValidateCoverDataUrl(req.body?.dataUrl);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }
      try {
        const saved = saveCoverUpload(validated.buffer, validated.format.ext);
        res.status(201).json({ url: saved.url });
      } catch {
        res.status(500).json({ error: 'Unable to save uploaded cover image.' });
      }
    }
  );

  // Serve uploaded cover images with strict filename allowlist & path confinement
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const file = resolveCoverUploadFile(String(req.params.filename || ''));
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(file.filePath);
  });

  // Authenticated TCDB saved-HTML parser (mounted before global 1mb JSON limit)
  app.post(
    '/api/tcdb/parse-html',
    requireLocalAuth,
    express.json({ limit: '5mb' }),
    (req: AuthedRequest, res: Response) => {
      const kind = req.body?.kind === 'card' ? 'card' : 'checklist';
      const html = typeof req.body?.html === 'string' ? req.body.html : '';
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';

      if (!html || html.length < 40) {
        res.status(400).json({ error: 'Provide saved HTML from a tcdb.com page.' });
        return;
      }
      if (html.length > 4_500_000) {
        res.status(413).json({ error: 'HTML file exceeds the 4.5 MB maximum size.' });
        return;
      }

      let canonicalUrl = '';
      if (rawUrl) {
        try {
          canonicalUrl = parseTcdbUrl(rawUrl).url.toString();
        } catch {
          res.status(400).json({ error: 'Optional URL must be a valid tcdb.com address.' });
          return;
        }
      }

      try {
        if (kind === 'card') {
          const card = parseTcdbCardHtml(html, canonicalUrl);
          res.json({ card });
          return;
        }
        const parsed = parseTcdbChecklistHtml(html, canonicalUrl);
        if (parsed.cards.length === 0) {
          res.status(422).json({
            error: 'No TCDB checklist rows were found in that HTML. Make sure you saved a Checklist.cfm page.',
          });
          return;
        }
        res.json({
          checklist: {
            title: parsed.title,
            seriesUrl: canonicalUrl,
            publisher: parsed.publisher,
            sport: parsed.sport,
            releaseYear: parsed.releaseYear,
            totalCards: parsed.cards.length,
            cards: parsed.cards,
            truncated: false,
          },
        });
      } catch {
        res.status(422).json({ error: 'Unable to parse card data from the supplied HTML.' });
      }
    }
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'cache' });
  });

  app.use('/api', createLocalSqlRouter());

  app.get('/api/providers/status', async (_req: Request, res: Response) => {
    const [
      googleBooks,
      tmdb,
      discogs,
      comicvine,
      twitchClientId,
      twitchClientSecret,
      rawg,
      pricecharting,
      ebayClientId,
      ebayClientSecret,
    ] = await Promise.all([
      getProviderKeyMeta('GOOGLE_BOOKS_API_KEY'),
      getProviderKeyMeta('TMDB_API_KEY'),
      getProviderKeyMeta('DISCOGS_TOKEN'),
      getProviderKeyMeta('COMICVINE_API_KEY'),
      getProviderKeyMeta('TWITCH_CLIENT_ID'),
      getProviderKeyMeta('TWITCH_CLIENT_SECRET'),
      getProviderKeyMeta('RAWG_API_KEY'),
      getProviderKeyMeta('PRICECHARTING_API_TOKEN'),
      getProviderKeyMeta('EBAY_CLIENT_ID'),
      getProviderKeyMeta('EBAY_CLIENT_SECRET'),
    ]);

    res.json({
      providers: [
        {
          id: 'openlibrary',
          name: 'Open Library',
          collections: ['books', 'comics'],
          requiresKey: false,
          configured: true,
          keySource: 'none',
          maskedHint: null,
          envVar: null,
          description: 'ISBN barcode lookups, bibliographic records, and cover artwork.',
        },
        {
          id: 'googlebooks',
          name: 'Google Books',
          collections: ['books'],
          requiresKey: false,
          configured: true,
          enhancedKeyConfigured: googleBooks.configured,
          keySource: googleBooks.source,
          maskedHint: googleBooks.maskedHint,
          envVar: 'GOOGLE_BOOKS_API_KEY',
          description: 'Book descriptions, categories, and retail list prices.',
        },
        {
          id: 'itunes',
          name: 'iTunes Catalog',
          collections: ['movies', 'music', 'games'],
          requiresKey: false,
          configured: true,
          keySource: 'none',
          maskedHint: null,
          envVar: null,
          description: 'High-resolution artwork, release dates, genres, and reference pricing.',
        },
        {
          id: 'musicbrainz',
          name: 'MusicBrainz',
          collections: ['music'],
          requiresKey: false,
          configured: true,
          keySource: 'none',
          maskedHint: null,
          envVar: null,
          description: 'Open discography database with UPC/EAN barcode resolution.',
        },
        {
          id: 'tcg_public',
          name: 'Scryfall · Pokémon TCG · YGOPRODeck',
          collections: ['cards'],
          requiresKey: false,
          configured: true,
          keySource: 'none',
          maskedHint: null,
          envVar: null,
          description: 'Free public APIs for Magic: The Gathering, Pokémon TCG, and Yu-Gi-Oh! card lookups, set checklists, artwork, and market prices.',
        },
        {
          id: 'tmdb',
          name: 'TMDB (The Movie Database)',
          collections: ['movies'],
          requiresKey: true,
          configured: tmdb.configured,
          keySource: tmdb.source,
          maskedHint: tmdb.maskedHint,
          envVar: 'TMDB_API_KEY',
          description: 'Detailed movie posters, casts, and production metadata.',
        },
        {
          id: 'discogs',
          name: 'Discogs',
          collections: ['music'],
          requiresKey: true,
          configured: discogs.configured,
          keySource: discogs.source,
          maskedHint: discogs.maskedHint,
          envVar: 'DISCOGS_TOKEN',
          description: 'Vinyl pressing variants, catalog records, and condition-graded Marketplace Price Suggestions.',
        },
        {
          id: 'comicvine',
          name: 'Comic Vine',
          collections: ['comics'],
          requiresKey: true,
          configured: comicvine.configured,
          keySource: comicvine.source,
          maskedHint: comicvine.maskedHint,
          envVar: 'COMICVINE_API_KEY',
          description: 'Issue numbers, volumes, story arcs, and publisher records.',
        },
        {
          id: 'igdb_client_id',
          name: 'IGDB (Twitch Client ID)',
          collections: ['games'],
          requiresKey: true,
          configured: twitchClientId.configured,
          keySource: twitchClientId.source,
          maskedHint: twitchClientId.maskedHint,
          envVar: 'TWITCH_CLIENT_ID',
          description: 'Twitch Developer Client ID for IGDB video game metadata, studios, platforms, and box art (requires Client Secret below).',
        },
        {
          id: 'igdb_client_secret',
          name: 'IGDB (Twitch Client Secret)',
          collections: ['games'],
          requiresKey: true,
          configured: twitchClientSecret.configured,
          keySource: twitchClientSecret.source,
          maskedHint: twitchClientSecret.maskedHint,
          envVar: 'TWITCH_CLIENT_SECRET',
          description: 'Twitch Developer Client Secret paired with your Client ID for IGDB OAuth2 authentication.',
        },
        {
          id: 'rawg',
          name: 'RAWG Video Games',
          collections: ['games'],
          requiresKey: true,
          configured: rawg.configured,
          keySource: rawg.source,
          maskedHint: rawg.maskedHint,
          envVar: 'RAWG_API_KEY',
          description: 'Platform metadata, screenshots, genres, and release history.',
        },
        {
          id: 'pricecharting',
          name: 'PriceCharting',
          collections: ['comics', 'games'],
          requiresKey: true,
          configured: pricecharting.configured,
          keySource: pricecharting.source,
          maskedHint: pricecharting.maskedHint,
          envVar: 'PRICECHARTING_API_TOKEN',
          description: 'Historical market valuations for comics (Ungraded through 9.8) and video games (Loose / CIB / New / Graded).',
        },
        {
          id: 'ebay_client_id',
          name: 'eBay Browse API (Client ID)',
          collections: ['books', 'movies', 'comics', 'cards', 'music', 'games'],
          requiresKey: true,
          configured: ebayClientId.configured,
          keySource: ebayClientId.source,
          maskedHint: ebayClientId.maskedHint,
          envVar: 'EBAY_CLIENT_ID',
          description: 'eBay OAuth Client ID for live active market comps across all collections (requires Client Secret below).',
        },
        {
          id: 'ebay_client_secret',
          name: 'eBay Browse API (Client Secret)',
          collections: ['books', 'movies', 'comics', 'cards', 'music', 'games'],
          requiresKey: true,
          configured: ebayClientSecret.configured,
          keySource: ebayClientSecret.source,
          maskedHint: ebayClientSecret.maskedHint,
          envVar: 'EBAY_CLIENT_SECRET',
          description: 'eBay OAuth Client Secret paired with your Client ID for Browse API market comps.',
        },
      ],
    });
  });

  // Live Comic Vine hourly quota & cache snapshot (never exposes API key)
  app.get('/api/metadata/comicvine/quota', async (_req: Request, res: Response) => {
    const meta = await getProviderKeyMeta('COMICVINE_API_KEY');
    res.json({
      configured: meta.configured,
      ...defaultComicVineLimiter.getQuotaSnapshot(),
    });
  });

  // Persistent server-side background metadata sync (runs independently of browser tabs/focus)
  const backgroundSyncManager = new BackgroundSyncManager(
    async (item, opts) => {
      const spec = buildSyncQuery(item);
      if (!spec.query && !spec.barcode && !spec.series && !spec.comicVineId) {
        return { candidates: [] };
      }
      if (item.collectionType === 'books') {
        const src: BookCoverSource =
          opts?.bookSource && ALLOWED_BOOK_SOURCES.has(opts.bookSource) ? opts.bookSource : 'auto';
        return { candidates: await lookupBooks(spec.query, spec.barcode, src) };
      }
      if (item.collectionType === 'movies') {
        return { candidates: await lookupMovies(spec.query, spec.barcode) };
      }
      if (item.collectionType === 'music') {
        return { candidates: await lookupMusic(spec.query, spec.barcode) };
      }
      if (item.collectionType === 'comics') {
        return {
          candidates: await lookupComics(spec.query, spec.barcode, {
            series: spec.series,
            issue: spec.issue,
            year: spec.year,
            publisher: spec.publisher,
            comicVineId: spec.comicVineId,
          }),
        };
      }
      return { candidates: await lookupGames(spec.query, spec.barcode, spec.platform) };
    },
    async () => {
      const meta = await getProviderKeyMeta('COMICVINE_API_KEY');
      return meta.configured;
    }
  );

  const ALLOWED_SYNC_SCOPES = new Set<SyncScope>(['missing_any', 'missing_cover', 'all']);
  const ALLOWED_SYNC_MERGE_MODES = new Set<SyncMergeMode>(['fill_missing', 'overwrite']);
  const ALLOWED_SYNC_PACINGS = new Set<SyncPacing>(['conservative', 'balanced', 'fast']);

  app.get('/api/metadata/sync/status', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const snapshot = await backgroundSyncManager.getStatus(req.localUser!.familyId);
      res.json(snapshot);
    } catch {
      res.status(500).json({ error: 'Unable to read background sync status.' });
    }
  });

  app.post('/api/metadata/sync/start', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body || {};
      const rawFilter = sanitizeText(body.collectionFilter, 20).toLowerCase();
      const collectionFilter: 'all' | CollectionType = ALLOWED_TYPES.has(rawFilter as CollectionType)
        ? (rawFilter as CollectionType)
        : 'all';
      const rawScope = sanitizeText(body.scope, 24).toLowerCase() as SyncScope;
      const scope: SyncScope = ALLOWED_SYNC_SCOPES.has(rawScope) ? rawScope : 'missing_any';
      const rawMerge = sanitizeText(body.mergeMode, 24).toLowerCase() as SyncMergeMode;
      const mergeMode: SyncMergeMode = ALLOWED_SYNC_MERGE_MODES.has(rawMerge) ? rawMerge : 'fill_missing';
      const rawPacing = sanitizeText(body.pacing, 24).toLowerCase() as SyncPacing;
      const pacing: SyncPacing = ALLOWED_SYNC_PACINGS.has(rawPacing) ? rawPacing : 'balanced';
      const rawBatch = Number(body.batchCap);
      const batchCap =
        Number.isFinite(rawBatch) && rawBatch > 0 ? Math.min(25000, Math.round(rawBatch)) : null;
      const excludeSynced = typeof body.excludeSynced === 'boolean' ? body.excludeSynced : true;
      const rawIds: unknown[] = Array.isArray(body.onlyIds) ? body.onlyIds : [];
      const onlyIds =
        rawIds.length > 0
          ? rawIds
              .map((x) => sanitizeText(x, 128))
              .filter((id) => /^[a-zA-Z0-9_\-]+$/.test(id))
              .slice(0, 25000)
          : null;

      const rawBookSource = sanitizeText(body.bookSource, 20).toLowerCase() as BookCoverSource;
      const bookSource: BookCoverSource = ALLOWED_BOOK_SOURCES.has(rawBookSource) ? rawBookSource : 'auto';

      const result = await backgroundSyncManager.start({
        familyId: req.localUser!.familyId,
        collectionFilter,
        scope,
        mergeMode,
        pacing,
        batchCap,
        excludeSynced,
        bookSource,
        onlyIds: onlyIds && onlyIds.length > 0 ? onlyIds : null,
      });
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Unable to start background metadata sync.' });
    }
  });

  app.post('/api/metadata/sync/pause', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    try {
      const snapshot = await backgroundSyncManager.pause(req.localUser!.familyId);
      res.json(snapshot);
    } catch {
      res.status(500).json({ error: 'Unable to pause metadata sync.' });
    }
  });

  app.post('/api/metadata/sync/resume', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    try {
      const snapshot = await backgroundSyncManager.resume(req.localUser!.familyId);
      res.json(snapshot);
    } catch {
      res.status(500).json({ error: 'Unable to resume metadata sync.' });
    }
  });

  app.post('/api/metadata/sync/stop', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    try {
      const snapshot = await backgroundSyncManager.stop(req.localUser!.familyId);
      res.json(snapshot);
    } catch {
      res.status(500).json({ error: 'Unable to stop metadata sync.' });
    }
  });

  app.post('/api/metadata/sync/dismiss', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    try {
      const snapshot = await backgroundSyncManager.dismissNotice(req.localUser!.familyId);
      res.json(snapshot);
    } catch {
      res.status(500).json({ error: 'Unable to dismiss sync notice.' });
    }
  });

  // Polite per-collection rate limiting for batch metadata sync
  const metadataBuckets = new Map<string, number[]>();
  const RATE_LIMITS: Record<CollectionType, { max: number; windowMs: number }> = {
    books: { max: 3, windowMs: 2000 },
    movies: { max: 4, windowMs: 2000 },
    comics: { max: 4, windowMs: 2000 }, // Upstream Comic Vine calls are strictly serialized by defaultComicVineLimiter
    cards: { max: 2, windowMs: 2000 },
    music: { max: 1, windowMs: 1000 },
    games: { max: 3, windowMs: 2000 },
  };

  app.get('/api/metadata/lookup', async (req: Request, res: Response) => {
    const rawType = sanitizeText(req.query.type, 20).toLowerCase() as CollectionType;
    const type: CollectionType = ALLOWED_TYPES.has(rawType) ? rawType : 'books';
    const q = sanitizeText(req.query.q, 160);
    const barcode = sanitizeText(req.query.barcode, 40).replace(/[^0-9A-Za-z\-]/g, '');
    const seriesHint = sanitizeText(req.query.series, 140);
    const issueHint = sanitizeText(req.query.issue, 30);
    const publisherHint = sanitizeText(req.query.publisher, 120);
    const platformHint = sanitizeText(req.query.platform, 80);
    const comicVineIdHint = sanitizeText(req.query.comicVineId, 240);
    const rawSource = sanitizeText(req.query.source, 20).toLowerCase() as BookCoverSource;
    const bookSource: BookCoverSource = ALLOWED_BOOK_SOURCES.has(rawSource) ? rawSource : 'auto';
    const yearHint = parseYear(req.query.year);

    if (!q && !barcode && !seriesHint && !comicVineIdHint) {
      res.status(400).json({ error: 'Provide a search query or barcode.' });
      return;
    }

    const rule = RATE_LIMITS[type] || RATE_LIMITS.books;
    const now = Date.now();
    const history = (metadataBuckets.get(type) || []).filter((ts) => now - ts < rule.windowMs);
    if (history.length >= rule.max) {
      const oldest = history[0];
      const retryAfterSec = Math.max(1, Math.ceil((rule.windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Metadata provider rate limit active. Retrying shortly.',
        retryAfterSeconds: retryAfterSec,
        results: [],
      });
      return;
    }
    history.push(now);
    metadataBuckets.set(type, history);

    try {
      let results: MetadataCandidate[] = [];
      if (type === 'books') results = await lookupBooks(q, barcode, bookSource);
      else if (type === 'movies') results = await lookupMovies(q, barcode);
      else if (type === 'music') results = await lookupMusic(q, barcode);
      else if (type === 'comics')
        results = await lookupComics(q, barcode, {
          series: seriesHint || undefined,
          issue: issueHint || undefined,
          year: yearHint,
          publisher: publisherHint || undefined,
          comicVineId: comicVineIdHint || undefined,
        });
      else if (type === 'games') results = await lookupGames(q, barcode, platformHint || undefined);
      else if (type === 'cards') {
        const tcgHits = await searchTcgCards('all', q);
        results = tcgHits.map((c) => ({
          title: c.title,
          subtitle: c.series,
          creator: c.player,
          publisher: c.publisher,
          releaseYear: c.releaseYear || undefined,
          format: c.format,
          genre: c.sport,
          coverUrl: c.frontImageUrl || undefined,
          backCoverUrl: c.backImageUrl || undefined,
          series: c.series || undefined,
          cardNumber: c.cardNumber || undefined,
          estimatedValue: c.estimatedValue || undefined,
          metadataSource: c.metadataSource,
          sourceUrl: c.externalUrl || undefined,
          notes: c.notes || undefined,
        }));
      }

      res.json({
        type,
        query: q,
        barcode,
        results,
        ...(type === 'comics' ? { comicVineQuota: defaultComicVineLimiter.getQuotaSnapshot() } : {}),
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'COMICVINE_API_KEY_MISSING') {
        res.status(400).json({
          error: 'Add a Comic Vine API key in Settings before looking up items by Comic Vine ID.',
          results: [],
        });
        return;
      }
      if (err instanceof ComicVineRateLimitError) {
        res.setHeader('Retry-After', String(err.retryAfterSeconds));
        res.status(429).json({
          error: err.message,
          provider: 'comicvine',
          resource: err.resource,
          retryAfterSeconds: err.retryAfterSeconds,
          comicVineQuota: defaultComicVineLimiter.getQuotaSnapshot(),
          results: [],
        });
        return;
      }
      res.status(502).json({ error: 'Unable to reach external metadata providers right now.', results: [] });
    }
  });

  // Rate-limited AI-assisted item identification from cover/spine/label photo
  const aiIdentifyTimestamps: number[] = [];
  const AI_IDENTIFY_MAX = 6;
  const AI_IDENTIFY_WINDOW_MS = 30_000;

  app.post(
    '/api/metadata/identify-image',
    express.json({ limit: '6mb' }),
    async (req: Request, res: Response) => {
      const now = Date.now();
      while (aiIdentifyTimestamps.length > 0 && now - aiIdentifyTimestamps[0] >= AI_IDENTIFY_WINDOW_MS) {
        aiIdentifyTimestamps.shift();
      }
      if (aiIdentifyTimestamps.length >= AI_IDENTIFY_MAX) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((AI_IDENTIFY_WINDOW_MS - (now - aiIdentifyTimestamps[0])) / 1000)
        );
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          error: `Please wait ${retryAfterSec}s before scanning another photo.`,
          retryAfterSeconds: retryAfterSec,
        });
        return;
      }

      const validated = validateImagePayload(req.body?.imageBase64, req.body?.mimeType);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const rawHint = sanitizeText(req.body?.collectionHint, 20).toLowerCase();
      const collectionHint: 'auto' | CollectionType = ALLOWED_TYPES.has(rawHint as CollectionType)
        ? (rawHint as CollectionType)
        : 'auto';

      aiIdentifyTimestamps.push(now);

      try {
        const identification = await identifyItemFromImage(
          validated.base64,
          validated.mimeType,
          collectionHint
        );

        let catalogMatches: MetadataCandidate[] = [];
        const query = identification.searchQuery || identification.title;
        const barcode = identification.barcode;

        if (query || barcode) {
          try {
            if (identification.collectionType === 'books') {
              catalogMatches = await lookupBooks(query, barcode);
            } else if (identification.collectionType === 'movies') {
              catalogMatches = await lookupMovies(query, barcode);
            } else if (identification.collectionType === 'music') {
              catalogMatches = await lookupMusic(query, barcode);
            } else if (identification.collectionType === 'comics') {
              catalogMatches = await lookupComics(query, barcode);
            } else if (identification.collectionType === 'games') {
              catalogMatches = await lookupGames(query, barcode);
            }
          } catch {
            // Non-fatal: still return the AI identification even if catalog providers are unreachable
            catalogMatches = [];
          }
        }

        const aiCandidate: MetadataCandidate | null = identification.title
          ? {
              title: identification.title,
              subtitle: identification.subtitle || undefined,
              creator: identification.creator || undefined,
              publisher: identification.publisher || undefined,
              releaseYear: identification.releaseYear,
              barcode: identification.barcode || undefined,
              format: identification.format || undefined,
              genre: identification.genre || undefined,
              metadataSource: 'AI Photo Match',
              notes: identification.notes || undefined,
            }
          : null;

        res.json({
          identification,
          aiCandidate,
          catalogMatches,
        });
      } catch (err: unknown) {
        if (err instanceof AiIdentifyError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        res.status(502).json({ error: 'Unable to analyze this image right now.' });
      }
    }
  );

  function computeReferenceValuation(
    type: CollectionType,
    condition: string,
    format: string,
    purchasePrice: number,
    releaseYear: number
  ) {
    const base = purchasePrice > 0 ? purchasePrice : BASELINE_VALUES[type];
    const condFactor = CONDITION_MULTIPLIER[condition] ?? 0.9;
    const formatBonus =
      format.includes('first edition') ||
      format.includes('collector') ||
      format.includes('steelbook') ||
      format.includes('omnibus') ||
      format.includes('limited')
        ? 1.45
        : format.includes('vinyl') || format.includes('4k') || format.includes('hardcover')
        ? 1.18
        : 1.0;
    const ageYears = Math.max(0, new Date().getFullYear() - releaseYear);
    const vintageFactor = ageYears >= 30 ? 1.55 : ageYears >= 15 ? 1.22 : ageYears >= 5 ? 1.05 : 0.96;

    const midpoint = Math.round(base * condFactor * formatBonus * vintageFactor * 100) / 100;
    const low = Math.round(midpoint * 0.82 * 100) / 100;
    const high = Math.round(midpoint * 1.24 * 100) / 100;

    return {
      estimatedValue: midpoint,
      low,
      high,
      methodology: 'Reference estimate adjusted for format, age, and condition.',
      updatedAt: new Date().toISOString(),
    };
  }

  app.get('/api/metadata/valuation', (req: Request, res: Response) => {
    const rawType = sanitizeText(req.query.type, 20).toLowerCase() as CollectionType;
    const type: CollectionType = ALLOWED_TYPES.has(rawType) ? rawType : 'books';
    const condition = sanitizeText(req.query.condition, 24).toLowerCase();
    const format = sanitizeText(req.query.format, 60).toLowerCase();
    const purchaseRaw = Number(req.query.purchasePrice || 0);
    const purchasePrice =
      Number.isFinite(purchaseRaw) && purchaseRaw > 0 && purchaseRaw <= 1000000 ? purchaseRaw : 0;
    const yearRaw = Number(req.query.releaseYear || 0);
    const releaseYear =
      Number.isFinite(yearRaw) && yearRaw >= 1850 && yearRaw <= 2100
        ? yearRaw
        : new Date().getFullYear();

    res.json(computeReferenceValuation(type, condition, format, purchasePrice, releaseYear));
  });

  // Rate-limited live external market valuation quotes (PriceCharting, Discogs, eBay Browse)
  const valuationTimestamps: number[] = [];
  const VALUATION_MAX = 10;
  const VALUATION_WINDOW_MS = 10_000;

  app.get('/api/valuation/market', async (req: Request, res: Response) => {
    const now = Date.now();
    while (valuationTimestamps.length > 0 && now - valuationTimestamps[0] >= VALUATION_WINDOW_MS) {
      valuationTimestamps.shift();
    }
    if (valuationTimestamps.length >= VALUATION_MAX) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((VALUATION_WINDOW_MS - (now - valuationTimestamps[0])) / 1000)
      );
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Market valuation rate limit reached. Retry in ${retryAfterSec}s.`,
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    const rawType = sanitizeText(req.query.type, 20).toLowerCase() as ValuationCollectionType;
    const type: ValuationCollectionType = ALLOWED_TYPES.has(rawType) ? rawType : 'books';
    const query = sanitizeText(req.query.q, 160);
    const barcode = sanitizeText(req.query.barcode, 40).replace(/[^0-9A-Za-z\-]/g, '');
    const condition = sanitizeText(req.query.condition, 24).toLowerCase();
    const format = sanitizeText(req.query.format, 60).toLowerCase();
    const grade = sanitizeText(req.query.grade, 40);
    const purchaseRaw = Number(req.query.purchasePrice || 0);
    const purchasePrice =
      Number.isFinite(purchaseRaw) && purchaseRaw > 0 && purchaseRaw <= 1000000 ? purchaseRaw : 0;
    const yearRaw = Number(req.query.releaseYear || 0);
    const releaseYear =
      Number.isFinite(yearRaw) && yearRaw >= 1850 && yearRaw <= 2100
        ? yearRaw
        : new Date().getFullYear();

    const fallbackEstimate = computeReferenceValuation(
      type,
      condition,
      format,
      purchasePrice,
      releaseYear
    );

    valuationTimestamps.push(now);

    try {
      const market = await fetchMarketValuations({
        type,
        query,
        barcode,
        condition,
        format,
        grade: grade || undefined,
        releaseYear,
        purchasePrice,
      });
      res.json({
        ...market,
        fallbackEstimate,
      });
    } catch {
      res.status(502).json({
        quotes: [],
        recommended: null,
        providersConfigured: { pricecharting: false, discogs: false, ebay: false },
        errors: [{ provider: 'Market Valuation', message: 'Unable to fetch external market quotes right now.' }],
        fallbackEstimate,
        updatedAt: new Date().toISOString(),
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 injects /@vite/client in middleware mode and still invokes
    // transport.connect() toward port 24678 even with server.hmr/ws set to false.
    // Short-circuit the underlying WebSocket transport so connect() resolves cleanly
    // (marking the transport connected for callers like vite-plugin-pwa) without
    // opening a socket or throwing SendBeforeConnectError.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'await wsTransport.connect(handlers);',
            'return; /* HMR WebSocket disabled in middleware mode */'
          )
          .replace(
            'await wsTransport.disconnect();',
            '/* HMR WebSocket disconnect disabled in middleware mode */'
          )
          .replace(
            'wsTransport.send(data);',
            '/* HMR WebSocket send disabled in middleware mode */'
          );
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cache server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Cache server:', err);
  process.exit(1);
});
