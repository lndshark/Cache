import {
  CollectionItem,
  CollectionType,
  ConditionGrade,
  CustomFieldDef,
  FIELD_LIMITS,
  ItemStatus,
  makeSafeId,
} from '../types';

export type DetectedImportFormat =
  | 'clz_comics_csv'
  | 'clz_music_csv'
  | 'clz_books_csv'
  | 'clz_games_csv'
  | 'clz_movies_csv'
  | 'cache_csv'
  | 'generic_csv'
  | 'cache_json';

export type DuplicateStrategy = 'skip' | 'update_values' | 'update_only';

export interface ImportParseResult {
  format: DetectedImportFormat;
  formatLabel: string;
  items: CollectionItem[];
  customFieldDefs: CustomFieldDef[];
  skippedRows: number;
  inFileDuplicateCount: number;
  existingDuplicateCount: number;
  duplicateIds: Set<string>;
  inFileDuplicateIds: Set<string>;
  matchedExistingById: Map<string, string>;
  matchedExistingItems: Map<string, CollectionItem>;
  valuationChangeCount: number;
  totalCoverPrice: number;
  totalEstimatedValue: number;
  hasValuationColumnsPopulated: boolean;
}

const MAX_IMPORT_ROWS = 10000;

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const CLZ_COMIC_HEADERS = [
  'Series',
  'Issue',
  'Variant Description',
  'Publisher',
  'Release Date',
  'Format',
  'Added Date',
  'Cover Price',
  'CovrPrice Value',
  'My Value',
  'Value',
] as const;

const CLZ_MUSIC_HEADERS = [
  'Artist',
  'Artist Sort',
  'Title',
  'Release Date',
  'Discs',
  'Tracks',
  'Length',
  'Genre',
  'Label',
  'Added Date',
] as const;

const CLZ_BOOKS_HEADERS = [
  'Author',
  'Title',
  'ISBN',
  'Format',
  'Pages',
  'Publisher',
  'Publication Date',
  'Genre',
  'Added Date',
] as const;

const CLZ_GAMES_HEADERS = [
  'Platform',
  'Title',
  'Release Date',
  'Publisher',
  'Developer',
  'Genre',
  'Added Date',
] as const;

const CLZ_MOVIES_HEADERS = [
  'Title',
  'Release Date',
  'Genres',
  'Runtime',
  'Director',
  'Format',
  'Distributor',
  'Added Date',
] as const;

const CLZ_COMIC_FIELD_DEFS: Array<{
  fieldKey: string;
  label: string;
  fieldType: CustomFieldDef['fieldType'];
}> = [
  { fieldKey: 'series', label: 'Series', fieldType: 'text' },
  { fieldKey: 'issue', label: 'Issue', fieldType: 'text' },
  { fieldKey: 'variantDescription', label: 'Variant Description', fieldType: 'text' },
  { fieldKey: 'releaseDate', label: 'Release Date', fieldType: 'text' },
  { fieldKey: 'addedDate', label: 'Added Date', fieldType: 'text' },
  { fieldKey: 'coverPrice', label: 'Cover Price', fieldType: 'number' },
  { fieldKey: 'covrPriceValue', label: 'CovrPrice Value', fieldType: 'number' },
  { fieldKey: 'myValue', label: 'My Value', fieldType: 'number' },
];

const CLZ_MUSIC_FIELD_DEFS: Array<{
  fieldKey: string;
  label: string;
  fieldType: CustomFieldDef['fieldType'];
}> = [
  { fieldKey: 'artistSort', label: 'Artist Sort', fieldType: 'text' },
  { fieldKey: 'releaseDate', label: 'Release Date', fieldType: 'text' },
  { fieldKey: 'discs', label: 'Discs', fieldType: 'number' },
  { fieldKey: 'tracks', label: 'Tracks', fieldType: 'number' },
  { fieldKey: 'length', label: 'Length', fieldType: 'text' },
  { fieldKey: 'addedDate', label: 'Added Date', fieldType: 'text' },
];

const CLZ_BOOKS_FIELD_DEFS: Array<{
  fieldKey: string;
  label: string;
  fieldType: CustomFieldDef['fieldType'];
}> = [
  { fieldKey: 'pages', label: 'Pages', fieldType: 'number' },
  { fieldKey: 'publicationDate', label: 'Publication Date', fieldType: 'text' },
  { fieldKey: 'addedDate', label: 'Added Date', fieldType: 'text' },
];

const CLZ_GAMES_FIELD_DEFS: Array<{
  fieldKey: string;
  label: string;
  fieldType: CustomFieldDef['fieldType'];
}> = [
  { fieldKey: 'platform', label: 'Platform', fieldType: 'text' },
  { fieldKey: 'releaseDate', label: 'Release Date', fieldType: 'text' },
  { fieldKey: 'addedDate', label: 'Added Date', fieldType: 'text' },
];

const CLZ_MOVIES_FIELD_DEFS: Array<{
  fieldKey: string;
  label: string;
  fieldType: CustomFieldDef['fieldType'];
}> = [
  { fieldKey: 'releaseDate', label: 'Release Date', fieldType: 'text' },
  { fieldKey: 'runtime', label: 'Runtime (min)', fieldType: 'number' },
  { fieldKey: 'addedDate', label: 'Added Date', fieldType: 'text' },
];

function stripFormulaGuard(val: string): string {
  // Reverse spreadsheet formula-injection prefix produced by Cache exports
  return /^'[=+\-@\t\r]/.test(val) ? val.slice(1) : val;
}

function neutralizeCsvCell(value: unknown, allowNegativeToken = false): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  const isSafeNegative = allowNegativeToken && /^-\d+(\.\d+)?[A-Za-z0-9\-/]*$/.test(trimmed);
  // Guard against spreadsheet formula injection
  const safe =
    !isSafeNegative && /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatClzCsvCell(value: unknown, quoteIfNonEmpty = false, allowNegativeToken = false): string {
  const str = String(value ?? '');
  if (str === '') return '';
  const trimmed = str.replace(/\r?\n/g, ' ');
  const isSafeNegative = allowNegativeToken && /^-\d+(\.\d+)?[A-Za-z0-9\-/]*$/.test(trimmed);
  const safe =
    !isSafeNegative && /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  const escaped = safe.replace(/"/g, '""');
  if (quoteIfNonEmpty || /[",\r\n]/.test(safe)) {
    return `"${escaped}"`;
  }
  return escaped;
}

function formatClzPrice(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  const num = typeof value === 'number' ? value : parseCurrency(value);
  if (num === undefined || !Number.isFinite(num)) return '';
  return num.toFixed(2);
}

export function exportItemsToCsv(items: CollectionItem[]): void {
  const headers = [
    'collectionType',
    'title',
    'subtitle',
    'creator',
    'publisher',
    'releaseYear',
    'barcode',
    'format',
    'genre',
    'condition',
    'status',
    'location',
    'purchasePrice',
    'currentValue',
    'purchaseDate',
    'rating',
    'quantity',
    'tags',
    'loanedTo',
    'loanDate',
    'loanDueDate',
    'notes',
    'coverUrl',
    'metadataSource',
  ];

  const rows = items.map((item) =>
    headers
      .map((key) => {
        if (key === 'tags') return neutralizeCsvCell((item.tags || []).join('; '));
        return neutralizeCsvCell((item as unknown as Record<string, unknown>)[key] ?? '');
      })
      .join(',')
  );

  const csv = [headers.join(','), ...rows].join('\n');
  triggerDownload(csv, `cache-export-${dateStamp()}.csv`, 'text/csv;charset=utf-8;');
}

function deriveComicSeriesAndIssue(item: CollectionItem): { series: string; issue: string } {
  const cf = item.customFields || {};
  const hasStoredSeries = typeof cf.series === 'string' && cf.series.trim().length > 0;
  const hasStoredIssue = cf.issue !== undefined && cf.issue !== null && String(cf.issue).trim() !== '';

  if (hasStoredSeries) {
    return {
      series: String(cf.series).trim(),
      issue: hasStoredIssue ? String(cf.issue).trim() : '',
    };
  }

  // Fallback for comics entered manually rather than imported from CLZ CSV
  const match = item.title.match(/^(.*?)\s+#([A-Za-z0-9\-./()]+)$/);
  if (match) {
    return { series: match[1].trim(), issue: match[2].trim() };
  }
  return { series: item.title.trim(), issue: '' };
}

function formatIsoToClzDate(iso: string): string {
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso.trim();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return iso.trim();
  return `${months[idx]} ${m[3]}, ${m[1]}`;
}

/**
 * Generates a CLZ Comics-compatible 11-column CSV matching:
 * Series,Issue,"Variant Description",Publisher,"Release Date",Format,"Added Date","Cover Price","CovrPrice Value","My Value",Value
 */
export function buildComicsClzCsv(items: CollectionItem[]): string {
  const comics = items.filter((i) => i.collectionType === 'comics');
  const headerLine = CLZ_COMIC_HEADERS.map((h) => (h.includes(' ') ? `"${h}"` : h)).join(',');

  const rows = comics.map((item) => {
    const cf = item.customFields || {};
    const { series, issue } = deriveComicSeriesAndIssue(item);
    const variant =
      typeof cf.variantDescription === 'string' && cf.variantDescription !== ''
        ? cf.variantDescription
        : item.subtitle || '';
    const publisher = item.publisher || '';
    const releaseDate =
      typeof cf.releaseDate === 'string' && cf.releaseDate !== ''
        ? cf.releaseDate
        : item.releaseYear
          ? String(item.releaseYear)
          : '';
    const format = item.format || '';
    const addedDate =
      typeof cf.addedDate === 'string' && cf.addedDate !== ''
        ? cf.addedDate
        : item.purchaseDate
          ? formatIsoToClzDate(item.purchaseDate)
          : '';

    const coverPrice =
      cf.coverPrice !== undefined && cf.coverPrice !== ''
        ? formatClzPrice(cf.coverPrice)
        : item.purchasePrice > 0
          ? formatClzPrice(item.purchasePrice)
          : '';
    const covrPriceValue =
      cf.covrPriceValue !== undefined && cf.covrPriceValue !== ''
        ? formatClzPrice(cf.covrPriceValue)
        : '';
    const myValue =
      cf.myValue !== undefined && cf.myValue !== ''
        ? formatClzPrice(cf.myValue)
        : '';
    const explicitValue =
      cf.clzValue !== undefined && cf.clzValue !== ''
        ? formatClzPrice(cf.clzValue)
        : item.metadataSource === 'CLZ Comics CSV'
          ? ''
          : item.currentValue > 0
            ? formatClzPrice(item.currentValue)
            : '';

    return [
      formatClzCsvCell(series),
      formatClzCsvCell(issue, false, true),
      formatClzCsvCell(variant, variant.length > 0),
      formatClzCsvCell(publisher, publisher.length > 0),
      formatClzCsvCell(releaseDate, releaseDate.includes(' ')),
      formatClzCsvCell(format),
      formatClzCsvCell(addedDate, addedDate.includes(' ')),
      formatClzCsvCell(coverPrice, false, true),
      formatClzCsvCell(covrPriceValue, false, true),
      formatClzCsvCell(myValue, false, true),
      formatClzCsvCell(explicitValue, false, true),
    ].join(',');
  });

  return [headerLine, ...rows].join('\n');
}

export function exportComicsClzCsv(items: CollectionItem[]): void {
  const csv = buildComicsClzCsv(items);
  triggerDownload(csv, `cache-comics-clz-${dateStamp()}.csv`, 'text/csv;charset=utf-8;');
}

function getFullGenre(item: CollectionItem): string {
  const cf = item.customFields || {};
  if (typeof cf.genresFull === 'string' && cf.genresFull.trim() !== '') {
    return cf.genresFull.trim();
  }
  return item.genre || '';
}

function getClzDateField(item: CollectionItem, key: 'releaseDate' | 'publicationDate'): string {
  const cf = item.customFields || {};
  if (typeof cf[key] === 'string' && String(cf[key]).trim() !== '') {
    return String(cf[key]).trim();
  }
  return item.releaseYear ? String(item.releaseYear) : '';
}

function getClzAddedDate(item: CollectionItem): string {
  const cf = item.customFields || {};
  if (typeof cf.addedDate === 'string' && cf.addedDate.trim() !== '') {
    return cf.addedDate.trim();
  }
  return item.purchaseDate ? formatIsoToClzDate(item.purchaseDate) : '';
}

function formatClzHeaderLine(headers: readonly string[]): string {
  return headers.map((h) => (h.includes(' ') ? `"${h}"` : h)).join(',');
}

/**
 * Generates a CLZ Music-compatible CSV matching:
 * Artist,"Artist Sort",Title,"Release Date",Discs,Tracks,Length,Genre,Label,"Added Date"
 */
export function buildMusicClzCsv(items: CollectionItem[]): string {
  const albums = items.filter((i) => i.collectionType === 'music');
  const headerLine = formatClzHeaderLine(CLZ_MUSIC_HEADERS);

  const rows = albums.map((item) => {
    const cf = item.customFields || {};
    const artist = item.creator || '';
    const artistSort =
      typeof cf.artistSort === 'string' && cf.artistSort.trim() !== ''
        ? cf.artistSort.trim()
        : artist;
    const releaseDate = getClzDateField(item, 'releaseDate');
    const discs = cf.discs !== undefined && cf.discs !== '' ? String(cf.discs) : '';
    const tracks = cf.tracks !== undefined && cf.tracks !== '' ? String(cf.tracks) : '';
    const length = typeof cf.length === 'string' ? cf.length.trim() : '';
    const genre = getFullGenre(item);
    const label = item.publisher || '';
    const addedDate = getClzAddedDate(item);

    return [
      formatClzCsvCell(artist, artist.length > 0),
      formatClzCsvCell(artistSort, artistSort.length > 0),
      formatClzCsvCell(item.title, item.title.length > 0),
      formatClzCsvCell(releaseDate, releaseDate.includes(' ')),
      formatClzCsvCell(discs, false, true),
      formatClzCsvCell(tracks, false, true),
      formatClzCsvCell(length),
      formatClzCsvCell(genre, genre.includes(' ') || genre.includes('|')),
      formatClzCsvCell(label),
      formatClzCsvCell(addedDate, addedDate.includes(' ')),
    ].join(',');
  });

  return [headerLine, ...rows].join('\n');
}

export function exportMusicClzCsv(items: CollectionItem[]): void {
  const csv = buildMusicClzCsv(items);
  triggerDownload(csv, `cache-albums-clz-${dateStamp()}.csv`, 'text/csv;charset=utf-8;');
}

/**
 * Generates a CLZ Books-compatible CSV matching:
 * Author,Title,ISBN,Format,Pages,Publisher,"Publication Date",Genre,"Added Date"
 */
export function buildBooksClzCsv(items: CollectionItem[]): string {
  const books = items.filter((i) => i.collectionType === 'books');
  const headerLine = formatClzHeaderLine(CLZ_BOOKS_HEADERS);

  const rows = books.map((item) => {
    const cf = item.customFields || {};
    const author = item.creator || '';
    const isbn = item.barcode || '';
    const format = item.format || '';
    const pages = cf.pages !== undefined && cf.pages !== '' ? String(cf.pages) : '';
    const publisher = item.publisher || '';
    const pubDate = getClzDateField(item, 'publicationDate');
    const genre = getFullGenre(item);
    const addedDate = getClzAddedDate(item);

    return [
      formatClzCsvCell(author, author.length > 0),
      formatClzCsvCell(item.title, item.title.length > 0),
      formatClzCsvCell(isbn),
      formatClzCsvCell(format),
      formatClzCsvCell(pages, false, true),
      formatClzCsvCell(publisher, publisher.length > 0),
      formatClzCsvCell(pubDate, pubDate.includes(' ')),
      formatClzCsvCell(genre, genre.includes(' ') || genre.includes('|')),
      formatClzCsvCell(addedDate, addedDate.includes(' ')),
    ].join(',');
  });

  return [headerLine, ...rows].join('\n');
}

export function exportBooksClzCsv(items: CollectionItem[]): void {
  const csv = buildBooksClzCsv(items);
  triggerDownload(csv, `cache-books-clz-${dateStamp()}.csv`, 'text/csv;charset=utf-8;');
}

/**
 * Generates a CLZ Games-compatible CSV matching:
 * Platform,Title,"Release Date",Publisher,Developer,Genre,"Added Date"
 */
export function buildGamesClzCsv(items: CollectionItem[]): string {
  const games = items.filter((i) => i.collectionType === 'games');
  const headerLine = formatClzHeaderLine(CLZ_GAMES_HEADERS);

  const rows = games.map((item) => {
    const cf = item.customFields || {};
    const platform =
      typeof cf.platform === 'string' && cf.platform.trim() !== ''
        ? cf.platform.trim()
        : item.format || '';
    const releaseDate = getClzDateField(item, 'releaseDate');
    const publisher = item.publisher || '';
    const developer = item.creator || '';
    const genre = getFullGenre(item);
    const addedDate = getClzAddedDate(item);

    return [
      formatClzCsvCell(platform, platform.length > 0),
      formatClzCsvCell(item.title, item.title.includes(' ')),
      formatClzCsvCell(releaseDate, releaseDate.includes(' ')),
      formatClzCsvCell(publisher),
      formatClzCsvCell(developer, developer.length > 0),
      formatClzCsvCell(genre, genre.includes(' ') || genre.includes('|')),
      formatClzCsvCell(addedDate, addedDate.includes(' ')),
    ].join(',');
  });

  return [headerLine, ...rows].join('\n');
}

export function exportGamesClzCsv(items: CollectionItem[]): void {
  const csv = buildGamesClzCsv(items);
  triggerDownload(csv, `cache-games-clz-${dateStamp()}.csv`, 'text/csv;charset=utf-8;');
}

/**
 * Generates a CLZ Movies-compatible CSV matching:
 * Title,"Release Date",Genres,Runtime,Director,Format,Distributor,"Added Date"
 */
export function buildMoviesClzCsv(items: CollectionItem[]): string {
  const movies = items.filter((i) => i.collectionType === 'movies');
  const headerLine = formatClzHeaderLine(CLZ_MOVIES_HEADERS);

  const rows = movies.map((item) => {
    const cf = item.customFields || {};
    const releaseDate = getClzDateField(item, 'releaseDate');
    const genres = getFullGenre(item);
    const runtime =
      cf.runtime !== undefined && cf.runtime !== '' ? String(cf.runtime) : '';
    const director = item.creator || '';
    const format = item.format || '';
    const distributor = item.publisher || '';
    const addedDate = getClzAddedDate(item);

    return [
      formatClzCsvCell(item.title, item.title.length > 0),
      formatClzCsvCell(releaseDate, releaseDate.includes(' ')),
      formatClzCsvCell(genres, genres.includes(' ') || genres.includes('|')),
      formatClzCsvCell(runtime, false, true),
      formatClzCsvCell(director, director.length > 0),
      formatClzCsvCell(format),
      formatClzCsvCell(distributor),
      formatClzCsvCell(addedDate, addedDate.includes(' ')),
    ].join(',');
  });

  return [headerLine, ...rows].join('\n');
}

export function exportMoviesClzCsv(items: CollectionItem[]): void {
  const csv = buildMoviesClzCsv(items);
  triggerDownload(csv, `cache-movies-clz-${dateStamp()}.csv`, 'text/csv;charset=utf-8;');
}

export function exportCollectionClzCsv(type: CollectionType, items: CollectionItem[]): void {
  if (type === 'comics') exportComicsClzCsv(items);
  else if (type === 'music') exportMusicClzCsv(items);
  else if (type === 'books') exportBooksClzCsv(items);
  else if (type === 'games') exportGamesClzCsv(items);
  else if (type === 'movies') exportMoviesClzCsv(items);
}

export function exportVaultToJson(items: CollectionItem[], customFieldDefs: CustomFieldDef[]): void {
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'Cache',
    itemCount: items.length,
    customFieldDefs,
    items,
  };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    `cache-backup-${dateStamp()}.json`,
    'application/json'
  );
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeHeaderKey(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Strips leading "item-" / "item_" prefix used by CLZ/CovrPrice web exports
 * (e.g., "item-series" -> "series", "item-covrpricevalue" -> "covrpricevalue").
 */
export function normalizeClzItemHeaderKey(header: string): string {
  const stripped = header.replace(/^\uFEFF/, '').trim().replace(/^item[-_\s]+/i, '');
  return normalizeHeaderKey(stripped);
}

function normalizeCollectionType(raw: unknown): CollectionType {
  const val = String(raw || '').toLowerCase().trim();
  if (val.includes('movie') || val.includes('film') || val.includes('bluray') || val.includes('dvd')) return 'movies';
  if (val.includes('comic') || val.includes('graphic') || val.includes('manga')) return 'comics';
  if (val.includes('card') || val.includes('tcdb') || val.includes('tcg')) return 'cards';
  if (val.includes('music') || val.includes('vinyl') || val.includes('album') || val.includes('cd')) return 'music';
  if (val.includes('game') || val.includes('ps5') || val.includes('switch') || val.includes('xbox')) return 'games';
  return 'books';
}

function normalizeCondition(raw: unknown): ConditionGrade {
  const val = String(raw || '').toLowerCase().replace(/\s+/g, '_').trim();
  if (val === 'mint' || val === 'near_mint' || val === 'very_good' || val === 'good' || val === 'fair' || val === 'poor') {
    return val;
  }
  return 'very_good';
}

function normalizeStatus(raw: unknown): ItemStatus {
  const val = String(raw || '').toLowerCase().trim();
  if (val === 'owned' || val === 'wishlist' || val === 'ordered' || val === 'sold') return val;
  return 'owned';
}

function parseCurrency(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : undefined;
  }
  const cleaned = stripFormulaGuard(String(raw).trim())
    .replace(/[$€£¥,\s]/g, '')
    .trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return undefined;
  return Math.round(n * 100) / 100;
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const parsed = parseCurrency(raw);
  if (parsed === undefined) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function extractYearFromDate(raw: string): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  const direct = s.match(/^(\d{4})$/);
  if (direct) {
    const y = Number(direct[1]);
    return y >= 1800 && y <= 2100 ? y : undefined;
  }
  const anyYear = s.match(/\b(1[89]\d{2}|20\d{2}|2100)\b/);
  if (anyYear) return Number(anyYear[1]);
  return undefined;
}

function parseDateToIso(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // "Apr 14, 2024" or "Apr 14 2024"
  const mdy = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdy) {
    const month = MONTH_MAP[mdy[1].toLowerCase()];
    if (month) {
      const day = mdy[2].padStart(2, '0');
      return `${mdy[3]}-${month}-${day}`;
    }
  }

  // "MM/DD/YYYY"
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    return `${slash[3]}-${slash[1].padStart(2, '0')}-${slash[2].padStart(2, '0')}`;
  }

  // "Apr 1993" -> "1993-04-01"
  const my = s.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (my) {
    const month = MONTH_MAP[my[1].toLowerCase()];
    if (month) {
      return `${my[2]}-${month}-01`;
    }
  }

  return '';
}

function sanitizeIncomingCover(raw: unknown): string {
  const s = String(raw || '').trim().slice(0, 580);
  if (!s) return '';
  if (s.startsWith('/src/assets/') || s.startsWith('/assets/')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

/**
 * Full RFC 4180 CSV parser supporting quoted commas, escaped quotes (""),
 * CRLF/LF newlines, multi-line quoted cells, and UTF-8 BOM.
 */
export function parseCsvRecords(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

function normalizeComicSeriesKey(series: string): string {
  return series
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeComicIssueKey(issue: string): string {
  const compact = issue
    .toLowerCase()
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, '');
  if (!compact) return '';
  // Strip leading zeros on plain integers or integer+letter suffixes (e.g., "01" -> "1", "01a" -> "1a")
  // while preserving tokens like "-1a", "0(22.5)", "1c-1", "tp-a", "nn", "5/1996".
  const leadingZeroMatch = compact.match(/^0+(\d+)([a-z]*)$/);
  if (leadingZeroMatch) {
    return `${leadingZeroMatch[1]}${leadingZeroMatch[2]}`;
  }
  return compact;
}

function normalizeComicVariantKey(variant: string): string {
  return variant.toLowerCase().trim().replace(/\s+/g, ' ');
}

function getComicVariant(item: CollectionItem): string {
  const cf = item.customFields || {};
  return typeof cf.variantDescription === 'string' && cf.variantDescription !== ''
    ? cf.variantDescription
    : item.subtitle || '';
}

function buildComicBaseKey(item: CollectionItem): string | null {
  if (item.collectionType !== 'comics') return null;
  const { series, issue } = deriveComicSeriesAndIssue(item);
  const normSeries = normalizeComicSeriesKey(series);
  const normIssue = normalizeComicIssueKey(issue);
  // Only allow variant-less fallback matching for specific numbered/alphanumeric issues
  // (never for blank-issue one-shots or "NN" issues where edition distinguishes titles).
  if (!normSeries || !normIssue || normIssue === 'nn') return null;
  return `comics|${normSeries}|${normIssue}`;
}

export function buildDuplicateKey(item: CollectionItem): string {
  const cf = item.customFields || {};
  if (item.collectionType === 'comics') {
    const { series, issue } = deriveComicSeriesAndIssue(item);
    const normSeries = normalizeComicSeriesKey(series);
    const normIssue = normalizeComicIssueKey(issue);
    const normVariant = normalizeComicVariantKey(getComicVariant(item));
    return `comics|${normSeries}|${normIssue}|${normVariant}`;
  }
  if (item.collectionType === 'books') {
    const isbn = (item.barcode || '').toLowerCase().trim();
    if (isbn) return `books|isbn|${isbn}`;
    return `books|${(item.creator || '').toLowerCase().trim()}|${item.title.toLowerCase().trim()}|${(item.format || '').toLowerCase().trim()}`;
  }
  if (item.collectionType === 'games') {
    const platform =
      typeof cf.platform === 'string' && cf.platform.trim() !== ''
        ? cf.platform.trim()
        : item.format || '';
    return `games|${platform.toLowerCase()}|${item.title.toLowerCase().trim()}|${item.releaseYear || ''}`;
  }
  if (item.collectionType === 'movies') {
    return `movies|${item.title.toLowerCase().trim()}|${item.releaseYear || ''}|${(item.format || '').toLowerCase().trim()}`;
  }
  return `${item.collectionType}|${item.title.toLowerCase().trim()}|${(item.creator || '').toLowerCase().trim()}|${item.releaseYear || ''}`;
}

export interface DuplicateIndex {
  byExactKey: Map<string, CollectionItem>;
  byComicBaseKey: Map<string, CollectionItem[]>;
}

export function createDuplicateIndex(existingItems: CollectionItem[]): DuplicateIndex {
  const byExactKey = new Map<string, CollectionItem>();
  const byComicBaseKey = new Map<string, CollectionItem[]>();

  for (const item of existingItems) {
    const exact = buildDuplicateKey(item);
    if (!byExactKey.has(exact)) {
      byExactKey.set(exact, item);
    }
    const baseKey = buildComicBaseKey(item);
    if (baseKey) {
      const list = byComicBaseKey.get(baseKey);
      if (list) list.push(item);
      else byComicBaseKey.set(baseKey, [item]);
    }
  }

  return { byExactKey, byComicBaseKey };
}

export function findDuplicateMatch(
  incoming: CollectionItem,
  index: DuplicateIndex
): CollectionItem | null {
  const exact = buildDuplicateKey(incoming);
  const exactHit = index.byExactKey.get(exact);
  if (exactHit) return exactHit;

  const baseKey = buildComicBaseKey(incoming);
  if (!baseKey) return null;

  const candidates = index.byComicBaseKey.get(baseKey);
  if (!candidates || candidates.length === 0) return null;

  const incomingVariant = normalizeComicVariantKey(getComicVariant(incoming));
  // If incoming row has no variant, match uniquely if only one issue entry exists.
  if (!incomingVariant) {
    return candidates.length === 1 ? candidates[0] : null;
  }
  // If incoming row specifies a variant, only match an existing entry that has no variant
  // (so manually entered comics match, while distinct editions like Direct vs Newsstand stay separate).
  const blankVariantMatches = candidates.filter(
    (c) => normalizeComicVariantKey(getComicVariant(c)) === ''
  );
  return blankVariantMatches.length === 1 ? blankVariantMatches[0] : null;
}

/**
 * Merges incoming valuation fields onto an existing matched item while preserving
 * its ID, cover art, notes, Comic Vine ID, metadata sync state, location, rating, and loans.
 */
export function mergeItemValuationUpdate(
  existing: CollectionItem,
  incoming: CollectionItem
): { updated: CollectionItem; changed: boolean } {
  const exCf = { ...(existing.customFields || {}) };
  const inCf = incoming.customFields || {};
  let changed = false;

  const setCustomNum = (key: string, nextVal: unknown) => {
    if (typeof nextVal !== 'number' || !Number.isFinite(nextVal) || nextVal < 0) return;
    const rounded = Math.min(10000000, Math.round(nextVal * 100) / 100);
    if (exCf[key] !== rounded) {
      exCf[key] = rounded;
      changed = true;
    }
  };

  setCustomNum('covrPriceValue', inCf.covrPriceValue);
  setCustomNum('myValue', inCf.myValue);
  setCustomNum('clzValue', inCf.clzValue);
  setCustomNum('coverPrice', inCf.coverPrice);

  let nextCurrentValue = existing.currentValue || 0;
  let nextPurchasePrice = existing.purchasePrice || 0;

  const explicitIncomingValue =
    typeof inCf.clzValue === 'number' && Number.isFinite(inCf.clzValue)
      ? inCf.clzValue
      : typeof inCf.myValue === 'number' && Number.isFinite(inCf.myValue)
        ? inCf.myValue
        : typeof inCf.covrPriceValue === 'number' && Number.isFinite(inCf.covrPriceValue)
          ? inCf.covrPriceValue
          : undefined;

  if (explicitIncomingValue !== undefined) {
    const roundedVal = Math.min(10000000, Math.max(0, Math.round(explicitIncomingValue * 100) / 100));
    if (Math.abs(roundedVal - nextCurrentValue) > 0.001) {
      nextCurrentValue = roundedVal;
      changed = true;
    }
  } else if (nextCurrentValue <= 0 && incoming.currentValue > 0) {
    const roundedVal = Math.min(10000000, Math.round(incoming.currentValue * 100) / 100);
    if (Math.abs(roundedVal - nextCurrentValue) > 0.001) {
      nextCurrentValue = roundedVal;
      changed = true;
    }
  }

  const incomingCoverOrPurchase =
    typeof inCf.coverPrice === 'number' && Number.isFinite(inCf.coverPrice)
      ? inCf.coverPrice
      : incoming.purchasePrice;

  if (nextPurchasePrice <= 0 && typeof incomingCoverOrPurchase === 'number' && incomingCoverOrPurchase > 0) {
    const roundedPurchase = Math.min(10000000, Math.round(incomingCoverOrPurchase * 100) / 100);
    if (Math.abs(roundedPurchase - nextPurchasePrice) > 0.001) {
      nextPurchasePrice = roundedPurchase;
      changed = true;
    }
  }

  const updated: CollectionItem = {
    ...existing,
    currentValue: nextCurrentValue,
    purchasePrice: nextPurchasePrice,
    customFields: exCf,
  };

  return { updated, changed };
}

export function classifyImportDuplicates(
  items: CollectionItem[],
  existingItems: CollectionItem[]
): {
  inFileDuplicateCount: number;
  existingDuplicateCount: number;
  duplicateIds: Set<string>;
  inFileDuplicateIds: Set<string>;
  matchedExistingById: Map<string, string>;
  matchedExistingItems: Map<string, CollectionItem>;
  valuationChangeCount: number;
} {
  const existingIndex = createDuplicateIndex(existingItems);
  const seenKeys = new Set<string>();
  const duplicateIds = new Set<string>();
  const inFileDuplicateIds = new Set<string>();
  const matchedExistingById = new Map<string, string>();
  const matchedExistingItems = new Map<string, CollectionItem>();
  let inFileDuplicateCount = 0;
  let existingDuplicateCount = 0;
  let valuationChangeCount = 0;

  for (const item of items) {
    const exactKey = buildDuplicateKey(item);
    if (seenKeys.has(exactKey)) {
      inFileDuplicateCount++;
      duplicateIds.add(item.id);
      inFileDuplicateIds.add(item.id);
      continue;
    }
    seenKeys.add(exactKey);

    const matched = findDuplicateMatch(item, existingIndex);
    if (matched) {
      existingDuplicateCount++;
      duplicateIds.add(item.id);
      matchedExistingById.set(item.id, matched.id);
      matchedExistingItems.set(item.id, matched);
      if (mergeItemValuationUpdate(matched, item).changed) {
        valuationChangeCount++;
      }
    }
  }

  return {
    inFileDuplicateCount,
    existingDuplicateCount,
    duplicateIds,
    inFileDuplicateIds,
    matchedExistingById,
    matchedExistingItems,
    valuationChangeCount,
  };
}

function getValueByAliases(row: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    if (alias in row && row[alias] !== undefined) return stripFormulaGuard(row[alias]).trim();
  }
  return '';
}

function buildScopedFieldDefs(
  collectionType: CollectionType,
  prefix: string,
  defs: Array<{ fieldKey: string; label: string; fieldType: CustomFieldDef['fieldType'] }>,
  familyId: string,
  ownerId: string
): CustomFieldDef[] {
  return defs.map((d) => ({
    id: `cf_${prefix}_${d.fieldKey.toLowerCase()}`,
    familyId,
    ownerId,
    collectionType,
    label: d.label,
    fieldKey: d.fieldKey,
    fieldType: d.fieldType,
    options: [],
  }));
}

function buildClzCustomFieldDefs(familyId: string, ownerId: string): CustomFieldDef[] {
  return buildScopedFieldDefs('comics', 'clz', CLZ_COMIC_FIELD_DEFS, familyId, ownerId);
}

function assignGenreFields(
  genreRaw: string,
  customFields: Record<string, string | number | boolean>
): string {
  const clean = genreRaw.trim();
  if (clean.length > FIELD_LIMITS.genre) {
    // Preserve full pipe-delimited genre list without violating the 100-char genre limit
    customFields.genresFull = clean.slice(0, 240);
  }
  return clean.slice(0, FIELD_LIMITS.genre);
}

function parseOptionalInt(raw: string): number | undefined {
  const cleaned = raw.replace(/[,\s]/g, '').trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n);
}

function normalizeClzMusicRow(
  row: Record<string, string>,
  familyId: string,
  ownerId: string
): CollectionItem | null {
  const title = getValueByAliases(row, ['title', 'album', 'albumtitle']);
  if (!title) return null;

  const artist = getValueByAliases(row, ['artist', 'creator']);
  const artistSort = getValueByAliases(row, ['artistsort', 'sortartist']);
  const releaseDateRaw = getValueByAliases(row, ['releasedate', 'year']);
  const discsNum = parseOptionalInt(getValueByAliases(row, ['discs', 'disc']));
  const tracksNum = parseOptionalInt(getValueByAliases(row, ['tracks', 'trackcount']));
  const lengthRaw = getValueByAliases(row, ['length', 'duration', 'runtime']);
  const genreRaw = getValueByAliases(row, ['genre', 'genres']);
  const label = getValueByAliases(row, ['label', 'publisher']);
  const addedDateRaw = getValueByAliases(row, ['addeddate', 'dateadded', 'purchasedate']);

  const customFields: Record<string, string | number | boolean> = {};
  if (artistSort) customFields.artistSort = artistSort.slice(0, 240);
  if (releaseDateRaw) customFields.releaseDate = releaseDateRaw.slice(0, 64);
  if (discsNum !== undefined) customFields.discs = discsNum;
  if (tracksNum !== undefined) customFields.tracks = tracksNum;
  if (lengthRaw) customFields.length = lengthRaw.slice(0, 40);
  if (addedDateRaw) customFields.addedDate = addedDateRaw.slice(0, 64);

  const genre = assignGenreFields(genreRaw, customFields);

  return {
    id: makeSafeId('imp'),
    familyId,
    ownerId,
    collectionType: 'music',
    title: title.slice(0, FIELD_LIMITS.title),
    subtitle: '',
    creator: artist.slice(0, FIELD_LIMITS.creator),
    publisher: label.slice(0, FIELD_LIMITS.publisher),
    releaseYear: extractYearFromDate(releaseDateRaw),
    barcode: getValueByAliases(row, ['barcode', 'upc', 'catalog']).slice(0, FIELD_LIMITS.barcode),
    format: getValueByAliases(row, ['format']).slice(0, FIELD_LIMITS.format),
    genre,
    condition: normalizeCondition(getValueByAliases(row, ['condition', 'grade'])),
    status: normalizeStatus(getValueByAliases(row, ['status'])),
    location: getValueByAliases(row, ['location', 'shelf']).slice(0, FIELD_LIMITS.location),
    purchasePrice: clampNumber(getValueByAliases(row, ['purchaseprice', 'price', 'cost']), 0, 10000000, 0),
    currentValue: clampNumber(getValueByAliases(row, ['currentvalue', 'value', 'myvalue']), 0, 10000000, 0),
    purchaseDate: parseDateToIso(addedDateRaw).slice(0, 32),
    rating: clampNumber(getValueByAliases(row, ['rating']), 0, 5, 0),
    coverUrl: sanitizeIncomingCover(getValueByAliases(row, ['coverurl', 'cover'])),
    notes: getValueByAliases(row, ['notes']).slice(0, FIELD_LIMITS.notes),
    quantity: Math.round(clampNumber(getValueByAliases(row, ['quantity', 'qty']), 1, 9999, 1)),
    tags: [],
    customFields,
    loanedTo: '',
    loanDate: '',
    loanDueDate: '',
    metadataSource: 'CLZ Music CSV',
  };
}

function normalizeClzBookRow(
  row: Record<string, string>,
  familyId: string,
  ownerId: string
): CollectionItem | null {
  const title = getValueByAliases(row, ['title', 'booktitle']);
  if (!title) return null;

  const author = getValueByAliases(row, ['author', 'authors', 'creator']);
  const isbn = getValueByAliases(row, ['isbn', 'isbn13', 'isbn10', 'barcode']);
  const format = getValueByAliases(row, ['format', 'binding']);
  const pagesNum = parseOptionalInt(getValueByAliases(row, ['pages', 'pagecount']));
  const publisher = getValueByAliases(row, ['publisher']);
  const pubDateRaw = getValueByAliases(row, ['publicationdate', 'pubdate', 'releasedate', 'year']);
  const genreRaw = getValueByAliases(row, ['genre', 'genres']);
  const addedDateRaw = getValueByAliases(row, ['addeddate', 'dateadded', 'purchasedate']);

  const customFields: Record<string, string | number | boolean> = {};
  if (pagesNum !== undefined) customFields.pages = pagesNum;
  if (pubDateRaw) customFields.publicationDate = pubDateRaw.slice(0, 64);
  if (addedDateRaw) customFields.addedDate = addedDateRaw.slice(0, 64);

  const genre = assignGenreFields(genreRaw, customFields);

  return {
    id: makeSafeId('imp'),
    familyId,
    ownerId,
    collectionType: 'books',
    title: title.slice(0, FIELD_LIMITS.title),
    subtitle: '',
    creator: author.slice(0, FIELD_LIMITS.creator),
    publisher: publisher.slice(0, FIELD_LIMITS.publisher),
    releaseYear: extractYearFromDate(pubDateRaw),
    barcode: isbn.slice(0, FIELD_LIMITS.barcode),
    format: format.slice(0, FIELD_LIMITS.format),
    genre,
    condition: normalizeCondition(getValueByAliases(row, ['condition', 'grade'])),
    status: normalizeStatus(getValueByAliases(row, ['status'])),
    location: getValueByAliases(row, ['location', 'shelf']).slice(0, FIELD_LIMITS.location),
    purchasePrice: clampNumber(getValueByAliases(row, ['purchaseprice', 'price', 'cost']), 0, 10000000, 0),
    currentValue: clampNumber(getValueByAliases(row, ['currentvalue', 'value', 'myvalue']), 0, 10000000, 0),
    purchaseDate: parseDateToIso(addedDateRaw).slice(0, 32),
    rating: clampNumber(getValueByAliases(row, ['rating']), 0, 5, 0),
    coverUrl: sanitizeIncomingCover(getValueByAliases(row, ['coverurl', 'cover'])),
    notes: getValueByAliases(row, ['notes']).slice(0, FIELD_LIMITS.notes),
    quantity: Math.round(clampNumber(getValueByAliases(row, ['quantity', 'qty']), 1, 9999, 1)),
    tags: [],
    customFields,
    loanedTo: '',
    loanDate: '',
    loanDueDate: '',
    metadataSource: 'CLZ Books CSV',
  };
}

function normalizeClzGameRow(
  row: Record<string, string>,
  familyId: string,
  ownerId: string
): CollectionItem | null {
  const title = getValueByAliases(row, ['title', 'game']);
  if (!title) return null;

  const platform = getValueByAliases(row, ['platform', 'console', 'system']);
  const releaseDateRaw = getValueByAliases(row, ['releasedate', 'year']);
  const publisher = getValueByAliases(row, ['publisher']);
  const developer = getValueByAliases(row, ['developer', 'studio', 'creator']);
  const genreRaw = getValueByAliases(row, ['genre', 'genres']);
  const addedDateRaw = getValueByAliases(row, ['addeddate', 'dateadded', 'purchasedate']);

  const customFields: Record<string, string | number | boolean> = {};
  if (platform) customFields.platform = platform.slice(0, 80);
  if (releaseDateRaw) customFields.releaseDate = releaseDateRaw.slice(0, 64);
  if (addedDateRaw) customFields.addedDate = addedDateRaw.slice(0, 64);

  const genre = assignGenreFields(genreRaw, customFields);

  return {
    id: makeSafeId('imp'),
    familyId,
    ownerId,
    collectionType: 'games',
    title: title.slice(0, FIELD_LIMITS.title),
    subtitle: '',
    creator: developer.slice(0, FIELD_LIMITS.creator),
    publisher: publisher.slice(0, FIELD_LIMITS.publisher),
    releaseYear: extractYearFromDate(releaseDateRaw),
    barcode: getValueByAliases(row, ['barcode', 'upc']).slice(0, FIELD_LIMITS.barcode),
    format: platform.slice(0, FIELD_LIMITS.format),
    genre,
    condition: normalizeCondition(getValueByAliases(row, ['condition', 'grade'])),
    status: normalizeStatus(getValueByAliases(row, ['status'])),
    location: getValueByAliases(row, ['location', 'shelf']).slice(0, FIELD_LIMITS.location),
    purchasePrice: clampNumber(getValueByAliases(row, ['purchaseprice', 'price', 'cost']), 0, 10000000, 0),
    currentValue: clampNumber(getValueByAliases(row, ['currentvalue', 'value', 'myvalue']), 0, 10000000, 0),
    purchaseDate: parseDateToIso(addedDateRaw).slice(0, 32),
    rating: clampNumber(getValueByAliases(row, ['rating']), 0, 5, 0),
    coverUrl: sanitizeIncomingCover(getValueByAliases(row, ['coverurl', 'cover'])),
    notes: getValueByAliases(row, ['notes']).slice(0, FIELD_LIMITS.notes),
    quantity: Math.round(clampNumber(getValueByAliases(row, ['quantity', 'qty']), 1, 9999, 1)),
    tags: [],
    customFields,
    loanedTo: '',
    loanDate: '',
    loanDueDate: '',
    metadataSource: 'CLZ Games CSV',
  };
}

function normalizeClzMovieRow(
  row: Record<string, string>,
  familyId: string,
  ownerId: string
): CollectionItem | null {
  const title = getValueByAliases(row, ['title', 'movie']);
  if (!title) return null;

  const releaseDateRaw = getValueByAliases(row, ['releasedate', 'year']);
  const genresRaw = getValueByAliases(row, ['genres', 'genre']);
  const runtimeRaw = getValueByAliases(row, ['runtime', 'length', 'duration']);
  const runtimeNum = parseOptionalInt(runtimeRaw);
  const director = getValueByAliases(row, ['director', 'directors', 'creator']);
  const format = getValueByAliases(row, ['format', 'edition']);
  const distributor = getValueByAliases(row, ['distributor', 'studio', 'publisher']);
  const addedDateRaw = getValueByAliases(row, ['addeddate', 'dateadded', 'purchasedate']);

  const customFields: Record<string, string | number | boolean> = {};
  if (releaseDateRaw) customFields.releaseDate = releaseDateRaw.slice(0, 64);
  if (runtimeNum !== undefined) customFields.runtime = runtimeNum;
  if (addedDateRaw) customFields.addedDate = addedDateRaw.slice(0, 64);

  const genre = assignGenreFields(genresRaw, customFields);

  return {
    id: makeSafeId('imp'),
    familyId,
    ownerId,
    collectionType: 'movies',
    title: title.slice(0, FIELD_LIMITS.title),
    subtitle: '',
    creator: director.slice(0, FIELD_LIMITS.creator),
    publisher: distributor.slice(0, FIELD_LIMITS.publisher),
    releaseYear: extractYearFromDate(releaseDateRaw),
    barcode: getValueByAliases(row, ['barcode', 'upc']).slice(0, FIELD_LIMITS.barcode),
    format: format.slice(0, FIELD_LIMITS.format),
    genre,
    condition: normalizeCondition(getValueByAliases(row, ['condition', 'grade'])),
    status: normalizeStatus(getValueByAliases(row, ['status'])),
    location: getValueByAliases(row, ['location', 'shelf']).slice(0, FIELD_LIMITS.location),
    purchasePrice: clampNumber(getValueByAliases(row, ['purchaseprice', 'price', 'cost']), 0, 10000000, 0),
    currentValue: clampNumber(getValueByAliases(row, ['currentvalue', 'value', 'myvalue']), 0, 10000000, 0),
    purchaseDate: parseDateToIso(addedDateRaw).slice(0, 32),
    rating: clampNumber(getValueByAliases(row, ['rating']), 0, 5, 0),
    coverUrl: sanitizeIncomingCover(getValueByAliases(row, ['coverurl', 'cover'])),
    notes: getValueByAliases(row, ['notes']).slice(0, FIELD_LIMITS.notes),
    quantity: Math.round(clampNumber(getValueByAliases(row, ['quantity', 'qty']), 1, 9999, 1)),
    tags: [],
    customFields,
    loanedTo: '',
    loanDate: '',
    loanDueDate: '',
    metadataSource: 'CLZ Movies CSV',
  };
}

function normalizeClzComicRow(
  row: Record<string, string>,
  familyId: string,
  ownerId: string
): { item: CollectionItem | null; hasExplicitValuation: boolean } {
  const series = getValueByAliases(row, ['series', 'seriestitle', 'title']);
  if (!series) return { item: null, hasExplicitValuation: false };

  const issue = getValueByAliases(row, ['issue', 'issuenumber', 'no', 'num']);
  const variantDescription = getValueByAliases(row, ['variantdescription', 'variant', 'edition']);
  const publisher = getValueByAliases(row, ['publisher', 'imprint']);
  const releaseDateRaw = getValueByAliases(row, ['releasedate', 'coverdate', 'pubdate', 'year']);
  const format = getValueByAliases(row, ['format', 'binding', 'type']);
  const addedDateRaw = getValueByAliases(row, ['addeddate', 'dateadded', 'purchasedate', 'added']);
  const coverPriceNum = parseCurrency(getValueByAliases(row, ['coverprice', 'purchaseprice', 'price']));
  const covrPriceNum = parseCurrency(getValueByAliases(row, ['covrpricevalue', 'covrprice', 'guidevalue']));
  const myValueNum = parseCurrency(getValueByAliases(row, ['myvalue', 'personalvalue']));
  const valueNum = parseCurrency(getValueByAliases(row, ['value', 'currentvalue', 'marketvalue', 'estimatedvalue']));

  const title = (
    issue
      ? `${series} #${issue}`
      : variantDescription
        ? `${series} — ${variantDescription}`
        : series
  ).slice(0, FIELD_LIMITS.title);
  const releaseYear = extractYearFromDate(releaseDateRaw);
  const purchaseDate = parseDateToIso(addedDateRaw);

  const explicitValuation = valueNum ?? myValueNum ?? covrPriceNum;
  const currentValue = Math.min(10000000, Math.max(0, explicitValuation ?? coverPriceNum ?? 0));
  const purchasePrice = Math.min(10000000, Math.max(0, coverPriceNum ?? 0));

  const customFields: Record<string, string | number | boolean> = {
    series: series.slice(0, 240),
  };
  if (issue) customFields.issue = issue.slice(0, 80);
  if (variantDescription) customFields.variantDescription = variantDescription.slice(0, 240);
  if (releaseDateRaw) customFields.releaseDate = releaseDateRaw.slice(0, 64);
  if (addedDateRaw) customFields.addedDate = addedDateRaw.slice(0, 64);
  if (coverPriceNum !== undefined) customFields.coverPrice = Math.min(10000000, Math.max(0, coverPriceNum));
  if (covrPriceNum !== undefined) customFields.covrPriceValue = Math.min(10000000, Math.max(0, covrPriceNum));
  if (myValueNum !== undefined) customFields.myValue = Math.min(10000000, Math.max(0, myValueNum));
  if (valueNum !== undefined) customFields.clzValue = Math.min(10000000, Math.max(0, valueNum));

  const notesParts: string[] = [];
  if (releaseDateRaw && !purchaseDate && releaseDateRaw.length > 4) {
    notesParts.push(`Release Date: ${releaseDateRaw}`);
  }

  return {
    hasExplicitValuation: explicitValuation !== undefined,
    item: {
      id: makeSafeId('imp'),
      familyId,
      ownerId,
      collectionType: 'comics',
      title,
      subtitle: variantDescription.slice(0, FIELD_LIMITS.subtitle),
      creator: '',
      publisher: publisher.slice(0, FIELD_LIMITS.publisher),
      releaseYear,
      barcode: getValueByAliases(row, ['barcode', 'upc', 'isbn']).slice(0, FIELD_LIMITS.barcode),
      format: format.slice(0, FIELD_LIMITS.format),
      genre: getValueByAliases(row, ['genre']).slice(0, FIELD_LIMITS.genre),
      condition: normalizeCondition(getValueByAliases(row, ['condition', 'grade'])),
      status: normalizeStatus(getValueByAliases(row, ['status'])),
      location: getValueByAliases(row, ['location', 'box', 'storage']).slice(0, FIELD_LIMITS.location),
      purchasePrice,
      currentValue,
      purchaseDate: purchaseDate.slice(0, 32),
      rating: clampNumber(getValueByAliases(row, ['rating']), 0, 5, 0),
      coverUrl: sanitizeIncomingCover(getValueByAliases(row, ['coverurl', 'cover'])),
      notes: getValueByAliases(row, ['notes']).slice(0, FIELD_LIMITS.notes) || notesParts.join(' · '),
      quantity: Math.round(clampNumber(getValueByAliases(row, ['quantity', 'qty']), 1, 9999, 1)),
      tags: [],
      customFields,
      loanedTo: '',
      loanDate: '',
      loanDueDate: '',
      metadataSource: 'CLZ Comics CSV',
    },
  };
}

function normalizeImportedRow(
  row: Record<string, unknown>,
  familyId: string,
  ownerId: string
): CollectionItem {
  const rawTags = row.tags;
  const tags = Array.isArray(rawTags)
    ? rawTags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, FIELD_LIMITS.tagsMax)
    : String(rawTags || '')
        .split(/[;,]/)
        .map((t) => t.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, FIELD_LIMITS.tagsMax);

  const year = Number(row.releaseYear);
  const validYear = Number.isFinite(year) && year >= 0 && year <= 2100 ? Math.round(year) : undefined;

  const customFields: Record<string, string | number | boolean> = {};
  if (row.customFields && typeof row.customFields === 'object' && !Array.isArray(row.customFields)) {
    for (const [k, v] of Object.entries(row.customFields as Record<string, unknown>).slice(0, 20)) {
      const safeKey = k.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64);
      if (!safeKey) continue;
      if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
        customFields[safeKey] = v;
      } else {
        customFields[safeKey] = String(v ?? '').trim().slice(0, 240);
      }
    }
  }

  return {
    id: makeSafeId('imp'),
    familyId,
    ownerId,
    collectionType: normalizeCollectionType(row.collectionType),
    title: stripFormulaGuard(String(row.title || 'Untitled').trim()).slice(0, FIELD_LIMITS.title),
    subtitle: stripFormulaGuard(String(row.subtitle || '').trim()).slice(0, FIELD_LIMITS.subtitle),
    creator: stripFormulaGuard(String(row.creator || '').trim()).slice(0, FIELD_LIMITS.creator),
    publisher: stripFormulaGuard(String(row.publisher || '').trim()).slice(0, FIELD_LIMITS.publisher),
    releaseYear: validYear,
    barcode: stripFormulaGuard(String(row.barcode || '').trim()).slice(0, FIELD_LIMITS.barcode),
    format: stripFormulaGuard(String(row.format || '').trim()).slice(0, FIELD_LIMITS.format),
    genre: stripFormulaGuard(String(row.genre || '').trim()).slice(0, FIELD_LIMITS.genre),
    condition: normalizeCondition(row.condition),
    status: normalizeStatus(row.status),
    location: stripFormulaGuard(String(row.location || '').trim()).slice(0, FIELD_LIMITS.location),
    purchasePrice: clampNumber(row.purchasePrice, 0, 10000000, 0),
    currentValue: clampNumber(row.currentValue, 0, 10000000, 0),
    purchaseDate: stripFormulaGuard(String(row.purchaseDate || '').trim()).slice(0, 32),
    rating: clampNumber(row.rating, 0, 5, 0),
    coverUrl: sanitizeIncomingCover(row.coverUrl),
    notes: stripFormulaGuard(String(row.notes || '').trim()).slice(0, FIELD_LIMITS.notes),
    quantity: Math.round(clampNumber(row.quantity, 1, 9999, 1)),
    tags,
    customFields,
    loanedTo: stripFormulaGuard(String(row.loanedTo || '').trim()).slice(0, FIELD_LIMITS.loanedTo),
    loanDate: stripFormulaGuard(String(row.loanDate || '').trim()).slice(0, 32),
    loanDueDate: stripFormulaGuard(String(row.loanDueDate || '').trim()).slice(0, 32),
    metadataSource: stripFormulaGuard(String(row.metadataSource || 'Import').trim()).slice(0, FIELD_LIMITS.metadataSource),
  };
}

function finalizeResult(
  format: DetectedImportFormat,
  formatLabel: string,
  items: CollectionItem[],
  customFieldDefs: CustomFieldDef[],
  skippedRows: number,
  hasValuationColumnsPopulated: boolean,
  existingItems: CollectionItem[]
): ImportParseResult {
  const dupes = classifyImportDuplicates(items, existingItems);
  let totalCoverPrice = 0;
  let totalEstimatedValue = 0;

  for (const item of items) {
    totalCoverPrice += item.purchasePrice || 0;
    totalEstimatedValue += item.currentValue || 0;
  }

  return {
    format,
    formatLabel,
    items,
    customFieldDefs,
    skippedRows,
    inFileDuplicateCount: dupes.inFileDuplicateCount,
    existingDuplicateCount: dupes.existingDuplicateCount,
    duplicateIds: dupes.duplicateIds,
    inFileDuplicateIds: dupes.inFileDuplicateIds,
    matchedExistingById: dupes.matchedExistingById,
    matchedExistingItems: dupes.matchedExistingItems,
    valuationChangeCount: dupes.valuationChangeCount,
    totalCoverPrice: Math.round(totalCoverPrice * 100) / 100,
    totalEstimatedValue: Math.round(totalEstimatedValue * 100) / 100,
    hasValuationColumnsPopulated,
  };
}

export function parseImportFileDetailed(
  rawText: string,
  filename: string,
  familyId: string,
  ownerId: string,
  existingItems: CollectionItem[] = []
): ImportParseResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return finalizeResult('cache_csv', 'Empty File', [], [], 0, false, existingItems);
  }

  if (filename.toLowerCase().endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    const rawDefs = Array.isArray(parsed?.customFieldDefs) ? parsed.customFieldDefs : [];
    const validDefs: CustomFieldDef[] = rawDefs
      .filter((d: unknown): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
      .slice(0, 40)
      .map((d: Record<string, unknown>) => ({
        id: String(d.id || makeSafeId('cf')).slice(0, 128),
        familyId,
        ownerId,
        collectionType:
          d.collectionType === 'all' ||
          d.collectionType === 'books' ||
          d.collectionType === 'movies' ||
          d.collectionType === 'comics' ||
          d.collectionType === 'music' ||
          d.collectionType === 'games'
            ? d.collectionType
            : 'all',
        label: String(d.label || '').trim().slice(0, 80),
        fieldKey: String(d.fieldKey || '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64),
        fieldType:
          d.fieldType === 'text' ||
          d.fieldType === 'number' ||
          d.fieldType === 'date' ||
          d.fieldType === 'select' ||
          d.fieldType === 'boolean'
            ? d.fieldType
            : 'text',
        options: Array.isArray(d.options) ? d.options.map(String).slice(0, 20) : [],
      }))
      .filter((d: CustomFieldDef) => Boolean(d.label && d.fieldKey));

    const validRows = list.filter((row: unknown): row is Record<string, unknown> =>
      Boolean(row && typeof row === 'object' && String((row as Record<string, unknown>).title || '').trim())
    );
    const skipped = Math.max(0, list.length - validRows.length);
    const items = validRows
      .slice(0, MAX_IMPORT_ROWS)
      .map((row: Record<string, unknown>) => normalizeImportedRow(row, familyId, ownerId));

    return finalizeResult('cache_json', 'Cache JSON Backup', items, validDefs, skipped, true, existingItems);
  }

  const records = parseCsvRecords(trimmed);
  if (records.length < 2) {
    return finalizeResult('generic_csv', 'CSV', [], [], 0, false, existingItems);
  }

  const rawHeaders = records[0];
  const normHeaders = rawHeaders.map(normalizeHeaderKey);
  const headerSet = new Set(normHeaders);
  const clzNormHeaders = rawHeaders.map(normalizeClzItemHeaderKey);
  const clzHeaderSet = new Set(clzNormHeaders);

  const isCacheCsv = headerSet.has('collectiontype') && headerSet.has('title');
  const isClzComics =
    !isCacheCsv &&
    clzHeaderSet.has('series') &&
    (clzHeaderSet.has('issue') ||
      clzHeaderSet.has('variantdescription') ||
      clzHeaderSet.has('edition') ||
      clzHeaderSet.has('coverprice') ||
      clzHeaderSet.has('covrpricevalue'));
  const isClzMusic =
    !isCacheCsv &&
    headerSet.has('artist') &&
    (headerSet.has('artistsort') ||
      headerSet.has('discs') ||
      headerSet.has('tracks') ||
      headerSet.has('label'));
  const isClzBooks =
    !isCacheCsv &&
    headerSet.has('author') &&
    (headerSet.has('isbn') || headerSet.has('pages') || headerSet.has('publicationdate'));
  const isClzGames =
    !isCacheCsv &&
    headerSet.has('platform') &&
    headerSet.has('title') &&
    (headerSet.has('developer') || headerSet.has('publisher'));
  const isClzMovies =
    !isCacheCsv &&
    headerSet.has('title') &&
    (headerSet.has('runtime') ||
      headerSet.has('director') ||
      headerSet.has('distributor') ||
      headerSet.has('genres'));

  const buildNormRow = (vals: string[], headers = normHeaders): Record<string, string> => {
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) row[h] = vals[idx] ?? '';
    });
    return row;
  };

  if (isClzComics) {
    const items: CollectionItem[] = [];
    let skipped = 0;
    let hasExplicitValuation = false;
    const limit = Math.min(records.length, MAX_IMPORT_ROWS + 1);

    for (let i = 1; i < limit; i++) {
      const parsed = normalizeClzComicRow(
        buildNormRow(records[i], clzNormHeaders),
        familyId,
        ownerId
      );
      if (parsed.item) {
        items.push(parsed.item);
        if (parsed.hasExplicitValuation) hasExplicitValuation = true;
      } else {
        skipped++;
      }
    }

    return finalizeResult(
      'clz_comics_csv',
      'CLZ Comics CSV',
      items,
      buildClzCustomFieldDefs(familyId, ownerId),
      skipped,
      hasExplicitValuation,
      existingItems
    );
  }

  if (isClzMusic) {
    const items: CollectionItem[] = [];
    let skipped = 0;
    const limit = Math.min(records.length, MAX_IMPORT_ROWS + 1);
    for (let i = 1; i < limit; i++) {
      const item = normalizeClzMusicRow(buildNormRow(records[i]), familyId, ownerId);
      if (item) items.push(item);
      else skipped++;
    }
    return finalizeResult(
      'clz_music_csv',
      'CLZ Music CSV',
      items,
      buildScopedFieldDefs('music', 'clz_music', CLZ_MUSIC_FIELD_DEFS, familyId, ownerId),
      skipped,
      true,
      existingItems
    );
  }

  if (isClzBooks) {
    const items: CollectionItem[] = [];
    let skipped = 0;
    const limit = Math.min(records.length, MAX_IMPORT_ROWS + 1);
    for (let i = 1; i < limit; i++) {
      const item = normalizeClzBookRow(buildNormRow(records[i]), familyId, ownerId);
      if (item) items.push(item);
      else skipped++;
    }
    return finalizeResult(
      'clz_books_csv',
      'CLZ Books CSV',
      items,
      buildScopedFieldDefs('books', 'clz_books', CLZ_BOOKS_FIELD_DEFS, familyId, ownerId),
      skipped,
      true,
      existingItems
    );
  }

  if (isClzGames) {
    const items: CollectionItem[] = [];
    let skipped = 0;
    const limit = Math.min(records.length, MAX_IMPORT_ROWS + 1);
    for (let i = 1; i < limit; i++) {
      const item = normalizeClzGameRow(buildNormRow(records[i]), familyId, ownerId);
      if (item) items.push(item);
      else skipped++;
    }
    return finalizeResult(
      'clz_games_csv',
      'CLZ Games CSV',
      items,
      buildScopedFieldDefs('games', 'clz_games', CLZ_GAMES_FIELD_DEFS, familyId, ownerId),
      skipped,
      true,
      existingItems
    );
  }

  if (isClzMovies) {
    const items: CollectionItem[] = [];
    let skipped = 0;
    const limit = Math.min(records.length, MAX_IMPORT_ROWS + 1);
    for (let i = 1; i < limit; i++) {
      const item = normalizeClzMovieRow(buildNormRow(records[i]), familyId, ownerId);
      if (item) items.push(item);
      else skipped++;
    }
    return finalizeResult(
      'clz_movies_csv',
      'CLZ Movies CSV',
      items,
      buildScopedFieldDefs('movies', 'clz_movies', CLZ_MOVIES_FIELD_DEFS, familyId, ownerId),
      skipped,
      true,
      existingItems
    );
  }

  const items: CollectionItem[] = [];
  let skipped = 0;
  const limit = Math.min(records.length, MAX_IMPORT_ROWS + 1);

  for (let i = 1; i < limit; i++) {
    const vals = records[i];
    const rawRow: Record<string, unknown> = {};
    const normRow: Record<string, string> = {};
    rawHeaders.forEach((h, idx) => {
      rawRow[h.trim()] = vals[idx] ?? '';
      const nh = normHeaders[idx];
      if (nh) normRow[nh] = vals[idx] ?? '';
    });

    const title =
      String(rawRow.title || '').trim() ||
      getValueByAliases(normRow, ['title', 'name', 'series']);
    if (!title) {
      skipped++;
      continue;
    }

    const mappedRow: Record<string, unknown> = isCacheCsv
      ? rawRow
      : {
          collectionType: getValueByAliases(normRow, ['collectiontype', 'category', 'media', 'type']) || 'books',
          title,
          subtitle: getValueByAliases(normRow, ['subtitle', 'edition', 'variant']),
          creator: getValueByAliases(normRow, ['creator', 'author', 'director', 'artist', 'developer']),
          publisher: getValueByAliases(normRow, ['publisher', 'studio', 'label']),
          releaseYear: extractYearFromDate(getValueByAliases(normRow, ['releaseyear', 'releasedate', 'year'])),
          barcode: getValueByAliases(normRow, ['barcode', 'isbn', 'upc', 'ean']),
          format: getValueByAliases(normRow, ['format']),
          genre: getValueByAliases(normRow, ['genre']),
          condition: getValueByAliases(normRow, ['condition', 'grade']),
          status: getValueByAliases(normRow, ['status']),
          location: getValueByAliases(normRow, ['location', 'shelf', 'box']),
          purchasePrice: getValueByAliases(normRow, ['purchaseprice', 'coverprice', 'price', 'cost']),
          currentValue: getValueByAliases(normRow, ['currentvalue', 'value', 'myvalue', 'estimatedvalue']),
          purchaseDate: parseDateToIso(getValueByAliases(normRow, ['purchasedate', 'addeddate'])),
          rating: getValueByAliases(normRow, ['rating']),
          quantity: getValueByAliases(normRow, ['quantity', 'qty']),
          tags: getValueByAliases(normRow, ['tags']),
          notes: getValueByAliases(normRow, ['notes', 'comments']),
          coverUrl: getValueByAliases(normRow, ['coverurl', 'cover']),
          metadataSource: 'CSV Import',
        };

    items.push(normalizeImportedRow(mappedRow, familyId, ownerId));
  }

  return finalizeResult(
    isCacheCsv ? 'cache_csv' : 'generic_csv',
    isCacheCsv ? 'Cache CSV' : 'CSV Spreadsheet',
    items,
    [],
    skipped,
    true,
    existingItems
  );
}

export function parseImportFile(
  rawText: string,
  filename: string,
  familyId: string,
  ownerId: string
): CollectionItem[] {
  return parseImportFileDetailed(rawText, filename, familyId, ownerId).items;
}
