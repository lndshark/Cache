import { getEffectiveProviderKey } from './secrets.ts';

export type ValuationCollectionType = 'books' | 'movies' | 'comics' | 'cards' | 'music' | 'games';

export interface MarketValuationQuote {
  provider: 'PriceCharting' | 'Discogs' | 'eBay';
  estimatedValue: number;
  low: number;
  high: number;
  currency: string;
  matchedTitle: string;
  gradeLabel: string;
  methodology: string;
  sampleCount?: number;
  url?: string;
  tiers?: Array<{ label: string; value: number }>;
  updatedAt: string;
}

export interface MarketValuationRequest {
  type: ValuationCollectionType;
  query: string;
  barcode: string;
  condition: string;
  format: string;
  grade?: string;
  releaseYear?: number;
  purchasePrice?: number;
}

export interface MarketValuationResponse {
  quotes: MarketValuationQuote[];
  recommended: MarketValuationQuote | null;
  providersConfigured: {
    pricecharting: boolean;
    discogs: boolean;
    ebay: boolean;
  };
  errors: Array<{ provider: string; message: string }>;
  updatedAt: string;
}

const EBAY_CATEGORY_IDS: Record<ValuationCollectionType, string> = {
  comics: '259104', // Comic Books & Memorabilia
  cards: '212',     // Sports Trading Cards (non-sport also indexed broadly)
  books: '267',     // Books & Magazines
  movies: '11232',  // DVDs & Blu-ray Discs
  music: '11233',   // Music
  games: '139973',  // Video Games
};

function roundMoney(n: number): number {
  return Math.round(Math.max(0.01, Math.min(10_000_000, n)) * 100) / 100;
}

function cleanStr(val: unknown, maxLen = 180): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function safeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:') return u.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

async function fetchJson(
  url: string,
  options: RequestInit = {},
  timeoutMs = 7500
): Promise<{ ok: boolean; status: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Cache/1.0 (https://cache.local)',
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function parseNumericComicGrade(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.match(/\b(10(?:\.0)?|[0-9](?:\.[024568])?)\b/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 0.5 && num <= 10 ? num : null;
}

function formatComicGradeLabel(condition: string, rawGrade?: string): string {
  const numeric = parseNumericComicGrade(rawGrade);
  if (numeric !== null) return `Grade ${numeric.toFixed(1)}`;
  switch (condition) {
    case 'mint':
      return 'Mint / 9.8';
    case 'near_mint':
      return 'Near Mint / 9.2–9.4';
    case 'very_good':
      return 'Very Good / 6.0–8.0';
    case 'good':
      return 'Good / 4.0';
    case 'fair':
      return 'Fair / Ungraded';
    case 'poor':
      return 'Poor / Ungraded';
    default:
      return 'Ungraded';
  }
}

// ---------------------------------------------------------------------------
// 1. PriceCharting API (Comics & Video Games)
// ---------------------------------------------------------------------------

function penniesToDollars(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return roundMoney(n / 100);
}

export async function lookupPriceCharting(
  req: MarketValuationRequest,
  token: string
): Promise<MarketValuationQuote | null> {
  if (req.type !== 'comics' && req.type !== 'games') return null;
  if (!req.query && !req.barcode) return null;

  const params = new URLSearchParams({ t: token });
  if (req.barcode && /^[0-9]{8,14}$/.test(req.barcode.replace(/[^0-9]/g, ''))) {
    params.set('upc', req.barcode.replace(/[^0-9]/g, ''));
  } else {
    params.set('q', req.query.slice(0, 120));
  }

  const res = await fetchJson(`https://www.pricecharting.com/api/product?${params.toString()}`);
  if (!res.ok || !res.data || res.data.status === 'error') {
    throw new Error(res.data?.['error-message'] || `PriceCharting HTTP ${res.status}`);
  }

  const d = res.data;
  const matchedTitle = cleanStr(d['product-name'] || d['console-name'] || req.query, 180);

  if (req.type === 'comics') {
    // PriceCharting comic field mapping:
    // loose-price = Ungraded, new-price = Grade 4.0, cib-price = Grade 6.0,
    // box-only-price = Grade 8.0, manual-only-price = Grade 9.2, graded-price = Grade 9.8
    const tiersRaw: Array<{ label: string; value: number | null }> = [
      { label: 'Ungraded', value: penniesToDollars(d['loose-price']) },
      { label: 'Grade 4.0', value: penniesToDollars(d['new-price']) },
      { label: 'Grade 6.0', value: penniesToDollars(d['cib-price']) },
      { label: 'Grade 8.0', value: penniesToDollars(d['box-only-price']) },
      { label: 'Grade 9.2', value: penniesToDollars(d['manual-only-price']) },
      { label: 'Grade 9.8', value: penniesToDollars(d['graded-price']) },
    ];
    const tiers = tiersRaw.filter((t): t is { label: string; value: number } => t.value !== null);
    if (tiers.length === 0) return null;

    const numGrade = parseNumericComicGrade(req.grade);
    let preferredLabel = 'Ungraded';
    if (numGrade !== null) {
      if (numGrade >= 9.6) preferredLabel = 'Grade 9.8';
      else if (numGrade >= 9.0) preferredLabel = 'Grade 9.2';
      else if (numGrade >= 7.5) preferredLabel = 'Grade 8.0';
      else if (numGrade >= 5.5) preferredLabel = 'Grade 6.0';
      else if (numGrade >= 3.5) preferredLabel = 'Grade 4.0';
      else preferredLabel = 'Ungraded';
    } else if (req.condition === 'mint') {
      preferredLabel = 'Grade 9.8';
    } else if (req.condition === 'near_mint') {
      preferredLabel = 'Grade 9.2';
    } else if (req.condition === 'very_good') {
      preferredLabel = 'Grade 6.0';
    } else if (req.condition === 'good') {
      preferredLabel = 'Grade 4.0';
    }

    const picked = tiers.find((t) => t.label === preferredLabel) || tiers[0];
    const vals = tiers.map((t) => t.value);
    const low = roundMoney(Math.min(...vals));
    const high = roundMoney(Math.max(...vals));
    const id = cleanStr(d.id, 60);

    return {
      provider: 'PriceCharting',
      estimatedValue: picked.value,
      low: Math.min(picked.value, low),
      high: Math.max(picked.value, high),
      currency: 'USD',
      matchedTitle,
      gradeLabel: picked.label,
      methodology: 'Historical comic sales aggregated by grade tier.',
      url: id ? `https://www.pricecharting.com/game/${encodeURIComponent(id)}` : undefined,
      tiers,
      updatedAt: new Date().toISOString(),
    };
  }

  // Video games
  const tiersRaw: Array<{ label: string; value: number | null }> = [
    { label: 'Loose', value: penniesToDollars(d['loose-price']) },
    { label: 'Complete (CIB)', value: penniesToDollars(d['cib-price']) },
    { label: 'New / Sealed', value: penniesToDollars(d['new-price']) },
    { label: 'Graded', value: penniesToDollars(d['graded-price']) },
  ];
  const tiers = tiersRaw.filter((t): t is { label: string; value: number } => t.value !== null);
  if (tiers.length === 0) return null;

  const isSealed = /sealed|new|nib/i.test(req.format);
  const preferredLabel =
    req.condition === 'mint' && isSealed
      ? 'New / Sealed'
      : req.condition === 'near_mint' || req.condition === 'very_good'
        ? 'Complete (CIB)'
        : 'Loose';

  const picked = tiers.find((t) => t.label === preferredLabel) || tiers[0];
  const low = roundMoney(picked.value * 0.85);
  const high = roundMoney(picked.value * 1.15);
  const id = cleanStr(d.id, 60);

  return {
    provider: 'PriceCharting',
    estimatedValue: picked.value,
    low,
    high,
    currency: 'USD',
    matchedTitle,
    gradeLabel: picked.label,
    methodology: 'Historical game sales aggregated by completeness tier.',
    url: id ? `https://www.pricecharting.com/game/${encodeURIComponent(id)}` : undefined,
    tiers,
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 2. Discogs Marketplace Price Suggestions (Music: Vinyl / CDs / Cassettes)
// ---------------------------------------------------------------------------

const CONDITION_TO_DISCOGS_KEYS: Record<string, string[]> = {
  mint: ['Mint (M)', 'Near Mint (NM or M-)'],
  near_mint: ['Near Mint (NM or M-)', 'Very Good Plus (VG+)'],
  very_good: ['Very Good Plus (VG+)', 'Very Good (VG)'],
  good: ['Good Plus (G+)', 'Good (G)'],
  fair: ['Fair (F)', 'Good (G)'],
  poor: ['Poor (P)', 'Fair (F)'],
};

export async function lookupDiscogsPriceSuggestions(
  req: MarketValuationRequest,
  token: string
): Promise<MarketValuationQuote | null> {
  if (req.type !== 'music') return null;
  if (!req.query && !req.barcode) return null;

  const headers = {
    Authorization: `Discogs token=${token}`,
    'User-Agent': 'CacheCollectionManager/1.0',
  };

  const searchParams = new URLSearchParams({ type: 'release', per_page: '3' });
  if (req.barcode && /^[0-9\-]{8,16}$/.test(req.barcode)) {
    searchParams.set('barcode', req.barcode.replace(/[^0-9]/g, ''));
  } else {
    searchParams.set('q', req.query.slice(0, 120));
  }

  const searchRes = await fetchJson(
    `https://api.discogs.com/database/search?${searchParams.toString()}`,
    { headers }
  );
  if (!searchRes.ok || !Array.isArray(searchRes.data?.results) || searchRes.data.results.length === 0) {
    if (!searchRes.ok) throw new Error(`Discogs HTTP ${searchRes.status}`);
    return null;
  }

  const top = searchRes.data.results[0];
  const releaseId = Number(top?.id);
  if (!Number.isFinite(releaseId) || releaseId <= 0) return null;

  const sugRes = await fetchJson(
    `https://api.discogs.com/marketplace/price_suggestions/${encodeURIComponent(String(releaseId))}`,
    { headers }
  );
  if (!sugRes.ok || !sugRes.data || typeof sugRes.data !== 'object') {
    if (!sugRes.ok) throw new Error(`Discogs suggestions HTTP ${sugRes.status}`);
    return null;
  }

  const tiers: Array<{ label: string; value: number }> = [];
  let currency = 'USD';
  for (const [label, entry] of Object.entries(sugRes.data as Record<string, any>)) {
    const val = Number(entry?.value);
    if (Number.isFinite(val) && val > 0) {
      tiers.push({ label: cleanStr(label, 40), value: roundMoney(val) });
      if (typeof entry?.currency === 'string' && entry.currency.length === 3) {
        currency = entry.currency.toUpperCase();
      }
    }
  }
  if (tiers.length === 0) return null;

  const preferredKeys = CONDITION_TO_DISCOGS_KEYS[req.condition] || ['Very Good Plus (VG+)'];
  const picked =
    preferredKeys.map((k) => tiers.find((t) => t.label === k)).find(Boolean) ||
    tiers[Math.floor(tiers.length / 2)];

  const vals = tiers.map((t) => t.value);
  return {
    provider: 'Discogs',
    estimatedValue: picked.value,
    low: roundMoney(Math.min(...vals)),
    high: roundMoney(Math.max(...vals)),
    currency,
    matchedTitle: cleanStr(top?.title || req.query, 180),
    gradeLabel: picked.label,
    methodology: 'Condition-graded Discogs marketplace price suggestions.',
    url: `https://www.discogs.com/release/${encodeURIComponent(String(releaseId))}`,
    tiers,
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 3. eBay Browse API (All Collections — Active Market Comps + Outlier Filtering)
// ---------------------------------------------------------------------------

let ebayTokenCache: { token: string; expiresAt: number } | null = null;

async function getEbayAccessToken(clientId: string, clientSecret: string): Promise<string> {
  if (ebayTokenCache && Date.now() < ebayTokenCache.expiresAt - 60_000) {
    return ebayTokenCache.token;
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || typeof data?.access_token !== 'string') {
      throw new Error(`eBay OAuth HTTP ${res.status}`);
    }
    const ttlMs = Math.max(60, Number(data.expires_in) || 7200) * 1000;
    ebayTokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + ttlMs,
    };
    return data.access_token;
  } finally {
    clearTimeout(timer);
  }
}

const LOT_NOISE_RE =
  /\b(lot of|bundle|set of|collection of|complete run|mystery box|wholesale|bulk|grab bag|poster only|replica|facsimile reproduction)\b/i;
const SLAB_RE = /\b(cgc|cbcs|pgx|psa|bgs|slabbed)\b/i;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function computeEbayCompStats(
  summaries: Array<{ title?: string; price?: { value?: string | number; currency?: string } }>,
  preferGraded: boolean
): {
  estimatedValue: number;
  low: number;
  high: number;
  sampleCount: number;
  currency: string;
} | null {
  const candidates: Array<{ price: number; isSlab: boolean; currency: string }> = [];
  for (const s of summaries) {
    const title = typeof s?.title === 'string' ? s.title : '';
    if (LOT_NOISE_RE.test(title)) continue;
    const price = Number(s?.price?.value);
    if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) continue;
    const currency = typeof s?.price?.currency === 'string' ? s.price.currency.toUpperCase() : 'USD';
    candidates.push({ price, isSlab: SLAB_RE.test(title), currency });
  }

  if (candidates.length === 0) return null;

  const matchingTier = candidates.filter((c) => (preferGraded ? c.isSlab : !c.isSlab));
  const pool = matchingTier.length >= 3 ? matchingTier : candidates;
  const sortedPrices = pool.map((c) => c.price).sort((a, b) => a - b);

  // Trim extreme 10% tails when sample size allows
  const trimmed =
    sortedPrices.length >= 6
      ? sortedPrices.slice(
          Math.floor(sortedPrices.length * 0.1),
          Math.ceil(sortedPrices.length * 0.9)
        )
      : sortedPrices;

  const median = roundMoney(percentile(trimmed, 0.5));
  const low = roundMoney(percentile(trimmed, 0.25));
  const high = roundMoney(percentile(trimmed, 0.75));
  const currency = pool[0]?.currency || 'USD';

  return {
    estimatedValue: median,
    low: Math.min(median, low),
    high: Math.max(median, high),
    sampleCount: trimmed.length,
    currency,
  };
}

export async function lookupEbayMarketComps(
  req: MarketValuationRequest,
  clientId: string,
  clientSecret: string
): Promise<MarketValuationQuote | null> {
  const term = (req.query || req.barcode).trim();
  if (!term) return null;

  const numGrade = parseNumericComicGrade(req.grade);
  const preferGraded = Boolean(
    req.type === 'comics' && ((numGrade !== null && numGrade >= 9.0) || /\b(cgc|cbcs|pgx|slab)\b/i.test(req.format))
  );
  const q = preferGraded ? `${term} CGC ${numGrade ?? ''}`.trim() : term;

  const token = await getEbayAccessToken(clientId, clientSecret);
  const params = new URLSearchParams({
    q: q.slice(0, 100),
    category_ids: EBAY_CATEGORY_IDS[req.type],
    limit: '25',
    filter: 'buyingOptions:{FIXED_PRICE|AUCTION}',
  });

  const res = await fetchJson(
    `https://api.ebay.com/buy/browse/v1/item_summary/search?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
      },
    }
  );

  if (!res.ok) {
    throw new Error(`eBay Browse HTTP ${res.status}`);
  }

  const items = Array.isArray(res.data?.itemSummaries) ? res.data.itemSummaries : [];
  const stats = computeEbayCompStats(items, preferGraded);
  if (!stats) return null;

  const firstUrl = safeHttpsUrl(items[0]?.itemWebUrl);
  return {
    provider: 'eBay',
    estimatedValue: stats.estimatedValue,
    low: stats.low,
    high: stats.high,
    currency: stats.currency,
    matchedTitle: q,
    gradeLabel: preferGraded ? formatComicGradeLabel(req.condition, req.grade) : 'Raw / Standard Comps',
    methodology: `Median active eBay ask price (${stats.sampleCount} filtered listing${stats.sampleCount === 1 ? '' : 's'}).`,
    sampleCount: stats.sampleCount,
    url: firstUrl,
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

export async function fetchMarketValuations(
  req: MarketValuationRequest
): Promise<MarketValuationResponse> {
  const [pcToken, discogsToken, ebayClientId, ebayClientSecret] = await Promise.all([
    getEffectiveProviderKey('PRICECHARTING_API_TOKEN'),
    getEffectiveProviderKey('DISCOGS_TOKEN'),
    getEffectiveProviderKey('EBAY_CLIENT_ID'),
    getEffectiveProviderKey('EBAY_CLIENT_SECRET'),
  ]);

  const providersConfigured = {
    pricecharting: Boolean(pcToken),
    discogs: Boolean(discogsToken),
    ebay: Boolean(ebayClientId && ebayClientSecret),
  };

  const quotes: MarketValuationQuote[] = [];
  const errors: Array<{ provider: string; message: string }> = [];
  const tasks: Array<Promise<void>> = [];

  if (pcToken && (req.type === 'comics' || req.type === 'games')) {
    tasks.push(
      lookupPriceCharting(req, pcToken)
        .then((q) => {
          if (q) quotes.push(q);
        })
        .catch(() => {
          errors.push({ provider: 'PriceCharting', message: 'Unable to fetch PriceCharting quote.' });
        })
    );
  }

  if (discogsToken && req.type === 'music') {
    tasks.push(
      lookupDiscogsPriceSuggestions(req, discogsToken)
        .then((q) => {
          if (q) quotes.push(q);
        })
        .catch(() => {
          errors.push({ provider: 'Discogs', message: 'Unable to fetch Discogs price suggestions.' });
        })
    );
  }

  if (ebayClientId && ebayClientSecret) {
    tasks.push(
      lookupEbayMarketComps(req, ebayClientId, ebayClientSecret)
        .then((q) => {
          if (q) quotes.push(q);
        })
        .catch(() => {
          errors.push({ provider: 'eBay', message: 'Unable to fetch eBay market comps.' });
        })
    );
  }

  await Promise.all(tasks);

  // Prefer historical-sales sources (PriceCharting / Discogs) over active eBay asks
  const rank: Record<MarketValuationQuote['provider'], number> = {
    PriceCharting: 1,
    Discogs: 1,
    eBay: 2,
  };
  quotes.sort((a, b) => rank[a.provider] - rank[b.provider]);

  return {
    quotes,
    recommended: quotes[0] || null,
    providersConfigured,
    errors,
    updatedAt: new Date().toISOString(),
  };
}
