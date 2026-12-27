import { CollectionItem, CollectionType, ConditionGrade, FIELD_LIMITS, makeSafeId, MetadataCandidate } from '../types';

export type BarcodeKind = 'isbn13' | 'isbn10' | 'upc' | 'ean' | 'invalid';

export interface ParsedBarcodeEntry {
  raw: string;
  normalized: string;
  kind: BarcodeKind;
  alreadyInVault: boolean;
}

export interface BarcodeListSummary {
  valid: ParsedBarcodeEntry[];
  invalid: string[];
  duplicateInListCount: number;
  existingInVaultCount: number;
  truncatedCount: number;
}

export const MAX_BARCODE_BATCH = 200;

function normalizeBarcodeToken(raw: string): string {
  return raw
    .trim()
    .replace(/^="([^"]+)"$/, '$1')
    .replace(/^(isbn(-?1[03])?|upc|ean|gtin)\s*[:#]?\s*/i, '')
    .replace(/[\s\-_'"`]+/g, '')
    .toUpperCase();
}

export function classifyBarcode(normalized: string): BarcodeKind {
  if (/^97[89]\d{10}$/.test(normalized)) return 'isbn13';
  if (/^\d{9}[\dX]$/.test(normalized)) return 'isbn10';
  if (/^\d{12}$/.test(normalized)) return 'upc';
  if (/^(\d{8}|\d{13,14})$/.test(normalized)) return 'ean';
  return 'invalid';
}

export function normalizeStoredBarcode(code?: string): string {
  if (!code) return '';
  return code.replace(/[^0-9Xx]/g, '').toUpperCase();
}

export function parseBarcodeList(
  rawText: string,
  existingItems: CollectionItem[] = []
): BarcodeListSummary {
  const existingSet = new Set(
    existingItems
      .map((i) => normalizeStoredBarcode(i.barcode))
      .filter((b) => b.length >= 8)
  );

  // Split on newlines, commas, semicolons, tabs, or pipes; keep multi-word labels intact only if unseparated
  const tokens = rawText
    .replace(/^\uFEFF/, '')
    .split(/[\r\n,;|\t]+/)
    .flatMap((chunk) => {
      const cleaned = chunk.trim();
      if (!cleaned) return [];
      // If a single line contains multiple whitespace-separated barcodes, split them
      const parts = cleaned.split(/\s+/);
      const allNumericLike = parts.length > 1 && parts.every((p) => /^[\dXx\-="'isbnupcean:]+$/i.test(p));
      return allNumericLike ? parts : [cleaned];
    })
    .map((t) => t.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const validAll: ParsedBarcodeEntry[] = [];
  const invalid: string[] = [];
  let duplicateInListCount = 0;

  for (const raw of tokens) {
    const normalized = normalizeBarcodeToken(raw);
    if (!normalized) continue;
    const kind = classifyBarcode(normalized);
    if (kind === 'invalid') {
      if (invalid.length < 50) invalid.push(raw.slice(0, 48));
      continue;
    }
    if (seen.has(normalized)) {
      duplicateInListCount++;
      continue;
    }
    seen.add(normalized);
    validAll.push({
      raw,
      normalized,
      kind,
      alreadyInVault: existingSet.has(normalized),
    });
  }

  const truncatedCount = Math.max(0, validAll.length - MAX_BARCODE_BATCH);
  const valid = validAll.slice(0, MAX_BARCODE_BATCH);
  const existingInVaultCount = valid.filter((v) => v.alreadyInVault).length;

  return {
    valid,
    invalid,
    duplicateInListCount,
    existingInVaultCount,
    truncatedCount,
  };
}

function cleanCoverUrl(raw?: string): string {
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

export function buildItemFromBarcodeResult(params: {
  barcode: string;
  collectionType: CollectionType;
  condition: ConditionGrade;
  location: string;
  familyId: string;
  ownerId: string;
  candidate?: MetadataCandidate | null;
}): CollectionItem {
  const { barcode, collectionType, condition, location, familyId, ownerId, candidate } = params;
  const title = (candidate?.title?.trim() || `Barcode ${barcode}`).slice(0, FIELD_LIMITS.title);
  const year =
    typeof candidate?.releaseYear === 'number' && candidate.releaseYear >= 1800 && candidate.releaseYear <= 2100
      ? Math.round(candidate.releaseYear)
      : undefined;

  return {
    id: makeSafeId('imp'),
    familyId,
    ownerId,
    collectionType,
    title,
    subtitle: String(candidate?.subtitle || '').trim().slice(0, FIELD_LIMITS.subtitle),
    creator: String(candidate?.creator || '').trim().slice(0, FIELD_LIMITS.creator),
    publisher: String(candidate?.publisher || '').trim().slice(0, FIELD_LIMITS.publisher),
    releaseYear: year,
    barcode: (candidate?.barcode || barcode).trim().slice(0, FIELD_LIMITS.barcode),
    format: String(candidate?.format || '').trim().slice(0, FIELD_LIMITS.format),
    genre: String(candidate?.genre || '').trim().slice(0, FIELD_LIMITS.genre),
    condition,
    status: 'owned',
    location: location.trim().slice(0, FIELD_LIMITS.location),
    purchasePrice: 0,
    currentValue:
      typeof candidate?.estimatedValue === 'number' && Number.isFinite(candidate.estimatedValue) && candidate.estimatedValue >= 0
        ? Math.min(10000000, Math.round(candidate.estimatedValue * 100) / 100)
        : 0,
    purchaseDate: new Date().toISOString().slice(0, 10),
    rating: 0,
    coverUrl: cleanCoverUrl(candidate?.coverUrl),
    notes: candidate ? String(candidate.notes || '').trim().slice(0, FIELD_LIMITS.notes) : 'Added via ISBN/UPC batch import (no metadata match found).',
    quantity: 1,
    tags: [],
    customFields: {},
    loanedTo: '',
    loanDate: '',
    loanDueDate: '',
    metadataSource: candidate?.metadataSource ? candidate.metadataSource.slice(0, FIELD_LIMITS.metadataSource) : 'Barcode Import',
  };
}
