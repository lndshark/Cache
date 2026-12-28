import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const UPLOAD_FILENAME_REGEX = /^cover_[a-f0-9]{24,64}\.(?:jpg|jpeg|png|webp|gif)$/;
export const UPLOAD_URL_REGEX = /^\/api\/uploads\/(cover_[a-f0-9]{24,64}\.(?:jpg|jpeg|png|webp|gif))$/;
export const MAX_COVER_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB decoded

const DATA_URL_REGEX = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/;

const EXT_CONTENT_TYPE: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

export function resolveUploadsDir(): string {
  const envSqlitePath = (process.env.SQLITE_PATH || '').trim();
  const baseDir = envSqlitePath
    ? path.dirname(path.resolve(envSqlitePath))
    : path.resolve(process.cwd(), 'data');
  const uploadsDir = path.resolve(baseDir, 'uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  return uploadsDir;
}

export type DetectedImageFormat = { ext: 'jpg' | 'png' | 'webp' | 'gif'; contentType: string };

/** Inspect real binary magic bytes so spoofed MIME types or non-image payloads are rejected. */
export function detectImageMagicBytes(buf: Buffer): DetectedImageFormat | null {
  if (!buf || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }
  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: 'gif', contentType: 'image/gif' };
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }

  return null;
}

export function isValidLocalUploadUrl(url: string): boolean {
  return UPLOAD_URL_REGEX.test(url);
}

export function decodeAndValidateCoverDataUrl(dataUrl: unknown): {
  ok: true;
  buffer: Buffer;
  format: DetectedImageFormat;
} | {
  ok: false;
  error: string;
} {
  if (typeof dataUrl !== 'string') {
    return { ok: false, error: 'Image data is required.' };
  }
  const trimmed = dataUrl.trim();
  const match = trimmed.match(DATA_URL_REGEX);
  if (!match) {
    return { ok: false, error: 'Only JPEG, PNG, WebP, or GIF images are supported.' };
  }

  const base64Clean = match[1].replace(/\s+/g, '');
  // Reject obviously oversized base64 payloads before decoding
  if (base64Clean.length > Math.ceil((MAX_COVER_UPLOAD_BYTES * 4) / 3) + 16) {
    return { ok: false, error: 'Cover image must be 2 MB or smaller after compression.' };
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Clean, 'base64');
  } catch {
    return { ok: false, error: 'Invalid image encoding.' };
  }

  if (buffer.length === 0) {
    return { ok: false, error: 'Uploaded image is empty.' };
  }
  if (buffer.length > MAX_COVER_UPLOAD_BYTES) {
    return { ok: false, error: 'Cover image must be 2 MB or smaller after compression.' };
  }

  const format = detectImageMagicBytes(buffer);
  if (!format) {
    return { ok: false, error: 'File content is not a valid JPEG, PNG, WebP, or GIF image.' };
  }

  return { ok: true, buffer, format };
}

export function saveCoverUpload(buffer: Buffer, ext: 'jpg' | 'png' | 'webp' | 'gif'): {
  filename: string;
  url: string;
} {
  const uploadsDir = resolveUploadsDir();
  const filename = `cover_${crypto.randomBytes(16).toString('hex')}.${ext}`;
  const targetPath = path.resolve(uploadsDir, filename);
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    throw new Error('Invalid upload target path.');
  }
  fs.writeFileSync(targetPath, buffer, { mode: 0o644 });
  return {
    filename,
    url: `/api/uploads/${filename}`,
  };
}

export function resolveCoverUploadFile(filename: string): {
  filePath: string;
  contentType: string;
} | null {
  const safeName = path.basename(String(filename || ''));
  if (!UPLOAD_FILENAME_REGEX.test(safeName)) return null;

  const uploadsDir = resolveUploadsDir();
  const resolved = path.resolve(uploadsDir, safeName);
  if (!resolved.startsWith(uploadsDir + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;

  const ext = path.extname(safeName).slice(1).toLowerCase();
  const contentType = EXT_CONTENT_TYPE[ext];
  if (!contentType) return null;

  return { filePath: resolved, contentType };
}
