/**
 * Client-side Web Crypto encryption (AES-GCM 256-bit with PBKDF2 SHA-256 key derivation).
 * Used to encrypt offline cached collection snapshots and private item notes.
 */

const SALT_STORAGE_KEY = 'foliovault_kdf_salt_v1';
const DEVICE_SECRET_KEY = 'foliovault_device_seed_v1';
const ITERATIONS = 120000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

function getOrCreateSalt(): Uint8Array {
  try {
    const existing = localStorage.getItem(SALT_STORAGE_KEY);
    if (existing) return base64ToBytes(existing);
  } catch {
    // ignore
  }
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  try {
    localStorage.setItem(SALT_STORAGE_KEY, bytesToBase64(salt));
  } catch {
    // ignore
  }
  return salt;
}

export function getDeviceKeySeed(): string {
  try {
    const existing = localStorage.getItem(DEVICE_SECRET_KEY);
    if (existing) return existing;
  } catch {
    // ignore
  }
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const seed = bytesToBase64(bytes);
  try {
    localStorage.setItem(DEVICE_SECRET_KEY, seed);
  } catch {
    // ignore
  }
  return seed;
}

async function deriveKey(passphrase: string, saltBytes?: Uint8Array): Promise<{ key: CryptoKey; salt: Uint8Array }> {
  const salt = saltBytes ?? getOrCreateSalt();
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  return { key, salt };
}

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM-256';
  s: string; // base64 salt
  iv: string; // base64 12-byte IV
  ct: string; // base64 ciphertext
}

export async function encryptString(plaintext: string, passphrase?: string): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error('Web Crypto API unavailable in this browser context.');
  }
  const secret = passphrase && passphrase.trim().length > 0 ? passphrase : getDeviceKeySeed();
  const { key, salt } = await deriveKey(secret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoded)
  );
  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: 'AES-GCM-256',
    s: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertext)),
  };
  return JSON.stringify(envelope);
}

export async function decryptString(envelopeJson: string, passphrase?: string): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error('Web Crypto API unavailable in this browser context.');
  }
  const parsed = JSON.parse(envelopeJson) as EncryptedEnvelope;
  if (!parsed || parsed.v !== 1 || !parsed.ct || !parsed.iv || !parsed.s) {
    throw new Error('Invalid encrypted envelope format.');
  }
  const secret = passphrase && passphrase.trim().length > 0 ? passphrase : getDeviceKeySeed();
  const salt = base64ToBytes(parsed.s);
  const iv = base64ToBytes(parsed.iv);
  const ct = base64ToBytes(parsed.ct);
  const { key } = await deriveKey(secret, salt);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ct)
  );
  return new TextDecoder().decode(plainBuf);
}

export async function verifyPassphraseAgainstEnvelope(envelopeJson: string, passphrase: string): Promise<boolean> {
  try {
    await decryptString(envelopeJson, passphrase);
    return true;
  } catch {
    return false;
  }
}

export function isEncryptedEnvelope(value?: string): boolean {
  if (!value || !value.startsWith('{')) return false;
  try {
    const obj = JSON.parse(value);
    return obj?.v === 1 && obj?.alg === 'AES-GCM-256' && typeof obj?.ct === 'string';
  } catch {
    return false;
  }
}
