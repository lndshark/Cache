import {
  CardChecklist,
  CollectionItem,
  CustomFieldDef,
  FamilyRole,
  LoanRecord,
  SaleRecord,
  ValuationHistoryEntry,
} from '../types';

export type SqlEngine = 'sqlite' | 'mariadb';

export interface StorageStatus {
  activeEngine: SqlEngine;
  sqlitePath: string;
  mariadbEnvConfigured: boolean;
  mariadbConfigured: boolean;
  mariadbTarget: string | null;
  needsBootstrap: boolean;
  error?: string;
}

export interface LocalAccount {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  familyId: string;
  role: FamilyRole;
  currency: string;
  backupSchedule: string;
  lastBackupAt: string;
  encryptionEnabled: boolean;
  defaultView: string;
  preferredMetadataProviders: string[];
  enabledCollections?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface MariaDbPayload {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

// Held strictly in JS memory (never written to localStorage or sessionStorage).
let memoryToken: string | null = null;

export function setLocalSessionToken(token: string | null): void {
  memoryToken = token;
}

export function getLocalSessionToken(): string | null {
  return memoryToken;
}

async function apiJson<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchStorageStatus(): Promise<StorageStatus> {
  return apiJson<StorageStatus>('/api/storage/status');
}

export async function testMariaDbConnection(
  payload: MariaDbPayload
): Promise<{ ok: boolean; message: string }> {
  return apiJson('/api/storage/test-mariadb', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function configureSqlStorage(
  engine: SqlEngine,
  mariadb?: MariaDbPayload | { useEnv: true }
): Promise<StorageStatus> {
  const body =
    engine === 'sqlite'
      ? { engine: 'sqlite' }
      : mariadb && 'useEnv' in mariadb
      ? { engine: 'mariadb', useEnv: true }
      : { engine: 'mariadb', ...(mariadb || {}) };
  return apiJson<StorageStatus>('/api/storage/configure', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function bootstrapLocalAdmin(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  vaultName: string;
}): Promise<{ token: string; user: LocalAccount; familyName: string; engine: SqlEngine }> {
  const res = await apiJson<{
    token: string;
    user: LocalAccount;
    familyName: string;
    engine: SqlEngine;
  }>('/api/auth/local/bootstrap', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setLocalSessionToken(res.token);
  return res;
}

export async function loginLocalAccount(
  identifier: string,
  password: string
): Promise<{ token: string; user: LocalAccount; familyName: string; engine: SqlEngine }> {
  const res = await apiJson<{
    token: string;
    user: LocalAccount;
    familyName: string;
    engine: SqlEngine;
  }>('/api/auth/local/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
  setLocalSessionToken(res.token);
  return res;
}

export async function logoutLocalAccount(): Promise<void> {
  try {
    if (memoryToken) {
      await apiJson('/api/auth/local/logout', { method: 'POST' });
    }
  } finally {
    setLocalSessionToken(null);
  }
}

export async function updateLocalProfile(updates: Record<string, unknown>): Promise<LocalAccount> {
  const res = await apiJson<{ user: LocalAccount }>('/api/auth/local/me', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.user;
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await apiJson('/api/auth/local/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function fetchLocalVault(): Promise<{
  familyName: string;
  items: CollectionItem[];
  customFieldDefs: CustomFieldDef[];
  loans: LoanRecord[];
  sales?: SaleRecord[];
  users: LocalAccount[];
  engine: SqlEngine;
}> {
  return apiJson('/api/local/vault');
}

export async function renameLocalFamily(name: string): Promise<void> {
  await apiJson('/api/local/family', {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export async function createLocalUser(payload: {
  username: string;
  email: string;
  displayName: string;
  password: string;
  role: FamilyRole;
}): Promise<LocalAccount> {
  const res = await apiJson<{ user: LocalAccount }>('/api/local/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function updateLocalUser(
  uid: string,
  updates: { displayName?: string; role?: FamilyRole; newPassword?: string }
): Promise<LocalAccount> {
  const res = await apiJson<{ user: LocalAccount }>(`/api/local/users/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.user;
}

export async function deleteLocalUser(uid: string): Promise<void> {
  await apiJson(`/api/local/users/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
  });
}

export async function saveLocalSqlItem(
  item: CollectionItem,
  isNew: boolean,
  valuationSource?: string,
  onMatchedChecklists?: (
    matches: Array<{ checklistId: string; checklistTitle: string; entryId: string }>
  ) => void
): Promise<CollectionItem> {
  const url = isNew ? '/api/local/items' : `/api/local/items/${encodeURIComponent(item.id)}`;
  const body = valuationSource ? { ...item, valuationSource } : item;
  const res = await apiJson<{
    item: CollectionItem;
    matchedChecklists?: Array<{ checklistId: string; checklistTitle: string; entryId: string }>;
  }>(url, {
    method: isNew ? 'POST' : 'PUT',
    body: JSON.stringify(body),
  });
  if (Array.isArray(res.matchedChecklists) && res.matchedChecklists.length > 0) {
    onMatchedChecklists?.(res.matchedChecklists);
  }
  return res.item;
}

export async function fetchLocalItemValuationHistory(
  itemId: string
): Promise<ValuationHistoryEntry[]> {
  const res = await apiJson<{ history: ValuationHistoryEntry[] }>(
    `/api/local/items/${encodeURIComponent(itemId)}/valuation-history`
  );
  return Array.isArray(res?.history) ? res.history : [];
}

export async function fetchLocalPortfolioValuationHistory(): Promise<ValuationHistoryEntry[]> {
  const res = await apiJson<{ history: ValuationHistoryEntry[] }>(
    '/api/local/valuation-history'
  );
  return Array.isArray(res?.history) ? res.history : [];
}

export async function deleteLocalSqlItem(id: string): Promise<void> {
  await apiJson(`/api/local/items/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function bulkDeleteLocalSqlItems(ids: string[]): Promise<{ deletedCount: number }> {
  let deletedCount = 0;
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const res = await apiJson<{ ok: boolean; deletedCount?: number }>(
      '/api/local/items/bulk-delete',
      {
        method: 'POST',
        body: JSON.stringify({ ids: chunk }),
      }
    );
    deletedCount += Number(res?.deletedCount ?? chunk.length);
  }
  return { deletedCount };
}

export async function deleteLocalSqlCollection(
  scope: 'all' | 'books' | 'movies' | 'comics' | 'cards' | 'music' | 'games',
  includeCustomFields = false
): Promise<{ deletedCount: number }> {
  const sp = includeCustomFields ? '?includeCustomFields=true' : '';
  const res = await apiJson<{ ok: boolean; deletedCount?: number }>(
    `/api/local/collections/${encodeURIComponent(scope)}${sp}`,
    {
      method: 'DELETE',
    }
  );
  return { deletedCount: Number(res?.deletedCount ?? 0) };
}

export async function bulkImportLocalSqlItems(
  items: CollectionItem[],
  customFieldDefs: CustomFieldDef[] = [],
  options?: { upsert?: boolean; updateMode?: 'valuations' | 'full'; valuationSource?: string }
): Promise<{ count: number; updatedCount?: number; items?: CollectionItem[] }> {
  return apiJson('/api/local/items/bulk', {
    method: 'POST',
    body: JSON.stringify({
      items,
      customFieldDefs,
      ...(options?.upsert ? { upsert: true } : {}),
      ...(options?.updateMode ? { updateMode: options.updateMode } : {}),
      ...(options?.valuationSource ? { valuationSource: options.valuationSource } : {}),
    }),
  });
}

export async function saveLocalSqlCustomField(def: CustomFieldDef): Promise<CustomFieldDef> {
  const res = await apiJson<{ field: CustomFieldDef }>('/api/local/custom-fields', {
    method: 'POST',
    body: JSON.stringify(def),
  });
  return res.field;
}

export async function deleteLocalSqlCustomField(id: string): Promise<void> {
  await apiJson(`/api/local/custom-fields/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function uploadCoverImage(dataUrl: string): Promise<string> {
  const res = await apiJson<{ url: string }>('/api/local/uploads/cover', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
  if (!res?.url || typeof res.url !== 'string') {
    throw new Error('Server did not return a cover URL.');
  }
  return res.url;
}

export async function createLocalSqlLoan(payload: {
  id: string;
  itemId: string;
  borrowerName: string;
  borrowerContact?: string;
  loanDate: string;
  dueDate?: string;
  notes?: string;
}): Promise<LoanRecord> {
  const res = await apiJson<{ loan: LoanRecord }>('/api/local/loans', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.loan;
}

export async function returnLocalSqlLoan(loanId: string): Promise<{ returnedDate: string }> {
  return apiJson(`/api/local/loans/${encodeURIComponent(loanId)}/return`, {
    method: 'POST',
  });
}

export async function createLocalSqlSale(payload: {
  itemIds: string[];
  lotTitle?: string;
  salePrice: number;
  fees?: number;
  shippingCost?: number;
  saleDate: string;
  buyer?: string;
  platform?: string;
  notes?: string;
}): Promise<{ sale: SaleRecord; removedItemIds: string[] }> {
  return apiJson('/api/local/sales', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteLocalSqlSale(saleId: string): Promise<void> {
  await apiJson(`/api/local/sales/${encodeURIComponent(saleId)}`, {
    method: 'DELETE',
  });
}

export async function saveProviderApiKey(
  envVar: string,
  apiKey: string
): Promise<{ ok: boolean; envVar: string; configured: boolean; source: 'env' | 'settings' | 'none'; maskedHint: string | null }> {
  return apiJson('/api/providers/keys', {
    method: 'PUT',
    body: JSON.stringify({ envVar, apiKey }),
  });
}

export async function deleteProviderApiKey(
  envVar: string
): Promise<{ ok: boolean; envVar: string; configured: boolean; source: 'env' | 'settings' | 'none'; maskedHint: string | null }> {
  return apiJson(`/api/providers/keys/${encodeURIComponent(envVar)}`, {
    method: 'DELETE',
  });
}

export interface ServerSyncLogEntry {
  id: string;
  title: string;
  status: 'updated' | 'skipped' | 'no_match' | 'error';
  detail: string;
}

export interface ServerSyncStats {
  counted: number;
  target: number;
  updated: number;
  skipped: number;
  preSkipped: number;
  noMatch: number;
  errors: number;
}

export interface ServerSyncSnapshot {
  running: boolean;
  paused: boolean;
  currentTitle: string;
  waitBanner: string;
  waitUntilMs: number | null;
  waitRemainingSeconds: number;
  stats: ServerSyncStats;
  log: ServerSyncLogEntry[];
  completedNotice: string;
  comicVineQuota?: {
    configured?: boolean;
    resources: Record<
      'volumes' | 'issues' | 'volume' | 'issue' | 'search',
      { used: number; limit: number; remaining: number; resetInSeconds: number }
    >;
    cooldownSeconds: number;
    cooldownUntilMs?: number | null;
    cache: {
      volumeSearches: number;
      volumeIssues: number;
      directEntities: number;
      cacheHits: number;
      apiCalls: number;
    };
  };
  updatedRevision: number;
  version: number;
}

export async function fetchBackgroundSyncStatus(): Promise<ServerSyncSnapshot> {
  return apiJson<ServerSyncSnapshot>('/api/metadata/sync/status');
}

export async function startBackgroundSync(payload: {
  collectionFilter: string;
  scope: string;
  mergeMode: string;
  pacing: string;
  batchCap: number | null;
  excludeSynced: boolean;
  bookSource?: string;
  onlyIds?: string[];
}): Promise<{ started: boolean; queued: number; snapshot: ServerSyncSnapshot }> {
  return apiJson('/api/metadata/sync/start', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function pauseBackgroundSync(): Promise<ServerSyncSnapshot> {
  return apiJson<ServerSyncSnapshot>('/api/metadata/sync/pause', { method: 'POST' });
}

export async function resumeBackgroundSync(): Promise<ServerSyncSnapshot> {
  return apiJson<ServerSyncSnapshot>('/api/metadata/sync/resume', { method: 'POST' });
}

export async function stopBackgroundSync(): Promise<ServerSyncSnapshot> {
  return apiJson<ServerSyncSnapshot>('/api/metadata/sync/stop', { method: 'POST' });
}

export async function dismissBackgroundSyncNotice(): Promise<ServerSyncSnapshot> {
  return apiJson<ServerSyncSnapshot>('/api/metadata/sync/dismiss', { method: 'POST' });
}

// ---- TCDB Scraping & Card Checklists ----
export interface ScrapedTcdbCardPayload {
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

export interface ScrapedTcdbChecklistPayload {
  title: string;
  seriesUrl: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  totalCards: number;
  truncated: boolean;
  cards: Array<{
    cardNumber: string;
    title: string;
    player: string;
    team: string;
    notes: string;
    tcdbUrl: string;
    frontImageUrl: string;
    backImageUrl: string;
    estimatedValue: number;
  }>;
}

export async function scrapeTcdbCardClient(url: string): Promise<ScrapedTcdbCardPayload> {
  const res = await apiJson<{ card: ScrapedTcdbCardPayload }>('/api/tcdb/card', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
  return res.card;
}

export async function scrapeTcdbChecklistClient(url: string): Promise<ScrapedTcdbChecklistPayload> {
  const res = await apiJson<{ checklist: ScrapedTcdbChecklistPayload }>('/api/tcdb/checklist', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
  return res.checklist;
}

export async function importItemFromUrlClient(
  url: string
): Promise<import('./autoImporter').ImportedUniversalItem> {
  const res = await apiJson<{ item: import('./autoImporter').ImportedUniversalItem }>(
    '/api/auto-import/url',
    {
      method: 'POST',
      body: JSON.stringify({ url }),
    }
  );
  return res.item;
}

export async function fetchLocalChecklists(): Promise<CardChecklist[]> {
  const res = await apiJson<{ checklists: CardChecklist[] }>('/api/local/checklists');
  return res.checklists || [];
}

export async function createLocalChecklist(payload: {
  title: string;
  seriesUrl?: string;
  publisher?: string;
  sport?: string;
  releaseYear?: number;
  entries?: Array<{
    cardNumber?: string;
    title?: string;
    player?: string;
    team?: string;
    notes?: string;
    tcdbUrl?: string;
    frontImageUrl?: string;
    backImageUrl?: string;
    estimatedValue?: number;
    owned?: boolean;
    itemId?: string;
  }>;
  manualLines?: string;
}): Promise<CardChecklist> {
  const res = await apiJson<{ checklist: CardChecklist }>('/api/local/checklists', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.checklist;
}

export async function updateLocalChecklistEntry(
  checklistId: string,
  entryId: string,
  patch: {
    owned: boolean;
    itemId?: string;
    frontImageUrl?: string;
    backImageUrl?: string;
    estimatedValue?: number;
  }
): Promise<{ ok: boolean; owned: boolean; itemId: string }> {
  return apiJson(`/api/local/checklists/${encodeURIComponent(checklistId)}/entries/${encodeURIComponent(entryId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function bulkUpdateLocalChecklistEntries(
  checklistId: string,
  updates: Array<{ entryId: string; owned: boolean; itemId: string }>
): Promise<{ ok: boolean; updatedCount: number }> {
  let updatedCount = 0;
  for (let i = 0; i < updates.length; i += 500) {
    const chunk = updates.slice(i, i + 500);
    const res = await apiJson<{ ok: boolean; updatedCount?: number }>(
      `/api/local/checklists/${encodeURIComponent(checklistId)}/entries/bulk`,
      {
        method: 'PATCH',
        body: JSON.stringify({ updates: chunk }),
      }
    );
    updatedCount += Number(res?.updatedCount ?? chunk.length);
  }
  return { ok: true, updatedCount };
}

export async function updateLocalChecklist(
  checklistId: string,
  patch: {
    title: string;
    publisher?: string;
    sport?: string;
    releaseYear?: number;
    seriesUrl?: string;
  }
): Promise<{
  id: string;
  title: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  seriesUrl: string;
  updatedAt: string;
}> {
  const res = await apiJson<{
    ok: boolean;
    checklist: {
      id: string;
      title: string;
      publisher: string;
      sport: string;
      releaseYear: number;
      seriesUrl: string;
      updatedAt: string;
    };
  }>(`/api/local/checklists/${encodeURIComponent(checklistId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.checklist;
}

export async function deleteLocalChecklist(checklistId: string): Promise<void> {
  await apiJson(`/api/local/checklists/${encodeURIComponent(checklistId)}`, { method: 'DELETE' });
}

export type TcgProvider = 'scryfall' | 'pokemon' | 'yugioh';

export interface TcgSetSummary {
  provider: TcgProvider;
  code: string;
  name: string;
  releaseYear: number;
  cardCount: number;
  publisher: string;
  sport: string;
  seriesUrl: string;
}

export interface TcgCardCandidate {
  provider: TcgProvider;
  title: string;
  player: string;
  series: string;
  cardNumber: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  format: string;
  notes: string;
  frontImageUrl: string;
  backImageUrl: string;
  estimatedValue: number;
  externalUrl: string;
  metadataSource: string;
}

export async function searchTcgSetsClient(provider: TcgProvider, query = ''): Promise<TcgSetSummary[]> {
  const qs = new URLSearchParams({ provider });
  if (query.trim()) qs.set('q', query.trim());
  const res = await apiJson<{ sets: TcgSetSummary[] }>(`/api/tcg/sets?${qs.toString()}`);
  return res.sets || [];
}

export async function fetchTcgChecklistClient(
  provider: TcgProvider,
  setCode: string,
  setName = ''
): Promise<ScrapedTcdbChecklistPayload> {
  const res = await apiJson<{ checklist: ScrapedTcdbChecklistPayload }>('/api/tcg/checklist', {
    method: 'POST',
    body: JSON.stringify({ provider, setCode, setName }),
  });
  return res.checklist;
}

export async function searchTcgCardsClient(
  provider: TcgProvider | 'all',
  query: string
): Promise<TcgCardCandidate[]> {
  const qs = new URLSearchParams({ provider, q: query.trim() });
  const res = await apiJson<{ cards: TcgCardCandidate[] }>(`/api/tcg/search?${qs.toString()}`);
  return res.cards || [];
}



