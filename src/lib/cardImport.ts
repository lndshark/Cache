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
  ['Score', 'Score'],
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
  'baseball',
  'basketball',
  'football',
  'hockey',
  'soccer',
  'wrestling',
  'racing',
  'tennis',
  'golf',
  'boxing',
  'mma',
  'ufc',
  'gaming',
  'non-sport',
  'nonsport',
  'multi-sport',
  'multisport',
  'series',
  'set',
  'checklist',
  'cards',
  'card',
  'complete',
  'base',
  'update',
  'traded',
  'rookie',
  'rookies',
  'draft',
  'all-star',
  'team',
  'league',
  'major',
  'national',
  'american',
  'world',
  'olympic',
  'olympics',
  'super',
  'pro',
  'vintage',
  'the',
  'official',
  'new',
  'edition',
  'collection',
  'promo',
  'promos',
  'insert',
  'inserts',
  'misc',
  'page',
  'tcdb',
  'trading',
]);

const PUBLISHER_SECOND_WORDS = new Set([
  'co',
  'co.',
  'company',
  'corp',
  'corp.',
  'inc',
  'inc.',
  'cards',
  'card',
  'gum',
  'foods',
  'food',
  'bread',
  'entertainment',
  'studios',
  'studio',
  'games',
  'gaming',
  'comics',
  'enterprises',
  'collectibles',
  'sports',
  'row',
  'edge',
  'board',
  'minors',
  'rookies',
  'club',
  'deck',
  'set',
  'pass',
  'images',
  'forces',
  'press',
  'autographs',
  'mint',
  'trading',
  'brothers',
  'bros',
  'bros.',
  'publishing',
  'publications',
  'international',
  'usa',
  'canada',
]);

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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTerm(text: string, term: string): boolean {
  const escaped = escapeRegExp(term);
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
  // Structural fallback for standard "<Year> <Manufacturer> ..." checklist titles
  const afterYear = text
    .trim()
    .match(/^(?:18[6-9]\d|19\d{2}|20[0-3]\d)(?:[-/]\d{2,4})?\s+(.+)$/);
  if (afterYear && afterYear[1]) {
    const tokens = afterYear[1]
      .replace(/[-–—|:]+.*$/, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const w1 = tokens[0] || '';
    const w1Clean = w1.replace(/[^A-Za-z0-9&'.-]/g, '');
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
  if (low === 'magic' || low === 'mtg' || low === 'magic: the gathering') return 'Magic: The Gathering';
  if (low === 'yu-gi-oh' || low === 'yu-gi-oh!' || low === 'yugioh') return 'Yu-Gi-Oh!';
  if (low === 'mlb') return 'Baseball';
  if (low === 'nba' || low === 'wnba') return 'Basketball';
  if (low === 'nfl') return 'Football';
  if (low === 'nhl') return 'Hockey';
  if (low === 'mls' || low === 'epl' || low === 'fifa' || low === 'uefa') return 'Soccer';
  if (low === 'wwe' || low === 'wwf' || low === 'aew' || low === 'wcw') return 'Wrestling';
  if (low === 'nascar' || low === 'f1' || low === 'formula 1') return 'Racing';
  return decoded
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const TEAM_SPORT_HINTS: Array<{ sport: string; pattern: RegExp }> = [
  {
    sport: 'Baseball',
    pattern:
      /\b(Yankees|Red Sox|White Sox|Mariners|Dodgers|Cubs|Expos|Braves|Phillies|Astros|Mets|Padres|Orioles|Blue Jays|Guardians|Indians|Twins|Tigers|Athletics|Angels|Royals|Rockies|Diamondbacks|Marlins|Devil Rays|Rays|Nationals|Brewers|Pirates|Reds|Senators|Browns|Pilots)\b/i,
  },
  {
    sport: 'Basketball',
    pattern:
      /\b(Lakers|Celtics|Bulls|Warriors|Knicks|Heat|Spurs|Mavericks|Nuggets|Suns|Bucks|76ers|Sixers|Nets|Clippers|Rockets|Grizzlies|Pelicans|Thunder|SuperSonics|Sonics|Trail Blazers|Blazers|Jazz|Timberwolves|Pistons|Pacers|Cavaliers|Hawks|Hornets|Bobcats|Magic|Wizards|Bullets|Raptors)\b/i,
  },
  {
    sport: 'Football',
    pattern:
      /\b(Cowboys|Packers|49ers|Chiefs|Patriots|Steelers|Eagles|Bears|Lions|Vikings|Bills|Dolphins|Ravens|Bengals|Texans|Colts|Jaguars|Titans|Oilers|Broncos|Chargers|Raiders|Commanders|Redskins|Saints|Falcons|Buccaneers|Rams|Seahawks)\b/i,
  },
  {
    sport: 'Hockey',
    pattern:
      /\b(Bruins|Canadiens|Maple Leafs|Red Wings|Blackhawks|Penguins|Flyers|Flames|Canucks|Avalanche|Nordiques|Whalers|Stars|Blues|Capitals|Lightning|Hurricanes|Devils|Islanders|Sabres|Coyotes|Sharks|Mighty Ducks|Ducks|Predators|Wild|Golden Knights|Kraken|Blue Jackets|Thrashers|North Stars)\b/i,
  },
  {
    sport: 'Soccer',
    pattern:
      /\b(FC|CF|United|Arsenal|Chelsea|Liverpool|Barcelona|Real Madrid|Bayern|Juventus|Inter Milan|AC Milan|PSG|Ajax|Borussia|Tottenham|Manchester City|Atletico)\b/,
  },
];

function detectSportFromTeams(teams: string[]): string {
  const counts = new Map<string, number>();
  for (const raw of teams) {
    const t = String(raw || '').trim();
    if (!t) continue;
    for (const hint of TEAM_SPORT_HINTS) {
      if (hint.pattern.test(t)) {
        counts.set(hint.sport, (counts.get(hint.sport) || 0) + 1);
      }
    }
  }
  let bestSport = '';
  let bestScore = 0;
  for (const [sport, score] of counts.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestSport = sport;
    }
  }
  return bestScore > 0 ? bestSport : '';
}

function detectSport(text: string): string {
  if (!text) return '';
  const imgMatch = text.match(/\/Images\/Cards\/([A-Za-z0-9\-_]+)\//i);
  if (imgMatch && imgMatch[1]) {
    return normalizeSportLabel(imgMatch[1]);
  }
  const spMatch = text.match(/\/sp\/([A-Za-z0-9\-_%+]+)/i);
  if (spMatch && spMatch[1]) {
    try {
      return normalizeSportLabel(decodeURIComponent(spMatch[1]));
    } catch {
      return normalizeSportLabel(spMatch[1]);
    }
  }
  const sportAliases: Array<[RegExp, string]> = [
    [/\bNon[- ]?Sport\b/i, 'Non-Sport'],
    [/\bMulti[- ]?Sport\b/i, 'Multi-Sport'],
    [/\bBaseball\b|\bMLB\b/i, 'Baseball'],
    [/\bBasketball\b|\bNBA\b|\bWNBA\b/i, 'Basketball'],
    [/\bFootball\b|\bNFL\b/i, 'Football'],
    [/\bHockey\b|\bNHL\b/i, 'Hockey'],
    [/\bSoccer\b|\bMLS\b|\bFIFA\b|\bUEFA\b|\bPremier League\b/i, 'Soccer'],
    [/\bWrestling\b|\bWWE\b|\bWWF\b|\bAEW\b|\bWCW\b/i, 'Wrestling'],
    [/\bMMA\b|\bUFC\b/i, 'MMA'],
    [/\bBoxing\b/i, 'Boxing'],
    [/\bRacing\b|\bNASCAR\b|\bFormula 1\b|\bF1\b/i, 'Racing'],
    [/\bTennis\b/i, 'Tennis'],
    [/\bGolf\b|\bPGA\b/i, 'Golf'],
    [/\bGaming\b/i, 'Gaming'],
    [/\bPok[eé]mon\b/i, 'Pokémon'],
    [/\bMagic:\s*The Gathering\b|\bMTG\b/i, 'Magic: The Gathering'],
    [/\bYu-?Gi-?Oh!?\b/i, 'Yu-Gi-Oh!'],
    [/\bLorcana\b/i, 'Gaming'],
    [/\b(Marvel|Star Wars|Garbage Pail Kids|Wacky Packages|Mars Attacks|Star Trek|Doctor Who|Batman|Spider-Man|X-Men)\b/i, 'Non-Sport'],
  ];
  for (const [re, label] of sportAliases) {
    if (re.test(text)) return label;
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

function cleanChecklistTitle(raw: string): string {
  return decodeHtmlEntities(String(raw || ''))
    .replace(/\s*\|\s*Trading Card Database.*$/i, '')
    .replace(/\s*[-–—]\s*Trading Card Database.*$/i, '')
    .replace(/\s*[-–—|]\s*TCDB.*$/i, '')
    .replace(/^\s*Checklist\s*[-–—|:]\s*/i, '')
    .replace(/\s*[-–—|:]\s*Checklist\b.*$/i, '')
    .replace(/\s*\bChecklist\s*$/i, '')
    .replace(/\s*[-–—|]\s*Page\s+\d+(?:\s+of\s+\d+)?\s*$/i, '')
    .replace(/\s*\(Page\s+\d+(?:\s+of\s+\d+)?\)\s*$/i, '')
    .replace(/^[-–—|:\s]+|[-–—|:\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericChecklistHeading(title: string): boolean {
  const t = title.trim().toLowerCase();
  if (!t || t.length < 3) return true;
  if (/^\d{4}(?:-\d{2,4})?$/.test(t)) return true;
  if (/^page\s+\d+(?:\s+of\s+\d+)?$/.test(t)) return true;
  return /^(trading card database|tcdb|tcdb card checklist|tcdb checklist|checklist|card checklist|base|base set|set|cards|baseball|basketball|football|hockey|soccer|wrestling|mma|racing|tennis|golf|gaming|non-sport|multi-sport)$/.test(
    t
  );
}

function formatTcdbSlug(rawSlug: string): string {
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }
  const cleaned = decoded
    .replace(/\.(cfm|html?)$/i, '')
    .replace(/---+/g, ' — ')
    // Preserve season spans like 2023-24 or 1995-96 before converting hyphens to spaces
    .replace(/\b((?:18|19|20)\d{2})-(\d{2,4})\b/g, '$1\u0001$2')
    // Preserve common hyphenated terms
    .replace(/\bO-Pee-Chee\b/gi, 'O\u0001Pee\u0001Chee')
    .replace(/\bNon-Sport\b/gi, 'Non\u0001Sport')
    .replace(/\bMulti-Sport\b/gi, 'Multi\u0001Sport')
    .replace(/\bYu-Gi-Oh\b/gi, 'Yu\u0001Gi\u0001Oh')
    .replace(/\bSpider-Man\b/gi, 'Spider\u0001Man')
    .replace(/\bX-Men\b/gi, 'X\u0001Men')
    .replace(/\bAll-Star\b/gi, 'All\u0001Star')
    .replace(/[-_]+/g, ' ')
    .replace(/\u0001/g, '-')
    .replace(/\s*—\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleanChecklistTitle(cleaned);
}

function extractTitleFromTcdbSeriesUrl(seriesUrl: string): string {
  if (!seriesUrl) return '';
  const m = seriesUrl.match(/\/(?:Checklist|ViewSet|Gallery|Inserts)\.cfm\/sid\/\d+\/([^/?#]+)/i);
  if (!m || !m[1]) return '';
  return formatTcdbSlug(m[1]);
}

function extractTitleFromCardUrls(cards: ImportedChecklistEntry[]): string {
  if (!cards || cards.length === 0) return '';
  const slugs: string[] = [];
  for (const c of cards) {
    if (!c.tcdbUrl) continue;
    const m = c.tcdbUrl.match(/\/ViewCard\.cfm\/sid\/\d+\/cid\/\d+\/([^/?#]+)/i);
    if (m && m[1]) slugs.push(m[1]);
    if (slugs.length >= 12) break;
  }
  if (slugs.length === 0) return '';
  if (slugs.length === 1) {
    const num = cards.find((c) => c.tcdbUrl)?.cardNumber || '';
    const trimmed = num
      ? slugs[0].replace(new RegExp(`-${escapeRegExp(num)}(?:-.*)?$`, 'i'), '')
      : slugs[0];
    return formatTcdbSlug(trimmed);
  }
  const tokenized = slugs.map((s) => s.split('-').filter(Boolean));
  const prefix: string[] = [];
  const minLen = Math.min(...tokenized.map((t) => t.length));
  for (let i = 0; i < minLen; i++) {
    const token = tokenized[0][i];
    if (tokenized.every((arr) => arr[i].toLowerCase() === token.toLowerCase())) {
      prefix.push(token);
    } else {
      break;
    }
  }
  // Drop a trailing bare card-number marker if every sampled card happened to share one
  while (prefix.length > 2 && /^#?\d{1,4}$/.test(prefix[prefix.length - 1])) {
    prefix.pop();
  }
  if (prefix.length < 2) return '';
  return formatTcdbSlug(prefix.join('-'));
}

function pickBestChecklistTitle(candidates: string[]): string {
  const cleaned = candidates
    .map((c) => cleanChecklistTitle(c))
    .filter((c) => c.length > 0);
  const specific = cleaned.find((c) => !isGenericChecklistHeading(c));
  return specific || cleaned[0] || '';
}

function parseValidYear(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  const n = typeof val === 'number' ? val : Number(String(val).trim());
  if (Number.isFinite(n) && n >= 1800 && n <= 2100) {
    return Math.round(n);
  }
  return 0;
}

export function inferChecklistMetadata(input: {
  title?: string;
  publisher?: string;
  sport?: string;
  releaseYear?: number | string;
  seriesUrl?: string;
  extraText?: string;
  cards?: ImportedChecklistEntry[];
  filename?: string;
}): {
  title: string;
  publisher: string;
  sport: string;
  releaseYear: number;
} {
  const cards = input.cards || [];
  const seriesUrlTitle = extractTitleFromTcdbSeriesUrl(input.seriesUrl || '');
  const cardUrlsTitle = extractTitleFromCardUrls(cards);
  const filenameTitle = input.filename
    ? cleanChecklistTitle(
        input.filename
          .replace(/\.(csv|tsv|txt|html?|json)$/i, '')
          .replace(/[_-]+/g, ' ')
      )
    : '';

  const title = cleanText(
    pickBestChecklistTitle([input.title || '', seriesUrlTitle, cardUrlsTitle, filenameTitle]),
    240
  );

  const cardImgSample = cards
    .map((c) => `${c.frontImageUrl || ''} ${c.backImageUrl || ''}`.trim())
    .filter(Boolean)
    .slice(0, 40)
    .join(' ');
  const cardTeams = cards.map((c) => c.team).filter(Boolean);

  const explicitYear = parseValidYear(input.releaseYear);
  const releaseYear =
    explicitYear ||
    extractYear(title) ||
    extractYear(seriesUrlTitle) ||
    extractYear(cardUrlsTitle) ||
    extractYear(filenameTitle) ||
    extractYear(input.seriesUrl || '') ||
    extractYear(input.extraText || '');

  const explicitPublisher = cleanText(input.publisher, 160);
  const publisher = cleanText(
    explicitPublisher ||
      detectPublisher(title) ||
      detectPublisher(seriesUrlTitle) ||
      detectPublisher(cardUrlsTitle) ||
      detectPublisher(filenameTitle) ||
      detectPublisher(input.extraText || ''),
    160
  );

  const explicitSport = cleanText(input.sport, 100);
  const sport = cleanText(
    (explicitSport ? normalizeSportLabel(explicitSport) : '') ||
      detectSport(input.seriesUrl || '') ||
      detectSport(cardImgSample) ||
      detectSport(title) ||
      detectSport(seriesUrlTitle) ||
      detectSport(filenameTitle) ||
      detectSport(input.extraText || '') ||
      detectSportFromTeams(cardTeams),
    100
  );

  return {
    title,
    publisher,
    sport,
    releaseYear,
  };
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
  const sport =
    extractBreadcrumbGenre(html) ||
    detectSport(allImgs.join(' ') + ' ' + plain.slice(0, 2000));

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
  const setNameContentMatch = html.match(
    /<div\b[^>]*\bid=["']setname-content["'][^>]*>[\s\S]{0,1500}?<h1\b[^>]*>([\s\S]*?)<\/h1>/i
  );
  const setNameH1 = setNameContentMatch ? stripTags(setNameContentMatch[1]) : '';
  const rawTitle = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const ogTitle = extractMetaContent(html, 'og:title');
  const h1Matches = Array.from(html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)).map((m) => stripTags(m[1]));
  const h2Matches = Array.from(html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)).map((m) => stripTags(m[1]));
  const h1Text = setNameH1 || h1Matches[0] || '';
  const h2Text = h2Matches[0] || '';
  const bestTitle = pickBestChecklistTitle([setNameH1, ...h1Matches, ogTitle, rawTitle, ...h2Matches]);

  const headSlice = html.slice(0, 30000);
  const breadcrumbMatch = headSlice.match(
    /<(?:ol|ul|nav|div)[^>]*class=["'][^"']*breadcrumb[^"']*["'][^>]*>([\s\S]*?)<\/(?:ol|ul|nav|div)>/i
  );
  const breadcrumbHtml = breadcrumbMatch ? breadcrumbMatch[1] : '';
  const yearLinkMatch = (breadcrumbHtml || headSlice).match(
    /\/Year\/(18[6-9]\d|19\d{2}|20[0-3]\d)\b/i
  );
  const leadingTitleYearMatch = (bestTitle || setNameH1).match(
    /^(18[6-9]\d|19\d{2}|20[0-3]\d)(?:[-/]\d{2,4})?\b/
  );
  const spLinkMatch = breadcrumbHtml.match(/\/sp\/([A-Za-z0-9\-_%+]+)/i);
  const companyLinkMatch = headSlice.match(
    /<a[^>]+href=["'][^"']*\/(?:Companies\.cfm|Brand\/)[^"']*["'][^>]*>([\s\S]*?)<\/a>/i
  );
  const companyLabelMatch = stripTags(headSlice).match(
    /(?:Manufacturer|Company|Publisher|Brand)\s*:\s*([A-Za-z0-9&'.\- ]{2,45})(?:\n|$|\s{2,})/i
  );
  const companyAnchorRaw = companyLinkMatch?.[1] ? stripTags(companyLinkMatch[1]).trim() : '';
  const validCompanyAnchor =
    companyAnchorRaw &&
    companyAnchorRaw.length >= 2 &&
    companyAnchorRaw.length <= 50 &&
    !/^(companies|brands?)$/i.test(companyAnchorRaw)
      ? companyAnchorRaw
      : '';
  const detectedCompany = cleanText(
    (
      companyLabelMatch?.[1]?.trim() ||
      detectPublisher(bestTitle || setNameH1) ||
      validCompanyAnchor
    ).trim(),
    120
  );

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

  const breadcrumbGenre = extractBreadcrumbGenre(html);
  const meta = inferChecklistMetadata({
    title: bestTitle,
    publisher: detectedCompany,
    sport: breadcrumbGenre || (spLinkMatch?.[1] ? detectSport(`/sp/${spLinkMatch[1]}`) : ''),
    releaseYear: leadingTitleYearMatch?.[1] || yearLinkMatch?.[1] || '',
    seriesUrl,
    extraText: `${setNameH1} ${rawTitle} ${ogTitle} ${h1Text} ${h2Text} ${stripTags(breadcrumbHtml)}`,
    cards,
  });

  return {
    title: cleanText(meta.title || 'TCDB Card Checklist', 240),
    seriesUrl,
    publisher: meta.publisher,
    sport: meta.sport,
    releaseYear: meta.releaseYear,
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
  'set',
  'set name',
  'series',
  'checklist',
  'year',
  'release year',
  'season',
  'manufacturer',
  'brand',
  'company',
  'publisher',
  'sport',
  'category',
  'game',
]);

export interface ParsedTabularChecklistResult {
  cards: ImportedChecklistEntry[];
  title: string;
  publisher: string;
  sport: string;
  releaseYear: number;
}

function mostFrequentValue(values: string[]): string {
  const counts = new Map<string, number>();
  for (const raw of values) {
    const v = raw.trim();
    if (!v) continue;
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const [k, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      best = k;
    }
  }
  return best;
}

export function parseTabularChecklistWithMetadata(
  raw: string,
  filename?: string
): ParsedTabularChecklistResult {
  const rawLines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\r/g, '').trimEnd())
    .filter((l) => l.trim().length > 0)
    .slice(0, MAX_CARDS + 10);

  if (rawLines.length === 0) {
    const meta = inferChecklistMetadata({ filename });
    return { cards: [], ...meta };
  }

  let leadingTitle = '';
  let leadingPublisher = '';
  let leadingSport = '';
  let leadingYear = 0;
  let contentStart = 0;

  // Check up to 5 leading key:value metadata lines (e.g. "Title: 1989 Upper Deck", "Year: 1989")
  while (contentStart < Math.min(5, rawLines.length - 1)) {
    const line = rawLines[contentStart].trim();
    const kv = line.match(
      /^(title|checklist(?:\s+title)?|set|series|manufacturer|publisher|brand|company|category|sport|game|year|release\s+year)\s*:\s*(.+)$/i
    );
    if (!kv) break;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();
    if (/^(title|checklist|set|series)/.test(key)) leadingTitle = val;
    else if (/^(manufacturer|publisher|brand|company)/.test(key)) leadingPublisher = val;
    else if (/^(category|sport|game)/.test(key)) leadingSport = val;
    else if (/^(year|release\s+year)/.test(key)) leadingYear = extractYear(val) || parseValidYear(val);
    contentStart++;
  }

  let activeLines = rawLines.slice(contentStart);

  // Detect tab-separated paste vs CSV vs free-form lines
  const tabCount = activeLines.filter((l) => l.includes('\t')).length;
  const isTsv = tabCount >= Math.max(1, Math.floor(activeLines.length * 0.4));

  const commaCount = activeLines.filter((l) => l.includes(',')).length;
  const isCsv = !isTsv && commaCount >= Math.max(2, Math.floor(activeLines.length * 0.5));

  const delimiter: '\t' | ',' | null = isTsv ? '\t' : isCsv ? ',' : null;

  // Detect optional standalone checklist heading line above the table/list
  // e.g. "1989 Upper Deck Baseball Checklist" followed by tab/comma rows or numbered card lines
  if (!leadingTitle && activeLines.length >= 2) {
    const first = activeLines[0].trim();
    const hasYearOrBrand = Boolean(extractYear(first) || detectPublisher(first) || /\bchecklist\b/i.test(first));
    const looksLikeDelimitedHeading =
      Boolean(delimiter) &&
      !first.includes(delimiter!) &&
      activeLines[1].includes(delimiter!);
    const looksLikeFreeformHeading =
      !delimiter &&
      hasYearOrBrand &&
      !/^#?[A-Za-z]{0,4}[-]?[0-9]{1,4}[A-Za-z]?\s+/.test(first) &&
      /^#?[A-Za-z0-9\-./]{1,12}\s+/.test(activeLines[1].trim());
    if (looksLikeDelimitedHeading || looksLikeFreeformHeading) {
      leadingTitle = first;
      activeLines = activeLines.slice(1);
    }
  }

  let colMap: {
    num: number;
    player: number;
    team: number;
    notes: number;
    price: number;
    url: number;
    set: number;
    publisher: number;
    sport: number;
    year: number;
  } | null = null;
  let startIndex = 0;

  if (delimiter && activeLines.length > 0) {
    const firstCells = parseCsvRow(activeLines[0], delimiter).map((c) => c.toLowerCase().trim());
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
        set: findIdx([/^(set|set\s*name|series|checklist)$/]),
        publisher: findIdx([/^(manufacturer|brand|company|publisher)$/]),
        sport: findIdx([/^(sport|category|game)$/]),
        year: findIdx([/^(year|release\s*year|season)$/]),
      };
    }
  }

  const out: ImportedChecklistEntry[] = [];
  const colSets: string[] = [];
  const colPublishers: string[] = [];
  const colSports: string[] = [];
  const colYears: string[] = [];

  for (let i = startIndex; i < activeLines.length && out.length < MAX_CARDS; i++) {
    const line = activeLines[i].trim();
    if (!line) continue;

    let cardNumber = '';
    let player = '';
    let team = '';
    let notes = '';
    let estimatedValue = 0;
    let tcdbUrl = '';

    if (delimiter && colMap) {
      const cells = parseCsvRow(activeLines[i], delimiter);
      if (colMap.num >= 0) cardNumber = (cells[colMap.num] || '').replace(/^#/, '');
      if (colMap.player >= 0) player = cells[colMap.player] || '';
      if (colMap.team >= 0) team = cells[colMap.team] || '';
      if (colMap.notes >= 0) notes = cells[colMap.notes] || '';
      if (colMap.price >= 0) estimatedValue = parsePrice(cells[colMap.price] || '');
      if (colMap.url >= 0) tcdbUrl = normalizeSafeTcdbUrl(cells[colMap.url] || '');
      if (colMap.set >= 0 && cells[colMap.set]) colSets.push(cells[colMap.set]);
      if (colMap.publisher >= 0 && cells[colMap.publisher]) colPublishers.push(cells[colMap.publisher]);
      if (colMap.sport >= 0 && cells[colMap.sport]) colSports.push(cells[colMap.sport]);
      if (colMap.year >= 0 && cells[colMap.year]) colYears.push(cells[colMap.year]);
      if (!player && !cardNumber) continue;
    } else if (delimiter === '\t') {
      // Browser table paste (e.g. highlighted directly off tcdb.com or Cardboard Connection)
      const cells = parseCsvRow(activeLines[i], '\t')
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
      const cells = parseCsvRow(activeLines[i], ',').filter(Boolean);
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

  const topSet = mostFrequentValue(colSets);
  const topPublisher = mostFrequentValue(colPublishers);
  const topSport = mostFrequentValue(colSports);
  const topYear = extractYear(mostFrequentValue(colYears)) || parseValidYear(mostFrequentValue(colYears));

  // If Set column exists without year/brand, combine cleanly if Year/Publisher columns exist
  const candidateTitle = leadingTitle || topSet;
  const meta = inferChecklistMetadata({
    title: candidateTitle,
    publisher: leadingPublisher || topPublisher,
    sport: leadingSport || topSport,
    releaseYear: leadingYear || topYear,
    extraText: `${leadingTitle} ${topSet} ${topPublisher} ${topSport}`,
    cards: out,
    filename,
  });

  return {
    cards: out,
    title: meta.title,
    publisher: meta.publisher,
    sport: meta.sport,
    releaseYear: meta.releaseYear,
  };
}

export function parseTabularChecklistText(raw: string): ImportedChecklistEntry[] {
  return parseTabularChecklistWithMetadata(raw).cards;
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
      sport:
        cleanText(c.sport, 100) ||
        detectSport(`${c.frontImageUrl || ''} ${c.backImageUrl || ''} ${c.tcdbUrl || ''} ${c.series || ''}`) ||
        detectSportFromTeams([cleanText(c.team, 160)]),
      releaseYear: parseValidYear(c.releaseYear) || extractYear(`${c.series || ''} ${title}`),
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
    const seriesUrl = normalizeSafeTcdbUrl(typeof ch.seriesUrl === 'string' ? ch.seriesUrl : '');
    const meta = inferChecklistMetadata({
      title: cleanText(ch.title, 240),
      publisher: cleanText(ch.publisher, 160),
      sport: cleanText(ch.sport, 100),
      releaseYear: typeof ch.releaseYear === 'number' || typeof ch.releaseYear === 'string' ? ch.releaseYear : '',
      seriesUrl,
      cards,
    });
    const checklist: ImportedChecklistData = {
      title: meta.title || 'TCDB Card Checklist',
      seriesUrl,
      publisher: meta.publisher,
      sport: meta.sport,
      releaseYear: meta.releaseYear,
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
  `function BC(){var n=d.querySelector('nav[aria-label="breadcrumb" i]')||d.querySelector('.breadcrumb');if(!n)return '';var ls=n.querySelectorAll('li');if(ls.length<2)return '';var a=ls[1].querySelector('a'),v=T(a||ls[1]);return /^(home|cards?|tcdb)$/i.test(v)?'':v;}` +
  `UI('Cache: Reading page...','','');` +
  `if(/\\/viewcard\\.cfm/i.test(l.pathname)){` +
  `var og=d.querySelector('meta[property="og:title"]'),rt=((og?og.content:'')||d.title||'').replace(/\\s*\\|\\s*Trading Card Database.*$/i,'').trim(),h1=T(d.querySelector('h1')),h4=T(d.querySelector('h4')),sr='',nm='',pl='',tt=rt,csp=BC();` +
  `var m=rt.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s*[\\-\\u2013\\u2014]\\s*(.+)$/)||rt.match(/^(.+?)\\s+#([A-Za-z0-9\\-./]+)\\s+(.+)$/);` +
  `if(m){sr=m[1].trim();nm=m[2].trim();pl=m[3].trim();tt=pl+' #'+nm;}else if(h4){var hm=h4.match(/^#?([A-Za-z0-9\\-./]+)\\s+(.+)$/);if(hm){nm=hm[1];pl=hm[2];sr=h1;tt=pl+' #'+nm;}}` +
  `var cm=l.href.match(/cid[\\/=](\\d+)/i),cid=cm?cm[1]:'',ci=[],us=[];` +
  `Array.prototype.forEach.call(d.images||[],function(e){var s=e.currentSrc||e.src||e.getAttribute('data-src')||'';if(/\\/images\\/cards\\//i.test(s)){ci.push({e:e,s:s,w:e.naturalWidth||e.width||0,c:cid&&s.indexOf(cid)>-1?1:0});var u=U(s);if(u&&us.indexOf(u)<0)us.push(u);}});` +
  `Array.prototype.forEach.call(d.querySelectorAll('a[href]'),function(a){var r=a.getAttribute('href')||'';if(/\\/images\\/cards\\//i.test(r)){var u=U(r);if(u&&us.indexOf(u)<0)us.push(u);}});` +
  `ci.sort(function(a,b){return b.c-a.c||b.w-a.w;});` +
  `function F(s){return /fr(\\.|[_-]|$)/i.test(s);}` +
  `function B(s){return /bk(\\.|[_-]|$)/i.test(s);}` +
  `var fo=ci.find(function(x){return F(x.s);})||ci[0],bo=ci.find(function(x){return x!==fo&&B(x.s);}),fu=us.find(F)||(fo?U(fo.s):'')||us[0]||'',bu=us.find(function(u){return u!==fu&&B(u);})||(bo?U(bo.s):'')||'';` +
  `var pm=(d.body.innerText||'').match(/(?:Median(?:\\s+Price)?|Average(?:\\s+Price)?|Avg\\.?(?:\\s+Price)?|Est\\.?\\s*Value|Price\\s+Guide|Price|Value)[^$]{0,50}\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/i),vl=pm?P(pm[0]):0;` +
  `var fd=fo?G(fo.e):'',bd=bo?G(bo.e):'',fn='cache-card-'+(cid||'tcdb')+'.json';` +
  `function send(a,b){var o={source:'cache-tcdb-bookmarklet',kind:'card',card:{title:tt,player:pl,series:sr,cardNumber:nm,sport:csp||undefined,frontImageUrl:a||fu,backImageUrl:b||bu,estimatedValue:vl,tcdbUrl:l.href}},js=JSON.stringify(o),lb=(a&&b)?'front & back saved':a?'front saved':b?'back saved':'URLs only';W(js,function(){UI('Copied '+tt+' ('+lb+')',js,fn);},function(){UI('Ready: '+tt+' ('+lb+') - click Copy or Save .json',js,fn);});}` +
  `if((fd||!fu)&&(bd||!bu)){send(fd,bd);return;}` +
  `Promise.all([fd?Promise.resolve(fd):L(fu),bd?Promise.resolve(bd):L(bu)]).then(function(r){send(r[0]||fd,r[1]||bd);});return;}` +
  `var cs=[],sn={};` +
  `Array.prototype.forEach.call(d.querySelectorAll('tr'),function(tr){var a=tr.querySelector('a[href*="ViewCard.cfm"]');if(!a)return;var u='';try{u=new URL(a.getAttribute('href'),l.origin).href;}catch(e){return;}if(sn[u])return;sn[u]=1;var td=Array.prototype.map.call(tr.querySelectorAll('td'),T).filter(Boolean),lt=T(a),ni=td.findIndex(function(c){return /^[A-Za-z]{0,4}[-#]?\\d{1,5}[A-Za-z]?$/.test(c)&&c.length<13;}),nm=ni>=0?td[ni].replace(/^#/,''):'',pl=lt&&lt!=nm&&lt.length>1?lt:(ni>=0&&td[ni+1]?td[ni+1]:td[0]||''),pi=td.indexOf(pl),tm=pi>=0&&td[pi+1]&&!/^\\$/.test(td[pi+1])?td[pi+1]:'',nt=td.filter(function(c){return /\\b(RC|AU|MEM|SP|SSP|VAR|ERR|SN\\d+)\\b/i.test(c)&&c.length<41;}).join(', '),pc=td.find(function(c){return /\\$\\s*[\\d,]+(?:\\.\\d{1,2})?/.test(c);}),fr='',bk='';Array.prototype.forEach.call(tr.querySelectorAll('img'),function(i){var q=U(i.currentSrc||i.src||'');if(!q)return;if(!fr&&/fr\\./i.test(q))fr=q;else if(!bk&&/bk\\./i.test(q))bk=q;else if(!fr)fr=q;});cs.push({cardNumber:nm,title:nm?(pl||'Card')+' #'+nm:pl,player:pl,team:tm,notes:nt,tcdbUrl:u,frontImageUrl:fr,backImageUrl:bk,estimatedValue:pc?P(pc):0});});` +
  `if(!cs.length){UI('No cards found. Open a ViewCard.cfm or Checklist.cfm page.','','');return;}` +
  `var og2=d.querySelector('meta[property="og:title"]'),ct=(T(d.querySelector('#setname-content h1'))||T(d.querySelector('h1'))||(og2?og2.content:'')||d.title||'TCDB Checklist').replace(/\\s*\\|\\s*Trading Card Database.*$/i,'').replace(/\\s*-?\\s*Checklist.*$/i,'').trim(),sp=BC(),yr=0;` +
  `var ym0=ct.match(/^(18[6-9]\\d|19\\d{2}|20[0-3]\\d)(?:[-/]\\d{2,4})?\\b/);if(ym0)yr=+ym0[1]||0;` +
  `var bc=d.querySelector('nav[aria-label="breadcrumb" i],.breadcrumb');if(bc){if(!sp){var spa=bc.querySelector('a[href*="/sp/"]');if(spa){var sm=(spa.getAttribute('href')||'').match(/\\/sp\\/([^/?#]+)/i);if(sm)sp=decodeURIComponent(sm[1]);}}if(!yr){var yra=bc.querySelector('a[href*="/Year/"]');if(yra){var ym=(yra.getAttribute('href')||'').match(/\\/Year\\/(\\d{4})/i);if(ym)yr=+ym[1]||0;}}}` +
  `var js=JSON.stringify({source:'cache-tcdb-bookmarklet',kind:'checklist',checklist:{title:ct,seriesUrl:l.href,sport:sp,releaseYear:yr||undefined,cards:cs}});` +
  `W(js,function(){UI('Copied '+cs.length+' cards from '+ct,js,'cache-checklist.json');},function(){UI('Found '+cs.length+' cards - click Copy or Save .json',js,'cache-checklist.json');});` +
  `}catch(e){alert('Cache bookmarklet error: '+(e&&e.message||e));}})();`;

export const CACHE_TCDB_BOOKMARKLET = `javascript:${encodeURIComponent(CACHE_TCDB_BOOKMARKLET_JS)}`;
