import { CollectionItem, CustomFieldDef, LoanRecord, SaleRecord, UserProfile } from '../types';
import { decryptString, encryptString } from './crypto';

const DB_NAME = 'foliovault_encrypted_cache';
const STORE_NAME = 'vault_blobs';
const DB_VERSION = 1;

export interface VaultSnapshot {
  familyId: string;
  items: CollectionItem[];
  customFieldDefs: CustomFieldDef[];
  loans: LoanRecord[];
  sales?: SaleRecord[];
  profile: UserProfile | null;
  savedAt: string;
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: string): Promise<void> {
  const db = await openCacheDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openCacheDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve((req.result as string) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openCacheDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveEncryptedSnapshot(
  scopeKey: string,
  snapshot: VaultSnapshot,
  passphrase?: string
): Promise<void> {
  try {
    const json = JSON.stringify(snapshot);
    const envelope = await encryptString(json, passphrase);
    await idbPut(`snapshot:${scopeKey}`, envelope);
  } catch (err) {
    console.warn('Encrypted offline cache write skipped:', err);
  }
}

export async function loadEncryptedSnapshot(
  scopeKey: string,
  passphrase?: string
): Promise<VaultSnapshot | null> {
  try {
    const envelope = await idbGet(`snapshot:${scopeKey}`);
    if (!envelope) return null;
    const json = await decryptString(envelope, passphrase);
    return JSON.parse(json) as VaultSnapshot;
  } catch {
    return null;
  }
}

export async function clearEncryptedSnapshot(scopeKey: string): Promise<void> {
  try {
    await idbDelete(`snapshot:${scopeKey}`);
  } catch {
    // ignore
  }
}

export async function hasEncryptedSnapshot(scopeKey: string): Promise<boolean> {
  try {
    const val = await idbGet(`snapshot:${scopeKey}`);
    return Boolean(val);
  } catch {
    return false;
  }
}

export function saveLastBackupTimestamp(scopeKey: string, iso: string): void {
  try {
    localStorage.setItem(`foliovault_backup_${scopeKey}`, iso);
  } catch {
    // ignore
  }
}

export function getLastBackupTimestamp(scopeKey: string): string | null {
  try {
    return localStorage.getItem(`foliovault_backup_${scopeKey}`);
  } catch {
    return null;
  }
}
