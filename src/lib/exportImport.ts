import {
  CollectionItem,
  CollectionType,
  ConditionGrade,
  CustomFieldDef,
  FIELD_LIMITS,
  ItemStatus,
  makeSafeId,
} from '../types';

function neutralizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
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

function normalizeCollectionType(raw: unknown): CollectionType {
  const val = String(raw || '').toLowerCase().trim();
  if (val.includes('movie') || val.includes('film') || val.includes('bluray') || val.includes('dvd')) return 'movies';
  if (val.includes('comic') || val.includes('graphic') || val.includes('manga')) return 'comics';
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

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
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

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

export function parseImportFile(
  rawText: string,
  filename: string,
  familyId: string,
  ownerId: string
): CollectionItem[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (filename.toLowerCase().endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    return list
      .filter((row: unknown): row is Record<string, unknown> => Boolean(row && typeof row === 'object' && (row as Record<string, unknown>).title))
      .slice(0, 500)
      .map((row: Record<string, unknown>) => normalizeImportedRow(row, familyId, ownerId));
  }

  // CSV parsing
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const out: CollectionItem[] = [];
  for (let i = 1; i < Math.min(lines.length, 501); i++) {
    const vals = parseCsvLine(lines[i]);
    const row: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      row[h] = vals[idx] ?? '';
    });
    if (String(row.title || '').trim()) {
      out.push(normalizeImportedRow(row, familyId, ownerId));
    }
  }
  return out;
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

  return {
    id: makeSafeId('imp'),
    familyId,
    ownerId,
    collectionType: normalizeCollectionType(row.collectionType),
    title: String(row.title || 'Untitled').trim().slice(0, FIELD_LIMITS.title),
    subtitle: String(row.subtitle || '').trim().slice(0, FIELD_LIMITS.subtitle),
    creator: String(row.creator || '').trim().slice(0, FIELD_LIMITS.creator),
    publisher: String(row.publisher || '').trim().slice(0, FIELD_LIMITS.publisher),
    releaseYear: validYear,
    barcode: String(row.barcode || '').trim().slice(0, FIELD_LIMITS.barcode),
    format: String(row.format || '').trim().slice(0, FIELD_LIMITS.format),
    genre: String(row.genre || '').trim().slice(0, FIELD_LIMITS.genre),
    condition: normalizeCondition(row.condition),
    status: normalizeStatus(row.status),
    location: String(row.location || '').trim().slice(0, FIELD_LIMITS.location),
    purchasePrice: clampNumber(row.purchasePrice, 0, 10000000, 0),
    currentValue: clampNumber(row.currentValue, 0, 10000000, 0),
    purchaseDate: String(row.purchaseDate || '').trim().slice(0, 32),
    rating: clampNumber(row.rating, 0, 5, 0),
    coverUrl: sanitizeIncomingCover(row.coverUrl),
    notes: String(row.notes || '').trim().slice(0, FIELD_LIMITS.notes),
    quantity: Math.round(clampNumber(row.quantity, 1, 9999, 1)),
    tags,
    customFields: {},
    loanedTo: String(row.loanedTo || '').trim().slice(0, FIELD_LIMITS.loanedTo),
    loanDate: String(row.loanDate || '').trim().slice(0, 32),
    loanDueDate: String(row.loanDueDate || '').trim().slice(0, 32),
    metadataSource: String(row.metadataSource || 'Import').trim().slice(0, FIELD_LIMITS.metadataSource),
  };
}
