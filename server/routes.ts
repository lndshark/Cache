import { Router, Request, Response } from 'express';
import {
  AuthedRequest,
  clearLoginFailure,
  checkLoginRateLimit,
  generateSessionToken,
  hashPassword,
  LocalRole,
  makeServerId,
  mapUserRow,
  recordLoginFailure,
  requireEditor,
  requireLocalAuth,
  requireOwner,
  verifyPassword,
} from './auth.ts';
import { getEnvMariaDbConfig, MariaDbConfig, storageManager } from './db.ts';
import {
  deleteStoredProviderKey,
  getProviderKeyMeta,
  isAllowedProviderEnvVar,
  setStoredProviderKey,
} from './secrets.ts';
import {
  parseManualChecklistLines,
  parseTcdbUrl,
  scrapeTcdbCard,
  scrapeTcdbChecklist,
  TcdbError,
} from './tcdb.ts';
import {
  fetchTcgSetChecklist,
  searchTcgCards,
  searchTcgSets,
  TcgApiError,
  TcgProvider,
} from './tcgApis.ts';
import { AutoImportError, importItemFromUrl } from './autoImport.ts';

const ORDERED_COLLECTION_TYPES = ['books', 'movies', 'comics', 'cards', 'music', 'games'] as const;
const VALID_TYPES = new Set<string>(ORDERED_COLLECTION_TYPES);
const VALID_CONDITIONS = new Set(['mint', 'near_mint', 'very_good', 'good', 'fair', 'poor']);
const VALID_STATUSES = new Set(['owned', 'wishlist', 'ordered', 'sold']);
const VALID_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY']);
const VALID_SCHEDULES = new Set(['realtime', 'daily', 'weekly', 'manual']);
const VALID_VIEWS = new Set(['grid', 'list', 'gallery']);
const VALID_ROLES = new Set<LocalRole>(['owner', 'editor', 'viewer']);
const VALID_FIELD_SCOPES = new Set(['all', 'books', 'movies', 'comics', 'cards', 'music', 'games']);
const VALID_FIELD_TYPES = new Set(['text', 'number', 'date', 'select', 'boolean']);

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function cleanNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

const LOCAL_UPLOAD_RE = /^\/api\/uploads\/cover_[a-f0-9]{24,64}\.(?:jpg|jpeg|png|webp|gif)$/;

function cleanCoverUrl(val: unknown): string {
  const s = cleanStr(val, 580);
  if (!s) return '';
  if (s.startsWith('/src/assets/') || s.startsWith('/assets/')) return s;
  if (LOCAL_UPLOAD_RE.test(s)) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

function cleanId(val: unknown): string {
  const s = cleanStr(val, 128);
  return /^[a-zA-Z0-9_\-]+$/.test(s) ? s : '';
}

function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((t) => cleanStr(t, 40)).filter(Boolean).slice(0, 10);
}

function cleanCustomFields(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 20)) {
    const key = k.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64);
    if (!key) continue;
    if (typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else if (key === 'backCoverUrl') {
      const cleaned = cleanCoverUrl(v);
      if (cleaned) out[key] = cleaned;
    } else if (key === 'tcdbUrl') {
      const rawUrl = cleanStr(v, 580);
      if (rawUrl) {
        try {
          out[key] = parseTcdbUrl(rawUrl).url.toString();
        } catch {
          // ignore non-TCDB URL
        }
      }
    } else if (key === 'sourceUrl') {
      const rawUrl = cleanStr(v, 580);
      if (rawUrl) {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            parsed.protocol = 'https:';
            out[key] = parsed.toString();
          }
        } catch {
          // ignore invalid URL
        }
      }
    } else {
      out[key] = cleanStr(String(v ?? ''), 240);
    }
  }
  return out;
}

function parseMariaDbPayload(body: Record<string, unknown>): MariaDbConfig | null {
  const envFallback = getEnvMariaDbConfig();
  const host = cleanStr(body.host, 255) || envFallback?.host || '';
  const user = cleanStr(body.user, 128) || envFallback?.user || '';
  const database = cleanStr(body.database, 128) || envFallback?.database || '';
  const password =
    typeof body.password === 'string' && body.password.length > 0
      ? body.password
      : envFallback?.password || '';
  const portNum = Number(body.port || envFallback?.port || 3306);
  const port = Number.isFinite(portNum) && portNum > 0 && portNum <= 65535 ? Math.round(portNum) : 3306;
  const ssl = typeof body.ssl === 'boolean' ? body.ssl : envFallback?.ssl ?? false;

  if (!host || !user || !database) return null;
  if (!/^[a-zA-Z0-9._\-:]+$/.test(host)) return null;
  if (!/^[a-zA-Z0-9_\-$]+$/.test(database)) return null;

  return { host, port, user, password, database, ssl };
}

function mapItemRow(row: Record<string, unknown>) {
  let tags: string[] = [];
  let customFields: Record<string, string | number | boolean> = {};
  try {
    const t = JSON.parse(String(row.tags_json || '[]'));
    if (Array.isArray(t)) tags = t.map(String);
  } catch {
    tags = [];
  }
  try {
    const cf = JSON.parse(String(row.custom_fields_json || '{}'));
    if (cf && typeof cf === 'object' && !Array.isArray(cf)) customFields = cf;
  } catch {
    customFields = {};
  }

  return {
    id: String(row.id),
    familyId: String(row.family_id),
    ownerId: String(row.owner_id),
    collectionType: String(row.collection_type),
    title: String(row.title),
    subtitle: String(row.subtitle || ''),
    creator: String(row.creator || ''),
    publisher: String(row.publisher || ''),
    releaseYear: Number(row.release_year || 0),
    barcode: String(row.barcode || ''),
    format: String(row.format || ''),
    genre: String(row.genre || ''),
    condition: String(row.item_condition || 'near_mint'),
    status: String(row.status || 'owned'),
    location: String(row.location || ''),
    purchasePrice: Number(row.purchase_price || 0),
    currentValue: Number(row.current_value || 0),
    purchaseDate: String(row.purchase_date || ''),
    rating: Number(row.rating || 0),
    coverUrl: String(row.cover_url || ''),
    notes: String(row.notes || ''),
    quantity: Number(row.quantity || 1),
    tags,
    customFields,
    loanedTo: String(row.loaned_to || ''),
    loanDate: String(row.loan_date || ''),
    loanDueDate: String(row.loan_due_date || ''),
    metadataSource: String(row.metadata_source || 'Manual Entry'),
    encryptedPrivateNotes: String(row.encrypted_private_notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapCustomFieldRow(row: Record<string, unknown>) {
  let options: string[] = [];
  try {
    const parsed = JSON.parse(String(row.options_json || '[]'));
    if (Array.isArray(parsed)) options = parsed.map(String);
  } catch {
    options = [];
  }
  return {
    id: String(row.id),
    familyId: String(row.family_id),
    ownerId: String(row.owner_id),
    collectionType: String(row.collection_type),
    label: String(row.label),
    fieldKey: String(row.field_key),
    fieldType: String(row.field_type),
    options,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapLoanRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    familyId: String(row.family_id),
    ownerId: String(row.owner_id),
    itemId: String(row.item_id),
    itemTitle: String(row.item_title),
    collectionType: String(row.collection_type),
    borrowerName: String(row.borrower_name),
    borrowerContact: String(row.borrower_contact || ''),
    loanDate: String(row.loan_date || ''),
    dueDate: String(row.due_date || ''),
    returnedDate: String(row.returned_date || ''),
    status: row.status === 'returned' ? 'returned' : 'active',
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapSaleRow(row: Record<string, unknown>) {
  let items: Array<Record<string, unknown>> = [];
  try {
    const parsed = JSON.parse(String(row.items_json || '[]'));
    if (Array.isArray(parsed)) items = parsed;
  } catch {
    items = [];
  }
  const salePrice = Number(row.sale_price || 0);
  const fees = Number(row.fees || 0);
  const shippingCost = Number(row.shipping_cost || 0);
  const netProceeds = Number(row.net_proceeds ?? salePrice - fees - shippingCost);
  const totalCostBasis = Number(row.total_cost_basis || 0);
  const profit = Number(row.profit ?? netProceeds - totalCostBasis);

  return {
    id: String(row.id),
    familyId: String(row.family_id),
    ownerId: String(row.owner_id),
    saleType: row.sale_type === 'lot' ? 'lot' : 'single',
    lotTitle: String(row.lot_title || 'Item Sale'),
    salePrice,
    fees,
    shippingCost,
    netProceeds,
    totalCostBasis,
    profit,
    saleDate: String(row.sale_date || ''),
    buyer: row.buyer ? String(row.buyer) : undefined,
    platform: row.platform ? String(row.platform) : undefined,
    notes: row.notes ? String(row.notes) : undefined,
    items,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

async function getUserCount(): Promise<number> {
  const db = await storageManager.getAdapter();
  const row = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
  return Number(row?.cnt || 0);
}

async function isAuthorizedAdminOrBootstrap(req: AuthedRequest): Promise<boolean> {
  const count = await getUserCount();
  if (count === 0) return true;
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return false;
  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken) return false;
  const { hashSessionToken } = await import('./auth.ts');
  const db = await storageManager.getAdapter();
  const session = await db.get<{ user_uid: string; expires_at: string }>(
    'SELECT user_uid, expires_at FROM sessions WHERE token_hash = ?',
    [hashSessionToken(rawToken)]
  );
  if (!session || new Date(session.expires_at).getTime() < Date.now()) return false;
  const user = await db.get<{ role: string }>('SELECT role FROM users WHERE uid = ?', [session.user_uid]);
  return user?.role === 'owner';
}

export function createLocalSqlRouter(): Router {
  const router = Router();

  // ---- Storage Engine Status & Switching ----
  router.get('/storage/status', async (_req: Request, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const row = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
      res.json({
        ...storageManager.getStatus(),
        needsBootstrap: Number(row?.cnt || 0) === 0,
      });
    } catch {
      res.status(503).json({
        ...storageManager.getStatus(),
        needsBootstrap: true,
        error: 'Unable to initialize active SQL database.',
      });
    }
  });

  router.post('/storage/test-mariadb', async (req: AuthedRequest, res: Response) => {
    try {
      const allowed = await isAuthorizedAdminOrBootstrap(req);
      if (!allowed) {
        res.status(403).json({ error: 'Admin sign-in is required to test database settings.' });
        return;
      }
      const config = parseMariaDbPayload(req.body || {});
      if (!config) {
        res.status(400).json({ error: 'Provide valid MariaDB host, database name, and username.' });
        return;
      }
      await storageManager.testMariaDb(config);
      res.json({ ok: true, message: `Connected to MariaDB at ${config.host}:${config.port}/${config.database}.` });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? `Connection failed: ${err.message}` : 'Unable to reach MariaDB server.',
      });
    }
  });

  router.post('/storage/configure', async (req: AuthedRequest, res: Response) => {
    try {
      const allowed = await isAuthorizedAdminOrBootstrap(req);
      if (!allowed) {
        res.status(403).json({ error: 'Admin sign-in is required to change the database engine.' });
        return;
      }
      const engine = cleanStr(req.body?.engine, 16).toLowerCase();
      if (engine === 'sqlite') {
        await storageManager.switchToSqlite();
      } else if (engine === 'mariadb') {
        const useEnvOnly = req.body?.useEnv === true;
        if (useEnvOnly) {
          await storageManager.switchToMariaDb();
        } else {
          const config = parseMariaDbPayload(req.body || {});
          if (!config) {
            res.status(400).json({ error: 'Provide valid MariaDB host, database name, and username.' });
            return;
          }
          await storageManager.switchToMariaDb(config);
        }
      } else {
        res.status(400).json({ error: 'Engine must be "sqlite" or "mariadb".' });
        return;
      }

      const db = await storageManager.getAdapter();
      const row = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
      res.json({
        ok: true,
        ...storageManager.getStatus(),
        needsBootstrap: Number(row?.cnt || 0) === 0,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to switch database engine.',
      });
    }
  });

  // ---- Local Auth Status & One-Time Admin Bootstrap ----
  router.get('/auth/local/status', async (_req: Request, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const row = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
      res.json({
        ...storageManager.getStatus(),
        needsBootstrap: Number(row?.cnt || 0) === 0,
      });
    } catch {
      res.status(503).json({ error: 'Unable to connect to the SQL database.' });
    }
  });

  router.post('/auth/local/bootstrap', async (req: Request, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const existing = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
      if (Number(existing?.cnt || 0) > 0) {
        res.status(409).json({ error: 'An admin account already exists. Please sign in.' });
        return;
      }

      const username = cleanStr(req.body?.username, 60).toLowerCase();
      const email = cleanStr(req.body?.email, 200).toLowerCase();
      const displayName = cleanStr(req.body?.displayName, 120) || username;
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const vaultName = cleanStr(req.body?.vaultName, 100) || `${displayName}'s Family Vault`;

      if (!/^[a-z0-9._\-]{3,40}$/.test(username)) {
        res.status(400).json({ error: 'Username must be 3–40 characters (letters, numbers, ., _, -).' });
        return;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
        return;
      }

      const now = new Date().toISOString();
      const uid = makeServerId('usr');
      const familyId = makeServerId('fam');
      const pwHash = hashPassword(password);

      await db.run(
        'INSERT INTO families (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [familyId, vaultName, uid, now, now]
      );
      await db.run(
        `INSERT INTO users (
          uid, username, email, display_name, password_hash, family_id, role,
          currency, backup_schedule, last_backup_at, encryption_enabled, default_view,
          preferred_providers_json, enabled_collections_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uid,
          username,
          email,
          displayName,
          pwHash,
          familyId,
          'owner',
          'USD',
          'daily',
          now,
          1,
          'grid',
          JSON.stringify(['openlibrary', 'googlebooks', 'itunes', 'musicbrainz']),
          JSON.stringify(ORDERED_COLLECTION_TYPES),
          now,
          now,
        ]
      );

      const { rawToken, tokenHash, expiresAt } = generateSessionToken();
      await db.run(
        'INSERT INTO sessions (token_hash, user_uid, expires_at, created_at) VALUES (?, ?, ?, ?)',
        [tokenHash, uid, expiresAt, now]
      );

      const userRow = await db.get('SELECT * FROM users WHERE uid = ?', [uid]);
      res.status(201).json({
        token: rawToken,
        user: mapUserRow(userRow!),
        familyName: vaultName,
        engine: storageManager.getStatus().activeEngine,
      });
    } catch {
      res.status(500).json({ error: 'Could not initialize admin account.' });
    }
  });

  // ---- Local Login & Session ----
  router.post('/auth/local/login', async (req: Request, res: Response) => {
    const identifier = cleanStr(req.body?.identifier || req.body?.username || req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const rateKey = `${req.ip}:${identifier}`;

    if (!checkLoginRateLimit(rateKey)) {
      res.status(429).json({ error: 'Too many failed attempts. Please wait a few minutes and try again.' });
      return;
    }

    if (!identifier || !password) {
      res.status(400).json({ error: 'Username or email and password are required.' });
      return;
    }

    try {
      const db = await storageManager.getAdapter();
      const userRow = await db.get(
        'SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1',
        [identifier, identifier]
      );
      if (!userRow || !verifyPassword(password, String(userRow.password_hash || ''))) {
        recordLoginFailure(rateKey);
        res.status(401).json({ error: 'Invalid username/email or password.' });
        return;
      }

      clearLoginFailure(rateKey);
      const { rawToken, tokenHash, expiresAt } = generateSessionToken();
      const now = new Date().toISOString();
      await db.run(
        'INSERT INTO sessions (token_hash, user_uid, expires_at, created_at) VALUES (?, ?, ?, ?)',
        [tokenHash, String(userRow.uid), expiresAt, now]
      );
      const familyRow = await db.get<{ name: string }>('SELECT name FROM families WHERE id = ?', [
        String(userRow.family_id),
      ]);

      res.json({
        token: rawToken,
        user: mapUserRow(userRow),
        familyName: familyRow?.name || 'Personal Vault',
        engine: storageManager.getStatus().activeEngine,
      });
    } catch {
      res.status(503).json({ error: 'Database unavailable right now.' });
    }
  });

  router.post('/auth/local/logout', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      if (req.sessionTokenHash) {
        await db.run('DELETE FROM sessions WHERE token_hash = ?', [req.sessionTokenHash]);
      }
      res.json({ ok: true });
    } catch {
      res.json({ ok: true });
    }
  });

  router.get('/auth/local/me', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const db = await storageManager.getAdapter();
    const fam = await db.get<{ name: string }>('SELECT name FROM families WHERE id = ?', [
      req.localUser!.familyId,
    ]);
    res.json({
      user: req.localUser,
      familyName: fam?.name || 'Personal Vault',
      engine: storageManager.getStatus().activeEngine,
    });
  });

  router.patch('/auth/local/me', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.localUser!;
      const body = req.body || {};
      const displayName = body.displayName ? cleanStr(body.displayName, 120) : user.displayName;
      const currency = VALID_CURRENCIES.has(body.currency) ? body.currency : user.currency;
      const backupSchedule = VALID_SCHEDULES.has(body.backupSchedule)
        ? body.backupSchedule
        : user.backupSchedule;
      const defaultView = VALID_VIEWS.has(body.defaultView) ? body.defaultView : user.defaultView;
      const encryptionEnabled =
        typeof body.encryptionEnabled === 'boolean' ? body.encryptionEnabled : user.encryptionEnabled;
      const lastBackupAt =
        typeof body.lastBackupAt === 'string' ? cleanStr(body.lastBackupAt, 40) : user.lastBackupAt;
      let enabledCollections = user.enabledCollections;
      if (body.enabledCollections !== undefined) {
        if (!Array.isArray(body.enabledCollections)) {
          res.status(400).json({ error: 'enabledCollections must be an array of collection types.' });
          return;
        }
        const picked = new Set(
          body.enabledCollections
            .filter((t: unknown): t is string => typeof t === 'string' && VALID_TYPES.has(t))
        );
        const ordered = ORDERED_COLLECTION_TYPES.filter((t) => picked.has(t));
        if (ordered.length === 0) {
          res.status(400).json({ error: 'At least one collection module must remain enabled.' });
          return;
        }
        enabledCollections = ordered;
      }
      const now = new Date().toISOString();

      const db = await storageManager.getAdapter();
      await db.run(
        `UPDATE users SET
          display_name = ?, currency = ?, backup_schedule = ?,
          default_view = ?, encryption_enabled = ?, last_backup_at = ?,
          enabled_collections_json = ?, updated_at = ?
         WHERE uid = ?`,
        [
          displayName,
          currency,
          backupSchedule,
          defaultView,
          encryptionEnabled ? 1 : 0,
          lastBackupAt,
          JSON.stringify(enabledCollections),
          now,
          user.uid,
        ]
      );

      const updated = await db.get('SELECT * FROM users WHERE uid = ?', [user.uid]);
      res.json({ user: mapUserRow(updated!) });
    } catch {
      res.status(500).json({ error: 'Unable to save preferences.' });
    }
  });

  router.post('/auth/local/change-password', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be 8–128 characters.' });
      return;
    }

    try {
      const db = await storageManager.getAdapter();
      const row = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE uid = ?', [
        req.localUser!.uid,
      ]);
      if (!row || !verifyPassword(currentPassword, row.password_hash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      await db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE uid = ?', [
        hashPassword(newPassword),
        new Date().toISOString(),
        req.localUser!.uid,
      ]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Could not update password.' });
    }
  });

  // ---- Local User Management (Family Members) ----
  router.get('/local/users', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const rows = await db.all(
        `SELECT uid, username, email, display_name, family_id, role,
                currency, backup_schedule, last_backup_at, encryption_enabled,
                default_view, preferred_providers_json, enabled_collections_json, created_at, updated_at
         FROM users WHERE family_id = ? ORDER BY created_at ASC`,
        [req.localUser!.familyId]
      );
      res.json({ users: rows.map(mapUserRow) });
    } catch {
      res.status(500).json({ error: 'Unable to load users.' });
    }
  });

  router.post('/local/users', requireLocalAuth, requireOwner, async (req: AuthedRequest, res: Response) => {
    const username = cleanStr(req.body?.username, 60).toLowerCase();
    const email = cleanStr(req.body?.email, 200).toLowerCase();
    const displayName = cleanStr(req.body?.displayName, 120) || username;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const roleRaw = cleanStr(req.body?.role, 20) as LocalRole;
    const role: LocalRole = VALID_ROLES.has(roleRaw) ? roleRaw : 'editor';

    if (!/^[a-z0-9._\-]{3,40}$/.test(username)) {
      res.status(400).json({ error: 'Username must be 3–40 characters (letters, numbers, ., _, -).' });
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be 8–128 characters.' });
      return;
    }

    try {
      const db = await storageManager.getAdapter();
      const dup = await db.get('SELECT uid FROM users WHERE username = ? OR email = ?', [username, email]);
      if (dup) {
        res.status(409).json({ error: 'A user with that username or email already exists.' });
        return;
      }

      const uid = makeServerId('usr');
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO users (
          uid, username, email, display_name, password_hash, family_id, role,
          currency, backup_schedule, last_backup_at, encryption_enabled, default_view,
          preferred_providers_json, enabled_collections_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uid,
          username,
          email,
          displayName,
          hashPassword(password),
          req.localUser!.familyId,
          role,
          req.localUser!.currency,
          'daily',
          now,
          1,
          'grid',
          JSON.stringify(['openlibrary', 'googlebooks', 'itunes', 'musicbrainz']),
          JSON.stringify(req.localUser!.enabledCollections || ORDERED_COLLECTION_TYPES),
          now,
          now,
        ]
      );
      const created = await db.get('SELECT * FROM users WHERE uid = ?', [uid]);
      res.status(201).json({ user: mapUserRow(created!) });
    } catch {
      res.status(500).json({ error: 'Unable to create user.' });
    }
  });

  router.patch('/local/users/:uid', requireLocalAuth, requireOwner, async (req: AuthedRequest, res: Response) => {
    const targetUid = cleanId(req.params.uid);
    if (!targetUid) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    try {
      const db = await storageManager.getAdapter();
      const existing = await db.get('SELECT * FROM users WHERE uid = ? AND family_id = ?', [
        targetUid,
        req.localUser!.familyId,
      ]);
      if (!existing) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const displayName = req.body?.displayName
        ? cleanStr(req.body.displayName, 120)
        : String(existing.display_name);
      const requestedRole = req.body?.role ? (cleanStr(req.body.role, 20) as LocalRole) : (existing.role as LocalRole);
      const nextRole: LocalRole =
        targetUid === req.localUser!.uid
          ? 'owner'
          : VALID_ROLES.has(requestedRole)
          ? requestedRole
          : (existing.role as LocalRole);

      const now = new Date().toISOString();
      if (typeof req.body?.newPassword === 'string' && req.body.newPassword.length > 0) {
        if (req.body.newPassword.length < 8 || req.body.newPassword.length > 128) {
          res.status(400).json({ error: 'Reset password must be 8–128 characters.' });
          return;
        }
        await db.run(
          'UPDATE users SET display_name = ?, role = ?, password_hash = ?, updated_at = ? WHERE uid = ? AND family_id = ?',
          [displayName, nextRole, hashPassword(req.body.newPassword), now, targetUid, req.localUser!.familyId]
        );
        // Revoke existing sessions for password reset security
        await db.run('DELETE FROM sessions WHERE user_uid = ?', [targetUid]);
      } else {
        await db.run(
          'UPDATE users SET display_name = ?, role = ?, updated_at = ? WHERE uid = ? AND family_id = ?',
          [displayName, nextRole, now, targetUid, req.localUser!.familyId]
        );
      }

      const updated = await db.get('SELECT * FROM users WHERE uid = ?', [targetUid]);
      res.json({ user: mapUserRow(updated!) });
    } catch {
      res.status(500).json({ error: 'Unable to update user.' });
    }
  });

  router.delete('/local/users/:uid', requireLocalAuth, requireOwner, async (req: AuthedRequest, res: Response) => {
    const targetUid = cleanId(req.params.uid);
    if (!targetUid || targetUid === req.localUser!.uid) {
      res.status(400).json({ error: 'You cannot delete your own active account.' });
      return;
    }

    try {
      const db = await storageManager.getAdapter();
      await db.run('DELETE FROM sessions WHERE user_uid = ?', [targetUid]);
      const result = await db.run('DELETE FROM users WHERE uid = ? AND family_id = ?', [
        targetUid,
        req.localUser!.familyId,
      ]);
      if (result.changes === 0) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to delete user.' });
    }
  });

  // ---- SQL Vault Read / Family Rename ----
  router.get('/local/vault', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const fid = req.localUser!.familyId;
      const db = await storageManager.getAdapter();
      const [fam, itemRows, fieldRows, loanRows, saleRows, memberRows] = await Promise.all([
        db.get<{ name: string }>('SELECT name FROM families WHERE id = ?', [fid]),
        db.all('SELECT * FROM items WHERE family_id = ? ORDER BY updated_at DESC LIMIT 25000', [fid]),
        db.all('SELECT * FROM custom_field_defs WHERE family_id = ? ORDER BY created_at ASC LIMIT 100', [fid]),
        db.all('SELECT * FROM loans WHERE family_id = ? ORDER BY created_at DESC LIMIT 500', [fid]),
        db.all(
          'SELECT * FROM sales WHERE family_id = ? ORDER BY sale_date DESC, created_at DESC LIMIT 1000',
          [fid]
        ),
        db.all(
          `SELECT uid, username, email, display_name, family_id, role,
                  currency, backup_schedule, last_backup_at, encryption_enabled,
                  default_view, preferred_providers_json, enabled_collections_json, created_at, updated_at
           FROM users WHERE family_id = ? ORDER BY created_at ASC`,
          [fid]
        ),
      ]);

      res.json({
        familyName: fam?.name || 'Personal Vault',
        items: itemRows.map(mapItemRow),
        customFieldDefs: fieldRows.map(mapCustomFieldRow),
        loans: loanRows.map(mapLoanRow),
        sales: saleRows.map(mapSaleRow),
        users: memberRows.map(mapUserRow),
        engine: storageManager.getStatus().activeEngine,
      });
    } catch {
      res.status(500).json({ error: 'Unable to load vault data.' });
    }
  });

  router.patch('/local/family', requireLocalAuth, requireOwner, async (req: AuthedRequest, res: Response) => {
    const name = cleanStr(req.body?.name, 100);
    if (!name) {
      res.status(400).json({ error: 'Vault name cannot be empty.' });
      return;
    }
    try {
      const db = await storageManager.getAdapter();
      await db.run('UPDATE families SET name = ?, updated_at = ? WHERE id = ?', [
        name,
        new Date().toISOString(),
        req.localUser!.familyId,
      ]);
      res.json({ ok: true, name });
    } catch {
      res.status(500).json({ error: 'Unable to rename vault.' });
    }
  });

  async function recordValuationSnapshot(
    db: Awaited<ReturnType<typeof storageManager.getAdapter>>,
    familyId: string,
    itemId: string,
    value: number,
    source: string,
    recordedAt: string
  ) {
    const safeVal = cleanNum(value, 0, 10000000, 0);
    const safeSource = cleanStr(source, 80) || 'Manual Edit';
    await db.run(
      `INSERT INTO item_valuation_history (id, family_id, item_id, value, source, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [makeServerId('vh'), familyId, itemId, safeVal, safeSource, recordedAt]
    );
  }

  async function recordValuationChange(
    db: Awaited<ReturnType<typeof storageManager.getAdapter>>,
    familyId: string,
    itemId: string,
    prevValue: number,
    prevRecordedAt: string,
    prevSource: string,
    nextValue: number,
    nextSource: string,
    now: string
  ) {
    const safePrev = cleanNum(prevValue, 0, 10000000, 0);
    const safeNext = cleanNum(nextValue, 0, 10000000, 0);
    if (Math.abs(safeNext - safePrev) <= 0.001) return;

    const existingCountRow = await db.get<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM item_valuation_history WHERE family_id = ? AND item_id = ?',
      [familyId, itemId]
    );
    if (Number(existingCountRow?.cnt || 0) === 0 && safePrev > 0) {
      const baselineTime =
        prevRecordedAt && prevRecordedAt < now
          ? prevRecordedAt
          : new Date(Date.now() - 1000).toISOString();
      await recordValuationSnapshot(
        db,
        familyId,
        itemId,
        safePrev,
        prevSource || 'Prior Value',
        baselineTime
      );
    }
    await recordValuationSnapshot(db, familyId, itemId, safeNext, nextSource, now);
  }

  // ---- SQL Items CRUD ----
  async function insertOrUpdateItem(
    db: Awaited<ReturnType<typeof storageManager.getAdapter>>,
    familyId: string,
    ownerId: string,
    raw: Record<string, unknown>,
    isNew: boolean,
    existingId?: string,
    valuationSourceOverride?: string
  ) {
    const id = existingId || cleanId(raw.id) || makeServerId('item');
    const colType = VALID_TYPES.has(String(raw.collectionType)) ? String(raw.collectionType) : 'books';
    const condition = VALID_CONDITIONS.has(String(raw.condition)) ? String(raw.condition) : 'near_mint';
    const status = VALID_STATUSES.has(String(raw.status)) ? String(raw.status) : 'owned';
    const now = new Date().toISOString();
    const nextCurrentValue = cleanNum(raw.currentValue, 0, 10000000, 0);
    const metaSource = cleanStr(raw.metadataSource, 80) || 'Manual Entry';
    const valSource = cleanStr(valuationSourceOverride || raw.valuationSource, 80);

    let prevRow: {
      current_value: number;
      updated_at: string;
      created_at: string;
      metadata_source: string;
    } | null = null;
    if (!isNew) {
      prevRow = await db.get<{
        current_value: number;
        updated_at: string;
        created_at: string;
        metadata_source: string;
      }>(
        'SELECT current_value, updated_at, created_at, metadata_source FROM items WHERE id = ? AND family_id = ?',
        [id, familyId]
      );
    }

    const params = [
      colType,
      cleanStr(raw.title, 240) || 'Untitled',
      cleanStr(raw.subtitle, 240),
      cleanStr(raw.creator, 200),
      cleanStr(raw.publisher, 160),
      Math.round(cleanNum(raw.releaseYear, 0, 2100, 0)),
      cleanStr(raw.barcode, 64),
      cleanStr(raw.format, 80),
      cleanStr(raw.genre, 100),
      condition,
      status,
      cleanStr(raw.location, 120),
      cleanNum(raw.purchasePrice, 0, 10000000, 0),
      nextCurrentValue,
      cleanStr(raw.purchaseDate, 32),
      cleanNum(raw.rating, 0, 5, 0),
      cleanCoverUrl(raw.coverUrl),
      cleanStr(raw.notes, 2000),
      Math.round(cleanNum(raw.quantity, 1, 9999, 1)),
      JSON.stringify(cleanTags(raw.tags)),
      JSON.stringify(cleanCustomFields(raw.customFields)),
      cleanStr(raw.loanedTo, 120),
      cleanStr(raw.loanDate, 32),
      cleanStr(raw.loanDueDate, 32),
      metaSource,
      cleanStr(raw.encryptedPrivateNotes, 12000),
      now,
    ];

    if (isNew) {
      await db.run(
        `INSERT INTO items (
          id, family_id, owner_id, collection_type, title, subtitle, creator,
          publisher, release_year, barcode, format, genre, item_condition, status,
          location, purchase_price, current_value, purchase_date, rating, cover_url,
          notes, quantity, tags_json, custom_fields_json, loaned_to, loan_date,
          loan_due_date, metadata_source, encrypted_private_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, familyId, ownerId, ...params.slice(0, 26), now, now]
      );
      if (nextCurrentValue > 0) {
        await recordValuationSnapshot(
          db,
          familyId,
          id,
          nextCurrentValue,
          valSource || metaSource || 'Initial Entry',
          now
        );
      }
    } else {
      await db.run(
        `UPDATE items SET
          collection_type = ?, title = ?, subtitle = ?, creator = ?, publisher = ?,
          release_year = ?, barcode = ?, format = ?, genre = ?, item_condition = ?,
          status = ?, location = ?, purchase_price = ?, current_value = ?,
          purchase_date = ?, rating = ?, cover_url = ?, notes = ?, quantity = ?,
          tags_json = ?, custom_fields_json = ?, loaned_to = ?, loan_date = ?,
          loan_due_date = ?, metadata_source = ?, encrypted_private_notes = ?,
          updated_at = ?
         WHERE id = ? AND family_id = ?`,
        [...params, id, familyId]
      );
      if (prevRow) {
        await recordValuationChange(
          db,
          familyId,
          id,
          Number(prevRow.current_value || 0),
          String(prevRow.updated_at || prevRow.created_at || ''),
          String(prevRow.metadata_source || 'Prior Value'),
          nextCurrentValue,
          valSource || 'Manual Edit',
          now
        );
      }
    }

    const row = await db.get('SELECT * FROM items WHERE id = ? AND family_id = ?', [id, familyId]);
    return row ? mapItemRow(row) : null;
  }

  function extractTcdbCid(rawUrl: string): string {
    const m = String(rawUrl || '').match(/cid[\/=](\d+)/i);
    return m ? m[1] : '';
  }

  function extractTcdbSid(rawUrl: string): string {
    const m = String(rawUrl || '').match(/sid[\/=](\d+)/i);
    return m ? m[1] : '';
  }

  function normCardNum(raw: unknown): string {
    return String(raw || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/\s+/g, '')
      .toLowerCase();
  }

  function normSeriesName(raw: unknown): string {
    return String(raw || '')
      .toLowerCase()
      .replace(/\s*[-–—]\s*checklist\s*$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function normPlayerTokens(raw: unknown): string[] {
    return String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
  }

  function playersOverlap(a: unknown, b: unknown): boolean {
    const ta = normPlayerTokens(a);
    const tb = normPlayerTokens(b);
    if (ta.length === 0 || tb.length === 0) return false;
    const setB = new Set(tb);
    return ta.some((t) => setB.has(t));
  }

  function doesCardMatchChecklistEntry(
    card: {
      id: string;
      title: string;
      creator: string;
      customFields: Record<string, string | number | boolean>;
    },
    checklist: { title: string; seriesUrl: string },
    entry: {
      itemId: string;
      tcdbUrl: string;
      cardNumber: string;
      player: string;
      title: string;
    }
  ): boolean {
    if (entry.itemId && entry.itemId === card.id) return true;

    const cardTcdbUrl = String(card.customFields?.tcdbUrl || '').trim();
    const entryTcdbUrl = String(entry.tcdbUrl || '').trim();

    // Tier 1: Exact TCDB Card ID (cid) or normalized TCDB URL
    const cardCid = extractTcdbCid(cardTcdbUrl);
    const entryCid = extractTcdbCid(entryTcdbUrl);
    if (cardCid && entryCid && cardCid === entryCid) return true;
    if (cardTcdbUrl && entryTcdbUrl) {
      const normA = cardTcdbUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();
      const normB = entryTcdbUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();
      if (normA === normB) return true;
    }

    const cardNum = normCardNum(card.customFields?.cardNumber);
    const entryNum = normCardNum(entry.cardNumber);
    if (!cardNum || !entryNum || cardNum !== entryNum) return false;

    // Tier 2: Same TCDB Set ID (sid) + matching card number
    const cardSid = extractTcdbSid(cardTcdbUrl);
    const listSid = extractTcdbSid(checklist.seriesUrl) || extractTcdbSid(entryTcdbUrl);
    if (cardSid && listSid && cardSid === listSid) return true;

    // Tier 3: Matching set/series title + matching card number
    const cardSeries = normSeriesName(card.customFields?.series);
    const listTitle = normSeriesName(checklist.title);
    if (!cardSeries || !listTitle) return false;
    if (cardSeries === listTitle) return true;

    if (
      cardSeries.length >= 6 &&
      listTitle.length >= 6 &&
      (cardSeries.includes(listTitle) || listTitle.includes(cardSeries))
    ) {
      return playersOverlap(card.creator || card.title, entry.player || entry.title);
    }
    return false;
  }

  async function syncSavedCardToChecklists(
    db: Awaited<ReturnType<typeof storageManager.getAdapter>>,
    familyId: string,
    savedItem: ReturnType<typeof mapItemRow> | null
  ): Promise<Array<{ checklistId: string; checklistTitle: string; entryId: string }>> {
    if (!savedItem || savedItem.collectionType !== 'cards' || savedItem.status !== 'owned') {
      return [];
    }
    const lists = await db.all<{ id: string; title: string; series_url: string }>(
      'SELECT id, title, series_url FROM card_checklists WHERE family_id = ?',
      [familyId]
    );
    if (lists.length === 0) return [];
    const listById = new Map(
      lists.map((l) => [
        String(l.id),
        { id: String(l.id), title: String(l.title || ''), seriesUrl: String(l.series_url || '') },
      ])
    );
    const entries = await db.all<{
      id: string;
      checklist_id: string;
      card_number: string;
      title: string;
      player: string;
      tcdb_url: string;
      front_image_url: string;
      back_image_url: string;
      estimated_value: number;
      owned: number;
      item_id: string;
    }>('SELECT * FROM card_checklist_entries WHERE family_id = ?', [familyId]);

    const cardBackUrl =
      typeof savedItem.customFields?.backCoverUrl === 'string'
        ? cleanCoverUrl(savedItem.customFields.backCoverUrl)
        : '';
    const cardFrontUrl = cleanCoverUrl(savedItem.coverUrl);
    const now = new Date().toISOString();
    const matched: Array<{ checklistId: string; checklistTitle: string; entryId: string }> = [];
    const touchedLists = new Set<string>();

    for (const row of entries) {
      const checklistId = String(row.checklist_id);
      const list = listById.get(checklistId);
      if (!list) continue;

      const isMatch = doesCardMatchChecklistEntry(
        {
          id: savedItem.id,
          title: savedItem.title,
          creator: savedItem.creator,
          customFields: savedItem.customFields || {},
        },
        list,
        {
          itemId: String(row.item_id || ''),
          tcdbUrl: String(row.tcdb_url || ''),
          cardNumber: String(row.card_number || ''),
          player: String(row.player || ''),
          title: String(row.title || ''),
        }
      );
      if (!isMatch) continue;

      const wasOwned = Number(row.owned) === 1;
      const existingFront = String(row.front_image_url || '');
      const existingBack = String(row.back_image_url || '');
      const existingVal = Number(row.estimated_value || 0);
      const nextFront =
        cardFrontUrl && (!existingFront || /tcdb\.com/i.test(existingFront))
          ? cardFrontUrl
          : existingFront;
      const nextBack =
        cardBackUrl && (!existingBack || /tcdb\.com/i.test(existingBack))
          ? cardBackUrl
          : existingBack;
      const nextVal = savedItem.currentValue > 0 ? savedItem.currentValue : existingVal;

      await db.run(
        `UPDATE card_checklist_entries
         SET owned = 1, item_id = ?, front_image_url = ?, back_image_url = ?, estimated_value = ?
         WHERE id = ? AND checklist_id = ? AND family_id = ?`,
        [savedItem.id, nextFront, nextBack, nextVal, String(row.id), checklistId, familyId]
      );
      touchedLists.add(checklistId);
      if (!wasOwned) {
        matched.push({
          checklistId,
          checklistTitle: list.title,
          entryId: String(row.id),
        });
      }
    }

    for (const cid of touchedLists) {
      await db.run('UPDATE card_checklists SET updated_at = ? WHERE id = ? AND family_id = ?', [
        now,
        cid,
        familyId,
      ]);
    }
    return matched;
  }

  router.post('/local/items', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const saved = await insertOrUpdateItem(db, req.localUser!.familyId, req.localUser!.uid, req.body || {}, true);
      const matchedChecklists = await syncSavedCardToChecklists(db, req.localUser!.familyId, saved).catch(() => []);
      res.status(201).json({ item: saved, matchedChecklists });
    } catch {
      res.status(500).json({ error: 'Unable to save item.' });
    }
  });

  router.put('/local/items/:id', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const id = cleanId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    try {
      const db = await storageManager.getAdapter();
      const saved = await insertOrUpdateItem(
        db,
        req.localUser!.familyId,
        req.localUser!.uid,
        req.body || {},
        false,
        id
      );
      if (!saved) {
        res.status(404).json({ error: 'Item not found.' });
        return;
      }
      const matchedChecklists = await syncSavedCardToChecklists(db, req.localUser!.familyId, saved).catch(() => []);
      res.json({ item: saved, matchedChecklists });
    } catch {
      res.status(500).json({ error: 'Unable to update item.' });
    }
  });

  router.get('/local/items/:id/valuation-history', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const id = cleanId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    try {
      const db = await storageManager.getAdapter();
      const rows = await db.all<{
        id: string;
        item_id: string;
        value: number;
        source: string;
        recorded_at: string;
      }>(
        `SELECT id, item_id, value, source, recorded_at
         FROM item_valuation_history
         WHERE family_id = ? AND item_id = ?
         ORDER BY recorded_at ASC
         LIMIT 200`,
        [req.localUser!.familyId, id]
      );
      res.json({
        history: rows.map((r) => ({
          id: String(r.id),
          itemId: String(r.item_id),
          value: Number(r.value || 0),
          source: String(r.source || 'Manual Edit'),
          recordedAt: String(r.recorded_at || ''),
        })),
      });
    } catch {
      res.status(500).json({ error: 'Unable to load valuation history.' });
    }
  });

  router.get('/local/valuation-history', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const rows = await db.all<{
        id: string;
        item_id: string;
        value: number;
        source: string;
        recorded_at: string;
      }>(
        `SELECT id, item_id, value, source, recorded_at
         FROM item_valuation_history
         WHERE family_id = ?
         ORDER BY recorded_at ASC
         LIMIT 10000`,
        [req.localUser!.familyId]
      );
      res.json({
        history: rows.map((r) => ({
          id: String(r.id),
          itemId: String(r.item_id),
          value: Number(r.value || 0),
          source: String(r.source || 'Manual Edit'),
          recordedAt: String(r.recorded_at || ''),
        })),
      });
    } catch {
      res.status(500).json({ error: 'Unable to load portfolio valuation history.' });
    }
  });

  router.delete('/local/items/:id', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const id = cleanId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    try {
      const db = await storageManager.getAdapter();
      await db.run('DELETE FROM item_valuation_history WHERE item_id = ? AND family_id = ?', [
        id,
        req.localUser!.familyId,
      ]);
      await db.run('DELETE FROM loans WHERE item_id = ? AND family_id = ?', [id, req.localUser!.familyId]);
      await db.run('DELETE FROM items WHERE id = ? AND family_id = ?', [id, req.localUser!.familyId]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to delete item.' });
    }
  });

  router.post('/local/items/bulk-delete', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(
      new Set(
        rawIds
          .map((x) => cleanId(x))
          .filter((id): id is string => Boolean(id))
      )
    ).slice(0, 500);

    if (ids.length === 0) {
      res.status(400).json({ error: 'Provide at least one valid item ID.' });
      return;
    }

    try {
      const db = await storageManager.getAdapter();
      const familyId = req.localUser!.familyId;
      const placeholders = ids.map(() => '?').join(', ');
      await db.run(
        `DELETE FROM item_valuation_history WHERE family_id = ? AND item_id IN (${placeholders})`,
        [familyId, ...ids]
      );
      await db.run(`DELETE FROM loans WHERE family_id = ? AND item_id IN (${placeholders})`, [
        familyId,
        ...ids,
      ]);
      const result = await db.run(
        `DELETE FROM items WHERE family_id = ? AND id IN (${placeholders})`,
        [familyId, ...ids]
      );
      res.json({ ok: true, deletedCount: Number((result as any)?.changes ?? ids.length) });
    } catch {
      res.status(500).json({ error: 'Unable to delete selected items.' });
    }
  });

  router.delete('/local/collections/:scope', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const scope = String(req.params.scope || '').toLowerCase();
    if (!VALID_FIELD_SCOPES.has(scope)) {
      res.status(400).json({ error: 'Invalid collection scope.' });
      return;
    }
    const includeCustomFields = String(req.query.includeCustomFields || '').toLowerCase() === 'true';

    try {
      const db = await storageManager.getAdapter();
      const familyId = req.localUser!.familyId;

      if (scope === 'all') {
        await db.run('DELETE FROM item_valuation_history WHERE family_id = ?', [familyId]);
        await db.run('DELETE FROM loans WHERE family_id = ?', [familyId]);
        const result = await db.run('DELETE FROM items WHERE family_id = ?', [familyId]);
        if (includeCustomFields) {
          await db.run('DELETE FROM custom_field_defs WHERE family_id = ?', [familyId]);
        }
        res.json({ ok: true, deletedCount: Number((result as any)?.changes ?? 0) });
        return;
      }

      const matchingRows = await db.all<{ id: string }>(
        'SELECT id FROM items WHERE family_id = ? AND collection_type = ?',
        [familyId, scope]
      );
      const ids = matchingRows.map((r) => String(r.id)).filter(Boolean);
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const ph = chunk.map(() => '?').join(', ');
        await db.run(
          `DELETE FROM item_valuation_history WHERE family_id = ? AND item_id IN (${ph})`,
          [familyId, ...chunk]
        );
        await db.run(`DELETE FROM loans WHERE family_id = ? AND item_id IN (${ph})`, [
          familyId,
          ...chunk,
        ]);
      }
      const result = await db.run(
        'DELETE FROM items WHERE family_id = ? AND collection_type = ?',
        [familyId, scope]
      );
      if (includeCustomFields) {
        await db.run(
          'DELETE FROM custom_field_defs WHERE family_id = ? AND collection_type = ?',
          [familyId, scope]
        );
      }
      res.json({ ok: true, deletedCount: Number((result as any)?.changes ?? ids.length) });
    } catch {
      res.status(500).json({ error: 'Unable to delete collection.' });
    }
  });

  router.post('/local/items/bulk', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : [];
    const customFields = Array.isArray(req.body?.customFieldDefs)
      ? req.body.customFieldDefs.slice(0, 40)
      : [];

    try {
      const db = await storageManager.getAdapter();
      const now = new Date().toISOString();
      const existingFieldRows = await db.all<{ id: string; field_key: string; collection_type: string }>(
        'SELECT id, field_key, collection_type FROM custom_field_defs WHERE family_id = ?',
        [req.localUser!.familyId]
      );
      const existingFieldIds = new Set(existingFieldRows.map((r) => String(r.id)));
      const existingFieldKeys = new Set(
        existingFieldRows.map((r) => `${String(r.collection_type)}|${String(r.field_key).toLowerCase()}`)
      );

      for (const cf of customFields) {
        const id = cleanId(cf.id) || makeServerId('cf');
        const label = cleanStr(cf.label, 80);
        const key = cleanStr(cf.fieldKey, 64).replace(/[^a-zA-Z0-9_]/g, '');
        const scope = VALID_FIELD_SCOPES.has(cf.collectionType) ? cf.collectionType : 'all';
        if (!label || !key) continue;
        const scopeKey = `${scope}|${key.toLowerCase()}`;
        if (existingFieldIds.has(id) || existingFieldKeys.has(scopeKey)) continue;
        await db.run(
          `INSERT INTO custom_field_defs (id, family_id, owner_id, collection_type, label, field_key, field_type, options_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            req.localUser!.familyId,
            req.localUser!.uid,
            scope,
            label,
            key,
            VALID_FIELD_TYPES.has(cf.fieldType) ? cf.fieldType : 'text',
            JSON.stringify(Array.isArray(cf.options) ? cf.options.slice(0, 20).map(String) : []),
            now,
            now,
          ]
        );
        existingFieldIds.add(id);
        existingFieldKeys.add(scopeKey);
      }

      const upsert = req.body?.upsert === true;
      const updateMode = req.body?.updateMode === 'valuations' ? 'valuations' : 'full';
      const batchValuationSource = cleanStr(req.body?.valuationSource, 80) || 'CSV Import';
      const existingItemRows = await db.all<{
        id: string;
        custom_fields_json: string;
        current_value: number;
        purchase_price: number;
        updated_at: string;
        created_at: string;
        metadata_source: string;
      }>(
        'SELECT id, custom_fields_json, current_value, purchase_price, updated_at, created_at, metadata_source FROM items WHERE family_id = ?',
        [req.localUser!.familyId]
      );
      const existingItemIds = new Set(existingItemRows.map((r) => String(r.id)));
      const existingItemMeta = new Map(
        existingItemRows.map((r) => [
          String(r.id),
          {
            currentValue: Number(r.current_value || 0),
            updatedAt: String(r.updated_at || r.created_at || ''),
            metadataSource: String(r.metadata_source || 'Prior Value'),
          },
        ])
      );
      const existingCustomFieldsById = new Map<string, Record<string, string | number | boolean>>();
      if (upsert && updateMode === 'valuations') {
        for (const r of existingItemRows) {
          try {
            const parsed = JSON.parse(String(r.custom_fields_json || '{}'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              existingCustomFieldsById.set(String(r.id), parsed as Record<string, string | number | boolean>);
            }
          } catch {
            existingCustomFieldsById.set(String(r.id), {});
          }
        }
      }

      let insertedCount = 0;
      let updatedCount = 0;
      for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const id = cleanId(raw.id) || makeServerId('item');
        if (existingItemIds.has(id)) {
          if (!upsert) continue;
          if (updateMode === 'valuations') {
            const mergedCf = cleanCustomFields({
              ...(existingCustomFieldsById.get(id) || {}),
              ...(raw.customFields && typeof raw.customFields === 'object' && !Array.isArray(raw.customFields)
                ? (raw.customFields as Record<string, unknown>)
                : {}),
            });
            const nextVal = cleanNum(raw.currentValue, 0, 10000000, 0);
            const prevMeta = existingItemMeta.get(id);
            await db.run(
              `UPDATE items SET
                purchase_price = ?,
                current_value = ?,
                custom_fields_json = ?,
                updated_at = ?
               WHERE id = ? AND family_id = ?`,
              [
                cleanNum(raw.purchasePrice, 0, 10000000, 0),
                nextVal,
                JSON.stringify(mergedCf),
                now,
                id,
                req.localUser!.familyId,
              ]
            );
            if (prevMeta) {
              await recordValuationChange(
                db,
                req.localUser!.familyId,
                id,
                prevMeta.currentValue,
                prevMeta.updatedAt,
                prevMeta.metadataSource,
                nextVal,
                batchValuationSource,
                now
              );
              existingItemMeta.set(id, {
                currentValue: nextVal,
                updatedAt: now,
                metadataSource: batchValuationSource,
              });
            }
            existingCustomFieldsById.set(id, mergedCf);
            updatedCount++;
          } else {
            await insertOrUpdateItem(
              db,
              req.localUser!.familyId,
              req.localUser!.uid,
              raw,
              false,
              id,
              batchValuationSource
            );
            updatedCount++;
          }
          continue;
        }
        const colType = VALID_TYPES.has(String(raw.collectionType)) ? String(raw.collectionType) : 'books';
        const condition = VALID_CONDITIONS.has(String(raw.condition)) ? String(raw.condition) : 'near_mint';
        const status = VALID_STATUSES.has(String(raw.status)) ? String(raw.status) : 'owned';
        const itemCurrentValue = cleanNum(raw.currentValue, 0, 10000000, 0);
        const itemMetaSource = cleanStr(raw.metadataSource, 80) || 'Manual Entry';
        await db.run(
          `INSERT INTO items (
            id, family_id, owner_id, collection_type, title, subtitle, creator,
            publisher, release_year, barcode, format, genre, item_condition, status,
            location, purchase_price, current_value, purchase_date, rating, cover_url,
            notes, quantity, tags_json, custom_fields_json, loaned_to, loan_date,
            loan_due_date, metadata_source, encrypted_private_notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            req.localUser!.familyId,
            req.localUser!.uid,
            colType,
            cleanStr(raw.title, 240) || 'Untitled',
            cleanStr(raw.subtitle, 240),
            cleanStr(raw.creator, 200),
            cleanStr(raw.publisher, 160),
            Math.round(cleanNum(raw.releaseYear, 0, 2100, 0)),
            cleanStr(raw.barcode, 64),
            cleanStr(raw.format, 80),
            cleanStr(raw.genre, 100),
            condition,
            status,
            cleanStr(raw.location, 120),
            cleanNum(raw.purchasePrice, 0, 10000000, 0),
            itemCurrentValue,
            cleanStr(raw.purchaseDate, 32),
            cleanNum(raw.rating, 0, 5, 0),
            cleanCoverUrl(raw.coverUrl),
            cleanStr(raw.notes, 2000),
            Math.round(cleanNum(raw.quantity, 1, 9999, 1)),
            JSON.stringify(cleanTags(raw.tags)),
            JSON.stringify(cleanCustomFields(raw.customFields)),
            cleanStr(raw.loanedTo, 120),
            cleanStr(raw.loanDate, 32),
            cleanStr(raw.loanDueDate, 32),
            itemMetaSource,
            cleanStr(raw.encryptedPrivateNotes, 12000),
            now,
            now,
          ]
        );
        if (itemCurrentValue > 0) {
          await recordValuationSnapshot(
            db,
            req.localUser!.familyId,
            id,
            itemCurrentValue,
            itemMetaSource || batchValuationSource,
            now
          );
        }
        existingItemIds.add(id);
        insertedCount++;
      }
      res.status(201).json({ count: insertedCount, updatedCount });
    } catch {
      res.status(500).json({ error: 'Unable to import items.' });
    }
  });

  // ---- Custom Fields ----
  router.post('/local/custom-fields', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const label = cleanStr(req.body?.label, 80);
    const fieldKey = cleanStr(req.body?.fieldKey, 64).replace(/[^a-zA-Z0-9_]/g, '');
    if (!label || !fieldKey) {
      res.status(400).json({ error: 'Field label and key are required.' });
      return;
    }
    const id = cleanId(req.body?.id) || makeServerId('cf');
    const now = new Date().toISOString();
    try {
      const db = await storageManager.getAdapter();
      await db.run(
        `INSERT INTO custom_field_defs (id, family_id, owner_id, collection_type, label, field_key, field_type, options_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.localUser!.familyId,
          req.localUser!.uid,
          VALID_FIELD_SCOPES.has(req.body?.collectionType) ? req.body.collectionType : 'all',
          label,
          fieldKey,
          VALID_FIELD_TYPES.has(req.body?.fieldType) ? req.body.fieldType : 'text',
          JSON.stringify(Array.isArray(req.body?.options) ? req.body.options.slice(0, 20).map(String) : []),
          now,
          now,
        ]
      );
      const row = await db.get('SELECT * FROM custom_field_defs WHERE id = ?', [id]);
      res.status(201).json({ field: mapCustomFieldRow(row!) });
    } catch {
      res.status(500).json({ error: 'Unable to save custom field.' });
    }
  });

  router.delete('/local/custom-fields/:id', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const id = cleanId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid field ID.' });
      return;
    }
    try {
      const db = await storageManager.getAdapter();
      await db.run('DELETE FROM custom_field_defs WHERE id = ? AND family_id = ?', [
        id,
        req.localUser!.familyId,
      ]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to delete custom field.' });
    }
  });

  // ---- Loans ----
  router.post('/local/loans', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const itemId = cleanId(req.body?.itemId);
    const borrowerName = cleanStr(req.body?.borrowerName, 120);
    if (!itemId || !borrowerName) {
      res.status(400).json({ error: 'Item and borrower name are required.' });
      return;
    }
    const borrowerContact = cleanStr(req.body?.borrowerContact, 160);
    const loanDate = cleanStr(req.body?.loanDate, 32) || new Date().toISOString().slice(0, 10);
    const dueDate = cleanStr(req.body?.dueDate, 32);
    const notes = cleanStr(req.body?.notes, 500);
    const loanId = cleanId(req.body?.id) || makeServerId('loan');
    const now = new Date().toISOString();

    try {
      const db = await storageManager.getAdapter();
      const itemRow = await db.get<{ title: string; collection_type: string }>(
        'SELECT title, collection_type FROM items WHERE id = ? AND family_id = ?',
        [itemId, req.localUser!.familyId]
      );
      if (!itemRow) {
        res.status(404).json({ error: 'Item not found.' });
        return;
      }

      await db.run(
        `INSERT INTO loans (
          id, family_id, owner_id, item_id, item_title, collection_type,
          borrower_name, borrower_contact, loan_date, due_date, returned_date,
          status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          loanId,
          req.localUser!.familyId,
          req.localUser!.uid,
          itemId,
          itemRow.title,
          itemRow.collection_type,
          borrowerName,
          borrowerContact,
          loanDate,
          dueDate,
          '',
          'active',
          notes,
          now,
          now,
        ]
      );
      await db.run(
        'UPDATE items SET loaned_to = ?, loan_date = ?, loan_due_date = ?, updated_at = ? WHERE id = ? AND family_id = ?',
        [borrowerName, loanDate, dueDate, now, itemId, req.localUser!.familyId]
      );

      const loanRow = await db.get('SELECT * FROM loans WHERE id = ?', [loanId]);
      res.status(201).json({ loan: mapLoanRow(loanRow!) });
    } catch {
      res.status(500).json({ error: 'Unable to record loan.' });
    }
  });

  router.post('/local/loans/:id/return', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const loanId = cleanId(req.params.id);
    if (!loanId) {
      res.status(400).json({ error: 'Invalid loan ID.' });
      return;
    }
    const now = new Date().toISOString();
    const returnedDate = now.slice(0, 10);
    try {
      const db = await storageManager.getAdapter();
      const loanRow = await db.get<{ item_id: string }>(
        'SELECT item_id FROM loans WHERE id = ? AND family_id = ?',
        [loanId, req.localUser!.familyId]
      );
      if (!loanRow) {
        res.status(404).json({ error: 'Loan not found.' });
        return;
      }

      await db.run(
        "UPDATE loans SET status = 'returned', returned_date = ?, updated_at = ? WHERE id = ? AND family_id = ?",
        [returnedDate, now, loanId, req.localUser!.familyId]
      );
      await db.run(
        "UPDATE items SET loaned_to = '', loan_date = '', loan_due_date = '', updated_at = ? WHERE id = ? AND family_id = ?",
        [now, loanRow.item_id, req.localUser!.familyId]
      );
      res.json({ ok: true, returnedDate });
    } catch {
      res.status(500).json({ error: 'Unable to mark loan returned.' });
    }
  });

  // ---- Sales (Single Items & Lots) ----
  router.post('/local/sales', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const rawItemIds: unknown[] = Array.isArray(req.body?.itemIds) ? req.body.itemIds : [];
    const itemIds = Array.from(
      new Set(
        rawItemIds
          .map((x) => cleanId(x))
          .filter((id): id is string => Boolean(id))
      )
    ).slice(0, 500);

    if (itemIds.length === 0) {
      res.status(400).json({ error: 'Select at least one valid item to sell.' });
      return;
    }

    const rawSalePrice = Number(req.body?.salePrice);
    if (!Number.isFinite(rawSalePrice) || rawSalePrice < 0 || rawSalePrice > 100_000_000) {
      res.status(400).json({ error: 'Sale price must be a non-negative amount.' });
      return;
    }

    const salePrice = cleanNum(rawSalePrice, 0, 100_000_000, 0);
    const fees = cleanNum(req.body?.fees, 0, 100_000_000, 0);
    const shippingCost = cleanNum(req.body?.shippingCost, 0, 100_000_000, 0);
    const netProceeds = Math.round((salePrice - fees - shippingCost) * 100) / 100;

    const now = new Date().toISOString();
    const rawDate = cleanStr(req.body?.saleDate, 10);
    const saleDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : now.slice(0, 10);
    const buyer = cleanStr(req.body?.buyer, 120);
    const platform = cleanStr(req.body?.platform, 80);
    const notes = cleanStr(req.body?.notes, 2000);
    const requestedTitle = cleanStr(req.body?.lotTitle, 240);

    const familyId = req.localUser!.familyId;
    const ownerId = req.localUser!.uid;

    try {
      const db = await storageManager.getAdapter();
      const placeholders = itemIds.map(() => '?').join(', ');
      const itemRows = await db.all<Record<string, unknown>>(
        `SELECT id, collection_type, title, subtitle, creator, barcode, format,
                item_condition, quantity, purchase_price, current_value, cover_url
         FROM items
         WHERE family_id = ? AND id IN (${placeholders})`,
        [familyId, ...itemIds]
      );

      if (itemRows.length !== itemIds.length) {
        res.status(404).json({ error: 'One or more selected items were not found in your collection.' });
        return;
      }

      const roundMoney = (v: number) => Math.round(v * 100) / 100;
      const valueWeights = itemRows.map(
        (r) => Math.max(0, Number(r.current_value || 0)) * Math.max(1, Math.round(Number(r.quantity || 1)))
      );
      const valueSum = valueWeights.reduce((s, w) => s + w, 0);
      const costWeights = itemRows.map(
        (r) => Math.max(0, Number(r.purchase_price || 0)) * Math.max(1, Math.round(Number(r.quantity || 1)))
      );
      const costSum = costWeights.reduce((s, w) => s + w, 0);
      const weights = valueSum > 0 ? valueWeights : costSum > 0 ? costWeights : itemRows.map(() => 1);
      const weightSum = weights.reduce((s, w) => s + w, 0) || itemRows.length;

      let assigned = 0;
      const snapshots = itemRows.map((row, idx) => {
        let allocatedSalePrice: number;
        if (itemRows.length === 1) {
          allocatedSalePrice = salePrice;
        } else if (idx === itemRows.length - 1) {
          allocatedSalePrice = Math.max(0, roundMoney(salePrice - assigned));
        } else {
          allocatedSalePrice = roundMoney((salePrice * weights[idx]) / weightSum);
          assigned += allocatedSalePrice;
        }
        const qty = Math.max(1, Math.round(Number(row.quantity || 1)));
        return {
          id: makeServerId('sitem'),
          itemId: String(row.id),
          collectionType: String(row.collection_type || 'books'),
          title: cleanStr(row.title, 240) || 'Untitled Item',
          subtitle: cleanStr(row.subtitle, 240),
          creator: cleanStr(row.creator, 240),
          barcode: cleanStr(row.barcode, 64),
          format: cleanStr(row.format, 120),
          condition: cleanStr(row.item_condition, 40) || 'near_mint',
          quantity: qty,
          purchasePrice: Math.max(0, roundMoney(Number(row.purchase_price || 0))),
          estimatedValue: Math.max(0, roundMoney(Number(row.current_value || 0))),
          coverUrl: cleanCoverUrl(row.cover_url),
          allocatedSalePrice,
        };
      });

      const totalCostBasis = roundMoney(
        snapshots.reduce((sum, s) => sum + s.purchasePrice * s.quantity, 0)
      );
      const profit = roundMoney(netProceeds - totalCostBasis);
      const saleType = snapshots.length > 1 ? 'lot' : 'single';

      let lotTitle = requestedTitle;
      if (!lotTitle) {
        if (snapshots.length === 1) {
          lotTitle = snapshots[0].title;
        } else {
          const typeLabels: Record<string, string> = {
            books: 'Books',
            movies: 'Movies',
            comics: 'Comics',
            cards: 'Trading Cards',
            music: 'Music',
            games: 'Video Games',
          };
          const types = new Set(snapshots.map((s) => s.collectionType));
          lotTitle =
            types.size === 1
              ? `${snapshots.length}-Item ${typeLabels[snapshots[0].collectionType] || 'Collection'} Lot`
              : `${snapshots.length}-Item Mixed Lot`;
        }
      }

      const saleId = makeServerId('sale');
      await db.run(
        `INSERT INTO sales (
          id, family_id, owner_id, sale_type, lot_title,
          sale_price, fees, shipping_cost, net_proceeds,
          total_cost_basis, profit, sale_date, buyer, platform,
          notes, items_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          saleId,
          familyId,
          ownerId,
          saleType,
          lotTitle,
          salePrice,
          fees,
          shippingCost,
          netProceeds,
          totalCostBasis,
          profit,
          saleDate,
          buyer,
          platform,
          notes,
          JSON.stringify(snapshots),
          now,
          now,
        ]
      );

      // Remove sold item(s) and their active/past metadata from the live collection.
      await db.run(
        `DELETE FROM item_valuation_history WHERE family_id = ? AND item_id IN (${placeholders})`,
        [familyId, ...itemIds]
      );
      await db.run(`DELETE FROM loans WHERE family_id = ? AND item_id IN (${placeholders})`, [
        familyId,
        ...itemIds,
      ]);
      await db.run(`DELETE FROM items WHERE family_id = ? AND id IN (${placeholders})`, [
        familyId,
        ...itemIds,
      ]);

      const saleRow = await db.get<Record<string, unknown>>(
        'SELECT * FROM sales WHERE id = ? AND family_id = ?',
        [saleId, familyId]
      );
      res.status(201).json({ sale: mapSaleRow(saleRow!), removedItemIds: itemIds });
    } catch {
      res.status(500).json({ error: 'Unable to record sale.' });
    }
  });

  router.delete('/local/sales/:id', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const saleId = cleanId(req.params.id);
    if (!saleId) {
      res.status(400).json({ error: 'Invalid sale ID.' });
      return;
    }
    try {
      const db = await storageManager.getAdapter();
      const existing = await db.get<{ id: string }>(
        'SELECT id FROM sales WHERE id = ? AND family_id = ?',
        [saleId, req.localUser!.familyId]
      );
      if (!existing) {
        res.status(404).json({ error: 'Sale record not found.' });
        return;
      }
      await db.run('DELETE FROM sales WHERE id = ? AND family_id = ?', [
        saleId,
        req.localUser!.familyId,
      ]);
      res.json({ ok: true, id: saleId });
    } catch {
      res.status(500).json({ error: 'Unable to delete sale record.' });
    }
  });

  // ---- External Metadata Provider API Keys (Owner-only, .env always takes precedence) ----
  router.put('/providers/keys', requireLocalAuth, requireOwner, async (req: AuthedRequest, res: Response) => {
    const envVar = cleanStr(req.body?.envVar, 64);
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey : '';
    if (!isAllowedProviderEnvVar(envVar)) {
      res.status(400).json({ error: 'Unsupported metadata provider key.' });
      return;
    }
    try {
      await setStoredProviderKey(envVar, apiKey);
      const meta = await getProviderKeyMeta(envVar);
      res.json({ ok: true, envVar, ...meta });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save provider key.',
      });
    }
  });

  router.delete('/providers/keys/:envVar', requireLocalAuth, requireOwner, async (req: AuthedRequest, res: Response) => {
    const envVar = cleanStr(req.params.envVar, 64);
    if (!isAllowedProviderEnvVar(envVar)) {
      res.status(400).json({ error: 'Unsupported metadata provider key.' });
      return;
    }
    try {
      await deleteStoredProviderKey(envVar);
      const meta = await getProviderKeyMeta(envVar);
      res.json({ ok: true, envVar, ...meta });
    } catch {
      res.status(500).json({ error: 'Unable to remove provider key.' });
    }
  });

  // ---- TCDB Trading Card Scraper (Authenticated, strict tcdb.com allowlist) ----
  router.post('/tcdb/card', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    try {
      const card = await scrapeTcdbCard(url);
      res.json({ card });
    } catch (err) {
      if (err instanceof TcdbError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Unable to retrieve card details from tcdb.com.' });
    }
  });

  router.post('/tcdb/checklist', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    try {
      const checklist = await scrapeTcdbChecklist(url);
      res.json({ checklist });
    } catch (err) {
      if (err instanceof TcdbError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Unable to retrieve checklist from tcdb.com.' });
    }
  });

  // ---- Universal Auto-Importer URL Lookup (Authenticated, strict host allowlist & canonical APIs) ----
  router.post('/auto-import/url', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.slice(0, 600) : '';
    try {
      const item = await importItemFromUrl(url);
      res.json({ item });
    } catch (err) {
      if (err instanceof AutoImportError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Unable to import item details from that URL right now.' });
    }
  });

  // ---- Free Public TCG APIs (Scryfall, Pokémon TCG API, YGOPRODeck) ----
  const ALLOWED_TCG_PROVIDERS = new Set<TcgProvider>(['scryfall', 'pokemon', 'yugioh']);

  router.get('/tcg/sets', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const rawProvider = String(req.query.provider || '').toLowerCase() as TcgProvider;
    const query = cleanStr(req.query.q, 120);
    if (!ALLOWED_TCG_PROVIDERS.has(rawProvider)) {
      res.status(400).json({ error: 'Unsupported TCG provider. Choose scryfall, pokemon, or yugioh.' });
      return;
    }
    try {
      const sets = await searchTcgSets(rawProvider, query);
      res.json({ sets });
    } catch (err) {
      if (err instanceof TcgApiError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Unable to load sets from the TCG API.' });
    }
  });

  router.post('/tcg/checklist', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const rawProvider = String(req.body?.provider || '').toLowerCase() as TcgProvider;
    const setCode = cleanStr(req.body?.setCode, 64);
    const setName = cleanStr(req.body?.setName, 200);
    if (!ALLOWED_TCG_PROVIDERS.has(rawProvider)) {
      res.status(400).json({ error: 'Unsupported TCG provider.' });
      return;
    }
    if (!setCode && !setName) {
      res.status(400).json({ error: 'Select a set to import.' });
      return;
    }
    try {
      const checklist = await fetchTcgSetChecklist(rawProvider, setCode, setName);
      res.json({ checklist });
    } catch (err) {
      if (err instanceof TcgApiError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Unable to fetch set checklist from the TCG API.' });
    }
  });

  router.get('/tcg/search', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    const rawProvider = String(req.query.provider || 'all').toLowerCase();
    const provider: TcgProvider | 'all' =
      rawProvider === 'all' || ALLOWED_TCG_PROVIDERS.has(rawProvider as TcgProvider)
        ? (rawProvider as TcgProvider | 'all')
        : 'all';
    const q = cleanStr(req.query.q, 120);
    if (!q) {
      res.status(400).json({ error: 'Enter a card name to search.' });
      return;
    }
    try {
      const cards = await searchTcgCards(provider, q);
      res.json({ cards });
    } catch (err) {
      if (err instanceof TcgApiError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Unable to search TCG cards right now.' });
    }
  });

  // ---- Card Checklists CRUD (Family-scoped SQL persistence) ----
  router.get('/local/checklists', requireLocalAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const familyId = req.localUser!.familyId;
      const listRows = await db.all<Record<string, unknown>>(
        'SELECT * FROM card_checklists WHERE family_id = ? ORDER BY updated_at DESC, created_at DESC',
        [familyId]
      );
      const entryRows = await db.all<Record<string, unknown>>(
        'SELECT * FROM card_checklist_entries WHERE family_id = ? ORDER BY sort_order ASC, id ASC',
        [familyId]
      );

      const entriesByList = new Map<string, Array<Record<string, unknown>>>();
      for (const e of entryRows) {
        const cid = String(e.checklist_id);
        const bucket = entriesByList.get(cid) || [];
        bucket.push({
          id: String(e.id),
          checklistId: cid,
          cardNumber: String(e.card_number || ''),
          title: String(e.title || ''),
          player: String(e.player || ''),
          team: String(e.team || ''),
          notes: String(e.notes || ''),
          tcdbUrl: String(e.tcdb_url || ''),
          frontImageUrl: String(e.front_image_url || ''),
          backImageUrl: String(e.back_image_url || ''),
          estimatedValue: Number(e.estimated_value || 0),
          owned: Boolean(Number(e.owned || 0)),
          itemId: String(e.item_id || ''),
          sortOrder: Number(e.sort_order || 0),
        });
        entriesByList.set(cid, bucket);
      }

      const checklists = listRows.map((row) => {
        const id = String(row.id);
        const entries = entriesByList.get(id) || [];
        const ownedCount = entries.filter((e) => e.owned).length;
        return {
          id,
          familyId: String(row.family_id),
          ownerId: String(row.owner_id),
          title: String(row.title),
          seriesUrl: String(row.series_url || ''),
          publisher: String(row.publisher || ''),
          sport: String(row.sport || ''),
          releaseYear: Number(row.release_year || 0),
          totalCards: Number(row.total_cards || entries.length),
          ownedCount,
          createdAt: String(row.created_at || ''),
          updatedAt: String(row.updated_at || ''),
          entries,
        };
      });

      res.json({ checklists });
    } catch {
      res.status(500).json({ error: 'Unable to load card checklists.' });
    }
  });

  router.post('/local/checklists', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const body = req.body || {};
    const title = cleanStr(body.title, 240);
    if (!title) {
      res.status(400).json({ error: 'Checklist title is required.' });
      return;
    }

    const ALLOWED_SERIES_HOSTS = new Set([
      'tcdb.com',
      'www.tcdb.com',
      'scryfall.com',
      'www.scryfall.com',
      'pokemontcg.io',
      'www.pokemontcg.io',
      'ygoprodeck.com',
      'db.ygoprodeck.com',
    ]);
    let seriesUrl = '';
    if (typeof body.seriesUrl === 'string' && body.seriesUrl.trim()) {
      try {
        const parsed = new URL(body.seriesUrl.trim());
        if (
          (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
          !parsed.username &&
          !parsed.password &&
          ALLOWED_SERIES_HOSTS.has(parsed.hostname.toLowerCase())
        ) {
          parsed.protocol = 'https:';
          seriesUrl = parsed.toString().slice(0, 580);
        } else {
          res.status(400).json({ error: 'Series URL must be a valid tcdb.com or supported TCG catalog address.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Series URL must be a valid tcdb.com or supported TCG catalog address.' });
        return;
      }
    }

    const publisher = cleanStr(body.publisher, 160);
    const sport = cleanStr(body.sport, 100);
    const releaseYear = Math.round(cleanNum(body.releaseYear, 0, 2100, 0));

    let rawEntries: Array<Record<string, unknown>> = [];
    if (Array.isArray(body.entries) && body.entries.length > 0) {
      rawEntries = body.entries.slice(0, 1000) as Array<Record<string, unknown>>;
    } else if (typeof body.manualLines === 'string' && body.manualLines.trim()) {
      rawEntries = parseManualChecklistLines(body.manualLines) as unknown as Array<Record<string, unknown>>;
    }

    if (rawEntries.length === 0) {
      res.status(400).json({ error: 'Add at least one card to the checklist.' });
      return;
    }

    const now = new Date().toISOString();
    const checklistId = makeServerId('chk');
    const familyId = req.localUser!.familyId;
    const ownerId = req.localUser!.uid;

    try {
      const db = await storageManager.getAdapter();
      await db.run(
        `INSERT INTO card_checklists (
          id, family_id, owner_id, title, series_url, publisher, sport, release_year, total_cards, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [checklistId, familyId, ownerId, title, seriesUrl, publisher, sport, releaseYear, rawEntries.length, now, now]
      );

      // Load existing owned cards so newly created checklists automatically check off already-owned cards
      const existingCardRows = await db.all(
        `SELECT * FROM items WHERE family_id = ? AND collection_type = 'cards' AND status = 'owned'`,
        [familyId]
      );
      const existingOwnedCards = existingCardRows.map(mapItemRow);

      const savedEntries = [];
      for (let i = 0; i < rawEntries.length; i++) {
        const e = rawEntries[i] || {};
        const entryId = makeServerId('che');
        const cardNumber = cleanStr(e.cardNumber, 64);
        const player = cleanStr(e.player, 200);
        const entryTitle = cleanStr(e.title, 240) || (cardNumber ? `${player || 'Card'} #${cardNumber}` : player || `Card ${i + 1}`);
        const team = cleanStr(e.team, 160);
        const notes = cleanStr(e.notes, 500);
        let tcdbUrl = '';
        if (typeof e.tcdbUrl === 'string' && e.tcdbUrl.trim()) {
          try {
            tcdbUrl = parseTcdbUrl(e.tcdbUrl).url.toString();
          } catch {
            tcdbUrl = '';
          }
        }
        let frontImageUrl = cleanCoverUrl(e.frontImageUrl);
        let backImageUrl = cleanCoverUrl(e.backImageUrl);
        let estimatedValue = cleanNum(e.estimatedValue, 0, 10_000_000, 0);
        let owned = e.owned === true ? 1 : 0;
        let itemId = cleanId(e.itemId);

        if (owned === 0 && existingOwnedCards.length > 0) {
          const match = existingOwnedCards.find((card) =>
            doesCardMatchChecklistEntry(
              {
                id: card.id,
                title: card.title,
                creator: card.creator,
                customFields: card.customFields || {},
              },
              { title, seriesUrl },
              { itemId, tcdbUrl, cardNumber, player, title: entryTitle }
            )
          );
          if (match) {
            owned = 1;
            itemId = match.id;
            if (match.coverUrl && (!frontImageUrl || /tcdb\.com/i.test(frontImageUrl))) {
              frontImageUrl = cleanCoverUrl(match.coverUrl);
            }
            const matchBack =
              typeof match.customFields?.backCoverUrl === 'string'
                ? cleanCoverUrl(match.customFields.backCoverUrl)
                : '';
            if (matchBack && (!backImageUrl || /tcdb\.com/i.test(backImageUrl))) {
              backImageUrl = matchBack;
            }
            if (match.currentValue > 0 && estimatedValue <= 0) {
              estimatedValue = match.currentValue;
            }
          }
        }

        await db.run(
          `INSERT INTO card_checklist_entries (
            id, checklist_id, family_id, card_number, title, player, team, notes,
            tcdb_url, front_image_url, back_image_url, estimated_value, owned, item_id, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            entryId,
            checklistId,
            familyId,
            cardNumber,
            entryTitle,
            player,
            team,
            notes,
            tcdbUrl,
            frontImageUrl,
            backImageUrl,
            estimatedValue,
            owned,
            itemId,
            i,
          ]
        );
        savedEntries.push({
          id: entryId,
          checklistId,
          cardNumber,
          title: entryTitle,
          player,
          team,
          notes,
          tcdbUrl,
          frontImageUrl,
          backImageUrl,
          estimatedValue,
          owned: owned === 1,
          itemId,
          sortOrder: i,
        });
      }

      res.status(201).json({
        checklist: {
          id: checklistId,
          familyId,
          ownerId,
          title,
          seriesUrl,
          publisher,
          sport,
          releaseYear,
          totalCards: savedEntries.length,
          ownedCount: savedEntries.filter((e) => e.owned).length,
          createdAt: now,
          updatedAt: now,
          entries: savedEntries,
        },
      });
    } catch {
      res.status(500).json({ error: 'Unable to save card checklist.' });
    }
  });

  router.patch(
    '/local/checklists/:id/entries/bulk',
    requireLocalAuth,
    requireEditor,
    async (req: AuthedRequest, res: Response) => {
      const checklistId = cleanId(req.params.id);
      if (!checklistId) {
        res.status(400).json({ error: 'Invalid checklist ID.' });
        return;
      }
      const rawUpdates: unknown[] = Array.isArray(req.body?.updates) ? req.body.updates : [];
      if (rawUpdates.length === 0) {
        res.status(400).json({ error: 'Provide at least one checklist entry update.' });
        return;
      }
      if (rawUpdates.length > 1000) {
        res.status(400).json({ error: 'Too many checklist updates in one request (max 1,000).' });
        return;
      }

      const updates: Array<{ entryId: string; owned: number; itemId: string }> = [];
      for (const raw of rawUpdates) {
        if (!raw || typeof raw !== 'object') continue;
        const u = raw as Record<string, unknown>;
        const entryId = cleanId(u.entryId);
        if (!entryId) continue;
        updates.push({
          entryId,
          owned: u.owned ? 1 : 0,
          itemId: typeof u.itemId === 'string' ? cleanId(u.itemId) : '',
        });
      }
      if (updates.length === 0) {
        res.status(400).json({ error: 'No valid checklist entry IDs provided.' });
        return;
      }

      const familyId = req.localUser!.familyId;
      const now = new Date().toISOString();

      try {
        const db = await storageManager.getAdapter();
        const checklist = await db.get<Record<string, unknown>>(
          'SELECT id FROM card_checklists WHERE id = ? AND family_id = ?',
          [checklistId, familyId]
        );
        if (!checklist) {
          res.status(404).json({ error: 'Checklist not found.' });
          return;
        }

        for (const u of updates) {
          await db.run(
            'UPDATE card_checklist_entries SET owned = ?, item_id = ? WHERE id = ? AND checklist_id = ? AND family_id = ?',
            [u.owned, u.itemId, u.entryId, checklistId, familyId]
          );
        }
        await db.run('UPDATE card_checklists SET updated_at = ? WHERE id = ? AND family_id = ?', [
          now,
          checklistId,
          familyId,
        ]);

        res.json({ ok: true, updatedCount: updates.length });
      } catch {
        res.status(500).json({ error: 'Unable to bulk update checklist entries.' });
      }
    }
  );

  router.patch(
    '/local/checklists/:id/entries/:entryId',
    requireLocalAuth,
    requireEditor,
    async (req: AuthedRequest, res: Response) => {
      const checklistId = cleanId(req.params.id);
      const entryId = cleanId(req.params.entryId);
      if (!checklistId || !entryId) {
        res.status(400).json({ error: 'Invalid checklist or entry ID.' });
        return;
      }
      const owned = Boolean(req.body?.owned);
      const itemId = typeof req.body?.itemId === 'string' ? cleanId(req.body.itemId) : '';
      const frontImageUrl =
        typeof req.body?.frontImageUrl === 'string' ? cleanCoverUrl(req.body.frontImageUrl) : undefined;
      const backImageUrl =
        typeof req.body?.backImageUrl === 'string' ? cleanCoverUrl(req.body.backImageUrl) : undefined;
      const estimatedValue =
        typeof req.body?.estimatedValue === 'number' && Number.isFinite(req.body.estimatedValue)
          ? cleanNum(req.body.estimatedValue, 0, 10_000_000, 0)
          : undefined;
      const now = new Date().toISOString();

      try {
        const db = await storageManager.getAdapter();
        const existing = await db.get<Record<string, unknown>>(
          'SELECT id FROM card_checklist_entries WHERE id = ? AND checklist_id = ? AND family_id = ?',
          [entryId, checklistId, req.localUser!.familyId]
        );
        if (!existing) {
          res.status(404).json({ error: 'Checklist entry not found.' });
          return;
        }

        const sets: string[] = ['owned = ?', 'item_id = ?'];
        const params: unknown[] = [owned ? 1 : 0, itemId];
        if (frontImageUrl !== undefined) {
          sets.push('front_image_url = ?');
          params.push(frontImageUrl);
        }
        if (backImageUrl !== undefined) {
          sets.push('back_image_url = ?');
          params.push(backImageUrl);
        }
        if (estimatedValue !== undefined) {
          sets.push('estimated_value = ?');
          params.push(estimatedValue);
        }
        params.push(entryId, checklistId, req.localUser!.familyId);

        await db.run(
          `UPDATE card_checklist_entries SET ${sets.join(', ')} WHERE id = ? AND checklist_id = ? AND family_id = ?`,
          params
        );
        await db.run('UPDATE card_checklists SET updated_at = ? WHERE id = ? AND family_id = ?', [
          now,
          checklistId,
          req.localUser!.familyId,
        ]);

        res.json({ ok: true, owned, itemId });
      } catch {
        res.status(500).json({ error: 'Unable to update checklist entry.' });
      }
    }
  );

  router.patch('/local/checklists/:id', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const checklistId = cleanId(req.params.id);
    if (!checklistId) {
      res.status(400).json({ error: 'Invalid checklist ID.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 240);
    if (!title) {
      res.status(400).json({ error: 'Checklist title is required.' });
      return;
    }
    const publisher = cleanStr(body.publisher, 160);
    const sport = cleanStr(body.sport, 100);
    const releaseYear = Math.round(cleanNum(body.releaseYear, 0, 2100, 0));
    const rawSeriesUrl = cleanStr(body.seriesUrl, 580);
    let seriesUrl = '';
    if (rawSeriesUrl) {
      try {
        const u = new URL(rawSeriesUrl);
        if (u.protocol === 'https:' || u.protocol === 'http:') {
          seriesUrl = u.toString();
        }
      } catch {
        res.status(400).json({ error: 'Series URL must be a valid http/https link.' });
        return;
      }
    }

    try {
      const db = await storageManager.getAdapter();
      const existing = await db.get<{ id: string }>(
        'SELECT id FROM card_checklists WHERE id = ? AND family_id = ?',
        [checklistId, req.localUser!.familyId]
      );
      if (!existing) {
        res.status(404).json({ error: 'Checklist not found.' });
        return;
      }
      const now = new Date().toISOString();
      await db.run(
        `UPDATE card_checklists
         SET title = ?, publisher = ?, sport = ?, release_year = ?, series_url = ?, updated_at = ?
         WHERE id = ? AND family_id = ?`,
        [title, publisher, sport, releaseYear, seriesUrl, now, checklistId, req.localUser!.familyId]
      );
      res.json({
        ok: true,
        checklist: {
          id: checklistId,
          title,
          publisher,
          sport,
          releaseYear,
          seriesUrl,
          updatedAt: now,
        },
      });
    } catch {
      res.status(500).json({ error: 'Unable to update checklist details.' });
    }
  });

  router.delete('/local/checklists/:id', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    const checklistId = cleanId(req.params.id);
    if (!checklistId) {
      res.status(400).json({ error: 'Invalid checklist ID.' });
      return;
    }
    try {
      const db = await storageManager.getAdapter();
      await db.run('DELETE FROM card_checklists WHERE id = ? AND family_id = ?', [
        checklistId,
        req.localUser!.familyId,
      ]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Unable to delete checklist.' });
    }
  });

  return router;
}
