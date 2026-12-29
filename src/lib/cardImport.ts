import { isValidCoverUrl, isValidTcdbUrl } from '../types';

export interface ImportedCardData {
  title: string;
  player: string;
  series: string;
  cardNumber: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  format: string;
  team: string;
  notes: string;
  frontImageUrl: string;
  backImageUrl: string;
  estimatedValue: number;
  tcdbUrl: string;
}

export interface ImportedChecklistEntry {
  cardNumber: string;
  title: string;
  player: string;
  team: string;
  notes: string;
  tcdbUrl: string;
  frontImageUrl: string;
  backImageUrl: string;
  estimatedValue: number;
}

export interface ImportedChecklistData {
  title: string;
  seriesUrl: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  totalCards: number;
  cards: ImportedChecklistEntry[];
  truncated?: boolean;
}

const MAX_CARDS = 1000;
const ALLOWED_TCDB_HOSTS = new Set(['tcdb.com', 'www.tcdb.com']);

const KNOWN_PUBLISHERS = [
  'Topps',
  'Bowman',
  'Panini',
  'Upper Deck',
  'Donruss',
  'Fleer',
  'Score',
  'Leaf',
  'O-Pee-Chee',
  'SkyBox',
  'Pinnacle',
  'Pacific',
  'Stadium Club',
  'SP Authentic',
  'Optic',
  'Prizm',
  'Select',
  'Mosaic',
  'Chronicles',
  'Pokemon',
  'Pokémon',
  'Wizards of the Coast',
  'Magic: The Gathering',
  'Bandai',
  'Konami',
  'Cryptozoic',
  'Rittenhouse',
  'In The Game',
  'Sage',
  'Wild Card',
  'Onyx',
  'Parkside',
  'Historic Autographs',
  'TriStar',
  'Goudey',
  'Playoff',
  'Pro Set',
  'Action Packed',
  'Collector’s Choice',
  'Collectors Choice',
  'Metal Universe',
  'Press Pass',
  'SPx',
  'Exquisite',
];

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;|&mdash;/gi, '-')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const n = parseInt(dec, 10);
      return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSafeTcdbUrl(raw?: string): string {
  if (!raw) return '';
  let candidate = decodeHtmlEntities(raw).trim();
  if (!candidate) return '';
  if (candidate.startsWith('//')) candidate = `https:${candidate}`;
  else if (candidate.startsWith('/')) candidate = `https://www.tcdb.com${candidate}`;
  else if (/^(ViewCard|Checklist|ViewSet)\.cfm/i.test(candidate)) {
    candidate = `https://www.tcdb.com/${candidate}`;
  } else if (/^(www\.)?tcdb\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  if (!isValidTcdbUrl(candidate)) return '';
  try {
    const u = new URL(candidate);
    if (u.username || u.password) return '';
    u.protocol = 'https:';
    u.hostname = 'www.tcdb.com';
    u.hash = '';
    return u.toString().slice(0, 580);
  } catch {
    return '';
  }
}

function normalizeTcdbImageUrl(raw: string): string {
  if (!raw) return '';
  let candidate = decodeHtmlEntities(raw).trim();
  if (!candidate) return '';
  if (candidate.startsWith('//')) candidate = `https:${candidate}`;
  else if (candidate.startsWith('/')) candidate = `https://www.tcdb.com${candidate}`;
  else if (/^Images\/Cards\//i.test(candidate)) candidate = `https://www.tcdb.com/${candidate}`;
  else if (!/^https?:\/\//i.test(candidate)) return '';

  try {
    const u = new URL(candidate);
    if (!ALLOWED_TCDB_HOSTS.has(u.hostname.toLowerCase())) return '';
    u.protocol = 'https:';
    u.hostname = 'www.tcdb.com';
    u.search = '';
    u.hash = '';
    if (!/^\/Images\/Cards\//i.test(u.pathname)) return '';
    if (!/\.(jpg|jpeg|png|webp|gif)$/i.test(u.pathname)) return '';
    u.pathname = u.pathname.replace(/\/Thumbs\//i, '/');
    return u.toString().slice(0, 580);
  } catch {
    return '';
  }
}

const SAFE_BOOKMARKLET_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_BOOKMARKLET_IMAGE_LEN = 1_200_000;

/**
 * Returns the alternate TCDB image path (full <-> /Thumbs/) for fallback retries.
 */
export function getTcdbAlternateImageUrl(raw?: string): string {
  if (!raw) return '';
  try {
    const u = new URL(raw.trim());
    if (!ALLOWED_TCDB_HOSTS.has(u.hostname.toLowerCase())) return '';
    if (!/^\/Images\/Cards\//i.test(u.pathname)) return '';
    if (/\/Thumbs\//i.test(u.pathname)) {
      u.pathname = u.pathname.replace(/\/Thumbs\//i, '/');
    } else {
      const idx = u.pathname.lastIndexOf('/');
      if (idx === -1) return '';
      u.pathname = `${u.pathname.slice(0, idx)}/Thumbs${u.pathname.slice(idx)}`;
    }
    return u.toString();
  } catch {
    return '';
  }
}

/**
 * Checks whether a cover URL points to tcdb.com (external hotlink target).
 */
export function isExternalTcdbImageUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw.trim());
    return (
      (u.protocol === 'https:' || u.protocol === 'http:') &&
      ALLOWED_TCDB_HOSTS.has(u.hostname.toLowerCase()) &&
      /^\/Images\/Cards\//i.test(u.pathname)
    );
  } catch {
    return false;
  }
}

function normalizeGeneralImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length <= MAX_BOOKMARKLET_IMAGE_LEN && SAFE_BOOKMARKLET_DATA_IMAGE_RE.test(trimmed)
      ? trimmed
      : '';
  }
  if (trimmed.length > 580) return '';
  const tcdb = normalizeTcdbImageUrl(trimmed);
  if (tcdb) return tcdb;
  if (!isValidCoverUrl(trimmed)) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

function extractYear(text: string): number {
  const m = text.match(/\b(19\d{2}|20[0-3]\d)\b/);
  return m ? parseInt(m[1], 10) : 0;
}

function detectPublisher(text: string): string {
  const lower = text.toLowerCase();
  for (const pub of KNOWN_PUBLISHERS) {
    if (lower.includes(pub.toLowerCase())) return pub;
  }
  return '';
}

function detectSport(text: string): string {
  const m = text.match(/\/Images\/Cards\/([A-Za-z0-9\-_]+)\//i);
  if (m && m[1]) {
    return m[1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  const sports = [
    'Baseball',
    'Basketball',
    'Football',
    'Hockey',
    'Soccer',
    'Wrestling',
    'MMA',
    'Racing',
    'Tennis',
    'Golf',
    'Gaming',
    'Non-Sport',
    'Multi-Sport',
    'Pokemon',
    'Magic',
  ];
  for (const s of sports) {
    if (new RegExp(`\\b${s}\\b`, 'i').test(text)) return s;
  }
  return '';
}

function parsePrice(text: string): number {
  const patterns = [
    /(?:median|avg|average|estimated?|est\.?|guide|value|price)\s*[:\-]?\s*\$\s*([\d,]+(?:\.\d{1,2})?)/i,
    /\$\s*([\d,]+(?:\.\d{1,2})?)\s*(?:USD)?\b/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0 && val <= 10_000_000) {
        return Math.round(val * 100) / 100;
      }
    }
  }
  return 0;
}

function extractMetaContent(html: string, nameOrProp: string): string {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i');
  const m = html.match(re1) || html.match(re2);
  return m ? decodeHtmlEntities(m[1]).trim() : '';
}

function extractCanonicalUrl(html: string, fallbackUrl?: string): string {
  const linkMatch =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i);
  const ogUrl = extractMetaContent(html, 'og:url');
  const savedFromComment = html.match(/saved from url=\(\d+\)(https?:\/\/[^\s>]+)/i)?.[1] || '';

  for (const cand of [fallbackUrl, linkMatch?.[1], ogUrl, savedFromComment]) {
    const safe = normalizeSafeTcdbUrl(cand);
    if (safe) return safe;
  }
  return '';
}

/**
 * Pure string parser for a saved TCDB ViewCard.cfm HTML page (no DOM execution).
 */
export function parseTcdbCardHtmlClient(html: string, fallbackUrl?: string): ImportedCardData {
  if (!html || typeof html !== 'string' || html.length < 40) {
    throw new Error('Paste or upload a saved TCDB card HTML page.');
  }
  const canonicalUrl = extractCanonicalUrl(html, fallbackUrl);
  const rawTitle = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const ogTitle = extractMetaContent(html, 'og:title');
  const h1Text = stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
  const h4Text = stripTags(html.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i)?.[1] || '');

  const cleanTitleRaw = (ogTitle || rawTitle || h1Text)
    .replace(/\s*\|\s*Trading Card Database.*$/i, '')
    .replace(/\s*-\s*TCDB.*$/i, '')
    .trim();

  let series = '';
  let cardNumber = '';
  let player = '';
  let title = cleanTitleRaw;

  const setNumPlayer = cleanTitleRaw.match(/^(.+?)\s+#([A-Za-z0-9\-./]+)\s*[-–—]\s*(.+)$/);
  if (setNumPlayer) {
    series = setNumPlayer[1].trim();
    cardNumber = setNumPlayer[2].trim();
    player = setNumPlayer[3].trim();
    title = `${player} #${cardNumber}`;
  } else {
    const numPlayer = cleanTitleRaw.match(/^(.+?)\s+#([A-Za-z0-9\-./]+)\s+(.+)$/);
    if (numPlayer) {
      series = numPlayer[1].trim();
      cardNumber = numPlayer[2].trim();
      player = numPlayer[3].trim();
      title = `${player} #${cardNumber}`;
    } else if (h1Text && !/trading card database/i.test(h1Text)) {
      series = h1Text;
    }
  }

  if (!player && h4Text) {
    const hm = h4Text.match(/^#?([A-Za-z0-9\-./]+)\s+(.+)$/);
    if (hm) {
      if (!cardNumber) cardNumber = hm[1].trim();
      player = hm[2].trim();
      if (!title || title === series) title = `${player} #${cardNumber}`;
    }
  }

  const imageMatches = new Set<string>();
  const ogImg = normalizeTcdbImageUrl(extractMetaContent(html, 'og:image'));
  if (ogImg) imageMatches.add(ogImg);

  const imgRe = /(?:src|href|data-src)=["']([^"']*Images\/Cards\/[^"']+)["']/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(html)) !== null) {
    const norm = normalizeTcdbImageUrl(im[1]);
    if (norm) imageMatches.add(norm);
  }

  const allImgs = Array.from(imageMatches);
  const cidMatch = canonicalUrl.match(/\/cid\/(\d+)/i);
  const cidPrefix = cidMatch ? cidMatch[1] : '';
  const prioritized = cidPrefix
    ? [
        ...allImgs.filter((u) => u.includes(`-${cidPrefix}`) || u.includes(`/${cidPrefix}-`)),
        ...allImgs.filter((u) => !u.includes(`-${cidPrefix}`) && !u.includes(`/${cidPrefix}-`)),
      ]
    : allImgs;

  let frontImageUrl = '';
  let backImageUrl = '';
  for (const img of prioritized) {
    const fileName = img.split('/').pop() || '';
    if (!frontImageUrl && /Fr\.(jpg|jpeg|png|webp|gif)$/i.test(fileName)) frontImageUrl = img;
    else if (!backImageUrl && /Bk\.(jpg|jpeg|png|webp|gif)$/i.test(fileName)) backImageUrl = img;
  }
  if (!frontImageUrl && prioritized.length > 0) frontImageUrl = prioritized[0];
  if (!backImageUrl && prioritized.length > 1) {
    const alt = prioritized.find((u) => u !== frontImageUrl && /Bk|Back/i.test(u));
    if (alt) backImageUrl = alt;
  }

  const plain = stripTags(html).slice(0, 12000);
  const releaseYear = extractYear(series || cleanTitleRaw || plain);
  const publisher = detectPublisher(series || cleanTitleRaw);
  const sport = detectSport(allImgs.join(' ') + ' ' + plain.slice(0, 2000));

  const notesMarkers: string[] = [];
  if (/\bRC\b|\bRookie Card\b/i.test(cleanTitleRaw + ' ' + h4Text)) notesMarkers.push('Rookie Card');
  if (/\bAU\b|\bAutograph\b/i.test(cleanTitleRaw + ' ' + h4Text)) notesMarkers.push('Autograph');
  if (/\bMEM\b|\bRelic\b|\bPatch\b/i.test(cleanTitleRaw + ' ' + h4Text)) notesMarkers.push('Relic / Memorabilia');
  if (/\bSN\d+\b|\/\d{1,5}\b/.test(cleanTitleRaw + ' ' + h4Text)) notesMarkers.push('Serial Numbered');

  const format = notesMarkers.includes('Autograph')
    ? 'Autograph'
    : notesMarkers.includes('Relic / Memorabilia')
      ? 'Relic / Memorabilia'
      : notesMarkers.includes('Rookie Card')
        ? 'Rookie Card'
        : 'Base Card';

  let estimatedValue = 0;
  const priceRegions = html.match(
    /(?:Price|Value|Average|Median|Est\.?\s*Value|Market)[\s\S]{0,160}\$\s*[\d,]+(?:\.\d{1,2})?/gi
  );
  if (priceRegions) {
    for (const region of priceRegions) {
      const v = parsePrice(stripTags(region));
      if (v > 0) {
        estimatedValue = v;
        break;
      }
    }
  }

  return {
    title: cleanText(title || cleanTitleRaw || 'Untitled Card', 240),
    player: cleanText(player, 200),
    series: cleanText(series, 200),
    cardNumber: cleanText(cardNumber, 64),
    publisher: cleanText(publisher, 160),
    sport: cleanText(sport, 100),
    releaseYear,
    format,
    team: '',
    notes: cleanText(notesMarkers.join(', '), 500),
    frontImageUrl,
    backImageUrl,
    estimatedValue,
    tcdbUrl: canonicalUrl,
  };
}

/**
 * Pure string parser for a saved TCDB Checklist.cfm HTML page (no DOM execution).
 */
export function parseTcdbChecklistHtmlClient(html: string, fallbackUrl?: string): ImportedChecklistData {
  if (!html || typeof html !== 'string' || html.length < 40) {
    throw new Error('Paste or upload a saved TCDB checklist HTML page.');
  }
  const seriesUrl = extractCanonicalUrl(html, fallbackUrl);
  const rawTitle = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const h1Text = stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
  const cleanTitle = (h1Text || rawTitle)
    .replace(/\s*\|\s*Trading Card Database.*$/i, '')
    .replace(/\s*-\s*Checklist.*$/i, '')
    .replace(/\s*Checklist\s*$/i, '')
    .trim();

  const releaseYear = extractYear(cleanTitle || rawTitle);
  const publisher = detectPublisher(cleanTitle || rawTitle);
  const sport = detectSport(html.slice(0, 15000));

  const cards: ImportedChecklistEntry[] = [];
  const seenCardUrls = new Set<string>();
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;

  while ((rm = rowRe.exec(html)) !== null && cards.length < MAX_CARDS) {
    const rowHtml = rm[1];
    const linkMatch = rowHtml.match(/href=["']([^"']*ViewCard\.cfm[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    const fullCardUrl = normalizeSafeTcdbUrl(linkMatch[1]);
    if (!fullCardUrl || seenCardUrls.has(fullCardUrl)) continue;
    seenCardUrls.add(fullCardUrl);

    const cells: string[] = [];
    const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tdRe.exec(rowHtml)) !== null) {
      cells.push(stripTags(tm[1]));
    }

    let frontImageUrl = '';
    let backImageUrl = '';
    const imgRe = /src=["']([^"']*Images\/Cards\/[^"']+)["']/gi;
    let im: RegExpExecArray | null;
    while ((im = imgRe.exec(rowHtml)) !== null) {
      const norm = normalizeTcdbImageUrl(im[1]);
      if (!norm) continue;
      if (!frontImageUrl && /Fr\.(jpg|jpeg|png|webp|gif)$/i.test(norm)) frontImageUrl = norm;
      else if (!backImageUrl && /Bk\.(jpg|jpeg|png|webp|gif)$/i.test(norm)) backImageUrl = norm;
      else if (!frontImageUrl) frontImageUrl = norm;
    }

    const nonEmptyCells = cells.filter(Boolean);
    const linkText = stripTags(linkMatch[2]);

    let cardNumber = '';
    let player = '';
    let team = '';
    let notes = '';

    const numCellIdx = nonEmptyCells.findIndex(
      (c) => /^[A-Za-z]{0,4}[-#]?[0-9]{1,5}[A-Za-z]?$/.test(c) && c.length <= 12
    );
    if (numCellIdx !== -1) {
      cardNumber = nonEmptyCells[numCellIdx].replace(/^#/, '');
    }

    if (linkText && linkText !== cardNumber && linkText.length > 1) {
      player = linkText;
    } else if (numCellIdx !== -1 && nonEmptyCells[numCellIdx + 1]) {
      player = nonEmptyCells[numCellIdx + 1];
    } else if (nonEmptyCells.length > 0) {
      player = nonEmptyCells[0];
    }

    const playerIdx = nonEmptyCells.findIndex((c) => c === player);
    if (playerIdx !== -1 && nonEmptyCells[playerIdx + 1]) {
      const candidateTeam = nonEmptyCells[playerIdx + 1];
      if (
        !/^\$/.test(candidateTeam) &&
        candidateTeam.length <= 80 &&
        !/^(RC|AU|MEM|SP|VAR|ERR|SN\d+)$/i.test(candidateTeam)
      ) {
        team = candidateTeam;
      }
    }

    const noteTags = nonEmptyCells.filter(
      (c) => /\b(RC|AU|MEM|SP|SSP|VAR|ERR|COR|HOF|SN\d+|PR|UP|UE)\b/i.test(c) && c.length <= 40
    );
    notes = Array.from(new Set(noteTags)).join(', ');

    const priceCell = nonEmptyCells.find((c) => /\$\s*[\d,]+(?:\.\d{1,2})?/.test(c));
    const estimatedValue = priceCell ? parsePrice(priceCell) : 0;

    const entryTitle = cardNumber ? `${player || 'Card'} #${cardNumber}` : player || 'Untitled Card';

    cards.push({
      cardNumber: cleanText(cardNumber, 64),
      title: cleanText(entryTitle, 240),
      player: cleanText(player, 200),
      team: cleanText(team, 160),
      notes: cleanText(notes, 500),
      tcdbUrl: fullCardUrl,
      frontImageUrl,
      backImageUrl,
      estimatedValue,
    });
  }

  if (cards.length === 0) {
    throw new Error(
      'No TCDB checklist rows were found in that HTML. Make sure you saved a Checklist.cfm page while viewing the card list.'
    );
  }

  return {
    title: cleanText(cleanTitle || 'TCDB Card Checklist', 240),
    seriesUrl,
    publisher: cleanText(publisher, 160),
    sport: cleanText(sport, 100),
    releaseYear,
    totalCards: cards.length,
    cards,
  };
}

/**
 * Parses RFC-4180 CSV or tab-separated browser table pastes (TCDB, Beckett,
 * Cardboard Connection, Google Sheets, Excel) and simple line lists.
 */
function parseCsvRow(line: string, delimiter: ',' | '\t'): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((c) => c.trim());
  }
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

const HEADER_KEYWORDS = new Set([
  '#',
  'no',
  'no.',
  'num',
  'number',
  'card',
  'card #',
  'card#',
  'card number',
  'card no',
  'card no.',
  'player',
  'name',
  'subject',
  'title',
  'card name',
  'team',
  'club',
  'subset',
  'notes',
  'note',
  'attributes',
  'flags',
  'tags',
  'value',
  'price',
  'est value',
  'url',
  'tcdb',
  'tcdb url',
]);

export function parseTabularChecklistText(raw: string): ImportedChecklistEntry[] {
  const rawLines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\r/g, '').trimEnd())
    .filter((l) => l.trim().length > 0)
    .slice(0, MAX_CARDS + 5);

  if (rawLines.length === 0) return [];

  // Detect tab-separated paste vs CSV vs free-form lines
  const tabCount = rawLines.filter((l) => l.includes('\t')).length;
  const isTsv = tabCount >= Math.max(1, Math.floor(rawLines.length * 0.4));

  const commaCount = rawLines.filter((l) => l.includes(',')).length;
  const isCsv = !isTsv && commaCount >= Math.max(2, Math.floor(rawLines.length * 0.5));

  const delimiter: '\t' | ',' | null = isTsv ? '\t' : isCsv ? ',' : null;

  let colMap: {
    num: number;
    player: number;
    team: number;
    notes: number;
    price: number;
    url: number;
  } | null = null;
  let startIndex = 0;

  if (delimiter) {
    const firstCells = parseCsvRow(rawLines[0], delimiter).map((c) => c.toLowerCase().trim());
    const headerHits = firstCells.filter((c) => HEADER_KEYWORDS.has(c)).length;
    if (headerHits >= 2) {
      startIndex = 1;
      const findIdx = (patterns: RegExp[]) =>
        firstCells.findIndex((c) => patterns.some((p) => p.test(c)));
      colMap = {
        num: findIdx([/^(#|no\.?|num|number|card\s*#|card\s*no\.?|card\s*number)$/]),
        player: findIdx([/^(player|name|subject|title|card\s*name|card)$/]),
        team: findIdx([/^(team|club|franchise|subset)$/]),
        notes: findIdx([/^(notes?|attributes?|flags?|tags?|rookie|parallel)$/]),
        price: findIdx([/^(value|price|est\.?\s*value|market)$/]),
        url: findIdx([/^(url|link|tcdb|tcdb\s*url)$/]),
      };
    }
  }

  const out: ImportedChecklistEntry[] = [];

  for (let i = startIndex; i < rawLines.length && out.length < MAX_CARDS; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;

    let cardNumber = '';
    let player = '';
    let team = '';
    let notes = '';
    let estimatedValue = 0;
    let tcdbUrl = '';

    if (delimiter && colMap) {
      const cells = parseCsvRow(rawLines[i], delimiter);
      if (colMap.num >= 0) cardNumber = (cells[colMap.num] || '').replace(/^#/, '');
      if (colMap.player >= 0) player = cells[colMap.player] || '';
      if (colMap.team >= 0) team = cells[colMap.team] || '';
      if (colMap.notes >= 0) notes = cells[colMap.notes] || '';
      if (colMap.price >= 0) estimatedValue = parsePrice(cells[colMap.price] || '');
      if (colMap.url >= 0) tcdbUrl = normalizeSafeTcdbUrl(cells[colMap.url] || '');
      if (!player && !cardNumber) continue;
    } else if (delimiter === '\t') {
      // Browser table paste (e.g. highlighted directly off tcdb.com or Cardboard Connection)
      const cells = parseCsvRow(rawLines[i], '\t')
        .map((c) => c.trim())
        .filter((c) => c && !/^(add|have|want|trade|collection|view|edit)$/i.test(c));
      if (cells.length === 0) continue;

      const urlCell = cells.find((c) => isValidTcdbUrl(c));
      if (urlCell) tcdbUrl = normalizeSafeTcdbUrl(urlCell);

      const priceCell = cells.find((c) => /^\$\s*[\d,]+(?:\.\d{1,2})?$/.test(c));
      if (priceCell) estimatedValue = parsePrice(priceCell);

      const textCells = cells.filter((c) => c !== urlCell && c !== priceCell);
      const numIdx = textCells.findIndex(
        (c) => /^#?[A-Za-z]{0,4}[-]?[0-9]{1,5}[A-Za-z]?$/.test(c) && c.length <= 12
      );
      if (numIdx >= 0) {
        cardNumber = textCells[numIdx].replace(/^#/, '');
        const rest = textCells.slice(numIdx + 1);
        player = rest[0] || '';
        team = rest[1] || '';
        if (rest.length > 2) notes = rest.slice(2).join(', ');
      } else {
        player = textCells[0] || '';
        team = textCells[1] || '';
        if (textCells.length > 2) notes = textCells.slice(2).join(', ');
      }
      if (!player && !cardNumber) continue;
    } else if (delimiter === ',') {
      const cells = parseCsvRow(rawLines[i], ',').filter(Boolean);
      if (cells.length >= 2) {
        const leadMatch = cells[0].match(/^#?([A-Za-z0-9\-./]{1,12})\s+(.+)$/);
        if (leadMatch) {
          cardNumber = leadMatch[1];
          player = leadMatch[2];
          team = cells[1] || '';
          if (cells[2]) notes = cells.slice(2).join(', ');
        } else {
          cardNumber = cells[0].replace(/^#/, '');
          player = cells[1] || '';
          if (cells[2]) team = cells[2];
          if (cells[3]) notes = cells.slice(3).join(', ');
        }
      } else if (cells.length === 1) {
        player = cells[0];
      }
    } else {
      // Free-form dash / pipe / space lines
      const parts = line.split(/\s*(?:\s+[-–—]\s+|\s*\|\s*)\s*/).filter(Boolean);
      if (parts.length >= 2) {
        const leadMatch = parts[0].match(/^#?([A-Za-z0-9\-./]{1,12})\s+(.+)$/);
        if (leadMatch) {
          cardNumber = leadMatch[1];
          player = leadMatch[2];
          team = parts[1];
          if (parts[2]) notes = parts.slice(2).join(', ');
        } else {
          cardNumber = parts[0].replace(/^#/, '');
          player = parts[1];
          if (parts[2]) team = parts[2];
          if (parts[3]) notes = parts.slice(3).join(', ');
        }
      } else {
        const m = line.match(/^#?([A-Za-z0-9\-./]{1,12})\s+(.+)$/);
        if (m) {
          cardNumber = m[1];
          player = m[2];
        } else {
          player = line;
        }
      }
    }

    const cleanNum = cleanText(cardNumber, 64);
    const cleanPlayer = cleanText(player, 200);
    const cleanTeam = cleanText(team, 160);
    const cleanNotes = cleanText(notes, 500);
    if (!cleanPlayer && !cleanNum) continue;

    out.push({
      cardNumber: cleanNum,
      title: cleanText(cleanNum ? `${cleanPlayer || 'Card'} #${cleanNum}` : cleanPlayer, 240),
      player: cleanPlayer,
      team: cleanTeam,
      notes: cleanNotes,
      tcdbUrl,
      frontImageUrl: '',
      backImageUrl: '',
      estimatedValue,
    });
  }

  return out;
}

/**
 * Validates and normalizes JSON copied by the Cache TCDB Browser Bookmarklet.
 */
export function parseBookmarkletJson(
  raw: string
):
  | { kind: 'card'; card: ImportedCardData }
  | { kind: 'checklist'; checklist: ImportedChecklistData } {
  const cleaned = String(raw || '').replace(/^\uFEFF/, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    if (/^javascript:/i.test(cleaned)) {
      throw new Error(
        'Your clipboard still contains the bookmarklet code (javascript:...), not card data. Save it to your bookmarks bar, click it on a tcdb.com page, wait for the Cache panel, and then click Paste Bookmarklet.'
      );
    }
    if (/^https?:\/\//i.test(cleaned)) {
      throw new Error(
        'Your clipboard contains a web URL, not bookmarklet JSON. Open that page on tcdb.com and click the Cache bookmarklet first.'
      );
    }
    if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
      throw new Error(
        'Clipboard JSON is incomplete or truncated. Click Copy to Cache (or Save .json) on the Cache panel inside tcdb.com and try again.'
      );
    }
    const preview = cleaned.replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, 28);
    throw new Error(
      `Clipboard text is not valid bookmarklet JSON${preview ? ` (starts with "${preview}...")` : ''}. Click the Cache bookmarklet on a tcdb.com page first.`
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Unrecognized bookmarklet payload.');
  }
  const obj = parsed as Record<string, unknown>;

  if (obj.kind === 'card' && obj.card && typeof obj.card === 'object') {
    const c = obj.card as Record<string, unknown>;
    const title = cleanText(c.title, 240) || cleanText(c.player, 200) || 'Untitled Card';
    const card: ImportedCardData = {
      title,
      player: cleanText(c.player, 200),
      series: cleanText(c.series, 200),
      cardNumber: cleanText(c.cardNumber, 64),
      publisher: cleanText(c.publisher, 160) || detectPublisher(`${c.series || ''} ${title}`),
      sport: cleanText(c.sport, 100) || detectSport(`${c.frontImageUrl || ''} ${c.series || ''}`),
      releaseYear: Number.isFinite(Number(c.releaseYear))
        ? Math.max(0, Math.min(2100, Math.round(Number(c.releaseYear))))
        : extractYear(`${c.series || ''} ${title}`),
      format: cleanText(c.format, 80) || 'Base Card',
      team: cleanText(c.team, 160),
      notes: cleanText(c.notes, 500),
      frontImageUrl: normalizeGeneralImageUrl(c.frontImageUrl),
      backImageUrl: normalizeGeneralImageUrl(c.backImageUrl),
      estimatedValue:
        Number.isFinite(Number(c.estimatedValue)) && Number(c.estimatedValue) > 0
          ? Math.min(10_000_000, Math.round(Number(c.estimatedValue) * 100) / 100)
          : 0,
      tcdbUrl: normalizeSafeTcdbUrl(typeof c.tcdbUrl === 'string' ? c.tcdbUrl : ''),
    };
    return { kind: 'card', card };
  }

  if (obj.kind === 'checklist' && obj.checklist && typeof obj.checklist === 'object') {
    const ch = obj.checklist as Record<string, unknown>;
    const rawCards = Array.isArray(ch.cards) ? ch.cards.slice(0, MAX_CARDS) : [];
    const cards: ImportedChecklistEntry[] = [];
    for (const entry of rawCards) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const cardNumber = cleanText(e.cardNumber, 64);
      const player = cleanText(e.player, 200);
      const title = cleanText(e.title, 240) || (cardNumber ? `${player || 'Card'} #${cardNumber}` : player);
      if (!title && !player && !cardNumber) continue;
      cards.push({
        cardNumber,
        title: title || 'Untitled Card',
        player,
        team: cleanText(e.team, 160),
        notes: cleanText(e.notes, 500),
        tcdbUrl: normalizeSafeTcdbUrl(typeof e.tcdbUrl === 'string' ? e.tcdbUrl : ''),
        frontImageUrl: normalizeGeneralImageUrl(e.frontImageUrl),
        backImageUrl: normalizeGeneralImageUrl(e.backImageUrl),
        estimatedValue:
          Number.isFinite(Number(e.estimatedValue)) && Number(e.estimatedValue) > 0
            ? Math.min(10_000_000, Math.round(Number(e.estimatedValue) * 100) / 100)
            : 0,
      });
    }
    if (cards.length === 0) {
      throw new Error('The bookmarklet JSON did not contain any cards. Open a Checklist.cfm page on tcdb.com and click the bookmarklet again.');
    }
    const title = cleanText(ch.title, 240) || 'TCDB Card Checklist';
    const checklist: ImportedChecklistData = {
      title,
      seriesUrl: normalizeSafeTcdbUrl(typeof ch.seriesUrl === 'string' ? ch.seriesUrl : ''),
      publisher: cleanText(ch.publisher, 160) || detectPublisher(title),
      sport: cleanText(ch.sport, 100) || detectSport(`${title} ${cards[0]?.frontImageUrl || ''}`),
      releaseYear: Number.isFinite(Number(ch.releaseYear))
        ? Math.max(0, Math.min(2100, Math.round(Number(ch.releaseYear))))
        : extractYear(title),
      totalCards: cards.length,
      cards,
    };
    return { kind: 'checklist', checklist };
  }

  throw new Error('Bookmarklet JSON must be a TCDB card or checklist export.');
}

/**
 * Deduplicates and merges checklist entries (useful for multi-page TCDB saved HTML or bookmarklet exports).
 */
export function mergeChecklistEntries(
  existing: ImportedChecklistEntry[],
  incoming: ImportedChecklistEntry[]
): ImportedChecklistEntry[] {
  const seen = new Set<string>();
  const out: ImportedChecklistEntry[] = [];
  const keyOf = (e: ImportedChecklistEntry) =>
    e.tcdbUrl
      ? `u:${e.tcdbUrl.toLowerCase()}`
      : `k:${e.cardNumber.toLowerCase()}|${e.player.toLowerCase()}`;

  for (const item of [...existing, ...incoming]) {
    if (out.length >= MAX_CARDS) break;
    const k = keyOf(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

/**
 * Self-contained browser bookmarklet that runs inside the user's own open tcdb.com tab,
 * reads the already-rendered DOM (zero network requests, zero bot blocks), and copies
 * structured JSON to the clipboard for one-paste import into Cache.
 * On ViewCard.cfm pages it also captures the loaded front & back card images directly
 * from the browser as compact JPEG data URLs so Cache stores them locally (no hotlinking).
 */
const CACHE_TCDB_BOOKMARKLET_JS =
  `(function(){try{` +
  `var h=location.hostname.toLowerCase();` +
  `if(h!=='tcdb.com'&&h!=='www.tcdb.com'){alert('Open a tcdb.com card or checklist page first.');return;}` +
  `function txt(el){return el?(el.textContent||'').replace(/\\s+/g,' ').trim():'';}` +
  `function cleanUrl(u){if(!u)return '';try{var a=new URL(u,location.origin);if(!/\\/Images\\/Cards\\//i.test(a.pathname))return '';a.pathname=a.pathname.replace(/\\/Thumbs\\//i,'/');a.search='';a.hash='';return a.toString();}catch(e){return '';}}` +
  `function sameOrigin(u){if(!u)return '';try{var a=new URL(u,location.origin);var ah=a.hostname.toLowerCase();if(ah!=='tcdb.com'&&ah!=='www.tcdb.com')return '';a.protocol=location.protocol;a.host=location.host;return a.toString();}catch(e){return '';}}` +
  `function price(s){var m=(s||'').match(/\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)/);return m?parseFloat(m[1].replace(/,/g,''))||0:0;}` +
  `function dlJson(str,name){try{var bl=new Blob([str],{type:'application/json'});var u=URL.createObjectURL(bl);var a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u);},1500);return true;}catch(e){return false;}}` +
  `function execCopy(str){try{var ta=document.createElement('textarea');ta.value=str;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;left:0;top:0;width:2em;height:2em;border:0;outline:0;background:transparent;color:transparent;z-index:-1';document.body.appendChild(ta);ta.focus();ta.select();ta.setSelectionRange(0,str.length);var ok=document.execCommand('copy');ta.remove();return !!ok;}catch(e){return false;}}` +
  `function writeClip(str,onOk,onErr){if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(str).then(onOk,function(){if(execCopy(str))onOk();else onErr();});}else if(execCopy(str)){onOk();}else{onErr();}}` +
  `function showPanel(msg,jsonStr,btnLabel,fileName){` +
  `var old=document.getElementById('cache-tcdb-panel');if(old)old.remove();` +
  `var d=document.createElement('div');d.id='cache-tcdb-panel';` +
  `d.style.cssText='position:fixed;bottom:20px;right:20px;z-index:2147483647;max-width:360px;background:#151920;color:#F1F3F5;border:1px solid #D99B26;border-radius:12px;padding:12px 14px;font:500 13px/1.4 system-ui,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.6)';` +
  `var p=document.createElement('div');p.textContent=msg;p.style.cssText='margin-bottom:8px;font-weight:600';d.appendChild(p);` +
  `var row=document.createElement('div');row.style.cssText='display:flex;gap:6px;flex-wrap:wrap;align-items:center';` +
  `if(jsonStr){` +
  `var b=document.createElement('button');b.type='button';b.textContent=btnLabel||'Copy to Cache';` +
  `b.style.cssText='flex:1;padding:7px 10px;border-radius:8px;border:0;background:#D99B26;color:#0D0F12;font:700 12px system-ui,sans-serif;cursor:pointer';` +
  `b.onclick=function(){writeClip(jsonStr,function(){p.textContent='Copied! Switch to Cache and click Paste Bookmarklet.';b.textContent='Copied';},function(){p.textContent='Copy blocked - press Ctrl+C / Cmd+C below or click Save .json:';var tx=d.querySelector('textarea')||document.createElement('textarea');tx.value=jsonStr;tx.readOnly=true;tx.style.cssText='width:100%;height:70px;margin-top:8px;background:#0D0F12;color:#F1F3F5;border:1px solid #2C3340;border-radius:6px;font:11px monospace';if(!tx.parentNode)d.appendChild(tx);tx.focus();tx.select();tx.setSelectionRange(0,jsonStr.length);});};` +
  `row.appendChild(b);` +
  `var sbtn=document.createElement('button');sbtn.type='button';sbtn.textContent='Save .json';` +
  `sbtn.style.cssText='padding:7px 10px;border-radius:8px;border:1px solid #2C3340;background:#1C212A;color:#F1F3F5;font:600 12px system-ui,sans-serif;cursor:pointer';` +
  `sbtn.onclick=function(){dlJson(jsonStr,fileName||'cache-tcdb.json');p.textContent='Saved '+(fileName||'cache-tcdb.json')+'! Select it via Import HTML / JSON in Cache.';};` +
  `row.appendChild(sbtn);}` +
  `var x=document.createElement('button');x.type='button';x.textContent='Close';` +
  `x.style.cssText='padding:7px 10px;border-radius:8px;border:1px solid #2C3340;background:#1C212A;color:#98A2B3;font:600 12px system-ui,sans-serif;cursor:pointer';` +
  `x.onclick=function(){d.remove();};row.appendChild(x);d.appendChild(row);document.body.appendChild(d);}` +
  `function copyNow(obj,msg,fileName){var s=JSON.stringify(obj);writeClip(s,function(){showPanel(msg,s,'Copy Again',fileName);},function(){showPanel('Click Copy below or Save .json to import into Cache:',s,'Copy to Cache',fileName);});}` +
  `function grab(imgEl){try{if(!imgEl||!imgEl.complete||!imgEl.naturalWidth)return '';var maxW=480;var w=imgEl.naturalWidth,ht=imgEl.naturalHeight;var sc=w>maxW?maxW/w:1;var cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(w*sc));cv.height=Math.max(1,Math.round(ht*sc));var ctx=cv.getContext('2d');if(!ctx)return '';ctx.fillStyle='#0D0F12';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(imgEl,0,0,cv.width,cv.height);var du=cv.toDataURL('image/jpeg',0.8);if(du.length>=400000)du=cv.toDataURL('image/jpeg',0.6);return du.length<900000?du:'';}catch(e){return '';}}` +
  `function loadCap(url){var so=sameOrigin(url);return new Promise(function(res){if(!so){res('');return;}var done=false;var im=new Image();var t=setTimeout(function(){if(!done){done=true;res('');}},3500);im.onload=function(){if(!done){done=true;clearTimeout(t);res(grab(im));}};im.onerror=function(){if(!done){done=true;clearTimeout(t);res('');}};im.src=so;});}` +
  `var p=location.pathname;` +
  `if(/\\/ViewCard\\.cfm/i.test(p)){` +
  `var og=document.querySelector('meta[property="og:title"]');` +
  `var rawT=((og?og.getAttribute('content'):'')||document.title||'').replace(/\\s*\\|\\s*Trading Card Database.*$/i,'').trim();` +
  `var h1=txt(document.querySelector('h1'));var h4=txt(document.querySelector('h4'));` +
  `var series='',num='',player='',title=rawT;` +
  `var m=rawT.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s*[\\-\\u2013\\u2014]\\s*(.+)$/)||rawT.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s+(.+)$/);` +
  `if(m){series=m[1].trim();num=m[2].trim();player=m[3].trim();title=player+' #'+num;}else if(h4){var hm=h4.match(/^#?([A-Za-z0-9\\-./]+)\\s+(.+)$/);if(hm){num=hm[1];player=hm[2];series=h1;title=player+' #'+num;}}` +
  `var cidM=location.href.match(/\\/cid\\/(\\d+)/i)||location.search.match(/[?&]cid=(\\d+)/i);var cid=cidM?cidM[1]:'';` +
  `var imgs=Array.from(document.images||[]);var cardImgs=[];var urls=[];` +
  `function imgSrc(el){return el.currentSrc||el.src||el.getAttribute('data-src')||el.getAttribute('data-original')||'';}` +
  `imgs.forEach(function(el){var s=imgSrc(el);if(/\\/Images\\/Cards\\//i.test(s)){cardImgs.push({el:el,src:s,w:el.naturalWidth||el.width||0,cidMatch:!!(cid&&(s.indexOf('-'+cid)>-1||s.indexOf('/'+cid+'-')>-1||s.indexOf(cid+'Fr')>-1||s.indexOf(cid+'Bk')>-1))});var u=cleanUrl(s);if(u&&urls.indexOf(u)<0)urls.push(u);}});` +
  `Array.from(document.querySelectorAll('a[href]')).forEach(function(a){var hr=a.getAttribute('href')||'';if(/\\/Images\\/Cards\\//i.test(hr)){var u=cleanUrl(hr);if(u&&urls.indexOf(u)<0)urls.push(u);}});` +
  `cardImgs.sort(function(a,b){if(a.cidMatch!==b.cidMatch)return a.cidMatch?-1:1;return b.w-a.w;});` +
  `if(cid){urls.sort(function(a,b){var am=(a.indexOf('-'+cid)>-1||a.indexOf('/'+cid+'-')>-1);var bm=(b.indexOf('-'+cid)>-1||b.indexOf('/'+cid+'-')>-1);return am===bm?0:(am?-1:1);});}` +
  `function isFr(s){return /Fr(?:\\.[a-z0-9]+|[_-]|$)/i.test(s)||/front/i.test(s);}` +
  `function isBk(s){return /Bk(?:\\.[a-z0-9]+|[_-]|$)/i.test(s)||/back/i.test(s);}` +
  `var frObj=cardImgs.find(function(x){return isFr(x.src);})||cardImgs[0]||null;` +
  `var bkObj=cardImgs.find(function(x){return x!==frObj&&isBk(x.src);})||null;` +
  `var frUrl=urls.find(isFr)||(frObj?cleanUrl(frObj.src):'')||urls[0]||'';` +
  `var bkUrl=urls.find(function(u){return u!==frUrl&&isBk(u);})||(bkObj?cleanUrl(bkObj.src):'')||'';` +
  `var val=0;var body=document.body?document.body.innerText:'';var pm=body.match(/(?:Median|Average|Avg|Est\\.?\\s*Value|Price)[^\\n$]{0,40}\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/i);if(pm)val=price(pm[0]);` +
  `var frData=frObj?grab(frObj.el):'';var bkData=bkObj?grab(bkObj.el):'';` +
  `var fn='cache-tcdb-card-'+(cid||'export')+'.json';` +
  `function build(fd,bd){var frF=fd||frUrl||(frObj?frObj.src:'');var bkF=bd||bkUrl||(bkObj?bkObj.src:'');var emb=(fd&&bd)?' (front & back images saved)':fd?' (front image saved)':bd?' (back image saved)':' (URLs only - image could not be read)';return {obj:{source:'cache-tcdb-bookmarklet',kind:'card',card:{title:title,player:player,series:series,cardNumber:num,frontImageUrl:frF,backImageUrl:bkF,estimatedValue:val,tcdbUrl:location.href}},msg:'Cache: '+(title||'Card')+emb};}` +
  `var needFr=!frData&&(frUrl||(frObj&&frObj.src));var needBk=!bkData&&(bkUrl||(bkObj&&bkObj.src));` +
  `if(!needFr&&!needBk){var r0=build(frData,bkData);copyNow(r0.obj,r0.msg.replace('Cache: ','Cache: Copied '),fn);return;}` +
  `showPanel('Cache: Capturing card images...','','',fn);` +
  `Promise.all([needFr?loadCap(frUrl||(frObj?frObj.src:'')):Promise.resolve(frData),needBk?loadCap(bkUrl||(bkObj?bkObj.src:'')):Promise.resolve(bkData)]).then(function(caps){` +
  `var r1=build(caps[0]||frData,caps[1]||bkData);var s=JSON.stringify(r1.obj);` +
  `writeClip(s,function(){showPanel(r1.msg.replace('Cache: ','Cache: Copied ')+'!',s,'Copy Again',fn);},function(){showPanel(r1.msg+' - click Copy below or Save .json:',s,'Copy to Cache',fn);});` +
  `});` +
  `return;}` +
  `var rows=document.querySelectorAll('tr');var cards=[];var seen={};` +
  `rows.forEach(function(tr){` +
  `var a=tr.querySelector('a[href*="ViewCard.cfm"]');if(!a)return;` +
  `var u='';try{u=new URL(a.getAttribute('href'),location.origin).toString();}catch(e){return;}` +
  `if(seen[u])return;seen[u]=1;` +
  `var tds=Array.from(tr.querySelectorAll('td')).map(txt).filter(Boolean);` +
  `var lt=txt(a);var ni=tds.findIndex(function(c){return /^[A-Za-z]{0,4}[-#]?[0-9]{1,5}[A-Za-z]?$/.test(c)&&c.length<=12;});` +
  `var num=ni>=0?tds[ni].replace(/^#/,''):'';` +
  `var pl=(lt&&lt!==num&&lt.length>1)?lt:(ni>=0&&tds[ni+1]?tds[ni+1]:(tds[0]||''));` +
  `var pi=tds.indexOf(pl);var tm=(pi>=0&&tds[pi+1]&&!/^\\$/.test(tds[pi+1])&&!/^(RC|AU|MEM|SP|VAR|ERR|SN\\d+)$/i.test(tds[pi+1]))?tds[pi+1]:'';` +
  `var nt=tds.filter(function(c){return /\\b(RC|AU|MEM|SP|SSP|VAR|ERR|COR|HOF|SN\\d+)\\b/i.test(c)&&c.length<=40;}).join(', ');` +
  `var pc=tds.find(function(c){return /\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/.test(c);});` +
  `var fr='',bk='';tr.querySelectorAll('img').forEach(function(im){var s=im.currentSrc||im.src||im.getAttribute('data-src')||'';if(!/\\/Images\\/Cards\\//i.test(s))return;var iu=cleanUrl(s);if(!iu)return;if(!fr&&/Fr\\./i.test(iu))fr=iu;else if(!bk&&/Bk\\./i.test(iu))bk=iu;else if(!fr)fr=iu;});` +
  `cards.push({cardNumber:num,title:num?(pl||'Card')+' #'+num:pl,player:pl,team:tm,notes:nt,tcdbUrl:u,frontImageUrl:fr,backImageUrl:bk,estimatedValue:pc?price(pc):0});` +
  `});` +
  `if(!cards.length){showPanel('Cache: No cards found on this page. Open a Checklist.cfm or ViewCard.cfm page.','','','');return;}` +
  `var ct=(txt(document.querySelector('h1'))||document.title||'TCDB Checklist').replace(/\\s*\\|\\s*Trading Card Database.*$/i,'').replace(/\\s*-?\\s*Checklist\\s*$/i,'').trim();` +
  `copyNow({source:'cache-tcdb-bookmarklet',kind:'checklist',checklist:{title:ct,seriesUrl:location.href,cards:cards}},'Cache: Copied '+cards.length+' cards from "'+ct+'"!','cache-tcdb-checklist.json');` +
  `}catch(err){alert('Cache bookmarklet error: '+(err&&err.message?err.message:err));}})();`;

export const CACHE_TCDB_BOOKMARKLET = `javascript:${encodeURIComponent(CACHE_TCDB_BOOKMARKLET_JS)}`;
