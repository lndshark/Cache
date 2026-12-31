import type { ScrapedChecklistEntry, ScrapedTcdbChecklist } from './tcdb.ts';

export type TcgProvider = 'scryfall' | 'pokemon' | 'yugioh';

export interface TcgSetSummary {
  provider: TcgProvider;
  code: string;
  name: string;
  releaseYear: number;
  cardCount: number;
  publisher: string;
  sport: string;
  seriesUrl: string;
}

export interface TcgCardCandidate {
  provider: TcgProvider;
  title: string;
  player: string;
  series: string;
  cardNumber: string;
  publisher: string;
  sport: string;
  releaseYear: number;
  format: string;
  notes: string;
  frontImageUrl: string;
  backImageUrl: string;
  estimatedValue: number;
  externalUrl: string;
  metadataSource: string;
}

export class TcgApiError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'TcgApiError';
    this.status = status;
  }
}

const MAX_CHECKLIST_CARDS = 1000;
const ALLOWED_TCG_HOSTS = new Set([
  'api.scryfall.com',
  'api.pokemontcg.io',
  'db.ygoprodeck.com',
]);

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function safeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 580) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return '';
  }
}

function parseYear(raw: unknown): number {
  if (typeof raw === 'number' && raw >= 1900 && raw <= 2100) return Math.round(raw);
  if (typeof raw === 'string') {
    const m = raw.match(/\b(19\d{2}|20[0-3]\d)\b/);
    if (m) return parseInt(m[1], 10);
  }
  return 0;
}

function parseUsd(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return 0;
  return Math.round(n * 100) / 100;
}

async function fetchTcgJson(urlStr: string, extraHeaders: Record<string, string> = {}, timeoutMs = 12000): Promise<any> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new TcgApiError('Invalid TCG API request URL.', 400);
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_TCG_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new TcgApiError('Disallowed external TCG API host.', 400);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'CacheCollectionManager/1.0',
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return null;
    }
    if (res.status === 429) {
      throw new TcgApiError('The TCG API is temporarily rate-limiting requests. Wait a moment and try again.', 429);
    }
    if (!res.ok) {
      throw new TcgApiError(`TCG API returned HTTP ${res.status}.`, 502);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof TcgApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new TcgApiError('TCG API request timed out. Please try again.', 504);
    }
    throw new TcgApiError('Unable to reach the TCG API right now.', 502);
  } finally {
    clearTimeout(timer);
  }
}

// Lightweight 30-minute in-memory cache for full set catalogs (Scryfall & YGOPRODeck)
let scryfallSetsCache: { fetchedAt: number; sets: TcgSetSummary[] } | null = null;
let yugiohSetsCache: { fetchedAt: number; sets: TcgSetSummary[] } | null = null;
const SET_CACHE_TTL_MS = 30 * 60 * 1000;

function pokemonHeaders(): Record<string, string> {
  const key = (process.env.POKEMONTCG_API_KEY || '').trim();
  return key ? { 'X-Api-Key': key } : {};
}

export async function searchTcgSets(provider: TcgProvider, rawQuery: string): Promise<TcgSetSummary[]> {
  const q = cleanStr(rawQuery, 120);
  const qLower = q.toLowerCase();

  if (provider === 'scryfall') {
    if (!scryfallSetsCache || Date.now() - scryfallSetsCache.fetchedAt > SET_CACHE_TTL_MS) {
      const data = await fetchTcgJson('https://api.scryfall.com/sets');
      const list = Array.isArray(data?.data) ? data.data : [];
      const sets: TcgSetSummary[] = list
        .filter((s: any) => s && Number(s.card_count || 0) > 0 && s.set_type !== 'memorabilia')
        .map((s: any) => ({
          provider: 'scryfall' as const,
          code: cleanStr(s.code, 32),
          name: cleanStr(s.name, 200),
          releaseYear: parseYear(s.released_at),
          cardCount: Number(s.card_count || 0),
          publisher: 'Wizards of the Coast',
          sport: 'Magic: The Gathering',
          seriesUrl: safeHttpsUrl(s.scryfall_uri),
        }));
      scryfallSetsCache = { fetchedAt: Date.now(), sets };
    }
    const all = scryfallSetsCache.sets;
    if (!qLower) return all.slice(0, 40);
    return all
      .filter((s) => s.name.toLowerCase().includes(qLower) || s.code.toLowerCase().includes(qLower))
      .slice(0, 40);
  }

  if (provider === 'pokemon') {
    const safeQ = q.replace(/[^a-zA-Z0-9\s\-']/g, '').trim();
    const url = safeQ
      ? `https://api.pokemontcg.io/v2/sets?q=${encodeURIComponent(`name:"*${safeQ}*"`)}&orderBy=-releaseDate&pageSize=40`
      : 'https://api.pokemontcg.io/v2/sets?orderBy=-releaseDate&pageSize=40';
    const data = await fetchTcgJson(url, pokemonHeaders());
    const list = Array.isArray(data?.data) ? data.data : [];
    return list.map((s: any) => ({
      provider: 'pokemon' as const,
      code: cleanStr(s.id, 32),
      name: cleanStr(s.series ? `${s.name} (${s.series})` : s.name, 200),
      releaseYear: parseYear(s.releaseDate),
      cardCount: Number(s.total || s.printedTotal || 0),
      publisher: 'The Pokémon Company',
      sport: 'Pokémon TCG',
      seriesUrl: '',
    }));
  }

  if (provider === 'yugioh') {
    if (!yugiohSetsCache || Date.now() - yugiohSetsCache.fetchedAt > SET_CACHE_TTL_MS) {
      const data = await fetchTcgJson('https://db.ygoprodeck.com/api/v7/cardsets.php');
      const list = Array.isArray(data) ? data : [];
      const sets: TcgSetSummary[] = list
        .filter((s: any) => s && s.set_name && Number(s.num_of_cards || 0) > 0)
        .map((s: any) => ({
          provider: 'yugioh' as const,
          code: cleanStr(s.set_code, 32),
          name: cleanStr(s.set_name, 200),
          releaseYear: parseYear(s.tcg_date),
          cardCount: Number(s.num_of_cards || 0),
          publisher: 'Konami',
          sport: 'Yu-Gi-Oh!',
          seriesUrl: '',
        }))
        .sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0));
      yugiohSetsCache = { fetchedAt: Date.now(), sets };
    }
    const all = yugiohSetsCache.sets;
    if (!qLower) return all.slice(0, 40);
    return all
      .filter((s) => s.name.toLowerCase().includes(qLower) || s.code.toLowerCase().includes(qLower))
      .slice(0, 40);
  }

  throw new TcgApiError('Unsupported TCG provider.', 400);
}

function extractPokemonMarketPrice(card: any): number {
  const prices = card?.tcgplayer?.prices;
  if (prices && typeof prices === 'object') {
    for (const variant of [
      'holofoil',
      'normal',
      'reverseHolofoil',
      '1stEditionHolofoil',
      '1stEditionNormal',
      'unlimitedHolofoil',
    ]) {
      const p = prices[variant];
      const v = parseUsd(p?.market ?? p?.mid ?? p?.low);
      if (v > 0) return v;
    }
  }
  return parseUsd(card?.cardmarket?.prices?.averageSellPrice ?? card?.cardmarket?.prices?.trendPrice);
}

function extractScryfallImages(card: any): { front: string; back: string } {
  if (card?.image_uris) {
    return {
      front: safeHttpsUrl(card.image_uris.normal || card.image_uris.large || card.image_uris.small),
      back: '',
    };
  }
  if (Array.isArray(card?.card_faces) && card.card_faces.length > 0) {
    const f0 = card.card_faces[0]?.image_uris;
    const f1 = card.card_faces[1]?.image_uris;
    return {
      front: safeHttpsUrl(f0?.normal || f0?.large || f0?.small),
      back: safeHttpsUrl(f1?.normal || f1?.large || f1?.small),
    };
  }
  return { front: '', back: '' };
}

export async function fetchTcgSetChecklist(
  provider: TcgProvider,
  setCodeRaw: string,
  setNameRaw = ''
): Promise<ScrapedTcdbChecklist> {
  if (provider === 'scryfall') {
    const setCode = cleanStr(setCodeRaw, 32).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!setCode) throw new TcgApiError('Select a valid Magic set code.', 400);

    const setMeta = await fetchTcgJson(`https://api.scryfall.com/sets/${encodeURIComponent(setCode)}`);
    const setTitle = cleanStr(setMeta?.name || setNameRaw || setCode.toUpperCase(), 240);
    const releaseYear = parseYear(setMeta?.released_at);
    const seriesUrl = safeHttpsUrl(setMeta?.scryfall_uri);

    const cards: ScrapedChecklistEntry[] = [];
    let nextUrl: string | null = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(
      `e:${setCode}`
    )}&unique=prints&order=set`;
    let pages = 0;
    let truncated = false;

    while (nextUrl && pages < 6 && cards.length < MAX_CHECKLIST_CARDS) {
      if (pages > 0) await new Promise((r) => setTimeout(r, 120));
      const data = await fetchTcgJson(nextUrl);
      pages++;
      const list = Array.isArray(data?.data) ? data.data : [];
      for (const c of list) {
        if (cards.length >= MAX_CHECKLIST_CARDS) {
          truncated = true;
          break;
        }
        const imgs = extractScryfallImages(c);
        const cardNum = cleanStr(c.collector_number, 64);
        const name = cleanStr(c.name, 200);
        const rarity = cleanStr(c.rarity, 40);
        const typeLine = cleanStr(c.type_line, 120);
        const usd = parseUsd(c.prices?.usd ?? c.prices?.usd_foil ?? c.prices?.usd_etched);
        cards.push({
          cardNumber: cardNum,
          title: cardNum ? `${name} #${cardNum}` : name,
          player: name,
          team: typeLine.slice(0, 160),
          notes: rarity ? rarity.charAt(0).toUpperCase() + rarity.slice(1) : '',
          tcdbUrl: '',
          frontImageUrl: imgs.front,
          backImageUrl: imgs.back,
          estimatedValue: usd,
        });
      }
      if (data?.has_more && typeof data.next_page === 'string') {
        try {
          const nextParsed = new URL(data.next_page);
          nextUrl =
            nextParsed.protocol === 'https:' && nextParsed.hostname === 'api.scryfall.com'
              ? nextParsed.toString()
              : null;
        } catch {
          nextUrl = null;
        }
      } else {
        nextUrl = null;
      }
    }

    if (cards.length === 0) {
      throw new TcgApiError('No cards were returned for that Scryfall set.', 404);
    }

    return {
      title: setTitle,
      seriesUrl,
      publisher: 'Wizards of the Coast',
      sport: 'Magic: The Gathering',
      releaseYear,
      totalCards: cards.length,
      cards,
      truncated,
    };
  }

  if (provider === 'pokemon') {
    const setId = cleanStr(setCodeRaw, 32).replace(/[^a-zA-Z0-9._-]/g, '');
    if (!setId) throw new TcgApiError('Select a valid Pokémon set ID.', 400);

    const setRes = await fetchTcgJson(
      `https://api.pokemontcg.io/v2/sets/${encodeURIComponent(setId)}`,
      pokemonHeaders()
    );
    const setObj = setRes?.data || {};
    const setTitle = cleanStr(
      setObj.name || setNameRaw || setId,
      240
    );
    const releaseYear = parseYear(setObj.releaseDate);

    const cards: ScrapedChecklistEntry[] = [];
    let page = 1;
    let truncated = false;

    while (page <= 4 && cards.length < MAX_CHECKLIST_CARDS) {
      const data = await fetchTcgJson(
        `https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(`set.id:${setId}`)}&orderBy=number&pageSize=250&page=${page}`,
        pokemonHeaders()
      );
      const list = Array.isArray(data?.data) ? data.data : [];
      if (list.length === 0) break;

      for (const c of list) {
        if (cards.length >= MAX_CHECKLIST_CARDS) {
          truncated = true;
          break;
        }
        const cardNum = cleanStr(c.number, 64);
        const name = cleanStr(c.name, 200);
        const supertype = cleanStr(c.supertype, 60);
        const rarity = cleanStr(c.rarity, 80);
        const subtypes = Array.isArray(c.subtypes) ? c.subtypes.map((s: any) => cleanStr(s, 40)).filter(Boolean) : [];
        cards.push({
          cardNumber: cardNum,
          title: cardNum ? `${name} #${cardNum}` : name,
          player: name,
          team: [supertype, ...subtypes].filter(Boolean).join(' · ').slice(0, 160),
          notes: rarity,
          tcdbUrl: '',
          frontImageUrl: safeHttpsUrl(c.images?.large || c.images?.small),
          backImageUrl: '',
          estimatedValue: extractPokemonMarketPrice(c),
        });
      }

      const totalCount = Number(data?.totalCount || 0);
      if (cards.length >= totalCount || list.length < 250) break;
      page++;
    }

    if (cards.length === 0) {
      throw new TcgApiError('No cards were returned for that Pokémon set.', 404);
    }

    return {
      title: setTitle,
      seriesUrl: '',
      publisher: 'The Pokémon Company',
      sport: 'Pokémon TCG',
      releaseYear,
      totalCards: cards.length,
      cards,
      truncated,
    };
  }

  if (provider === 'yugioh') {
    const setName = cleanStr(setNameRaw || setCodeRaw, 200);
    if (!setName) throw new TcgApiError('Select a valid Yu-Gi-Oh! set name.', 400);

    const data = await fetchTcgJson(
      `https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=${encodeURIComponent(setName)}`
    );
    const list = Array.isArray(data?.data) ? data.data : [];
    if (list.length === 0) {
      throw new TcgApiError('No cards were returned for that Yu-Gi-Oh! set.', 404);
    }

    const cards: ScrapedChecklistEntry[] = [];
    for (const c of list.slice(0, MAX_CHECKLIST_CARDS)) {
      const matchingSet = Array.isArray(c.card_sets)
        ? c.card_sets.find((s: any) => String(s.set_name || '').toLowerCase() === setName.toLowerCase()) ||
          c.card_sets[0]
        : null;
      const cardNum = cleanStr(matchingSet?.set_code || String(c.id || ''), 64);
      const name = cleanStr(c.name, 200);
      const typeRace = [cleanStr(c.type, 80), cleanStr(c.race, 60)].filter(Boolean).join(' · ');
      const rarity = cleanStr(matchingSet?.set_rarity, 100);
      const price =
        parseUsd(matchingSet?.set_price) ||
        parseUsd(c.card_prices?.[0]?.tcgplayer_price) ||
        parseUsd(c.card_prices?.[0]?.cardmarket_price);

      cards.push({
        cardNumber: cardNum,
        title: cardNum ? `${name} #${cardNum}` : name,
        player: name,
        team: typeRace.slice(0, 160),
        notes: rarity,
        tcdbUrl: '',
        frontImageUrl: safeHttpsUrl(c.card_images?.[0]?.image_url || c.card_images?.[0]?.image_url_small),
        backImageUrl: '',
        estimatedValue: price,
      });
    }

    cards.sort((a, b) => a.cardNumber.localeCompare(b.cardNumber, undefined, { numeric: true }));

    return {
      title: setName.slice(0, 240),
      seriesUrl: '',
      publisher: 'Konami',
      sport: 'Yu-Gi-Oh!',
      releaseYear: 0,
      totalCards: cards.length,
      cards,
      truncated: list.length > MAX_CHECKLIST_CARDS,
    };
  }

  throw new TcgApiError('Unsupported TCG provider.', 400);
}

export async function searchTcgCards(
  provider: TcgProvider | 'all',
  rawQuery: string
): Promise<TcgCardCandidate[]> {
  const q = cleanStr(rawQuery, 120);
  if (!q) return [];

  const tasks: Array<Promise<TcgCardCandidate[]>> = [];

  if (provider === 'all' || provider === 'scryfall') {
    tasks.push(
      fetchTcgJson(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=cards`, {}, 7000)
        .then((data) => {
          const list = Array.isArray(data?.data) ? data.data.slice(0, 6) : [];
          return list.map((c: any): TcgCardCandidate => {
            const imgs = extractScryfallImages(c);
            const cardNumber = cleanStr(c.collector_number, 64);
            const name = cleanStr(c.name, 200);
            return {
              provider: 'scryfall',
              title: cardNumber ? `${name} #${cardNumber}` : name,
              player: name,
              series: cleanStr(c.set_name, 200),
              cardNumber,
              publisher: 'Wizards of the Coast',
              sport: 'Magic: The Gathering',
              releaseYear: parseYear(c.released_at),
              format: c.foil && !c.nonfoil ? 'Foil / Parallel' : 'Base Card',
              notes: cleanStr(`${c.type_line || ''}${c.rarity ? ` · ${c.rarity}` : ''}`, 400),
              frontImageUrl: imgs.front,
              backImageUrl: imgs.back,
              estimatedValue: parseUsd(c.prices?.usd ?? c.prices?.usd_foil),
              externalUrl: safeHttpsUrl(c.scryfall_uri),
              metadataSource: 'Scryfall',
            };
          });
        })
        .catch(() => [])
    );
  }

  if (provider === 'all' || provider === 'pokemon') {
    const safeQ = q.replace(/[^a-zA-Z0-9\s\-']/g, '').trim();
    if (safeQ) {
      tasks.push(
        fetchTcgJson(
          `https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(`name:"*${safeQ}*"`)}&pageSize=6`,
          pokemonHeaders(),
          7000
        )
          .then((data) => {
            const list = Array.isArray(data?.data) ? data.data.slice(0, 6) : [];
            return list.map((c: any): TcgCardCandidate => {
              const cardNumber = cleanStr(c.number, 64);
              const name = cleanStr(c.name, 200);
              return {
                provider: 'pokemon',
                title: cardNumber ? `${name} #${cardNumber}` : name,
                player: name,
                series: cleanStr(c.set?.name, 200),
                cardNumber,
                publisher: 'The Pokémon Company',
                sport: 'Pokémon TCG',
                releaseYear: parseYear(c.set?.releaseDate),
                format: /holo|rare|ultra|secret|ex|gx|v/i.test(String(c.rarity || '')) ? 'Foil / Parallel' : 'Base Card',
                notes: cleanStr([c.rarity, c.artist ? `Art: ${c.artist}` : ''].filter(Boolean).join(' · '), 400),
                frontImageUrl: safeHttpsUrl(c.images?.large || c.images?.small),
                backImageUrl: '',
                estimatedValue: extractPokemonMarketPrice(c),
                externalUrl: safeHttpsUrl(c.tcgplayer?.url || c.cardmarket?.url),
                metadataSource: 'Pokémon TCG API',
              };
            });
          })
          .catch(() => [])
      );
    }
  }

  if (provider === 'all' || provider === 'yugioh') {
    tasks.push(
      fetchTcgJson(
        `https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=${encodeURIComponent(q)}&num=6&offset=0`,
        {},
        7000
      )
        .then((data) => {
          const list = Array.isArray(data?.data) ? data.data.slice(0, 6) : [];
          return list.map((c: any): TcgCardCandidate => {
            const firstSet = Array.isArray(c.card_sets) ? c.card_sets[0] : null;
            const cardNumber = cleanStr(firstSet?.set_code || String(c.id || ''), 64);
            const name = cleanStr(c.name, 200);
            return {
              provider: 'yugioh',
              title: cardNumber ? `${name} #${cardNumber}` : name,
              player: name,
              series: cleanStr(firstSet?.set_name, 200),
              cardNumber,
              publisher: 'Konami',
              sport: 'Yu-Gi-Oh!',
              releaseYear: 0,
              format: /ultra|secret|super|ghost|starlight|foil/i.test(String(firstSet?.set_rarity || ''))
                ? 'Foil / Parallel'
                : 'Base Card',
              notes: cleanStr([c.type, firstSet?.set_rarity].filter(Boolean).join(' · '), 400),
              frontImageUrl: safeHttpsUrl(c.card_images?.[0]?.image_url || c.card_images?.[0]?.image_url_small),
              backImageUrl: '',
              estimatedValue:
                parseUsd(c.card_prices?.[0]?.tcgplayer_price) ||
                parseUsd(c.card_prices?.[0]?.cardmarket_price),
              externalUrl: safeHttpsUrl(c.ygoprodeck_url),
              metadataSource: 'YGOPRODeck',
            };
          });
        })
        .catch(() => [])
    );
  }

  const settled = await Promise.all(tasks);
  return settled.flat();
}
