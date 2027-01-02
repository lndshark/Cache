import QRCode from 'qrcode';
import { FIELD_LIMITS } from '../types';

const LOCATION_SCHEME_PREFIX = 'cache://location/';
const LOCATION_ALT_PREFIX = 'cache:location:';
const LOCATION_SHORT_PREFIX = 'CACHE-LOC:';

function normalizeOrigin(raw?: string): string {
  const candidate =
    String(raw || '').trim() ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  if (!candidate) return '';
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function cleanLocationName(raw: string): string {
  return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, FIELD_LIMITS.location);
}

/**
 * Builds the QR payload string for a storage location.
 * Uses a full URL (`https://<origin>/?location=<name>`) when an HTTP(S) origin is available
 * so both a phone's native camera app and Cache's built-in scanner open the location's contents.
 */
export function buildLocationQrPayload(locationName: string, baseOrigin?: string): string {
  const clean = cleanLocationName(locationName);
  if (!clean) return '';
  const origin = normalizeOrigin(baseOrigin);
  if (origin) {
    return `${origin}/?location=${encodeURIComponent(clean)}`;
  }
  return `${LOCATION_SCHEME_PREFIX}${encodeURIComponent(clean)}`;
}

/**
 * Extracts a storage location name from a scanned QR code payload (or pasted string).
 * Supports Cache location URLs (`/?location=...`), `cache://location/...`, `cache:location:...`,
 * and `CACHE-LOC:...`. Returns `null` for regular barcodes or unrelated URLs.
 */
export function parseLocationQrPayload(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;

  if (trimmed.toUpperCase().startsWith(LOCATION_SHORT_PREFIX)) {
    const name = cleanLocationName(trimmed.slice(LOCATION_SHORT_PREFIX.length));
    return name || null;
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith(LOCATION_SCHEME_PREFIX)) {
    const tail = trimmed.slice(LOCATION_SCHEME_PREFIX.length).split(/[?#]/)[0];
    try {
      const name = cleanLocationName(decodeURIComponent(tail));
      return name || null;
    } catch {
      const name = cleanLocationName(tail);
      return name || null;
    }
  }

  if (lower.startsWith(LOCATION_ALT_PREFIX)) {
    const name = cleanLocationName(trimmed.slice(LOCATION_ALT_PREFIX.length));
    return name || null;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const locParam = url.searchParams.get('location');
      if (locParam !== null) {
        const name = cleanLocationName(locParam);
        return name || null;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Reads `?location=...` from the current browser URL when opened via an external QR scan.
 */
export function getLocationFromWindowUrl(): string | null {
  if (typeof window === 'undefined' || !window.location?.search) return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('location');
    if (raw === null) return null;
    const clean = cleanLocationName(raw);
    return clean || null;
  } catch {
    return null;
  }
}

/**
 * Removes `?location=...` from the address bar after applying it so future refreshes stay normal.
 */
export function clearLocationQueryFromWindowUrl(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('location')) return;
    url.searchParams.delete('location');
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', next);
  } catch {
    // ignore history errors in restricted contexts
  }
}

export async function generateLocationQrDataUrl(
  payload: string,
  options?: { width?: number; dark?: string; light?: string; margin?: number }
): Promise<string> {
  if (!payload) return '';
  return QRCode.toDataURL(payload, {
    width: options?.width ?? 360,
    margin: options?.margin ?? 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: options?.dark ?? '#0D0F12',
      light: options?.light ?? '#FFFFFF',
    },
  });
}

function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'storage-location'
  );
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      if (lines.length === maxLines - 1) {
        current = word;
        break;
      }
      current = word;
    }
  }
  if (current) lines.push(current);

  const lastIdx = Math.min(lines.length, maxLines) - 1;
  const trimmed = lines.slice(0, maxLines);
  if (trimmed[lastIdx] && ctx.measureText(trimmed[lastIdx]).width > maxWidth) {
    let s = trimmed[lastIdx];
    while (s.length > 1 && ctx.measureText(`${s}...`).width > maxWidth) {
      s = s.slice(0, -1);
    }
    trimmed[lastIdx] = `${s}...`;
  }
  return trimmed;
}

/**
 * Generates and downloads a print-ready high-contrast PNG sticker label for a storage location.
 */
export async function downloadLocationLabelPng(
  locationName: string,
  itemCount: number,
  payload: string
): Promise<void> {
  const qrDataUrl = await generateLocationQrDataUrl(payload, { width: 520, margin: 2 });
  if (!qrDataUrl) return;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to render QR code image.'));
    el.src = qrDataUrl;
  });

  const width = 640;
  const height = 800;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // High-contrast white label with crisp dark border for easy printing and scanning
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#111419';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, width - 40, height - 40);

  // Header eyebrow
  ctx.fillStyle = '#667085';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CACHE  ·  STORAGE LOCATION', width / 2, 74);

  // Divider line
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(64, 98);
  ctx.lineTo(width - 64, 98);
  ctx.stroke();

  // QR code centered
  const qrSize = 460;
  ctx.drawImage(img, (width - qrSize) / 2, 122, qrSize, qrSize);

  // Location name
  ctx.fillStyle = '#0D0F12';
  ctx.font = '700 38px system-ui, -apple-system, sans-serif';
  const nameLines = wrapCanvasText(ctx, locationName, width - 110, 2);
  let y = 636;
  for (const line of nameLines) {
    ctx.fillText(line, width / 2, y);
    y += 46;
  }

  // Item count & scan hint
  ctx.fillStyle = '#475467';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  const countLabel =
    itemCount === 0
      ? 'Scan to view location contents'
      : `${itemCount.toLocaleString()} item${itemCount === 1 ? '' : 's'} · Scan to view contents`;
  ctx.fillText(countLabel, width / 2, Math.min(y + 12, 748));

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cache-location-${slugifyFilename(locationName)}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
