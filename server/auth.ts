import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { storageManager } from './db.ts';

export type LocalRole = 'owner' | 'editor' | 'viewer';

export interface LocalUserRecord {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  familyId: string;
  role: LocalRole;
  currency: string;
  backupSchedule: string;
  lastBackupAt: string;
  encryptionEnabled: boolean;
  defaultView: string;
  preferredMetadataProviders: string[];
  enabledCollections: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AuthedRequest extends Request {
  localUser?: LocalUserRecord;
  sessionTokenHash?: string;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SECRET;
}

export function makeServerId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawToken)
    .digest('hex');
}

export function generateSessionToken(): { rawToken: string; tokenHash: string; expiresAt: string } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  return { rawToken, tokenHash, expiresAt };
}

const ALL_COLLECTION_TYPES = ['books', 'movies', 'comics', 'cards', 'music', 'games'] as const;

export function mapUserRow(row: Record<string, unknown>): LocalUserRecord {
  let providers: string[] = ['openlibrary', 'googlebooks', 'itunes', 'musicbrainz'];
  try {
    const parsed = JSON.parse(String(row.preferred_providers_json || '[]'));
    if (Array.isArray(parsed) && parsed.length > 0) providers = parsed.map(String);
  } catch {
    // keep default
  }
  let enabledCollections: string[] = [...ALL_COLLECTION_TYPES];
  try {
    const parsed = JSON.parse(String(row.enabled_collections_json || '[]'));
    if (Array.isArray(parsed) && parsed.length > 0) {
      const picked = new Set(parsed.map(String));
      const filtered = ALL_COLLECTION_TYPES.filter((t) => picked.has(t));
      if (filtered.length > 0) enabledCollections = filtered;
    }
  } catch {
    // keep default
  }
  return {
    uid: String(row.uid),
    username: String(row.username),
    email: String(row.email),
    displayName: String(row.display_name),
    familyId: String(row.family_id),
    role: (row.role === 'owner' || row.role === 'editor' ? row.role : 'viewer') as LocalRole,
    currency: String(row.currency || 'USD'),
    backupSchedule: String(row.backup_schedule || 'daily'),
    lastBackupAt: String(row.last_backup_at || ''),
    encryptionEnabled: Boolean(Number(row.encryption_enabled ?? 1)),
    defaultView: String(row.default_view || 'grid'),
    preferredMetadataProviders: providers,
    enabledCollections,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

// Lightweight brute-force protection for local login attempts
const loginFailures = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || entry.resetAt < now) return true;
  return entry.count < 12;
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || entry.resetAt < now) {
    loginFailures.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailure(key: string): void {
  loginFailures.delete(key);
}

export async function requireLocalAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 16) {
    res.status(401).json({ error: 'Invalid session token.' });
    return;
  }

  try {
    const db = await storageManager.getAdapter();
    const tokenHash = hashSessionToken(rawToken);
    const session = await db.get<{ user_uid: string; expires_at: string }>(
      'SELECT user_uid, expires_at FROM sessions WHERE token_hash = ?',
      [tokenHash]
    );
    if (!session || new Date(session.expires_at).getTime() < Date.now()) {
      if (session) {
        await db.run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
      }
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    const userRow = await db.get('SELECT * FROM users WHERE uid = ?', [session.user_uid]);
    if (!userRow) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }

    req.localUser = mapUserRow(userRow);
    req.sessionTokenHash = tokenHash;
    next();
  } catch {
    res.status(503).json({ error: 'Database unavailable right now.' });
  }
}

export function requireEditor(req: AuthedRequest, res: Response, next: NextFunction): void {
  const role = req.localUser?.role;
  if (role === 'owner' || role === 'editor') {
    next();
    return;
  }
  res.status(403).json({ error: 'Editor or owner permissions are required for this action.' });
}

export function requireOwner(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (req.localUser?.role === 'owner') {
    next();
    return;
  }
  res.status(403).json({ error: 'Owner permissions are required for this action.' });
}
