import { GoogleGenAI } from '@google/genai';

export type IdentifyCollectionType = 'books' | 'movies' | 'comics' | 'cards' | 'music' | 'games';

export interface AiItemIdentification {
  collectionType: IdentifyCollectionType;
  confidence: 'high' | 'medium' | 'low';
  summary: string;
  searchQuery: string;
  title: string;
  subtitle: string;
  creator: string;
  publisher: string;
  releaseYear?: number;
  format: string;
  genre: string;
  barcode: string;
  issueNumber: string;
  notes: string;
}

const ALLOWED_TYPES = new Set<IdentifyCollectionType>([
  'books',
  'movies',
  'comics',
  'cards',
  'music',
  'games',
]);

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_DECODED_BYTES = 4 * 1024 * 1024; // 4 MB

let cachedClient: { key: string; client: GoogleGenAI } | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (cachedClient && cachedClient.key === apiKey) {
    return cachedClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  cachedClient = { key: apiKey, client };
  return client;
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function cleanYear(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 1800 && val <= 2100) {
    return Math.round(val);
  }
  if (typeof val === 'string') {
    const match = val.match(/\b(18|19|20)\d{2}\b/);
    if (match) return Number(match[0]);
  }
  return undefined;
}

export function validateImagePayload(
  rawBase64: unknown,
  rawMimeType: unknown
): { ok: true; base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' } | { ok: false; error: string } {
  const mimeType = typeof rawMimeType === 'string' ? rawMimeType.trim().toLowerCase() : '';
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return { ok: false, error: 'Unsupported image format. Please upload a JPEG, PNG, or WebP photo.' };
  }

  if (typeof rawBase64 !== 'string' || !rawBase64.trim()) {
    return { ok: false, error: 'No image data received.' };
  }

  // Strip optional data URL prefix safely
  const stripped = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').replace(/\s+/g, '');
  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return { ok: false, error: 'Invalid image encoding.' };
  }

  const decodedBytes = Math.floor((stripped.length * 3) / 4);
  if (decodedBytes <= 0 || decodedBytes > MAX_DECODED_BYTES) {
    return { ok: false, error: 'Image is too large. Please use a photo under 4 MB.' };
  }

  return {
    ok: true,
    base64: stripped,
    mimeType: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
  };
}

export class AiIdentifyError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function identifyItemFromImage(
  base64: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  collectionHint: 'auto' | IdentifyCollectionType
): Promise<AiItemIdentification> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new AiIdentifyError(
      'AI image lookup requires GEMINI_API_KEY to be configured on the server.',
      503
    );
  }

  const hintText =
    collectionHint === 'auto'
      ? 'Determine whether this is a book, movie/TV release, comic book, music album (vinyl/CD/cassette), or video game.'
      : `The user indicated this item likely belongs to their "${collectionHint}" collection (override only if clearly another type).`;

  const prompt = [
    'Identify the physical media or collectible item shown in this photo (front cover, back cover, spine, disc, cartridge, vinyl label, comic slab label, or box).',
    hintText,
    'Read all visible text carefully: title, subtitle/edition, author/director/artist/developer, publisher/label/studio, issue number (for comics), release year, format (e.g. Hardcover, Paperback, Blu-ray, 4K UHD, Comic, Graphic Novel, Vinyl LP, CD, Switch Cartridge), genre, and any visible ISBN/UPC/catalog code.',
    'Do not invent a barcode if none is clearly legible.',
    'Keep searchQuery concise and optimized for catalog lookup (for comics, use "Series Issue", stripping "Vol." and cover variant letters like A/B; for books/movies/music/games, use "Title Creator").',
    'If the image is unreadable or does not show a collectible media item, set confidence to "low" and explain briefly in summary.',
  ].join('\n');

  let interaction;
  try {
    interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are an expert archival librarian and collectibles cataloger. Extract accurate bibliographic metadata from photos of books, movies, comics, music releases, and video games. Return concise JSON only.',
      generation_config: {
        thinking_level: 'low',
      },
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: base64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            collectionType: {
              type: 'string',
              enum: ['books', 'movies', 'comics', 'cards', 'music', 'games'],
              description: 'Best matching collection category.',
            },
            confidence: {
              type: 'string',
              enum: ['high', 'medium', 'low'],
              description: 'Confidence in the identification.',
            },
            summary: {
              type: 'string',
              description: 'One short sentence describing what was recognized or any uncertainty.',
            },
            searchQuery: {
              type: 'string',
              description: 'Concise catalog lookup query (no extra punctuation).',
            },
            title: { type: 'string', description: 'Main title (for comics include issue number, e.g. Spider-Man #300).' },
            subtitle: { type: 'string', description: 'Subtitle, edition, or variant label if visible.' },
            creator: { type: 'string', description: 'Author, director, artist, writer, or developer.' },
            publisher: { type: 'string', description: 'Publisher, studio, record label, or platform maker.' },
            releaseYear: { type: 'integer', description: '4-digit release or publication year, or 0 if unknown.' },
            format: { type: 'string', description: 'Physical format such as Hardcover, Blu-ray, Comic, Vinyl LP, PS5.' },
            genre: { type: 'string', description: 'Primary genre or category.' },
            barcode: { type: 'string', description: 'Visible ISBN/UPC/EAN digits only, or empty string.' },
            issueNumber: { type: 'string', description: 'Comic issue number if applicable, else empty string.' },
            notes: { type: 'string', description: 'Brief edition, grading slab, or distinguishing markings observed.' },
          },
          required: [
            'collectionType',
            'confidence',
            'summary',
            'searchQuery',
            'title',
          ],
        },
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const statusMatch = msg.match(/\b(400|401|403|404|429|500|502|503)\b/);
    const code = statusMatch ? Number(statusMatch[1]) : 502;
    if (code === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
      throw new AiIdentifyError(
        'AI lookup rate limit reached. Please wait a few seconds and try again.',
        429
      );
    }
    if (code === 401 || code === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
      throw new AiIdentifyError(
        'The server Gemini API key appears invalid or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
        403
      );
    }
    throw new AiIdentifyError('Unable to analyze the image right now. Please try again.', 502);
  }

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new AiIdentifyError('No identification result was returned for this photo.', 502);
  }

  let parsed: Record<string, unknown>;
  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AiIdentifyError('Could not read structured details from the AI response.', 502);
  }

  const rawType = cleanText(parsed.collectionType, 20).toLowerCase() as IdentifyCollectionType;
  const fallbackType: IdentifyCollectionType =
    collectionHint !== 'auto' && ALLOWED_TYPES.has(collectionHint) ? collectionHint : 'books';
  const collectionType: IdentifyCollectionType = ALLOWED_TYPES.has(rawType)
    ? rawType
    : fallbackType;

  const rawConf = cleanText(parsed.confidence, 12).toLowerCase();
  const confidence: 'high' | 'medium' | 'low' =
    rawConf === 'high' || rawConf === 'medium' ? rawConf : 'low';

  const title = cleanText(parsed.title, 200);
  const creator = cleanText(parsed.creator, 180);
  const searchQuery = cleanText(parsed.searchQuery, 120) || [title, creator].filter(Boolean).join(' ').slice(0, 120);
  const barcode = cleanText(parsed.barcode, 32).replace(/[^0-9Xx\-]/g, '');

  return {
    collectionType,
    confidence,
    summary: cleanText(parsed.summary, 280),
    searchQuery,
    title,
    subtitle: cleanText(parsed.subtitle, 180),
    creator,
    publisher: cleanText(parsed.publisher, 140),
    releaseYear: cleanYear(parsed.releaseYear),
    format: cleanText(parsed.format, 60),
    genre: cleanText(parsed.genre, 90),
    barcode,
    issueNumber: cleanText(parsed.issueNumber, 24),
    notes: cleanText(parsed.notes, 320),
  };
}
