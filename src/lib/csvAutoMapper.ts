import {
  CollectionItem,
  CollectionType,
  ConditionGrade,
  CustomFieldDef,
  FIELD_LIMITS,
  ItemStatus,
  makeSafeId,
} from '../types';
import {
  classifyImportDuplicates,
  DetectedImportFormat,
  ImportParseResult,
  normalizeClzItemHeaderKey,
  parseCsvRecords,
  parseImportFileDetailed,
} from './exportImport';

export type CoreMappedField = 'title' | 'creator' | 'barcode' | 'format' | 'condition';
export type SecondaryMappedField =
  | 'issue'
  | 'variant'
  | 'publisher'
  | 'releaseYear'
  | 'genre'
  | 'purchasePrice'
  | 'currentValue'
  | 'purchaseDate'
  | 'location'
  | 'notes'
  | 'quantity';

export type MappableField = CoreMappedField | SecondaryMappedField;
export type MatchConfidence = 'high' | 'medium' | 'heuristic' | 'none';

export interface FieldDefinition {
  key: MappableField;
  label: string;
  core: boolean;
  description: string;
}

export interface FieldMatchInfo {
  field: MappableField;
  columnIndex: number | null;
  columnName: string | null;
  confidence: MatchConfidence;
  reason: string;
  samples: string[];
}

export interface CsvSchemaAnalysis {
  kind: 'csv' | 'json' | 'empty';
  detectedFormat: DetectedImportFormat;
  formatLabel: string;
  isStructuredPreset: boolean;
  headers: string[];
  rowCount: number;
  columnSamples: string[][];
  detectedCollectionType: CollectionType;
  mapping: Record<MappableField, number | null>;
  diagnostics: Record<MappableField, FieldMatchInfo>;
}

export const CORE_FIELDS: FieldDefinition[] = [
  { key: 'title', label: 'Title', core: true, description: 'Item title or comic series name' },
  { key: 'creator', label: 'Creator', core: true, description: 'Author, writer, artist, director, or developer' },
  { key: 'barcode', label: 'Barcode / ISBN', core: true, description: 'ISBN-10/13, UPC, EAN, or SKU' },
  { key: 'format', label: 'Format', core: true, description: 'Hardcover, Comic, TPB, Blu-ray, Vinyl, Platform' },
  { key: 'condition', label: 'Condition', core: true, description: 'Mint, NM, VF, Very Good, Good, Fair, Poor, or CGC grade' },
];

export const SECONDARY_FIELDS: FieldDefinition[] = [
  { key: 'issue', label: 'Issue #', core: false, description: 'Comic issue number (combined with Title)' },
  { key: 'variant', label: 'Variant / Edition', core: false, description: 'Cover variant or edition subtitle' },
  { key: 'publisher', label: 'Publisher / Label', core: false, description: 'Publisher, imprint, studio, or record label' },
  { key: 'releaseYear', label: 'Release Date / Year', core: false, description: 'Publication or release year/date' },
  { key: 'genre', label: 'Genre', core: false, description: 'Category or pipe-delimited genres' },
  { key: 'purchasePrice', label: 'Cover / Purchase Price', core: false, description: 'Original cover or purchase price' },
  { key: 'currentValue', label: 'Current / Guide Value', core: false, description: 'Estimated market or guide value' },
  { key: 'purchaseDate', label: 'Added / Purchase Date', core: false, description: 'Date acquired or added to catalog' },
  { key: 'location', label: 'Location / Box', core: false, description: 'Shelf, room, or comic storage box' },
  { key: 'notes', label: 'Notes', core: false, description: 'Personal notes or comments' },
  { key: 'quantity', label: 'Quantity', core: false, description: 'Copy count' },
];

export const ALL_MAPPABLE_FIELDS: FieldDefinition[] = [...CORE_FIELDS, ...SECONDARY_FIELDS];

const MAX_IMPORT_ROWS = 10000;

const HEADER_ALIASES: Record<MappableField, { exact: string[]; partial: string[] }> = {
  title: {
    exact: ['title', 'series', 'name', 'itemtitle', 'booktitle', 'comictitle', 'seriestitle', 'album', 'albumtitle', 'movie', 'game'],
    partial: ['title', 'series', 'bookname', 'comicname', 'itemname'],
  },
  creator: {
    exact: ['creator', 'author', 'authors', 'writer', 'writers', 'artist', 'artists', 'director', 'directors', 'developer', 'penciller', 'illustrator', 'authorlf', 'additionalauthors'],
    partial: ['author', 'writer', 'artist', 'creator', 'director', 'developer', 'penciller', 'illustrat'],
  },
  barcode: {
    exact: ['barcode', 'isbn', 'isbn13', 'isbn10', 'upc', 'ean', 'gtin', 'asin', 'sku', 'catalognumber', 'catalog'],
    partial: ['isbn', 'barcode', 'upc', 'ean', 'gtin', 'asin'],
  },
  format: {
    exact: ['format', 'binding', 'covertype', 'editiontype', 'mediatype', 'media', 'platform', 'carrier', 'packaging'],
    partial: ['format', 'binding', 'platform', 'carrier', 'mediatype'],
  },
  condition: {
    exact: ['condition', 'grade', 'cgcgrade', 'cbcsgrade', 'quality', 'itemcondition', 'bookcondition', 'comicgrade', 'state'],
    partial: ['condition', 'grade', 'quality'],
  },
  issue: {
    exact: ['issue', 'issuenumber', 'issueno', 'issueid', 'num', 'no', 'number'],
    partial: ['issue'],
  },
  variant: {
    exact: ['variantdescription', 'variant', 'subtitle', 'edition', 'covervariant', 'printing', 'sub'],
    partial: ['variant', 'subtitle', 'edition'],
  },
  publisher: {
    exact: ['publisher', 'imprint', 'label', 'studio', 'distributor', 'company'],
    partial: ['publish', 'imprint', 'distributor', 'studio', 'label'],
  },
  releaseYear: {
    exact: ['releaseyear', 'releasedate', 'publicationdate', 'pubdate', 'coverdate', 'year', 'yearpublished', 'originalpublicationyear', 'datepublished'],
    partial: ['releasedate', 'pubdate', 'publicationdate', 'year', 'coverdate'],
  },
  genre: {
    exact: ['genre', 'genres', 'category', 'categories', 'subject', 'subjects', 'bookshelves'],
    partial: ['genre', 'category', 'subject'],
  },
  purchasePrice: {
    exact: ['purchaseprice', 'coverprice', 'price', 'cost', 'paid', 'amountpaid', 'msrp', 'listprice'],
    partial: ['coverprice', 'purchaseprice', 'cost', 'paid', 'price'],
  },
  currentValue: {
    exact: ['currentvalue', 'value', 'myvalue', 'covrpricevalue', 'covrprice', 'guidevalue', 'marketvalue', 'estimatedvalue', 'fmv'],
    partial: ['currentvalue', 'guidevalue', 'marketvalue', 'myvalue', 'covrprice', 'estimatedvalue'],
  },
  purchaseDate: {
    exact: ['purchasedate', 'addeddate', 'dateadded', 'added', 'dateread', 'acquired', 'dateacquired'],
    partial: ['addeddate', 'dateadded', 'purchasedate', 'acquired'],
  },
  location: {
    exact: ['location', 'box', 'storage', 'storagebox', 'shelf', 'room', 'bin', 'position'],
    partial: ['location', 'storage', 'shelf', 'box'],
  },
  notes: {
    exact: ['notes', 'comments', 'comment', 'description', 'myreview', 'review', 'summary'],
    partial: ['note', 'comment', 'review'],
  },
  quantity: {
    exact: ['quantity', 'qty', 'copies', 'count', 'ownedcopies'],
    partial: ['quantity', 'qty', 'copies'],
  },
};

const FORMAT_VOCAB = new Set([
  'comic', 'single issue', 'floppy', 'squarebound', 'trade paperback', 'tpb',
  'graphic novel', 'gn', 'omnibus', 'hardcover', 'hc', 'paperback', 'pb',
  'mass market paperback', 'softcover', 'board book', 'ebook', 'e-book',
  'kindle', 'kindle edition', 'audiobook', 'audio cd', 'cd', 'vinyl', 'lp',
  '2xlp', 'sacd', 'cassette', 'dvd', 'blu-ray', 'bluray', '4k', '4k uhd',
  'uhd', 'vhs', 'steelbook', 'slab', 'cgc', 'graded', 'ps5', 'ps4', 'ps3',
  'playstation', 'playstation 4', 'playstation 5', 'xbox', 'xbox 360',
  'xbox one', 'xbox series x', 'switch', 'nintendo switch', 'pc', 'digital',
  'magazine', 'annual', 'special', 'one-shot', 'digest', 'manga',
]);

const CONDITION_VOCAB = new Set([
  'mint', 'm', 'gem mint', 'gm', 'near mint', 'nm', 'nm+', 'nm-', 'nm/m',
  'very fine', 'vf', 'vf+', 'vf-', 'vf/nm', 'fine', 'fn', 'fn+', 'fn-',
  'fn/vf', 'very good', 'vg', 'vg+', 'vg-', 'vg/fn', 'good', 'gd', 'g',
  'g+', 'g-', 'gd/vg', 'fair', 'fr', 'fr/gd', 'poor', 'pr', 'p',
  'like new', 'as new', 'brand new', 'new', 'acceptable', 'reading copy',
  'used', 'sealed', 'unread',
]);

const MONTH_MAP: Record<string, string> = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
  aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
};

function normHeader(h: string): string {
  return h.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function stripFormulaGuard(val: string): string {
  return /^'[=+\-@\t\r]/.test(val) ? val.slice(1) : val;
}

function looksLikeBarcode(raw: string): boolean {
  const cleaned = raw.replace(/[\s\-="']/g, '');
  if (!cleaned) return false;
  if (/^97[89]\d{10}$/.test(cleaned)) return true; // ISBN-13
  if (/^\d{9}[\dXx]$/.test(cleaned)) return true; // ISBN-10
  if (/^\d{12,14}$/.test(cleaned)) return true; // UPC/EAN/GTIN
  if (/^B0[A-Z0-9]{8}$/i.test(cleaned)) return true; // ASIN
  return false;
}

function looksLikeFormat(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s || s.length > 40) return false;
  if (FORMAT_VOCAB.has(s)) return true;
  return /\b(hardcover|paperback|comic|tpb|omnibus|graphic novel|blu-?ray|dvd|vinyl|cassette|switch|playstation|xbox|ebook|kindle|audiobook|squarebound|edition)\b/.test(s);
}

function looksLikeCondition(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s || s.length > 28) return false;
  if (CONDITION_VOCAB.has(s)) return true;
  // Require decimal notation for numeric CGC/CBCS comic grades (e.g., 9.8, 9.4, 8.0, 0.5)
  // so plain integer counts like Tracks=10 or Discs=1 are not misclassified
  if (/^(10\.0|[0-9]\.[024568])$/.test(s)) return true;
  return /\b(near mint|very fine|very good|mint|fair|poor|like new|acceptable)\b/.test(s);
}

export function normalizeSmartCondition(raw: unknown): ConditionGrade {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 'very_good';

  // Exact numeric CGC/CBCS grade mapping
  const numMatch = s.match(/^(10(?:\.0)?|[0-9]\.[0-9])$/);
  if (numMatch) {
    const g = Number(numMatch[1]);
    if (g >= 9.9) return 'mint';
    if (g >= 9.0) return 'near_mint';
    if (g >= 4.0) return 'very_good';
    if (g >= 2.0) return 'good';
    if (g >= 1.0) return 'fair';
    return 'poor';
  }

  const compact = s.replace(/[\s_]+/g, ' ').trim();
  if (compact === 'mint' || compact === 'm' || compact === 'gem mint' || compact === 'gm' || compact === 'brand new' || compact === 'sealed') {
    return 'mint';
  }
  if (compact.includes('near mint') || compact === 'like new' || compact === 'as new' || /^nm([+\-]|\/m)?$/.test(compact)) {
    return 'near_mint';
  }
  if (
    compact.includes('very good') ||
    compact.includes('very fine') ||
    compact.includes('fine') ||
    /^vf([+\-]|\/nm)?$/.test(compact) ||
    /^fn([+\-]|\/vf)?$/.test(compact) ||
    /^vg([+\-]|\/fn)?$/.test(compact)
  ) {
    return 'very_good';
  }
  if (compact.includes('good') || compact === 'acceptable' || /^gd([+\-]|\/vg)?$/.test(compact) || /^g[+\-]?$/.test(compact)) {
    return 'good';
  }
  if (compact.includes('fair') || /^fr(\/gd)?$/.test(compact)) {
    return 'fair';
  }
  if (compact.includes('poor') || compact === 'reading copy' || /^pr?$/.test(compact)) {
    return 'poor';
  }
  return 'very_good';
}

function normalizeStatus(raw: unknown): ItemStatus {
  const val = String(raw || '').toLowerCase().trim();
  if (val === 'owned' || val === 'wishlist' || val === 'ordered' || val === 'sold') return val;
  return 'owned';
}

function parseCurrency(raw: string): number | undefined {
  const cleaned = stripFormulaGuard(raw.trim()).replace(/[$€£¥,\s]/g, '');
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
}

function extractYear(raw: string): number | undefined {
  const m = raw.trim().match(/\b(1[89]\d{2}|20\d{2}|2100)\b/);
  return m ? Number(m[1]) : undefined;
}

function parseDateToIso(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const mdy = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdy) {
    const m = MONTH_MAP[mdy[1].toLowerCase()];
    if (m) return `${mdy[3]}-${m}-${mdy[2].padStart(2, '0')}`;
  }
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) return `${slash[3]}-${slash[1].padStart(2, '0')}-${slash[2].padStart(2, '0')}`;
  const my = s.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (my) {
    const m = MONTH_MAP[my[1].toLowerCase()];
    if (m) return `${my[2]}-${m}-01`;
  }
  return '';
}

function emptyMapping(): Record<MappableField, number | null> {
  return {
    title: null,
    creator: null,
    barcode: null,
    format: null,
    condition: null,
    issue: null,
    variant: null,
    publisher: null,
    releaseYear: null,
    genre: null,
    purchasePrice: null,
    currentValue: null,
    purchaseDate: null,
    location: null,
    notes: null,
    quantity: null,
  };
}

function detectFormatFromHeaders(headers: string[]): {
  format: DetectedImportFormat;
  label: string;
  isStructuredPreset: boolean;
  collectionType: CollectionType;
} {
  const set = new Set(headers.map(normHeader));
  const clzSet = new Set(headers.map(normalizeClzItemHeaderKey));
  if (set.has('collectiontype') && set.has('title')) {
    return { format: 'cache_csv', label: 'Cache CSV', isStructuredPreset: true, collectionType: 'books' };
  }
  if (
    clzSet.has('series') &&
    (clzSet.has('issue') ||
      clzSet.has('variantdescription') ||
      clzSet.has('edition') ||
      clzSet.has('coverprice') ||
      clzSet.has('covrpricevalue'))
  ) {
    return { format: 'clz_comics_csv', label: 'CLZ Comics CSV', isStructuredPreset: true, collectionType: 'comics' };
  }
  if (set.has('artist') && (set.has('artistsort') || set.has('discs') || set.has('tracks') || set.has('label'))) {
    return { format: 'clz_music_csv', label: 'CLZ Music CSV', isStructuredPreset: true, collectionType: 'music' };
  }
  if (set.has('author') && (set.has('isbn') || set.has('pages') || set.has('publicationdate'))) {
    return { format: 'clz_books_csv', label: 'CLZ Books CSV', isStructuredPreset: true, collectionType: 'books' };
  }
  if (set.has('platform') && set.has('title') && (set.has('developer') || set.has('publisher'))) {
    return { format: 'clz_games_csv', label: 'CLZ Games CSV', isStructuredPreset: true, collectionType: 'games' };
  }
  if (set.has('title') && (set.has('runtime') || set.has('director') || set.has('distributor') || set.has('genres'))) {
    return { format: 'clz_movies_csv', label: 'CLZ Movies CSV', isStructuredPreset: true, collectionType: 'movies' };
  }
  return { format: 'generic_csv', label: 'Custom CSV', isStructuredPreset: false, collectionType: 'books' };
}

function inferCollectionTypeFromContent(
  headers: string[],
  sampleRows: string[][],
  filename: string
): CollectionType {
  const joinedHeaders = headers.map(normHeader).join(' ');
  const nameLower = filename.toLowerCase();
  const sampleText = sampleRows.slice(0, 15).flat().join(' ').toLowerCase();

  let comicScore = 0;
  let bookScore = 0;
  let musicScore = 0;
  let gameScore = 0;
  let movieScore = 0;

  if (/\b(comic|issue|variant|covrprice|cgc|cbcs|slab|marvel|dc comics|image comics)\b/.test(joinedHeaders + ' ' + nameLower)) comicScore += 4;
  if (/\b(book|author|isbn|pages|hardcover|goodreads|calibre|publication)\b/.test(joinedHeaders + ' ' + nameLower)) bookScore += 4;
  if (/\b(album|artist|track|disc|vinyl|label|music)\b/.test(joinedHeaders + ' ' + nameLower)) musicScore += 4;
  if (/\b(game|platform|developer|console|ps4|ps5|xbox|switch)\b/.test(joinedHeaders + ' ' + nameLower)) gameScore += 4;
  if (/\b(movie|film|director|runtime|distributor|bluray|dvd)\b/.test(joinedHeaders + ' ' + nameLower)) movieScore += 4;

  if (/\b(issue|variant|series|coverprice)\b/.test(joinedHeaders)) comicScore += 3;
  if (/\b(comic|squarebound|graphic novel|tpb|trade paperback|marvel|dc comics|image comics|dark horse)\b/.test(sampleText)) comicScore += 2;
  if (/\b(hardcover|paperback|kindle|audiobook|978\d{10}|979\d{10})\b/.test(sampleText)) bookScore += 2;

  const scores: Array<[CollectionType, number]> = [
    ['comics', comicScore],
    ['books', bookScore],
    ['music', musicScore],
    ['games', gameScore],
    ['movies', movieScore],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return scores[0][1] > 0 ? scores[0][0] : 'books';
}

function collectColumnSamples(sampleRows: string[][], colCount: number): string[][] {
  const out: string[][] = Array.from({ length: colCount }, () => []);
  for (const row of sampleRows) {
    for (let c = 0; c < colCount; c++) {
      if (out[c].length >= 3) continue;
      const val = stripFormulaGuard(String(row[c] ?? '')).trim();
      if (val && !out[c].includes(val)) out[c].push(val);
    }
  }
  return out;
}

function scoreHeaderMatch(
  field: MappableField,
  header: string,
  columnValues: string[]
): { score: number; confidence: MatchConfidence; reason: string } {
  const norm = normHeader(header);
  const clzNorm = normalizeClzItemHeaderKey(header);
  const aliases = HEADER_ALIASES[field];

  if (aliases.exact.includes(norm) || aliases.exact.includes(clzNorm)) {
    return { score: 100, confidence: 'high', reason: `Matched header "${header}"` };
  }
  for (const partial of aliases.partial) {
    if (norm && (norm.includes(partial) || clzNorm.includes(partial))) {
      // Avoid matching "Cover Price" or "CovrPrice Value" as format/title
      if (field === 'title' && (norm.includes('price') || norm.includes('date'))) continue;
      if (field === 'format' && norm.includes('date')) continue;
      return { score: 75, confidence: 'medium', reason: `Header contains "${partial}"` };
    }
  }

  // Content-based heuristic fallback when header names are ambiguous or custom
  const nonEmpty = columnValues.filter((v) => v.length > 0);
  if (nonEmpty.length === 0) return { score: 0, confidence: 'none', reason: 'Empty column' };

  const blockedForHeuristics = /^(tracks?|discs?|pages?|runtime|length|duration|qty|quantity|count|year|date|price|cost|value|issue|id|num|no|sort|title|series|author|artist|director|developer|publisher|label|distributor|genre|genres)$/;
  if (blockedForHeuristics.test(norm)) {
    return { score: 0, confidence: 'none', reason: 'Not detected' };
  }

  if (field === 'barcode') {
    const matches = nonEmpty.filter(looksLikeBarcode).length;
    if (matches / nonEmpty.length >= 0.5) {
      return { score: 65, confidence: 'heuristic', reason: 'Detected ISBN / UPC barcode pattern' };
    }
  }

  if (field === 'condition') {
    const matches = nonEmpty.filter(looksLikeCondition).length;
    if (matches / nonEmpty.length >= 0.5) {
      return { score: 62, confidence: 'heuristic', reason: 'Detected condition / grade values' };
    }
  }

  if (field === 'format') {
    const matches = nonEmpty.filter(looksLikeFormat).length;
    if (matches / nonEmpty.length >= 0.5) {
      return { score: 60, confidence: 'heuristic', reason: 'Detected media format terms' };
    }
  }

  return { score: 0, confidence: 'none', reason: 'Not detected' };
}

export function buildDiagnosticsForMapping(
  headers: string[],
  columnSamples: string[][],
  mapping: Record<MappableField, number | null>,
  sampleRows: string[][],
  detectedFormat: DetectedImportFormat
): Record<MappableField, FieldMatchInfo> {
  const out = {} as Record<MappableField, FieldMatchInfo>;
  for (const def of ALL_MAPPABLE_FIELDS) {
    const idx = mapping[def.key];
    if (idx === null || idx < 0 || idx >= headers.length) {
      out[def.key] = {
        field: def.key,
        columnIndex: null,
        columnName: null,
        confidence: 'none',
        reason: 'Not detected in file',
        samples: [],
      };
      continue;
    }

    const colValues = sampleRows.map((r) => stripFormulaGuard(String(r[idx] ?? '')).trim());
    const scored = scoreHeaderMatch(def.key, headers[idx], colValues);
    let reason = scored.reason;
    if (def.key === 'title' && detectedFormat === 'clz_comics_csv' && mapping.issue !== null) {
      reason = `Series combined with "${headers[mapping.issue]}"`;
    } else if (scored.confidence === 'none') {
      reason = `Mapped to "${headers[idx]}"`;
    }

    out[def.key] = {
      field: def.key,
      columnIndex: idx,
      columnName: headers[idx],
      confidence: scored.confidence === 'none' ? 'medium' : scored.confidence,
      reason,
      samples: columnSamples[idx] || [],
    };
  }
  return out;
}

export function analyzeImportFile(rawText: string, filename: string): CsvSchemaAnalysis {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    const mapping = emptyMapping();
    return {
      kind: 'empty',
      detectedFormat: 'cache_csv',
      formatLabel: 'Empty File',
      isStructuredPreset: false,
      headers: [],
      rowCount: 0,
      columnSamples: [],
      detectedCollectionType: 'books',
      mapping,
      diagnostics: buildDiagnosticsForMapping([], [], mapping, [], 'cache_csv'),
    };
  }

  if (filename.toLowerCase().endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    const mapping = emptyMapping();
    const jsonHeaders = ['title', 'creator', 'barcode', 'format', 'condition'];
    jsonHeaders.forEach((_, idx) => {
      const k = jsonHeaders[idx] as CoreMappedField;
      mapping[k] = idx;
    });
    const sampleRows = list.slice(0, 20).map((row: Record<string, unknown>) =>
      jsonHeaders.map((h) => String(row?.[h] ?? ''))
    );
    const samples = collectColumnSamples(sampleRows, jsonHeaders.length);
    return {
      kind: 'json',
      detectedFormat: 'cache_json',
      formatLabel: 'Cache JSON Backup',
      isStructuredPreset: true,
      headers: jsonHeaders,
      rowCount: list.length,
      columnSamples: samples,
      detectedCollectionType: 'books',
      mapping,
      diagnostics: buildDiagnosticsForMapping(jsonHeaders, samples, mapping, sampleRows, 'cache_json'),
    };
  }

  const records = parseCsvRecords(trimmed);
  if (records.length < 2) {
    const headers = records[0]?.map((h) => h.trim()) || [];
    const mapping = emptyMapping();
    return {
      kind: 'empty',
      detectedFormat: 'generic_csv',
      formatLabel: 'CSV',
      isStructuredPreset: false,
      headers,
      rowCount: 0,
      columnSamples: [],
      detectedCollectionType: 'books',
      mapping,
      diagnostics: buildDiagnosticsForMapping(headers, [], mapping, [], 'generic_csv'),
    };
  }

  const headers = records[0].map((h) => h.replace(/^\uFEFF/, '').trim());
  const sampleRows = records.slice(1, 26);
  const columnSamples = collectColumnSamples(sampleRows, headers.length);
  const detected = detectFormatFromHeaders(headers);
  const mapping = emptyMapping();
  const usedCols = new Set<number>();

  // Assign best column per field (exact matches first, then partial, then heuristic)
  const candidates: Array<{ field: MappableField; col: number; score: number }> = [];
  for (const def of ALL_MAPPABLE_FIELDS) {
    for (let c = 0; c < headers.length; c++) {
      const colValues = sampleRows.map((r) => stripFormulaGuard(String(r[c] ?? '')).trim());
      const res = scoreHeaderMatch(def.key, headers[c], colValues);
      if (res.score > 0) {
        candidates.push({ field: def.key, col: c, score: res.score });
      }
    }
  }

  // Prioritize core fields on ties, then highest score
  const coreOrder = new Map<MappableField, number>();
  ALL_MAPPABLE_FIELDS.forEach((f, i) => coreOrder.set(f.key, i));
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (coreOrder.get(a.field) ?? 99) - (coreOrder.get(b.field) ?? 99);
  });

  for (const cand of candidates) {
    if (mapping[cand.field] !== null) continue;
    if (usedCols.has(cand.col)) continue;
    mapping[cand.field] = cand.col;
    usedCols.add(cand.col);
  }

  // If title is still unmapped, pick the first unmapped column with text values
  if (mapping.title === null) {
    for (let c = 0; c < headers.length; c++) {
      if (usedCols.has(c)) continue;
      if ((columnSamples[c] || []).some((v) => v.length > 0 && !looksLikeBarcode(v))) {
        mapping.title = c;
        usedCols.add(c);
        break;
      }
    }
  }

  const detectedCollectionType = detected.isStructuredPreset
    ? detected.collectionType
    : inferCollectionTypeFromContent(headers, sampleRows, filename);

  return {
    kind: 'csv',
    detectedFormat: detected.format,
    formatLabel: detected.label,
    isStructuredPreset: detected.isStructuredPreset,
    headers,
    rowCount: records.length - 1,
    columnSamples,
    detectedCollectionType,
    mapping,
    diagnostics: buildDiagnosticsForMapping(headers, columnSamples, mapping, sampleRows, detected.format),
  };
}

export function buildImportResultWithMapping(
  rawText: string,
  filename: string,
  analysis: CsvSchemaAnalysis,
  mapping: Record<MappableField, number | null>,
  collectionType: CollectionType,
  familyId: string,
  ownerId: string,
  existingItems: CollectionItem[],
  usePresetFastPath: boolean
): ImportParseResult {
  if (usePresetFastPath && analysis.isStructuredPreset) {
    return parseImportFileDetailed(rawText, filename, familyId, ownerId, existingItems);
  }

  const records = parseCsvRecords(rawText.replace(/^\uFEFF/, '').trim());
  const items: CollectionItem[] = [];
  let skippedRows = 0;
  let totalCoverPrice = 0;
  let totalEstimatedValue = 0;
  let hasExplicitValuation = false;

  const readCell = (vals: string[], field: MappableField): string => {
    const idx = mapping[field];
    if (idx === null || idx < 0 || idx >= vals.length) return '';
    return stripFormulaGuard(String(vals[idx] ?? '')).trim();
  };

  const limit = Math.min(records.length, MAX_IMPORT_ROWS + 1);
  for (let i = 1; i < limit; i++) {
    const vals = records[i];
    const baseTitle = readCell(vals, 'title');
    if (!baseTitle) {
      skippedRows++;
      continue;
    }

    const issue = readCell(vals, 'issue');
    const variant = readCell(vals, 'variant');
    const creator = readCell(vals, 'creator');
    const barcode = readCell(vals, 'barcode').replace(/^="([^"]+)"$/, '$1');
    const format = readCell(vals, 'format');
    const conditionRaw = readCell(vals, 'condition');
    const publisher = readCell(vals, 'publisher');
    const releaseRaw = readCell(vals, 'releaseYear');
    const genreRaw = readCell(vals, 'genre');
    const purchaseRaw = readCell(vals, 'purchasePrice');
    const valueRaw = readCell(vals, 'currentValue');
    const purchaseDateRaw = readCell(vals, 'purchaseDate');
    const location = readCell(vals, 'location');
    const notes = readCell(vals, 'notes');
    const qtyRaw = readCell(vals, 'quantity');

    const title = (
      collectionType === 'comics'
        ? issue
          ? `${baseTitle} #${issue}`
          : variant
            ? `${baseTitle} — ${variant}`
            : baseTitle
        : baseTitle
    ).slice(0, FIELD_LIMITS.title);

    const purchaseNum = parseCurrency(purchaseRaw);
    const valueNum = parseCurrency(valueRaw);
    if (valueNum !== undefined) hasExplicitValuation = true;

    const purchasePrice = Math.min(10000000, Math.max(0, purchaseNum ?? 0));
    const currentValue = Math.min(10000000, Math.max(0, valueNum ?? purchaseNum ?? 0));
    const qtyNum = Number(qtyRaw);
    const quantity = Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.min(9999, Math.round(qtyNum)) : 1;

    const customFields: Record<string, string | number | boolean> = {};
    if (collectionType === 'comics') {
      customFields.series = baseTitle.slice(0, 240);
      if (issue) customFields.issue = issue.slice(0, 80);
      if (variant) customFields.variantDescription = variant.slice(0, 240);
      if (purchaseNum !== undefined) customFields.coverPrice = Math.min(10000000, Math.max(0, purchaseNum));
      if (valueNum !== undefined) customFields.covrPriceValue = Math.min(10000000, Math.max(0, valueNum));
    }
    if (genreRaw.length > FIELD_LIMITS.genre) {
      customFields.genresFull = genreRaw.slice(0, 240);
    }
    if (purchaseDateRaw) customFields.addedDate = purchaseDateRaw.slice(0, 64);

    items.push({
      id: makeSafeId('imp'),
      familyId,
      ownerId,
      collectionType,
      title,
      subtitle: variant.slice(0, FIELD_LIMITS.subtitle),
      creator: creator.slice(0, FIELD_LIMITS.creator),
      publisher: publisher.slice(0, FIELD_LIMITS.publisher),
      releaseYear: extractYear(releaseRaw),
      barcode: barcode.slice(0, FIELD_LIMITS.barcode),
      format: format.slice(0, FIELD_LIMITS.format),
      genre: genreRaw.slice(0, FIELD_LIMITS.genre),
      condition: normalizeSmartCondition(conditionRaw),
      status: normalizeStatus('owned'),
      location: location.slice(0, FIELD_LIMITS.location),
      purchasePrice,
      currentValue,
      purchaseDate: parseDateToIso(purchaseDateRaw).slice(0, 32),
      rating: 0,
      coverUrl: '',
      notes: notes.slice(0, FIELD_LIMITS.notes),
      quantity,
      tags: [],
      customFields,
      loanedTo: '',
      loanDate: '',
      loanDueDate: '',
      metadataSource: 'CSV Auto-Import',
    });

    totalCoverPrice += purchasePrice;
    totalEstimatedValue += currentValue;
  }

  const customFieldDefs: CustomFieldDef[] =
    collectionType === 'comics' && (mapping.issue !== null || mapping.variant !== null)
      ? [
          { id: 'cf_clz_series', familyId, ownerId, collectionType: 'comics', label: 'Series', fieldKey: 'series', fieldType: 'text', options: [] },
          ...(mapping.issue !== null
            ? [{ id: 'cf_clz_issue', familyId, ownerId, collectionType: 'comics' as const, label: 'Issue', fieldKey: 'issue', fieldType: 'text' as const, options: [] }]
            : []),
          ...(mapping.variant !== null
            ? [{ id: 'cf_clz_variantdescription', familyId, ownerId, collectionType: 'comics' as const, label: 'Variant Description', fieldKey: 'variantDescription', fieldType: 'text' as const, options: [] }]
            : []),
        ]
      : [];

  const dupes = classifyImportDuplicates(items, existingItems);

  return {
    format: analysis.detectedFormat,
    formatLabel: analysis.isStructuredPreset ? analysis.formatLabel : 'Auto-Mapped CSV',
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
    hasValuationColumnsPopulated: hasExplicitValuation,
  };
}
