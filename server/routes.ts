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

const VALID_TYPES = new Set(['books', 'movies', 'comics', 'music', 'games']);
const VALID_CONDITIONS = new Set(['mint', 'near_mint', 'very_good', 'good', 'fair', 'poor']);
const VALID_STATUSES = new Set(['owned', 'wishlist', 'ordered', 'sold']);
const VALID_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY']);
const VALID_SCHEDULES = new Set(['realtime', 'daily', 'weekly', 'manual']);
const VALID_VIEWS = new Set(['grid', 'list', 'gallery']);
const VALID_ROLES = new Set<LocalRole>(['owner', 'editor', 'viewer']);
const VALID_FIELD_SCOPES = new Set(['all', 'books', 'movies', 'comics', 'music', 'games']);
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
    else out[key] = cleanStr(String(v ?? ''), 240);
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
          JSON.stringify(['books', 'movies', 'comics', 'music', 'games']),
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
        const ordered = ['books', 'movies', 'comics', 'music', 'games'].filter((t) => picked.has(t));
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
                default_view, preferred_providers_json, created_at, updated_at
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
          JSON.stringify(req.localUser!.enabledCollections || ['books', 'movies', 'comics', 'music', 'games']),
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
      const [fam, itemRows, fieldRows, loanRows, memberRows] = await Promise.all([
        db.get<{ name: string }>('SELECT name FROM families WHERE id = ?', [fid]),
        db.all('SELECT * FROM items WHERE family_id = ? ORDER BY updated_at DESC LIMIT 25000', [fid]),
        db.all('SELECT * FROM custom_field_defs WHERE family_id = ? ORDER BY created_at ASC LIMIT 100', [fid]),
        db.all('SELECT * FROM loans WHERE family_id = ? ORDER BY created_at DESC LIMIT 500', [fid]),
        db.all(
          `SELECT uid, username, email, display_name, family_id, role,
                  currency, backup_schedule, last_backup_at, encryption_enabled,
                  default_view, preferred_providers_json, created_at, updated_at
           FROM users WHERE family_id = ? ORDER BY created_at ASC`,
          [fid]
        ),
      ]);

      res.json({
        familyName: fam?.name || 'Personal Vault',
        items: itemRows.map(mapItemRow),
        customFieldDefs: fieldRows.map(mapCustomFieldRow),
        loans: loanRows.map(mapLoanRow),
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

  router.post('/local/items', requireLocalAuth, requireEditor, async (req: AuthedRequest, res: Response) => {
    try {
      const db = await storageManager.getAdapter();
      const saved = await insertOrUpdateItem(db, req.localUser!.familyId, req.localUser!.uid, req.body || {}, true);
      res.status(201).json({ item: saved });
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
      res.json({ item: saved });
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

  return router;
}
