import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  ConditionGrade,
  ItemStatus,
  MetadataCandidate,
  getSafeExternalSourceHref,
  makeSafeId,
  matchGamePlatform,
} from '../types';
import {
  COMIC_VINE_ID_KEY,
  METADATA_SYNCED_AT_KEY,
  SOURCE_URL_KEY,
} from './metadataSync';

export type BatchBookSource = 'auto' | 'amazon' | 'googlebooks' | 'openlibrary';

export const BATCH_BOOK_SOURCE_OPTIONS: { value: BatchBookSource; label: string }[] = [
  { value: 'auto', label: 'All Sources' },
  { value: 'amazon', label: 'Amazon' },
  { value: 'googlebooks', label: 'Google Books' },
  { value: 'openlibrary', label: 'Open Library' },
];

/**
 * Converts a valid 10-digit ISBN (digits + optional trailing X) to its ISBN-13
 * equivalent so 10- and 13-digit scans deduplicate against each other.
 */
function isbn10ToIsbn13(isbn10: string): string | null {
  if (!/^\d{9}[\dX]$/.test(isbn10)) return null;
  const base = `978${isbn10.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(base[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${base}${check}`;
}

/**
 * Normalizes an ISBN, UPC, or EAN barcode for duplicate comparison.
 * Strips hyphens/spaces, uppercases trailing ISBN-10 'X', and converts
 * ISBN-10 -> ISBN-13. Also normalizes 12-digit UPC-A and 13-digit EAN-13
 * leading-zero pairs by canonicalizing 12-digit UPCs when matching digits.
 */
export function normalizeBarcodeKey(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9X]/g, '');
  if (cleaned.length < 6) return '';
  if (cleaned.length === 10 && /^\d{9}[\dX]$/.test(cleaned)) {
    return isbn10ToIsbn13(cleaned) || cleaned;
  }
  // Ignore stray 'X' characters anywhere other than ISBN-10 check digit
  const digitsOnly = cleaned.replace(/X/g, '');
  if (digitsOnly.length < 6) return '';
  // Normalize 13-digit EAN that is just a leading-zero UPC-A
  if (digitsOnly.length === 13 && digitsOnly.startsWith('0')) {
    return digitsOnly.slice(1);
  }
  return digitsOnly;
}

/**
 * Cleans a barcode string for display/storage while keeping meaningful digits/X.
 */
export function cleanBarcodeInput(raw: string): string {
  return raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/[^0-9Xx\-]/g, '')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
}

/**
 * Validates whether a token looks like a scannable barcode (ISBN-10/13, UPC, EAN, etc.).
 */
export function isLikelyBarcode(raw: string): boolean {
  const key = normalizeBarcodeKey(raw);
  return key.length >= 8 && key.length <= 18;
}

/**
 * Parses pasted or typed barcodes separated by newlines, commas, semicolons, tabs,
 * or whitespace. Keeps hyphenated ISBNs intact as single entries and deduplicates.
 */
export function parseBarcodeList(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const pushIfValid = (token: string) => {
    const cleaned = cleanBarcodeInput(token);
    if (!isLikelyBarcode(cleaned)) return;
    const key = normalizeBarcodeKey(cleaned);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };

  const segments = String(raw || '').split(/[\n\r,;|\t]+/);
  for (const segment of segments) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    // Preserve spaced ISBNs like "978 0 441 17271 9" if the combined token is a single valid barcode,
    // otherwise split on whitespace into individual barcode tokens.
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      const hasFullCode = parts.some((p) => isLikelyBarcode(p));
      if (hasFullCode) {
        for (const p of parts) pushIfValid(p);
      } else {
        pushIfValid(parts.join(''));
      }
    } else {
      pushIfValid(trimmed);
    }
  }
  return out;
}

/**
 * Parses a CSV/TXT file for barcodes. If the first line looks like a CSV header containing
 * an ISBN/UPC/EAN/Barcode column, extracts values from that column first.
 */
export function extractBarcodesFromFileText(text: string): string[] {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const splitCsvRow = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if ((ch === ',' || ch === ';' || ch === '\t') && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const firstCells = splitCsvRow(lines[0]);
  const barcodeColIdx = firstCells.findIndex((c) =>
    /^(isbn|isbn[-_ ]?1[03]|upc|ean|gtin|barcode|code)$/i.test(c.trim())
  );

  if (barcodeColIdx >= 0 && lines.length > 1) {
    const columnValues = lines.slice(1).map((line) => {
      const cells = splitCsvRow(line);
      return cells[barcodeColIdx] || '';
    });
    const parsed = parseBarcodeList(columnValues.join('\n'));
    if (parsed.length > 0) return parsed;
  }

  return parseBarcodeList(text);
}

/**
 * Indexes existing collection items by normalized barcode key.
 */
export function buildExistingBarcodeIndex(
  items: CollectionItem[]
): Map<string, CollectionItem> {
  const map = new Map<string, CollectionItem>();
  for (const item of items) {
    const key = normalizeBarcodeKey(item.barcode);
    if (key && !map.has(key)) {
      map.set(key, item);
    }
  }
  return map;
}

export interface BatchItemDefaults {
  familyId: string;
  ownerId: string;
  collectionType: CollectionType;
  status: ItemStatus;
  condition: ConditionGrade;
  location: string;
}

/**
 * Builds a complete CollectionItem from a matched MetadataCandidate, preserving
 * series, style, platform, card number, source URL, back cover, and sync metadata.
 */
export function buildBatchItemFromCandidate(
  barcode: string,
  candidate: MetadataCandidate,
  defaults: BatchItemDefaults
): CollectionItem {
  const nowIso = new Date().toISOString();
  const customFields: Record<string, string | number | boolean> = {
    [METADATA_SYNCED_AT_KEY]: nowIso,
  };

  const safeSourceUrl = getSafeExternalSourceHref(candidate.sourceUrl);
  if (safeSourceUrl) {
    customFields[SOURCE_URL_KEY] = safeSourceUrl;
  }
  if (candidate.backCoverUrl?.trim()) {
    customFields.backCoverUrl = candidate.backCoverUrl.trim();
  }
  if (
    (defaults.collectionType === 'books' ||
      defaults.collectionType === 'movies' ||
      defaults.collectionType === 'games') &&
    candidate.series?.trim()
  ) {
    customFields.series = candidate.series.trim().slice(0, 140);
  }
  if (defaults.collectionType === 'music' && candidate.style?.trim()) {
    customFields.style = candidate.style.trim().slice(0, 140);
  }
  if (
    defaults.collectionType === 'games' &&
    (candidate.platform || candidate.platforms?.length)
  ) {
    const normalized = matchGamePlatform(candidate.platform || candidate.platforms?.[0]);
    if (normalized) {
      customFields.platform = normalized.slice(0, 80);
    }
  }
  if (defaults.collectionType === 'cards' && candidate.cardNumber?.trim()) {
    customFields.cardNumber = candidate.cardNumber.trim().slice(0, 60);
  }
  if (candidate.externalIdSource === 'comicvine' && candidate.externalId?.trim()) {
    customFields[COMIC_VINE_ID_KEY] = candidate.externalId.trim().slice(0, 64);
  }

  return {
    id: makeSafeId(defaults.collectionType),
    familyId: defaults.familyId,
    ownerId: defaults.ownerId,
    collectionType: defaults.collectionType,
    title: (candidate.title || `Untitled (${barcode})`).trim().slice(0, 240),
    subtitle: candidate.subtitle?.trim() || undefined,
    creator: candidate.creator?.trim() || undefined,
    publisher: candidate.publisher?.trim() || undefined,
    releaseYear: candidate.releaseYear,
    barcode: (candidate.barcode || barcode).trim(),
    format: candidate.format?.trim() || COLLECTION_META[defaults.collectionType].defaultFormat,
    genre: candidate.genre?.trim() || undefined,
    condition: defaults.condition,
    status: defaults.status,
    location: defaults.location.trim() || undefined,
    purchasePrice: 0,
    currentValue:
      typeof candidate.estimatedValue === 'number' && Number.isFinite(candidate.estimatedValue)
        ? candidate.estimatedValue
        : 0,
    rating: 0,
    coverUrl: candidate.coverUrl?.trim() || undefined,
    notes: candidate.notes?.trim() || undefined,
    quantity: 1,
    metadataSource: candidate.metadataSource || 'Batch Scan',
    customFields,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Builds a minimal manual placeholder item when a user opts to import an unmatched barcode.
 */
export function buildBlankBatchItem(
  barcode: string,
  defaults: BatchItemDefaults
): CollectionItem {
  const nowIso = new Date().toISOString();
  return {
    id: makeSafeId(defaults.collectionType),
    familyId: defaults.familyId,
    ownerId: defaults.ownerId,
    collectionType: defaults.collectionType,
    title: `${COLLECTION_META[defaults.collectionType].singular} ${barcode}`,
    barcode: barcode.trim(),
    format: COLLECTION_META[defaults.collectionType].defaultFormat,
    condition: defaults.condition,
    status: defaults.status,
    location: defaults.location.trim() || undefined,
    purchasePrice: 0,
    currentValue: 0,
    rating: 0,
    quantity: 1,
    notes: 'Added via Batch Add without metadata match.',
    metadataSource: 'Batch Scan (Unmatched)',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
