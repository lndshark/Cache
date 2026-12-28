const ALLOWED_INPUT_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
const MAX_SOURCE_BYTES = 15 * 1024 * 1024; // 15 MB raw file limit
const MAX_DIMENSION_PX = 960;
const OUTPUT_QUALITY = 0.82;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    img.src = src;
  });
}

/**
 * Validates, resizes, and compresses a user-selected raster image into a compact
 * base64 data URL suitable for either server upload or encrypted browser-vault storage.
 */
export async function prepareCoverDataUrl(file: File): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  const extMatch = file.name.toLowerCase().match(/\.(jpe?g|png|webp|gif)$/);
  if (!ALLOWED_INPUT_TYPES.has(mime) && !extMatch) {
    throw new Error('Choose a JPEG, PNG, WebP, or GIF image.');
  }
  if (file.size <= 0) {
    throw new Error('Selected image file is empty.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Image must be 15 MB or smaller.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (origW <= 0 || origH <= 0) {
    throw new Error('Image dimensions could not be determined.');
  }

  // Keep small animated GIFs intact if they already fit comfortably under 1 MB
  if (mime === 'image/gif' && file.size <= 950_000 && Math.max(origW, origH) <= MAX_DIMENSION_PX) {
    return rawDataUrl;
  }

  const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(origW, origH));
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return rawDataUrl;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Prefer WebP for smaller, sharper covers; fall back to JPEG if unsupported
  let compressed = canvas.toDataURL('image/webp', OUTPUT_QUALITY);
  if (!compressed.startsWith('data:image/webp')) {
    compressed = canvas.toDataURL('image/jpeg', OUTPUT_QUALITY);
  }
  if (compressed.length > 2_600_000) {
    compressed = canvas.toDataURL('image/jpeg', 0.7);
  }
  if (compressed.length > 2_700_000) {
    throw new Error('Compressed image is still too large. Please try a smaller photo.');
  }
  return compressed;
}
