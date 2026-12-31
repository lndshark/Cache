export interface ParsedTcdbUrl {
  url: URL;
  kind: 'card' | 'checklist' | 'set' | 'other';
  sid?: string;
  cid?: string;
}

export interface ScrapedTcdbCard {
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

export interface ScrapedChecklistEntry {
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

export interface ScrapedTcdbChecklist {
  title: string;
  seriesUrl: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  totalCards: number;
  cards: ScrapedChecklistEntry[];
  truncated: boolean;
}

export class TcdbError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'TcdbError';
    this.status = status;
  }
}

const ALLOWED_TCDB_HOSTS = new Set(['tcdb.com', 'www.tcdb.com']);
const MAX_HTML_BYTES = 4 * 1024 * 1024;
const MAX_CHECKLIST_PAGES = 5;
const MAX_CHECKLIST_CARDS = 1000;

const KNOWN_PUBLISHERS = [
  'Wizards of the Coast',
  'The Pokémon Company',
  'Ted Williams Card Company',
  'Legend Story Studios',
  'Historic Autographs',
  "Collector's Edge",
  'Collector’s Edge',
  'Collectors Edge',
  'Signature Rookies',
  'Philadelphia Gum',
  'Dynamic Forces',
  'Comic Images',
  'Wonder Bread',
  'Action Packed',
  'Royal Rookies',
  'Diamond Stars',
  'In The Game',
  'Score Board',
  'Just Minors',
  'Kitchen Sink',
  'Upper Deck',
  'O-Pee-Chee',
  'Press Pass',
  'Benchwarmer',
  'Unstoppable',
  'Ravensburger',
  'Sportflics',
  'Rittenhouse',
  'Cryptozoic',
  'Front Row',
  'Wild Card',
  'Berk Ross',
  'Play Ball',
  'Bushiroad',
  'WildStorm',
  'Parkhurst',
  "Kellogg's",
  'Kellogg’s',
  'Kelloggs',
  'Star Co.',
  'Pro Set',
  'Pro Line',
  'Red Man',
  "Mother's Cookies",
  'Ralston Purina',
  'Bazooka',
  'ProCards',
  'Hostess',
  "Drake's",
  'Drake’s',
  "McDonald's",
  "Denny's",
  'Nabisco',
  'Woolworth',
  'Breygent',
  'Inkworks',
  'Carddass',
  'Scanlens',
  'Starline',
  'Parkside',
  'Donruss',
  'Playoff',
  'Pinnacle',
  'Pacific',
  'TriStar',
  'Eclipse',
  'Classic',
  'Conlon',
  'Artbox',
  'Bowman',
  'Panini',
  'SkyBox',
  'Goudey',
  'Bandai',
  'Konami',
  'Futera',
  'Merlin',
  'Hi-Pro',
  'Topps',
  'Fleer',
  'Score',
  'Impel',
  'Hoops',
  'Funko',
  'Cardz',
  'Epoch',
  'Amada',
  'Kayou',
  'Swell',
  'Razor',
  'Kraft',
  'Kmart',
  '7-Eleven',
  'TCMA',
  'Leaf',
  'Sage',
  'Onyx',
  'A&BC',
  'Post',
  'CMC',
];

const SUBBRAND_TO_PUBLISHER: Array<[string, string]> = [
  ['Stadium Club', 'Topps'],
  ['Allen & Ginter', 'Topps'],
  ['Gypsy Queen', 'Topps'],
  ['Garbage Pail Kids', 'Topps'],
  ['Wacky Packages', 'Topps'],
  ['Bowman Chrome', 'Bowman'],
  ['Topps Chrome', 'Topps'],
  ['Finest', 'Topps'],
  ['Triple Threads', 'Topps'],
  ['Museum Collection', 'Topps'],
  ['Opening Day', 'Topps'],
  ['Tier One', 'Topps'],
  ['Prizm', 'Panini'],
  ['Optic', 'Panini'],
  ['Mosaic', 'Panini'],
  ['Chronicles', 'Panini'],
  ['Contenders', 'Panini'],
  ['National Treasures', 'Panini'],
  ['Immaculate', 'Panini'],
  ['Flawless', 'Panini'],
  ['Court Kings', 'Panini'],
  ['Crown Royale', 'Panini'],
  ['Plates & Patches', 'Panini'],
  ['Rookies & Stars', 'Panini'],
  ['SP Authentic', 'Upper Deck'],
  ['SP Game Used', 'Upper Deck'],
  ['SPx', 'Upper Deck'],
  ['Exquisite', 'Upper Deck'],
  ['Black Diamond', 'Upper Deck'],
  ['The Cup', 'Upper Deck'],
  ['Collector’s Choice', 'Upper Deck'],
  ["Collector's Choice", 'Upper Deck'],
  ['Collectors Choice', 'Upper Deck'],
  ['Goodwin Champions', 'Upper Deck'],
  ['UD Choice', 'Upper Deck'],
  ['Metal Universe', 'Fleer'],
  ['Flair Showcase', 'Fleer'],
  ['Fleer Ultra', 'Fleer'],
  ['Magic: The Gathering', 'Wizards of the Coast'],
  ['Pokémon', 'The Pokémon Company'],
  ['Pokemon', 'The Pokémon Company'],
  ['Yu-Gi-Oh', 'Konami'],
  ['Lorcana', 'Ravensburger'],
  ['Flesh and Blood', 'Legend Story Studios'],
  ['One Piece Card Game', 'Bandai'],
  ['Digimon Card Game', 'Bandai'],
  ['Weiss Schwarz', 'Bushiroad'],
];

const NON_PUBLISHER_LEAD_WORDS = new Set([
  'baseball', 'basketball', 'football', 'hockey', 'soccer', 'wrestling', 'racing',
  'tennis', 'golf', 'boxing', 'mma', 'ufc', 'gaming', 'non-sport', 'nonsport',
  'multi-sport', 'multisport', 'series', 'set', 'checklist', 'cards', 'card',
  'complete', 'base', 'update', 'traded', 'rookie', 'rookies', 'draft', 'all-star',
  'team', 'league', 'major', 'national', 'american', 'world', 'olympic', 'olympics',
  'super', 'pro', 'vintage', 'the', 'official', 'new', 'edition', 'collection',
  'promo', 'promos', 'insert', 'inserts', 'misc', 'page', 'tcdb', 'trading',
]);

const PUBLISHER_SECOND_WORDS = new Set([
  'co', 'co.', 'company', 'corp', 'corp.', 'inc', 'inc.', 'cards', 'card', 'gum',
  'foods', 'food', 'bread', 'entertainment', 'studios', 'studio', 'games', 'gaming',
  'comics', 'enterprises', 'collectibles', 'sports', 'row', 'edge', 'board', 'minors',
  'rookies', 'club', 'deck', 'set', 'pass', 'images', 'forces', 'press', 'autographs',
  'mint', 'trading', 'brothers', 'bros', 'bros.', 'publishing', 'publications',
  'international', 'usa', 'canada',
]);

export function parseTcdbUrl(raw: unknown): ParsedTcdbUrl {
  if (typeof raw !== 'string') {
    throw new TcdbError('Enter a valid tcdb.com URL.', 400);
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 580) {
    throw new TcdbError('Enter a valid tcdb.com URL.', 400);
  }
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(www\.)?tcdb\.com\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      throw new TcdbError('Only tcdb.com URLs are supported.', 400);
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TcdbError('Invalid URL format.', 400);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new TcdbError('Only http/https tcdb.com URLs are supported.', 400);
  }
  if (parsed.username || parsed.password) {
    throw new TcdbError('URLs with embedded credentials are not allowed.', 400);
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new TcdbError('Custom ports are not allowed.', 400);
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_TCDB_HOSTS.has(host)) {
    throw new TcdbError('Only URLs from tcdb.com are allowed.', 400);
  }

  parsed.protocol = 'https:';
  parsed.hostname = 'www.tcdb.com';
  parsed.hash = '';

  const p = parsed.pathname;
  const sidMatch = p.match(/\/sid\/(\d{1,12})/i) || parsed.searchParams.get('sid')?.match(/^(\d{1,12})$/);
  const cidMatch = p.match(/\/cid\/(\d{1,12})/i) || parsed.searchParams.get('cid')?.match(/^(\d{1,12})$/);
  const sid = sidMatch ? (typeof sidMatch === 'string' ? sidMatch : sidMatch[1]) : undefined;
  const cid = cidMatch ? (typeof cidMatch === 'string' ? cidMatch : cidMatch[1]) : undefined;

  let kind: ParsedTcdbUrl['kind'] = 'other';
  if (/\/ViewCard\.cfm/i.test(p)) kind = 'card';
  else if (/\/Checklist\.cfm/i.test(p)) kind = 'checklist';
  else if (/\/ViewSet\.cfm/i.test(p)) kind = 'set';

  return { url: parsed, kind, sid, cid };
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

function normalizeTcdbImageUrl(raw: string): string {
  if (!raw) return '';
  let candidate = decodeHtmlEntities(raw).trim();
  if (!candidate) return '';
  if (candidate.startsWith('//')) candidate = `https:${candidate}`;
  else if (candidate.startsWith('/')) candidate = `https://www.tcdb.com${candidate}`;
  else if (!/^https?:\/\//i.test(candidate)) {
    if (/^Images\//i.test(candidate)) candidate = `https://www.tcdb.com/${candidate}`;
    else return '';
  }

  try {
    const u = new URL(candidate);
    if (!ALLOWED_TCDB_HOSTS.has(u.hostname.toLowerCase())) return '';
    u.protocol = 'https:';
    u.hostname = 'www.tcdb.com';
    u.search = '';
    u.hash = '';
    if (!/^\/Images\/Cards\//i.test(u.pathname)) return '';
    if (!/\.(jpg|jpeg|png|webp|gif)$/i.test(u.pathname)) return '';
    // Upgrade small thumbnails when the standard path pattern is used
    u.pathname = u.pathname.replace(/\/Thumbs\//i, '/');
    return u.toString();
  } catch {
    return '';
  }
}

function matchesTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^A-Za-z0-9])${escaped}(?:$|[^A-Za-z0-9])`, 'i').test(text);
}

function extractYear(text: string): number {
  const m = text.match(/\b(18[6-9]\d|19\d{2}|20[0-3]\d)\b/);
  return m ? parseInt(m[1], 10) : 0;
}

function detectPublisher(text: string): string {
  if (!text) return '';
  for (const pub of KNOWN_PUBLISHERS) {
    if (matchesTerm(text, pub)) return pub;
  }
  for (const [subBrand, pub] of SUBBRAND_TO_PUBLISHER) {
    if (matchesTerm(text, subBrand)) return pub;
  }
  const afterYear = text
    .trim()
    .match(/^(?:18[6-9]\d|19\d{2}|20[0-3]\d)(?:[-/]\d{2,4})?\s+(.+)$/);
  if (afterYear && afterYear[1]) {
    const tokens = afterYear[1]
      .replace(/[-–—|:]+.*$/, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const w1Clean = (tokens[0] || '').replace(/[^A-Za-z0-9&'.-]/g, '');
    if (
      w1Clean.length >= 2 &&
      !/^\d+$/.test(w1Clean) &&
      !NON_PUBLISHER_LEAD_WORDS.has(w1Clean.toLowerCase())
    ) {
      const w2 = (tokens[1] || '').replace(/[^A-Za-z0-9&'.-]/g, '');
      const w3 = (tokens[2] || '').replace(/[^A-Za-z0-9&'.-]/g, '');
      if (w2 && PUBLISHER_SECOND_WORDS.has(w2.toLowerCase())) {
        if (w3 && PUBLISHER_SECOND_WORDS.has(w3.toLowerCase())) {
          return `${w1Clean} ${w2} ${w3}`;
        }
        return `${w1Clean} ${w2}`;
      }
      return w1Clean;
    }
  }
  return '';
}

function cleanChecklistHeading(s: string): string {
  return decodeHtmlEntities(String(s || ''))
    .replace(/\s*\|\s*Trading Card Database.*$/i, '')
    .replace(/\s*[-–—]\s*Trading Card Database.*$/i, '')
    .replace(/\s*[-–—|]\s*TCDB.*$/i, '')
    .replace(/^Checklist\s*[-–—|:]\s*/i, '')
    .replace(/\s*[-–—|:]\s*Checklist\b.*$/i, '')
    .replace(/\s*\bChecklist\s*$/i, '')
    .replace(/\s*[-–—|]\s*Page\s+\d+(?:\s+of\s+\d+)?\s*$/i, '')
    .replace(/^[-–—|:\s]+|[-–—|:\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericChecklistHeading(s: string): boolean {
  const low = s.trim().toLowerCase();
  if (!low || low.length < 3) return true;
  if (/^(18[6-9]\d|19\d{2}|20[0-3]\d)$/.test(low)) return true;
  return /^(trading card database|tcdb|tcdb checklist|tcdb card checklist|checklist|card checklist|imported checklist|base set|cards|page \d+|baseball|basketball|football|hockey|soccer|wrestling|mma|racing|tennis|golf|gaming|non-sport|multi-sport)$/.test(
    low
  );
}

function formatTcdbSlug(rawSlug: string): string {
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }
  return cleanChecklistHeading(
    decoded
      .replace(/\.[a-z]{2,4}$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\b(18[6-9]\d|19\d{2}|20[0-3]\d)\s+(\d{2})\b/, '$1-$2')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function extractTitleFromTcdbSeriesUrl(seriesUrl: string): string {
  if (!seriesUrl) return '';
  const m = seriesUrl.match(/\/sid\/\d+\/([^/?#]+)/i);
  if (!m || !m[1] || /^cid$/i.test(m[1])) return '';
  const title = formatTcdbSlug(m[1]);
  return title && !isGenericChecklistHeading(title) ? title : '';
}

function extractTitleFromCardUrls(urls: string[]): string {
  const tokenLists: string[][] = [];
  for (const url of urls) {
    const m = (url || '').match(/\/cid\/\d+\/([^/?#]+)/i);
    if (!m || !m[1]) continue;
    let decoded = m[1];
    try {
      decoded = decodeURIComponent(m[1]);
    } catch {
      decoded = m[1];
    }
    const tokens = decoded.split(/[-_]+/).filter(Boolean);
    if (tokens.length >= 3) tokenLists.push(tokens);
    if (tokenLists.length >= 15) break;
  }
  if (tokenLists.length < 2) return '';
  let prefix = [...tokenLists[0]];
  for (let i = 1; i < tokenLists.length; i++) {
    let k = 0;
    while (
      k < prefix.length &&
      k < tokenLists[i].length &&
      prefix[k].toLowerCase() === tokenLists[i][k].toLowerCase()
    ) {
      k++;
    }
    prefix = prefix.slice(0, k);
    if (prefix.length === 0) break;
  }
  while (prefix.length > 0 && /^#?\d+[A-Za-z]?$/.test(prefix[prefix.length - 1])) {
    prefix.pop();
  }
  if (prefix.length < 2) return '';
  const title = formatTcdbSlug(prefix.join(' '));
  return title && !isGenericChecklistHeading(title) ? title : '';
}

function normalizeSportLabel(raw: string): string {
  const decoded = decodeHtmlEntities(String(raw || ''))
    .replace(/\+/g, ' ')
    .replace(/%20/gi, ' ')
    .replace(/[_]+/g, ' ')
    .trim();
  if (!decoded) return '';
  const low = decoded.toLowerCase();
  if (low === 'non-sport' || low === 'nonsport' || low === 'non sport') return 'Non-Sport';
  if (low === 'multi-sport' || low === 'multisport' || low === 'multi sport') return 'Multi-Sport';
  if (low === 'mma' || low === 'ufc') return 'MMA';
  if (low === 'pokemon' || low === 'pokémon') return 'Pokémon';
  return decoded
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function detectSportFromPath(text: string): string {
  if (!text) return '';
  const m = text.match(/\/Images\/Cards\/([A-Za-z0-9\-_]+)\//i);
  if (m && m[1]) {
    return normalizeSportLabel(m[1]);
  }
  const spM = text.match(/\/sp\/([A-Za-z0-9\-_%+]+)/i);
  if (spM && spM[1]) {
    try {
      return normalizeSportLabel(decodeURIComponent(spM[1]));
    } catch {
      return normalizeSportLabel(spM[1]);
    }
  }
  const sports = ['Non-Sport', 'Multi-Sport', 'Baseball', 'Basketball', 'Football', 'Hockey', 'Soccer', 'Wrestling', 'MMA', 'Racing', 'Tennis', 'Golf', 'Gaming', 'Pokemon', 'Magic'];
  for (const s of sports) {
    if (new RegExp(`\\b${s}\\b`, 'i').test(text)) return normalizeSportLabel(s);
  }
  return '';
}

function extractBreadcrumbGenre(html: string): string {
  const navMatch =
    html.match(/<nav\b[^>]*aria-label=["']breadcrumb["'][^>]*>([\s\S]*?)<\/nav>/i) ||
    html.match(/<(?:ol|ul)\b[^>]*class=["'][^"']*breadcrumb[^"']*["'][^>]*>([\s\S]*?)<\/(?:ol|ul)>/i);
  if (!navMatch) return '';
  const liMatches = Array.from(navMatch[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi));
  if (liMatches.length < 2) return '';
  const secondLi = liMatches[1][1];
  const anchorMatch = secondLi.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
  const raw = stripTags(anchorMatch ? anchorMatch[1] : secondLi);
  if (!raw || /^(home|cards?|tcdb)$/i.test(raw)) return '';
  return normalizeSportLabel(raw);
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

export function parseTcdbCardHtml(html: string, canonicalUrl: string): ScrapedTcdbCard {
  const rawTitle = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const ogTitle = extractMetaContent(html, 'og:title');
  const h1Text = stripTags(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
  const h4Text = stripTags(html.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i)?.[1] || '');

  // Clean TCDB boilerplate from title like "1989 Upper Deck #1 - Ken Griffey Jr. | Trading Card Database"
  const cleanTitleRaw = (ogTitle || rawTitle || h1Text)
    .replace(/\s*\|\s*Trading Card Database.*$/i, '')
    .replace(/\s*-\s*TCDB.*$/i, '')
    .trim();

  // Attempt to split "<Set Name> #<CardNum> - <Player/Subject>"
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

  // Fallback from h4 heading often used on ViewCard.cfm: "#1 Ken Griffey Jr."
  if (!player && h4Text) {
    const hm = h4Text.match(/^#?([A-Za-z0-9\-./]+)\s+(.+)$/);
    if (hm) {
      if (!cardNumber) cardNumber = hm[1].trim();
      player = hm[2].trim();
      if (!title || title === series) title = `${player} #${cardNumber}`;
    }
  }

  // Collect front and back card images
  const imageMatches = new Set<string>();
  const ogImg = normalizeTcdbImageUrl(extractMetaContent(html, 'og:image'));
  if (ogImg) imageMatches.add(ogImg);

  const imgRe = /(?:src|href|data-src)=["']([^"']*Images\/Cards\/[^"']+)["']/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(html)) !== null) {
    const normalized = normalizeTcdbImageUrl(im[1]);
    if (normalized) imageMatches.add(normalized);
  }

  let frontImageUrl = '';
  let backImageUrl = '';
  const allImgs = Array.from(imageMatches);
  // Prefer images matching the specific card ID if present in URL
  const cidMatch = canonicalUrl.match(/\/cid\/(\d+)/i);
  const cidPrefix = cidMatch ? cidMatch[1] : '';
  const prioritized = cidPrefix
    ? [
        ...allImgs.filter((u) => u.includes(`-${cidPrefix}`) || u.includes(`/${cidPrefix}-`)),
        ...allImgs.filter((u) => !u.includes(`-${cidPrefix}`) && !u.includes(`/${cidPrefix}-`)),
      ]
    : allImgs;

  for (const img of prioritized) {
    const fileName = img.split('/').pop() || '';
    if (!frontImageUrl && /Fr\.(jpg|jpeg|png|webp|gif)$/i.test(fileName)) {
      frontImageUrl = img;
    } else if (!backImageUrl && /Bk\.(jpg|jpeg|png|webp|gif)$/i.test(fileName)) {
      backImageUrl = img;
    }
  }
  if (!frontImageUrl && prioritized.length > 0) {
    frontImageUrl = prioritized[0];
  }
  if (!backImageUrl && prioritized.length > 1) {
    const alt = prioritized.find((u) => u !== frontImageUrl && /Bk|Back/i.test(u));
    if (alt) backImageUrl = alt;
  }

  // Plain-text body slice for metadata hints
  const plain = stripTags(html).slice(0, 12000);
  const releaseYear = extractYear(series || cleanTitleRaw || plain);
  const publisher = detectPublisher(series || cleanTitleRaw);
  const sport =
    extractBreadcrumbGenre(html) ||
    detectSportFromPath(allImgs.join(' ') + ' ' + plain.slice(0, 2000));

  // Extract team / note markers (RC, AU, MEM, etc.)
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

  // Extract valuation only from dedicated price/value text blocks (avoid accidental random dollar numbers)
  const priceRegionMatches = html.match(
    /(?:Price|Value|Average|Median|Est\.?\s*Value|Market)[\s\S]{0,160}\$\s*[\d,]+(?:\.\d{1,2})?/gi
  );
  let estimatedValue = 0;
  if (priceRegionMatches) {
    for (const region of priceRegionMatches) {
      const v = parsePrice(stripTags(region));
      if (v > 0) {
        estimatedValue = v;
        break;
      }
    }
  }

  return {
    title: (title || cleanTitleRaw || 'Untitled Card').slice(0, 240),
    player: player.slice(0, 200),
    series: series.slice(0, 200),
    cardNumber: cardNumber.slice(0, 64),
    publisher: publisher.slice(0, 160),
    sport: sport.slice(0, 100),
    releaseYear,
    format,
    team: '',
    notes: notesMarkers.join(', ').slice(0, 500),
    frontImageUrl,
    backImageUrl,
    estimatedValue,
    tcdbUrl: canonicalUrl,
  };
}

export function parseTcdbChecklistHtml(
  html: string,
  canonicalUrl: string
): {
  title: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  cards: ScrapedChecklistEntry[];
  nextPageUrls: string[];
} {
  const setNameContentMatch = html.match(
    /<div\b[^>]*\bid=["']setname-content["'][^>]*>[\s\S]{0,1500}?<h1\b[^>]*>([\s\S]*?)<\/h1>/i
  );
  const setNameH1 = setNameContentMatch ? stripTags(setNameContentMatch[1]) : '';
  const rawTitle = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const ogTitle = extractMetaContent(html, 'og:title');
  const h1Matches = Array.from(html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)).map((m) =>
    stripTags(m[1])
  );
  const h2Matches = Array.from(html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)).map((m) =>
    stripTags(m[1])
  );

  const headSlice = html.slice(0, 30000);
  const breadcrumbHtml =
    headSlice.match(
      /<(?:ol|ul|nav|div)[^>]*class=["'][^"']*breadcrumb[^"']*["'][^>]*>([\s\S]*?)<\/(?:ol|ul|nav|div)>/i
    )?.[1] || '';
  const breadcrumbLinks = Array.from(breadcrumbHtml.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi))
    .map((m) => stripTags(m[1]))
    .filter(Boolean);
  const lastBreadcrumb = breadcrumbLinks.length > 0 ? breadcrumbLinks[breadcrumbLinks.length - 1] : '';
  const urlSlugTitle = extractTitleFromTcdbSeriesUrl(canonicalUrl);

  const candidates = [
    setNameH1,
    ...h1Matches,
    ogTitle,
    rawTitle,
    ...h2Matches,
    lastBreadcrumb,
    urlSlugTitle,
  ]
    .map(cleanChecklistHeading)
    .filter(Boolean);
  let cleanTitle = candidates.find((c) => !isGenericChecklistHeading(c)) || '';

  const leadingTitleYearMatch = (cleanTitle || setNameH1).match(
    /^(18[6-9]\d|19\d{2}|20[0-3]\d)(?:[-/]\d{2,4})?\b/
  );
  const yearLinkMatch = (breadcrumbHtml || headSlice).match(
    /\/Year\/(18[6-9]\d|19\d{2}|20[0-3]\d)\b/i
  );
  const companyLabelMatch = stripTags(headSlice).match(
    /(?:Manufacturer|Company|Publisher|Brand)\s*:\s*([A-Za-z0-9&'.\- ]{2,45})(?:\n|$|\s{2,})/i
  );
  const companyAnchorMatch = headSlice.match(
    /<a\b[^>]*href=["'][^"']*(?:\/Companies\.cfm|\/Brand\/)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i
  );
  const companyAnchorText = companyAnchorMatch ? stripTags(companyAnchorMatch[1]) : '';
  const validCompanyAnchor =
    companyAnchorText &&
    companyAnchorText.length >= 2 &&
    companyAnchorText.length <= 50 &&
    !/^(companies|brands?)$/i.test(companyAnchorText)
      ? companyAnchorText
      : '';

  let releaseYear =
    (leadingTitleYearMatch?.[1] ? parseInt(leadingTitleYearMatch[1], 10) : 0) ||
    (yearLinkMatch?.[1] ? parseInt(yearLinkMatch[1], 10) : 0) ||
    extractYear(cleanTitle || urlSlugTitle || ogTitle || rawTitle);
  let publisher =
    (companyLabelMatch?.[1] ? companyLabelMatch[1].trim() : '') ||
    detectPublisher(cleanTitle || setNameH1 || urlSlugTitle || ogTitle || rawTitle) ||
    validCompanyAnchor;
  let sport =
    extractBreadcrumbGenre(html) ||
    detectSportFromPath(breadcrumbHtml) ||
    detectSportFromPath(canonicalUrl) ||
    detectSportFromPath(cleanTitle || urlSlugTitle || ogTitle || rawTitle);

  const cards: ScrapedChecklistEntry[] = [];
  const seenCardUrls = new Set<string>();
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;

  while ((rm = rowRe.exec(html)) !== null) {
    const rowHtml = rm[1];
    const linkMatch = rowHtml.match(/href=["']([^"']*ViewCard\.cfm[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    let fullCardUrl = '';
    try {
      const candidate = linkMatch[1].startsWith('http')
        ? linkMatch[1]
        : linkMatch[1].startsWith('/')
          ? `https://www.tcdb.com${linkMatch[1]}`
          : `https://www.tcdb.com/${linkMatch[1]}`;
      fullCardUrl = parseTcdbUrl(candidate).url.toString();
    } catch {
      continue;
    }

    if (seenCardUrls.has(fullCardUrl)) continue;
    seenCardUrls.add(fullCardUrl);

    const cells: string[] = [];
    const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tdRe.exec(rowHtml)) !== null) {
      cells.push(stripTags(tm[1]));
    }

    // Grab thumbnail images if present in row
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

    // Heuristic column extraction from typical TCDB Checklist rows:
    // [checkbox/img], [cardNumber], [player/name], [team], [notes/tags], ...
    const nonEmptyCells = cells.filter(Boolean);
    const linkText = stripTags(linkMatch[2]);

    let cardNumber = '';
    let player = '';
    let team = '';
    let notes = '';

    // Find card number: short token like "1", "105", "T-12", "US100", "A-1"
    const numCellIdx = nonEmptyCells.findIndex(
      (c) => /^[A-Za-z]{0,4}[-#]?[0-9]{1,5}[A-Za-z]?$/.test(c) && c.length <= 12
    );
    if (numCellIdx !== -1) {
      cardNumber = nonEmptyCells[numCellIdx].replace(/^#/, '');
    }

    // Extract player name from link text (if it isn't just the card number) or next text cell
    if (linkText && linkText !== cardNumber && linkText.length > 1) {
      player = linkText;
    } else if (numCellIdx !== -1 && nonEmptyCells[numCellIdx + 1]) {
      player = nonEmptyCells[numCellIdx + 1];
    } else if (nonEmptyCells.length > 0) {
      player = nonEmptyCells[0];
    }

    // Also pick any separate team cell
    const playerIdx = nonEmptyCells.findIndex((c) => c === player);
    if (playerIdx !== -1 && nonEmptyCells[playerIdx + 1]) {
      const candidateTeam = nonEmptyCells[playerIdx + 1];
      if (!/^\$/.test(candidateTeam) && candidateTeam.length <= 80 && !/^(RC|AU|MEM|SP|VAR|ERR|SN\d+)$/i.test(candidateTeam)) {
        team = candidateTeam;
      }
    }

    const noteTags = nonEmptyCells.filter((c) =>
      /\b(RC|AU|MEM|SP|SSP|VAR|ERR|COR|HOF|SN\d+|PR|UP|UE)\b/i.test(c) && c.length <= 40
    );
    notes = Array.from(new Set(noteTags)).join(', ');

    const priceCell = nonEmptyCells.find((c) => /\$\s*[\d,]+(?:\.\d{1,2})?/.test(c));
    const estimatedValue = priceCell ? parsePrice(priceCell) : 0;

    const entryTitle = cardNumber
      ? `${player || 'Card'} #${cardNumber}`
      : player || 'Untitled Card';

    cards.push({
      cardNumber: cardNumber.slice(0, 64),
      title: entryTitle.slice(0, 240),
      player: player.slice(0, 200),
      team: team.slice(0, 160),
      notes: notes.slice(0, 500),
      tcdbUrl: fullCardUrl,
      frontImageUrl,
      backImageUrl,
      estimatedValue,
    });
  }

  // Collect pagination links for multi-page checklists (strictly same set/host)
  const pageUrls = new Set<string>();
  const pageRe = /href=["']([^"']*Checklist\.cfm[^"']*PageIndex=(\d+)[^"']*)["']/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pageRe.exec(html)) !== null) {
    const pageNum = parseInt(pm[2], 10);
    if (!Number.isFinite(pageNum) || pageNum < 2 || pageNum > MAX_CHECKLIST_PAGES) continue;
    try {
      const candidate = pm[1].startsWith('http')
        ? decodeHtmlEntities(pm[1])
        : pm[1].startsWith('/')
          ? `https://www.tcdb.com${decodeHtmlEntities(pm[1])}`
          : `https://www.tcdb.com/${decodeHtmlEntities(pm[1])}`;
      const validated = parseTcdbUrl(candidate);
      if (validated.kind === 'checklist') {
        pageUrls.add(validated.url.toString());
      }
    } catch {
      // skip invalid pagination links
    }
  }

  if (!cleanTitle) {
    const cardUrlTitle = extractTitleFromCardUrls(cards.map((c) => c.tcdbUrl));
    cleanTitle = cardUrlTitle || candidates[0] || '';
    if (cleanTitle) {
      if (!releaseYear) releaseYear = extractYear(cleanTitle);
      if (!publisher) publisher = detectPublisher(cleanTitle);
      if (!sport) sport = detectSportFromPath(cleanTitle);
    }
  }

  if (!sport) {
    const imgSample = cards
      .map((c) => `${c.frontImageUrl || ''} ${c.backImageUrl || ''}`.trim())
      .filter(Boolean)
      .slice(0, 30)
      .join(' ');
    sport = detectSportFromPath(imgSample) || detectSportFromPath(html.slice(0, 20000));
  }

  return {
    title: (cleanTitle || 'TCDB Card Checklist').slice(0, 240),
    publisher: publisher.slice(0, 160),
    sport: sport.slice(0, 100),
    releaseYear,
    cards,
    nextPageUrls: Array.from(pageUrls).sort((a, b) => a.localeCompare(b)),
  };
}

async function readBodyCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          throw new TcdbError('TCDB page exceeded maximum allowed size.', 502);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

async function fetchTcdbHtml(initialUrl: URL, timeoutMs = 12000): Promise<{ html: string; finalUrl: string }> {
  let current = initialUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; CacheCollectionManager/1.0; +https://tcdb.com)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.8',
        },
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new TcdbError('TCDB returned an incomplete redirect.', 502);
        const resolved = new URL(loc, current).toString();
        current = parseTcdbUrl(resolved).url;
        continue;
      }

      if (res.status === 403 || res.status === 429 || res.status === 503) {
        throw new TcdbError(
          `TCDB temporarily blocked the automated request (HTTP ${res.status}). You can enter card details or paste checklist lines manually.`,
          502
        );
      }
      if (res.status === 404) {
        throw new TcdbError('That TCDB page could not be found (HTTP 404). Check the URL and try again.', 404);
      }
      if (!res.ok) {
        throw new TcdbError(`TCDB returned HTTP ${res.status}.`, 502);
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType && !/text\/html|application\/xhtml/i.test(contentType)) {
        throw new TcdbError('Expected an HTML page from tcdb.com.', 502);
      }

      const html = await readBodyCapped(res, MAX_HTML_BYTES);
      return { html, finalUrl: current.toString() };
    } catch (err) {
      if (err instanceof TcdbError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new TcdbError('TCDB request timed out. Please try again in a moment.', 504);
      }
      throw new TcdbError('Unable to reach tcdb.com right now.', 502);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new TcdbError('Too many redirects from tcdb.com.', 502);
}

export async function scrapeTcdbCard(rawUrl: string): Promise<ScrapedTcdbCard> {
  const parsed = parseTcdbUrl(rawUrl);
  if (parsed.kind !== 'card') {
    throw new TcdbError(
      'Enter an individual TCDB card URL (e.g. https://www.tcdb.com/ViewCard.cfm/sid/.../cid/...).',
      400
    );
  }
  const { html, finalUrl } = await fetchTcdbHtml(parsed.url);
  return parseTcdbCardHtml(html, finalUrl);
}

export async function scrapeTcdbChecklist(rawUrl: string): Promise<ScrapedTcdbChecklist> {
  const parsed = parseTcdbUrl(rawUrl);
  if (parsed.kind !== 'checklist' && parsed.kind !== 'set') {
    throw new TcdbError(
      'Enter a TCDB series or checklist URL (Checklist.cfm or ViewSet.cfm).',
      400
    );
  }

  let targetUrl = parsed.url;
  if (parsed.kind === 'set' && parsed.sid) {
    targetUrl = parseTcdbUrl(`https://www.tcdb.com/Checklist.cfm/sid/${parsed.sid}`).url;
  }

  const first = await fetchTcdbHtml(targetUrl);
  const parsedFirst = parseTcdbChecklistHtml(first.html, first.finalUrl);

  const allCards: ScrapedChecklistEntry[] = [...parsedFirst.cards];
  const seenUrls = new Set<string>(allCards.map((c) => c.tcdbUrl));
  let truncated = false;

  for (const nextUrlStr of parsedFirst.nextPageUrls.slice(0, MAX_CHECKLIST_PAGES - 1)) {
    if (allCards.length >= MAX_CHECKLIST_CARDS) {
      truncated = true;
      break;
    }
    try {
      await new Promise((resolve) => setTimeout(resolve, 350));
      const nextUrl = parseTcdbUrl(nextUrlStr).url;
      const page = await fetchTcdbHtml(nextUrl);
      const parsedPage = parseTcdbChecklistHtml(page.html, page.finalUrl);
      for (const entry of parsedPage.cards) {
        if (allCards.length >= MAX_CHECKLIST_CARDS) {
          truncated = true;
          break;
        }
        if (entry.tcdbUrl && seenUrls.has(entry.tcdbUrl)) continue;
        if (entry.tcdbUrl) seenUrls.add(entry.tcdbUrl);
        allCards.push(entry);
      }
    } catch {
      // Keep the pages already retrieved if a later page fails
      truncated = true;
      break;
    }
  }

  if (allCards.length === 0) {
    throw new TcdbError(
      'No checklist rows were found on that TCDB page. Verify it is a Checklist.cfm URL or paste card lines manually.',
      422
    );
  }

  return {
    title: parsedFirst.title,
    seriesUrl: first.finalUrl,
    publisher: parsedFirst.publisher,
    sport: parsedFirst.sport,
    releaseYear: parsedFirst.releaseYear,
    totalCards: allCards.length,
    cards: allCards,
    truncated,
  };
}

/**
 * Fallback helper: parses user-pasted checklist lines like:
 *   "1 - Ken Griffey Jr. - Seattle Mariners - RC"
 *   "#25 Michael Jordan, Chicago Bulls"
 *   "101 Babe Ruth"
 */
export function parseManualChecklistLines(raw: string): ScrapedChecklistEntry[] {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, MAX_CHECKLIST_CARDS);

  const out: ScrapedChecklistEntry[] = [];
  for (const line of lines) {
    const cleaned = line.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
    if (!cleaned) continue;
    let cardNumber = '';
    let player = '';
    let team = '';
    let notes = '';

    const delimited = cleaned.split(/\s*(?:\t|\s+[-–—]\s+|\s*\|\s*|\s*,\s*)\s*/).filter(Boolean);
    if (delimited.length >= 2) {
      const leadMatch = delimited[0].match(/^#?([A-Za-z0-9\-./]{1,12})\s+(.+)$/);
      if (leadMatch) {
        cardNumber = leadMatch[1].slice(0, 64);
        player = leadMatch[2].slice(0, 200);
        team = delimited[1].slice(0, 160);
        if (delimited[2]) notes = delimited.slice(2).join(', ').slice(0, 500);
      } else {
        cardNumber = delimited[0].replace(/^#/, '').slice(0, 64);
        player = delimited[1].slice(0, 200);
        if (delimited[2]) team = delimited[2].slice(0, 160);
        if (delimited[3]) notes = delimited.slice(3).join(', ').slice(0, 500);
      }
    } else {
      const m = cleaned.match(/^#?([A-Za-z0-9\-./]{1,12})\s+(.+)$/);
      if (m) {
        cardNumber = m[1];
        player = m[2];
      } else {
        player = cleaned;
      }
    }

    const title = cardNumber ? `${player} #${cardNumber}` : player;
    out.push({
      cardNumber,
      title: title.slice(0, 240),
      player: player.slice(0, 200),
      team,
      notes,
      tcdbUrl: '',
      frontImageUrl: '',
      backImageUrl: '',
      estimatedValue: 0,
    });
  }
  return out;
}
