import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { storageManager } from './db.ts';

export const ALLOWED_PROVIDER_ENV_VARS = [
  'GOOGLE_BOOKS_API_KEY',
  'TMDB_API_KEY',
  'DISCOGS_TOKEN',
  'COMICVINE_API_KEY',
  'TWITCH_CLIENT_ID',
  'TWITCH_CLIENT_SECRET',
  'RAWG_API_KEY',
  'PRICECHARTING_API_TOKEN',
  'EBAY_CLIENT_ID',
  'EBAY_CLIENT_SECRET',
] as const;

export type ProviderEnvVar = (typeof ALLOWED_PROVIDER_ENV_VARS)[number];

const ALLOWED_SET = new Set<string>(ALLOWED_PROVIDER_ENV_VARS);
const SETTING_PREFIX = 'provider_key:';

export type KeySource = 'env' | 'settings' | 'none';

export interface ProviderKeyMeta {
  configured: boolean;
  source: KeySource;
  maskedHint: string | null;
}

export function isAllowedProviderEnvVar(name: string): name is ProviderEnvVar {
  return ALLOWED_SET.has(name);
}

let cachedMasterKey: Buffer | null = null;

function getMasterKey(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(`cache-secrets-v1:${envSecret}`).digest();
  }
  if (cachedMasterKey) return cachedMasterKey;

  const dataDir = path.resolve(process.cwd(), 'data');
  const keyFile = path.resolve(dataDir, '.cache_key');
  if (!keyFile.startsWith(dataDir + path.sep)) {
    throw new Error('Invalid key file path.');
  }

  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf8').trim();
      if (existing.length >= 32) {
        cachedMasterKey = crypto.createHash('sha256').update(`cache-secrets-v1:${existing}`).digest();
        return cachedMasterKey;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyFile, generated, { encoding: 'utf8', mode: 0o600 });
    cachedMasterKey = crypto.createHash('sha256').update(`cache-secrets-v1:${generated}`).digest();
    return cachedMasterKey;
  } catch {
    // Fallback to in-memory key if filesystem is read-only
    const ephemeral = crypto.randomBytes(32).toString('hex');
    cachedMasterKey = crypto.createHash('sha256').update(`cache-secrets-v1:${ephemeral}`).digest();
    return cachedMasterKey;
  }
}

function encryptSecret(plaintext: string): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  try {
    const key = getMasterKey();
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const ciphertext = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function maskHint(value: string): string {
  if (!value) return '';
  if (value.length >= 8) return `••••${value.slice(-4)}`;
  return '••••';
}

function getEnvValue(envVar: ProviderEnvVar): string {
  return (process.env[envVar] || '').trim();
}

async function getStoredEncryptedRow(envVar: ProviderEnvVar): Promise<string> {
  try {
    const db = await storageManager.getAdapter();
    const row = await db.get<{ setting_value: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = ?',
      [`${SETTING_PREFIX}${envVar}`]
    );
    return typeof row?.setting_value === 'string' ? row.setting_value : '';
  } catch {
    return '';
  }
}

export async function getEffectiveProviderKey(envVar: ProviderEnvVar): Promise<string> {
  const fromEnv = getEnvValue(envVar);
  if (fromEnv) return fromEnv;
  const encrypted = await getStoredEncryptedRow(envVar);
  if (!encrypted) return '';
  return decryptSecret(encrypted);
}

export async function getProviderKeyMeta(envVar: ProviderEnvVar): Promise<ProviderKeyMeta> {
  const fromEnv = getEnvValue(envVar);
  if (fromEnv) {
    return { configured: true, source: 'env', maskedHint: null };
  }
  const encrypted = await getStoredEncryptedRow(envVar);
  if (encrypted) {
    const decrypted = decryptSecret(encrypted);
    if (decrypted) {
      return { configured: true, source: 'settings', maskedHint: maskHint(decrypted) };
    }
  }
  return { configured: false, source: 'none', maskedHint: null };
}

export async function setStoredProviderKey(envVar: ProviderEnvVar, rawValue: string): Promise<void> {
  if (!isAllowedProviderEnvVar(envVar)) {
    throw new Error('Unsupported provider key.');
  }
  if (getEnvValue(envVar)) {
    throw new Error(`${envVar} is already defined in the server environment (.env) and cannot be overridden in Settings.`);
  }
  const cleaned = rawValue.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned || cleaned.length > 300) {
    throw new Error('Provide a valid API key (1–300 characters).');
  }
  const encrypted = encryptSecret(cleaned);
  const now = new Date().toISOString();
  const settingKey = `${SETTING_PREFIX}${envVar}`;
  const db = await storageManager.getAdapter();

  if (db.engine === 'mariadb') {
    await db.run(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = VALUES(updated_at)`,
      [settingKey, encrypted, now]
    );
  } else {
    await db.run(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`,
      [settingKey, encrypted, now]
    );
  }
}

export async function deleteStoredProviderKey(envVar: ProviderEnvVar): Promise<void> {
  if (!isAllowedProviderEnvVar(envVar)) {
    throw new Error('Unsupported provider key.');
  }
  const db = await storageManager.getAdapter();
  await db.run('DELETE FROM app_settings WHERE setting_key = ?', [`${SETTING_PREFIX}${envVar}`]);
}
