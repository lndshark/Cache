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
export const CACHE_TCDB_BOOKMARKLET_JS =
  `(function(){try{` +
  `var d=document,l=location,h=l.hostname.toLowerCase();` +
  `if(h!='tcdb.com'&&h!='www.tcdb.com'){alert('Open a tcdb.com page first.');return;}` +
  `function E(t){return d.createElement(t);}` +
  `function T(e){return e?(e.textContent||'').replace(/\\s+/g,' ').trim():'';}` +
  `function U(u){try{var a=new URL(u,l.origin);if(!/\\/images\\/cards\\//i.test(a.pathname))return '';a.pathname=a.pathname.replace(/\\/thumbs\\//i,'/');a.search='';a.hash='';return a.href;}catch(e){return '';}}` +
  `function P(s){var m=(s||'').match(/\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)/);return m?+m[1].replace(/,/g,'')||0:0;}` +
  `function C(s){var t=E('textarea');t.value=s;t.style.cssText='position:fixed;top:0;left:0;opacity:.01';d.body.appendChild(t);t.select();t.setSelectionRange(0,s.length);var ok=false;try{ok=d.execCommand('copy');}catch(e){}t.remove();return ok;}` +
  `function W(s,ok,no){if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(s).then(ok,function(){C(s)?ok():no();});else if(C(s))ok();else no();}` +
  `function S(s,n){try{var a=E('a');a.href=URL.createObjectURL(new Blob([s],{type:'application/json'}));a.download=n;d.body.appendChild(a);a.click();a.remove();}catch(e){alert('Download blocked.');}}` +
  `function UI(m,s,n){var o=d.getElementById('cc-p');if(o)o.remove();var w=E('div');w.id='cc-p';w.style.cssText='position:fixed;bottom:16px;right:16px;z-index:2147483647;max-width:320px;background:rgb(21,25,32);color:rgb(241,243,245);border:1px solid rgb(217,155,38);border-radius:10px;padding:10px 12px;font:12px sans-serif';var tx=E('div');tx.textContent=m;tx.style.marginBottom='6px';w.appendChild(tx);if(s){var b=E('button');b.textContent='Copy';b.style.cssText='margin-right:6px;padding:5px 10px;border:0;border-radius:6px;background:rgb(217,155,38);color:rgb(13,15,18);font-weight:700;cursor:pointer';b.onclick=function(){W(s,function(){tx.textContent='Copied! Paste in Cache.';},function(){var x=E('textarea');x.value=s;x.style.cssText='display:block;width:280px;height:60px;margin-top:6px';w.appendChild(x);x.select();});};w.appendChild(b);var j=E('button');j.textContent='Save .json';j.style.cssText='margin-right:6px;padding:5px 10px;border:1px solid rgb(44,51,64);border-radius:6px;background:rgb(28,33,42);color:rgb(241,243,245);cursor:pointer';j.onclick=function(){S(s,n);tx.textContent='Saved '+n;};w.appendChild(j);}var k=E('button');k.textContent='X';k.style.cssText='padding:5px 8px;border:1px solid rgb(44,51,64);border-radius:6px;background:rgb(28,33,42);color:rgb(152,162,179);cursor:pointer';k.onclick=function(){w.remove();};w.appendChild(k);d.body.appendChild(w);}` +
  `function G(im){try{if(!im||!im.complete||!im.naturalWidth)return '';var r=im.naturalWidth>480?480/im.naturalWidth:1,c=E('canvas');c.width=Math.max(1,Math.round(im.naturalWidth*r));c.height=Math.max(1,Math.round(im.naturalHeight*r));var g=c.getContext('2d');if(!g)return '';g.fillStyle='rgb(13,15,18)';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);var u=c.toDataURL('image/jpeg',.78);return u.length<9e5?u:'';}catch(e){return '';}}` +
  `function L(u){return new Promise(function(res){if(!u){res('');return;}try{var a=new URL(u,l.origin);if(!/tcdb\\.com$/i.test(a.hostname)){res('');return;}a.protocol=l.protocol;a.host=l.host;var i=new Image(),dn=0,tm=setTimeout(function(){if(!dn){dn=1;res('');}},3e3);i.onload=function(){if(!dn){dn=1;clearTimeout(tm);res(G(i));}};i.onerror=function(){if(!dn){dn=1;clearTimeout(tm);res('');}};i.src=a.href;}catch(e){res('');}});}` +
  `UI('Cache: Reading page...','','');` +
  `if(/\\/viewcard\\.cfm/i.test(l.pathname)){` +
  `var og=d.querySelector('meta[property="og:title"]'),rt=((og?og.content:'')||d.title||'').replace(/\\s*\\|\\s*Trading Card Database.*$/i,'').trim(),h1=T(d.querySelector('h1')),h4=T(d.querySelector('h4')),sr='',nm='',pl='',tt=rt;` +
  `var m=rt.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s*[\\-\\u2013\\u2014]\\s*(.+)$/)||rt.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s+(.+)$/);` +
  `if(m){sr=m[1].trim();nm=m[2].trim();pl=m[3].trim();tt=pl+' #'+nm;}else if(h4){var hm=h4.match(/^#?([A-Za-z0-9\\-./]+)\\s+(.+)$/);if(hm){nm=hm[1];pl=hm[2];sr=h1;tt=pl+' #'+nm;}}` +
  `var cm=l.href.match(/cid[\\/=](\\d+)/i),cid=cm?cm[1]:'',ci=[],us=[];` +
  `Array.prototype.forEach.call(d.images||[],function(e){var s=e.currentSrc||e.src||e.getAttribute('data-src')||'';if(/\\/images\\/cards\\//i.test(s)){ci.push({e:e,s:s,w:e.naturalWidth||e.width||0,c:cid&&s.indexOf(cid)>-1?1:0});var u=U(s);if(u&&us.indexOf(u)<0)us.push(u);}});` +
  `Array.prototype.forEach.call(d.querySelectorAll('a[href]'),function(a){var r=a.getAttribute('href')||'';if(/\\/images\\/cards\\//i.test(r)){var u=U(r);if(u&&us.indexOf(u)<0)us.push(u);}});` +
  `ci.sort(function(a,b){return b.c-a.c||b.w-a.w;});` +
  `function F(s){return /fr(\\.|[_-]|$)/i.test(s);}` +
  `function B(s){return /bk(\\.|[_-]|$)/i.test(s);}` +
  `var fo=ci.find(function(x){return F(x.s);})||ci[0],bo=ci.find(function(x){return x!==fo&&B(x.s);}),fu=us.find(F)||(fo?U(fo.s):'')||us[0]||'',bu=us.find(function(u){return u!==fu&&B(u);})||(bo?U(bo.s):'')||'';` +
  `var pm=(d.body.innerText||'').match(/(?:Median|Average|Avg|Est\\.?\\s*Value|Price)[^\\n$]{0,40}\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/i),vl=pm?P(pm[0]):0;` +
  `var fd=fo?G(fo.e):'',bd=bo?G(bo.e):'',fn='cache-card-'+(cid||'tcdb')+'.json';` +
  `function send(a,b){var o={source:'cache-tcdb-bookmarklet',kind:'card',card:{title:tt,player:pl,series:sr,cardNumber:nm,frontImageUrl:a||fu,backImageUrl:b||bu,estimatedValue:vl,tcdbUrl:l.href}},js=JSON.stringify(o),lb=(a&&b)?'front & back saved':a?'front saved':b?'back saved':'URLs only';W(js,function(){UI('Copied '+tt+' ('+lb+')',js,fn);},function(){UI('Ready: '+tt+' ('+lb+') - click Copy or Save .json',js,fn);});}` +
  `if((fd||!fu)&&(bd||!bu)){send(fd,bd);return;}` +
  `Promise.all([fd?Promise.resolve(fd):L(fu),bd?Promise.resolve(bd):L(bu)]).then(function(r){send(r[0]||fd,r[1]||bd);});return;}` +
  `var cs=[],sn={};` +
  `Array.prototype.forEach.call(d.querySelectorAll('tr'),function(tr){var a=tr.querySelector('a[href*="ViewCard.cfm"]');if(!a)return;var u='';try{u=new URL(a.getAttribute('href'),l.origin).href;}catch(e){return;}if(sn[u])return;sn[u]=1;var td=Array.prototype.map.call(tr.querySelectorAll('td'),T).filter(Boolean),lt=T(a),ni=td.findIndex(function(c){return /^[A-Za-z]{0,4}[-#]?\\d{1,5}[A-Za-z]?$/.test(c)&&c.length<13;}),nm=ni>=0?td[ni].replace(/^#/,''):'',pl=lt&&lt!=nm&&lt.length>1?lt:(ni>=0&&td[ni+1]?td[ni+1]:td[0]||''),pi=td.indexOf(pl),tm=pi>=0&&td[pi+1]&&!/^\\$/.test(td[pi+1])?td[pi+1]:'',nt=td.filter(function(c){return /\\b(RC|AU|MEM|SP|SSP|VAR|ERR|SN\\d+)\\b/i.test(c)&&c.length<41;}).join(', '),pc=td.find(function(c){return /\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/.test(c);}),fr='',bk='';Array.prototype.forEach.call(tr.querySelectorAll('img'),function(i){var q=U(i.currentSrc||i.src||'');if(!q)return;if(!fr&&/fr\\./i.test(q))fr=q;else if(!bk&&/bk\\./i.test(q))bk=q;else if(!fr)fr=q;});cs.push({cardNumber:nm,title:nm?(pl||'Card')+' #'+nm:pl,player:pl,team:tm,notes:nt,tcdbUrl:u,frontImageUrl:fr,backImageUrl:bk,estimatedValue:pc?P(pc):0});});` +
  `if(!cs.length){UI('No cards found. Open a ViewCard.cfm or Checklist.cfm page.','','');return;}` +
  `var ct=(T(d.querySelector('h1'))||d.title||'TCDB Checklist').replace(/\\s*\\|\\s*Trading Card Database.*$/i,'').replace(/\\s*-?\\s*Checklist\\s*$/i,'').trim(),js=JSON.stringify({source:'cache-tcdb-bookmarklet',kind:'checklist',checklist:{title:ct,seriesUrl:l.href,cards:cs}});` +
  `W(js,function(){UI('Copied '+cs.length+' cards from '+ct,js,'cache-checklist.json');},function(){UI('Found '+cs.length+' cards - click Copy or Save .json',js,'cache-checklist.json');});` +
  `}catch(e){alert('Cache bookmarklet error: '+(e&&e.message||e));}})();`;

export const CACHE_TCDB_BOOKMARKLET = `javascript:${encodeURIComponent(CACHE_TCDB_BOOKMARKLET_JS)}`;
