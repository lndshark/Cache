import { CollectionItem } from '../types';

export type ComicGroupMode = 'none' | 'title' | 'family' | 'crossover' | 'publisher';
export type ComicGroupSort = 'count_desc' | 'value_desc' | 'name_asc';

export interface ComicSeriesBucket {
  key: string;
  label: string;
  publisher: string;
  items: CollectionItem[];
  issueCount: number;
  totalValue: number;
  totalCost: number;
  coverUrl?: string;
  yearRange?: string;
}

export interface ComicGroup {
  key: string;
  label: string;
  subtitle?: string;
  items: CollectionItem[];
  seriesBuckets: ComicSeriesBucket[];
  issueCount: number;
  seriesCount: number;
  totalValue: number;
  totalCost: number;
  coverUrl?: string;
  yearRange?: string;
  publishers: string[];
  isOther?: boolean;
  isUnassigned?: boolean;
}

const TITLE_ISSUE_REGEX = /^(.+?)\s+#([A-Za-z0-9./()-]+(?:\s*[A-Za-z0-9./()-]*)?)$/;

export function extractComicSeries(item: CollectionItem): string {
  const rawSeries = item.customFields?.series;
  if (typeof rawSeries === 'string' && rawSeries.trim()) {
    return rawSeries.trim();
  }
  const title = (item.title || '').trim();
  if (!title) return 'Untitled Series';
  const match = title.match(TITLE_ISSUE_REGEX);
  if (match && match[1].trim()) {
    return match[1].trim();
  }
  // Handle "Series Vol. 1 - Issue 5" style titles gently
  const dashMatch = title.match(/^(.+?)\s+-\s+(?:Issue|No\.?)\s*[#]?([A-Za-z0-9.-]+)$/i);
  if (dashMatch && dashMatch[1].trim()) {
    return dashMatch[1].trim();
  }
  return title;
}

export function extractComicIssue(item: CollectionItem): string {
  const rawIssue = item.customFields?.issue ?? item.customFields?.issueNumber;
  if (rawIssue !== undefined && rawIssue !== null && String(rawIssue).trim()) {
    return String(rawIssue).trim();
  }
  const title = (item.title || '').trim();
  const match = title.match(TITLE_ISSUE_REGEX);
  if (match && match[2].trim()) {
    return match[2].trim();
  }
  const dashMatch = title.match(/^.+?\s+-\s+(?:Issue|No\.?)\s*[#]?([A-Za-z0-9.-]+)$/i);
  if (dashMatch && dashMatch[1].trim()) {
    return dashMatch[1].trim();
  }
  return '';
}

interface ParsedIssueKey {
  rank: number; // 0 = numeric (incl. negative / 0 / fractional), 1 = year-only (e.g. 1995), 2 = text/special (NN, TP-A)
  num: number;
  subNum: number;
  suffix: string;
  raw: string;
}

function parseIssueKey(rawInput: string): ParsedIssueKey {
  const raw = rawInput.trim();
  if (!raw) return { rank: 2, num: 0, subNum: 0, suffix: '', raw: '' };

  // Handle fraction/year combos like "5/1996" or "0(22.5)"
  const slashMatch = raw.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(\d{4})(.*)$/);
  if (slashMatch) {
    return {
      rank: 0,
      num: parseFloat(slashMatch[1]),
      subNum: parseInt(slashMatch[2], 10),
      suffix: slashMatch[3].trim().toLowerCase(),
      raw,
    };
  }

  const parenMatch = raw.match(/^(-?\d+(?:\.\d+)?)\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)(.*)$/);
  if (parenMatch) {
    return {
      rank: 0,
      num: parseFloat(parenMatch[1]),
      subNum: parseFloat(parenMatch[2]),
      suffix: parenMatch[3].trim().toLowerCase(),
      raw,
    };
  }

  const numMatch = raw.match(/^(-?\d+(?:\.\d+)?)\s*(.*)$/);
  if (numMatch) {
    const val = parseFloat(numMatch[1]);
    const isLikelyYear = val >= 1930 && val <= 2100 && !numMatch[1].includes('.');
    return {
      rank: isLikelyYear ? 1 : 0,
      num: val,
      subNum: 0,
      suffix: numMatch[2].trim().toLowerCase(),
      raw,
    };
  }

  return { rank: 2, num: 0, subNum: 0, suffix: raw.toLowerCase(), raw };
}

export function compareComicIssues(a: CollectionItem, b: CollectionItem): number {
  const ia = parseIssueKey(extractComicIssue(a));
  const ib = parseIssueKey(extractComicIssue(b));

  if (ia.rank !== ib.rank) return ia.rank - ib.rank;
  if (ia.num !== ib.num) return ia.num - ib.num;
  if (ia.subNum !== ib.subNum) return ia.subNum - ib.subNum;
  const suffixCmp = ia.suffix.localeCompare(ib.suffix, undefined, { numeric: true, sensitivity: 'base' });
  if (suffixCmp !== 0) return suffixCmp;
  return (a.title || '').localeCompare(b.title || '', undefined, { numeric: true, sensitivity: 'base' });
}

export function normalizeComicPublisher(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'Unknown Publisher';

  const lower = trimmed.toLowerCase();
  // Merge co-published DC / Marvel variants
  if (
    (lower.includes('dc comics') && lower.includes('marvel comics')) ||
    lower === 'dc / marvel' ||
    lower === 'marvel / dc' ||
    lower === 'dc/marvel'
  ) {
    return 'DC / Marvel';
  }
  if (lower === 'marvel') return 'Marvel Comics';
  if (lower === 'dc') return 'DC Comics';
  if (lower === 'image') return 'Image Comics';
  if (lower === 'dark horse') return 'Dark Horse Comics';
  return trimmed;
}

interface FamilyRule {
  label: string;
  test: (seriesLower: string, item: CollectionItem) => boolean;
}

// Ordered carefully so specific franchises match before broader ones.
const FAMILY_RULES: FamilyRule[] = [
  {
    label: 'X-Men',
    test: (s) =>
      /\bx-?men\b|\buncanny x-?men\b|\bexcalibur\b|\bwolverine\b|\blogan\b|\bx-?factor\b|\bx-?force\b|\bx-?man\b|\bx-?calibre\b|\bx-?universe\b|\bx-?patrol\b|\bx-?nation\b|\bx-?treme x-?pose\b|\bnew mutants\b|\bgeneration x\b|\bgeneration next\b|\bgeneration hex\b|\balpha flight\b|\bdeadpool\b|\bcable\b|\bgambit\b|\brogue\b|\blongshot\b|\bcolossus\b|\bmaverick\b|\bcyclops\b|\bphoenix\b|\bsabretooth\b|\bprofessor xavier\b|\bfallen angels\b|\bexiles\b|\bmutant x\b|\bweapon x\b|\bbishop\b|\bpsylocke\b|\bmagneto\b|\bmojo mayhem\b|\baskani\b|\bage of apocalypse\b|\brise of apocalypse\b|\bonslaught\b|\bstarjammers\b|\bfactor x\b|\bx-?ternals\b|\bkitty pryde\b|\bastonishing x\b|\bnew x-?men\b|\bjean grey\b|\bnightcrawler\b|\biceman\b|\bhavok\b|\bdomino\b|\bjubilee\b|\bstorm\b|\barchangel\b/.test(
        s
      ),
  },
  {
    label: 'Spider-Man',
    test: (s) =>
      /\bspider-?man\b|\bscarlet spider\b|\bspider-?girl\b|\bspider-?woman\b|\bspider-?boy\b|\bvenom\b|\bcarnage\b|\bweb of spider\b|\bweb of scarlet\b|\bsuperior spider\b|\bmiles morales\b/.test(
        s
      ),
  },
  {
    label: 'Superman',
    test: (s) =>
      /\bsuperman\b|\baction comics\b|\bsupergirl\b|\bsuperboy\b|\bdoomsday\b|\bman of steel\b|\bman of tomorrow\b|\blois lane\b|\bsteel\b/.test(
        s
      ),
  },
  {
    label: 'Batman',
    test: (s) =>
      /\bbatman\b|\bdetective comics\b|\brobin\b|\bnightwing\b|\bbatgirl\b|\bcatwoman\b|\bgotham\b|\bbirds of prey\b|\barkham\b|\bjoker\b/.test(
        s
      ),
  },
  {
    label: 'Spawn',
    test: (s) => /\bspawn\b/.test(s),
  },
  {
    label: 'Sandman & The Dreaming',
    test: (s) => /\bsandman\b|\bthe dreaming\b|\bdreaming special\b|\blucifer\b|\bgallery of dreams\b/.test(s),
  },
  {
    label: 'Avengers',
    test: (s) => /\bavengers\b|\bultimates\b|\bmighty avengers\b|\bnew avengers\b/.test(s),
  },
  {
    label: 'Hulk',
    test: (s) => /\bhulk\b|\bshe-?hulk\b/.test(s),
  },
  {
    label: 'Fantastic Four',
    test: (s) => /\bfantastic four\b|\bfuture foundation\b|\bfour\b.*\bfantastic\b/.test(s),
  },
  {
    label: 'Daredevil',
    test: (s) => /\bdaredevil\b|\belektra\b/.test(s),
  },
  {
    label: 'Captain America',
    test: (s) => /\bcaptain america\b|\bwinter soldier\b/.test(s),
  },
  {
    label: 'Iron Man',
    test: (s) => /\biron man\b|\bwar machine\b/.test(s),
  },
  {
    label: 'Thor',
    test: (s) => /\bthor\b|\bjourney into mystery\b/.test(s),
  },
  {
    label: 'Ghost Rider',
    test: (s) => /\bghost rider\b/.test(s),
  },
  {
    label: 'Punisher',
    test: (s) => /\bpunisher\b/.test(s),
  },
  {
    label: 'New Warriors',
    test: (s) => /\bnew warriors\b|\bnight thrasher\b/.test(s),
  },
  {
    label: 'Green Lantern',
    test: (s) => /\bgreen lantern\b|\bblackest night\b/.test(s),
  },
  {
    label: 'The Flash',
    test: (s) => /\bflash\b|\bimpulse\b/.test(s),
  },
  {
    label: 'Justice League',
    test: (s) => /\bjla\b|\bjustice league\b|\bjsa\b|\bjustice society\b/.test(s),
  },
  {
    label: 'Infinity & Cosmic',
    test: (s) => /\binfinity\b|\bsilver surfer\b|\bwarlock\b|\bnova\b|\bguardians of the galaxy\b|\bthanos\b/.test(s),
  },
  {
    label: '2099 Universe',
    test: (s) => /\b2099\b/.test(s),
  },
  {
    label: 'Preacher',
    test: (s) => /\bpreacher\b/.test(s),
  },
  {
    label: 'The Spectre',
    test: (s) => /\bspectre\b/.test(s),
  },
  {
    label: 'Earth X / Universe X',
    test: (s) => /\bearth x\b|\buniverse x\b|\bparadise x\b/.test(s),
  },
  {
    label: 'Doctor Strange',
    test: (s) => /\bdoctor strange\b|\bdr\.?\s*strange\b|\bsecret defenders\b/.test(s),
  },
  {
    label: 'Teen Titans',
    test: (s) => /\bteen titans\b|\btitans\b|\boutsiders\b/.test(s),
  },
  {
    label: 'Transformers',
    test: (s) => /\btransformers\b/.test(s),
  },
  {
    label: 'Star Trek',
    test: (s) => /\bstar trek\b/.test(s),
  },
  {
    label: 'Next Men',
    test: (s) => /\bnext men\b/.test(s),
  },
  {
    label: 'The Ren & Stimpy Show',
    test: (s) => /\bren\s*&\s*stimpy\b/.test(s),
  },
];

export function resolveComicFamily(item: CollectionItem): string | null {
  const series = extractComicSeries(item);
  const s = series.toLowerCase();
  for (const rule of FAMILY_RULES) {
    if (rule.test(s, item)) return rule.label;
  }
  return null;
}

function deriveBaseSeriesLabel(series: string): string {
  return series
    .replace(/,\s*vol\.?\s*\d+.*$/i, '')
    .replace(/\s+\bannual\b.*$/i, '')
    .replace(/\s+\bspecial\b.*$/i, '')
    .replace(/\s*\(\d{4}(?:-\d{4})?\)\s*$/i, '')
    .replace(/\s*:\s+.*$/, '')
    .trim();
}

interface CrossoverRule {
  label: string;
  test: (haystack: string) => boolean;
}

const CROSSOVER_RULES: CrossoverRule[] = [
  {
    label: 'Age of Apocalypse',
    test: (h) =>
      /\bage of apocalypse\b|\brise of apocalypse\b|\bx-?men alpha\b|\bx-?men omega\b|\bx-?men chronicles\b|\bx-?universe\b|\bx-?calibre\b|\bgambit and the x-?ternals\b|\bgeneration next\b|\bastonishing x-?men,?\s*vol\.?\s*1\b|\bthe amazing x-?men,?\s*vol\.?\s*1\b/.test(
        h
      ),
  },
  {
    label: 'Onslaught',
    test: (h) => /\bonslaught\b/.test(h),
  },
  {
    label: 'Phoenix Resurrection',
    test: (h) => /\bphoenix resurrection\b/.test(h),
  },
  {
    label: 'Infinity Saga (Gauntlet / War)',
    test: (h) => /\binfinity gauntlet\b|\binfinity war\b|\binfinity crusade\b|\bwarlock and the infinity watch\b/.test(h),
  },
  {
    label: 'Zero Hour: Crisis in Time',
    test: (h) => /\bzero hour\b/.test(h),
  },
  {
    label: 'DC Versus Marvel / Amalgam',
    test: (h) => /\bdc versus marvel\b|\bmarvel versus dc\b|\bdc\s*\/\s*marvel\b|\bexciting x-?patrol\b|\bx-?patrol\b|\bgeneration hex\b|\bspider-?boy\b/.test(h),
  },
  {
    label: 'Earth X / Universe X',
    test: (h) => /\bearth x\b|\buniverse x\b|\bparadise x\b/.test(h),
  },
  {
    label: 'Death & Return of Superman / Doomsday',
    test: (h) => /\bdoomsday\b|\bhunter\s*\/\s*prey\b|\bdeath of superman\b|\breign of the supermen\b/.test(h),
  },
  {
    label: 'Kingdom Come',
    test: (h) => /\bkingdom come\b/.test(h),
  },
  {
    label: 'Days of Future Past',
    test: (h) => /\bdays of future past\b/.test(h),
  },
  {
    label: 'X-Men vs. The Brood',
    test: (h) => /\bx-?men vs\.?\s*the brood\b/.test(h),
  },
  {
    label: 'Star Trek / X-Men',
    test: (h) => /\bstar trek\s*\/\s*x-?men\b/.test(h),
  },
  {
    label: 'Spawn / Batman',
    test: (h) => /\bspawn\s*\/\s*batman\b|\bbatman\s*\/\s*spawn\b/.test(h),
  },
  {
    label: 'Magneto War',
    test: (h) => /\bmagneto war\b/.test(h),
  },
  {
    label: 'Fatal Attractions',
    test: (h) => /\bfatal attractions\b/.test(h),
  },
  {
    label: "X-Cutioner's Song",
    test: (h) => /\bx-?cutioner'?s song\b/.test(h),
  },
  {
    label: 'Phalanx Covenant',
    test: (h) => /\bphalanx covenant\b/.test(h),
  },
  {
    label: 'Inferno',
    test: (h) => /\binferno\b/.test(h),
  },
  {
    label: 'Mutant Massacre',
    test: (h) => /\bmutant massacre\b/.test(h),
  },
  {
    label: 'Fall of the Mutants',
    test: (h) => /\bfall of the mutants\b/.test(h),
  },
  {
    label: 'X-Tinction Agenda',
    test: (h) => /\bx-?tinction agenda\b/.test(h),
  },
  {
    label: 'Operation: Zero Tolerance',
    test: (h) => /\bzero tolerance\b/.test(h),
  },
  {
    label: 'Maximum Carnage',
    test: (h) => /\bmaximum carnage\b/.test(h),
  },
  {
    label: 'Clone Saga',
    test: (h) => /\bclone saga\b/.test(h),
  },
  {
    label: 'Knightfall',
    test: (h) => /\bknightfall\b|\bknightquest\b|\bknights?end\b/.test(h),
  },
  {
    label: '2099: Manifest Destiny',
    test: (h) => /\b2099:\s*manifest destiny\b|\b2099 a\.?d\.?\b/.test(h),
  },
  {
    label: 'Civil War',
    test: (h) => /\bcivil war\b/.test(h),
  },
  {
    label: 'House of M',
    test: (h) => /\bhouse of m\b/.test(h),
  },
  {
    label: 'Secret Wars',
    test: (h) => /\bsecret wars\b/.test(h),
  },
  {
    label: 'Secret Invasion',
    test: (h) => /\bsecret invasion\b/.test(h),
  },
  {
    label: 'Messiah Complex',
    test: (h) => /\bmessiah complex\b/.test(h),
  },
  {
    label: 'Second Coming',
    test: (h) => /\bsecond coming\b/.test(h),
  },
  {
    label: 'Avengers vs. X-Men',
    test: (h) => /\bavengers vs\.?\s*x-?men\b/.test(h),
  },
  {
    label: 'Crisis on Infinite Earths',
    test: (h) => /\bcrisis on infinite earths\b/.test(h),
  },
  {
    label: 'Infinite Crisis',
    test: (h) => /\binfinite crisis\b/.test(h),
  },
  {
    label: 'Final Crisis',
    test: (h) => /\bfinal crisis\b/.test(h),
  },
  {
    label: 'Flashpoint',
    test: (h) => /\bflashpoint\b/.test(h),
  },
  {
    label: 'Blackest Night',
    test: (h) => /\bblackest night\b/.test(h),
  },
  {
    label: 'Annihilation',
    test: (h) => /\bannihilation\b/.test(h),
  },
  {
    label: 'World War Hulk',
    test: (h) => /\bworld war hulk\b/.test(h),
  },
  {
    label: 'Age of Ultron',
    test: (h) => /\bage of ultron\b/.test(h),
  },
];

function parseDelimitedNames(raw: string): string[] {
  return raw
    .split(/[;,|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function resolveComicCrossovers(item: CollectionItem): string[] {
  const results = new Set<string>();

  // 1. Explicit custom field (e.g. customFields.crossover or customFields.storyline or customFields.event)
  for (const key of ['crossover', 'storyline', 'event']) {
    const val = item.customFields?.[key];
    if (typeof val === 'string' && val.trim()) {
      for (const name of parseDelimitedNames(val)) {
        results.add(name);
      }
    }
  }

  // 2. Explicit tags prefixed with crossover: / event: / storyline:
  if (Array.isArray(item.tags)) {
    for (const tag of item.tags) {
      const m = tag.match(/^(?:crossover|event|storyline)\s*:\s*(.+)$/i);
      if (m && m[1].trim()) {
        results.add(m[1].trim());
      }
    }
  }

  // 3. Automatic event detection across series, title, subtitle, notes, and tags
  const series = extractComicSeries(item);
  const haystack = [
    series,
    item.title,
    item.subtitle,
    item.notes,
    ...(item.tags || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  for (const rule of CROSSOVER_RULES) {
    if (rule.test(haystack)) {
      results.add(rule.label);
    }
  }

  return Array.from(results);
}

function computeYearRange(items: CollectionItem[]): string | undefined {
  let min = Infinity;
  let max = -Infinity;
  for (const item of items) {
    if (typeof item.releaseYear === 'number' && item.releaseYear >= 1900 && item.releaseYear <= 2100) {
      if (item.releaseYear < min) min = item.releaseYear;
      if (item.releaseYear > max) max = item.releaseYear;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return undefined;
  return min === max ? `${min}` : `${min}–${max}`;
}

function buildSeriesBuckets(
  items: CollectionItem[],
  sortBy: ComicGroupSort,
  sortDir: 'asc' | 'desc' = sortBy === 'name_asc' ? 'asc' : 'desc'
): ComicSeriesBucket[] {
  const map = new Map<string, CollectionItem[]>();
  for (const item of items) {
    const series = extractComicSeries(item);
    let bucket = map.get(series);
    if (!bucket) {
      bucket = [];
      map.set(series, bucket);
    }
    bucket.push(item);
  }

  const buckets: ComicSeriesBucket[] = [];
  for (const [label, bucketItems] of map.entries()) {
    const sortedItems = [...bucketItems].sort(compareComicIssues);
    const totalValue = sortedItems.reduce((sum, i) => sum + (i.currentValue || 0) * (i.quantity || 1), 0);
    const totalCost = sortedItems.reduce((sum, i) => sum + (i.purchasePrice || 0) * (i.quantity || 1), 0);
    const issueCount = sortedItems.reduce((sum, i) => sum + (i.quantity || 1), 0);
    const coverUrl = sortedItems.find((i) => i.coverUrl)?.coverUrl;
    const publisher = normalizeComicPublisher(sortedItems.find((i) => i.publisher)?.publisher);
    buckets.push({
      key: `series:${label.toLowerCase()}`,
      label,
      publisher,
      items: sortedItems,
      issueCount,
      totalValue,
      totalCost,
      coverUrl,
      yearRange: computeYearRange(sortedItems),
    });
  }

  const mult = sortDir === 'asc' ? 1 : -1;
  buckets.sort((a, b) => {
    if (sortBy === 'value_desc') {
      return (a.totalValue - b.totalValue) * mult || (a.issueCount - b.issueCount) * mult;
    }
    if (sortBy === 'name_asc') {
      return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) * mult;
    }
    return (
      (a.issueCount - b.issueCount) * mult ||
      (a.totalValue - b.totalValue) * mult ||
      a.label.localeCompare(b.label)
    );
  });

  return buckets;
}

function finalizeGroup(
  key: string,
  label: string,
  items: CollectionItem[],
  mode: Exclude<ComicGroupMode, 'none'>,
  sortBy: ComicGroupSort,
  options?: { isOther?: boolean; isUnassigned?: boolean },
  sortDir: 'asc' | 'desc' = sortBy === 'name_asc' ? 'asc' : 'desc'
): ComicGroup {
  const sortedItems =
    mode === 'title'
      ? [...items].sort(compareComicIssues)
      : [...items].sort((a, b) => {
          const sa = extractComicSeries(a);
          const sb = extractComicSeries(b);
          const cmp = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
          return cmp !== 0 ? cmp : compareComicIssues(a, b);
        });

  const seriesBuckets = buildSeriesBuckets(sortedItems, sortBy, sortDir);
  const issueCount = sortedItems.reduce((sum, i) => sum + (i.quantity || 1), 0);
  const totalValue = sortedItems.reduce((sum, i) => sum + (i.currentValue || 0) * (i.quantity || 1), 0);
  const totalCost = sortedItems.reduce((sum, i) => sum + (i.purchasePrice || 0) * (i.quantity || 1), 0);
  const coverUrl = sortedItems.find((i) => i.coverUrl)?.coverUrl;
  const yearRange = computeYearRange(sortedItems);
  const publisherSet = new Set<string>();
  for (const item of sortedItems) {
    publisherSet.add(normalizeComicPublisher(item.publisher));
  }
  const publishers = Array.from(publisherSet).sort();

  let subtitle: string | undefined;
  if (mode === 'title') {
    const parts: string[] = [];
    if (publishers.length > 0) parts.push(publishers[0]);
    if (yearRange) parts.push(yearRange);
    subtitle = parts.join(' · ') || undefined;
  } else if (mode === 'family') {
    const parts: string[] = [`${seriesBuckets.length} series`];
    if (yearRange) parts.push(yearRange);
    subtitle = parts.join(' · ');
  } else if (mode === 'crossover') {
    const parts: string[] = [
      options?.isUnassigned
        ? 'Not matched to a crossover'
        : `${seriesBuckets.length} series${seriesBuckets.length > 1 ? ' · Cross-title' : ''}`,
    ];
    if (yearRange) parts.push(yearRange);
    subtitle = parts.join(' · ');
  } else if (mode === 'publisher') {
    const parts: string[] = [`${seriesBuckets.length} series`];
    if (yearRange) parts.push(yearRange);
    subtitle = parts.join(' · ');
  }

  return {
    key,
    label,
    subtitle,
    items: sortedItems,
    seriesBuckets,
    issueCount,
    seriesCount: seriesBuckets.length,
    totalValue,
    totalCost,
    coverUrl,
    yearRange,
    publishers,
    isOther: options?.isOther,
    isUnassigned: options?.isUnassigned,
  };
}

export interface GroupComicsResult {
  groups: ComicGroup[];
  unassignedCount: number;
  unassignedItems: CollectionItem[];
}

export function groupComics(
  items: CollectionItem[],
  mode: Exclude<ComicGroupMode, 'none'>,
  sortBy: ComicGroupSort = 'count_desc',
  sortDir: 'asc' | 'desc' = sortBy === 'name_asc' ? 'asc' : 'desc'
): GroupComicsResult {
  const buckets = new Map<string, { label: string; items: CollectionItem[]; isOther?: boolean; isUnassigned?: boolean }>();
  let unassignedItems: CollectionItem[] = [];

  if (mode === 'title') {
    for (const item of items) {
      const series = extractComicSeries(item);
      const key = `title:${series.toLowerCase()}`;
      let entry = buckets.get(key);
      if (!entry) {
        entry = { label: series, items: [] };
        buckets.set(key, entry);
      }
      entry.items.push(item);
    }
  } else if (mode === 'publisher') {
    for (const item of items) {
      const pub = normalizeComicPublisher(item.publisher);
      const key = `pub:${pub.toLowerCase()}`;
      let entry = buckets.get(key);
      if (!entry) {
        entry = { label: pub, items: [] };
        buckets.set(key, entry);
      }
      entry.items.push(item);
    }
  } else if (mode === 'family') {
    // First pass: check explicit franchise rules; gather unmatched by base title
    const unmatchedByBase = new Map<string, { label: string; seriesSet: Set<string>; items: CollectionItem[] }>();
    for (const item of items) {
      const family = resolveComicFamily(item);
      if (family) {
        const key = `family:${family.toLowerCase()}`;
        let entry = buckets.get(key);
        if (!entry) {
          entry = { label: family, items: [] };
          buckets.set(key, entry);
        }
        entry.items.push(item);
      } else {
        const series = extractComicSeries(item);
        const baseLabel = deriveBaseSeriesLabel(series) || series;
        const baseKey = baseLabel.toLowerCase();
        let u = unmatchedByBase.get(baseKey);
        if (!u) {
          u = { label: baseLabel, seriesSet: new Set(), items: [] };
          unmatchedByBase.set(baseKey, u);
        }
        u.seriesSet.add(series.toLowerCase());
        u.items.push(item);
      }
    }

    // Second pass: promote unmatched base titles that span 2+ series OR have 10+ issues into their own group;
    // keep the rest neatly inside "Other Titles" so every comic remains accessible without clutter.
    const otherItems: CollectionItem[] = [];
    for (const [baseKey, entry] of unmatchedByBase.entries()) {
      if (entry.seriesSet.size >= 2 || entry.items.length >= 10) {
        buckets.set(`family:auto:${baseKey}`, { label: entry.label, items: entry.items });
      } else {
        otherItems.push(...entry.items);
      }
    }
    if (otherItems.length > 0) {
      buckets.set('family:__other__', { label: 'Other Titles', items: otherItems, isOther: true });
    }
  } else if (mode === 'crossover') {
    for (const item of items) {
      const events = resolveComicCrossovers(item);
      if (events.length === 0) {
        unassignedItems.push(item);
        continue;
      }
      for (const ev of events) {
        const key = `crossover:${ev.toLowerCase()}`;
        let entry = buckets.get(key);
        if (!entry) {
          entry = { label: ev, items: [] };
          buckets.set(key, entry);
        }
        entry.items.push(item);
      }
    }
  }

  const groups: ComicGroup[] = [];
  for (const [key, entry] of buckets.entries()) {
    groups.push(
      finalizeGroup(
        key,
        entry.label,
        entry.items,
        mode,
        sortBy,
        {
          isOther: entry.isOther,
          isUnassigned: entry.isUnassigned,
        },
        sortDir
      )
    );
  }

  const mult = sortDir === 'asc' ? 1 : -1;
  groups.sort((a, b) => {
    // Keep "Other Titles" anchored at the bottom in Title Groups view
    if (Boolean(a.isOther) !== Boolean(b.isOther)) {
      return a.isOther ? 1 : -1;
    }
    if (sortBy === 'value_desc') {
      return (a.totalValue - b.totalValue) * mult || (a.issueCount - b.issueCount) * mult;
    }
    if (sortBy === 'name_asc') {
      return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) * mult;
    }
    return (
      (a.issueCount - b.issueCount) * mult ||
      (a.totalValue - b.totalValue) * mult ||
      a.label.localeCompare(b.label)
    );
  });

  return {
    groups,
    unassignedCount: unassignedItems.length,
    unassignedItems: [...unassignedItems].sort((a, b) => {
      const sa = extractComicSeries(a);
      const sb = extractComicSeries(b);
      const cmp = sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
      return cmp !== 0 ? cmp : compareComicIssues(a, b);
    }),
  };
}
