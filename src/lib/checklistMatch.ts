import { CardChecklist, CardChecklistEntry, CollectionItem } from '../types';

export const BROWSER_CHECKLISTS_STORAGE_KEY = 'cache_card_checklists_v1';

export interface ChecklistMatchNotice {
  checklistId: string;
  checklistTitle: string;
  entryId: string;
}

function extractTcdbCid(rawUrl: string): string {
  const m = String(rawUrl || '').match(/cid[\/=](\d+)/i);
  return m ? m[1] : '';
}

function extractTcdbSid(rawUrl: string): string {
  const m = String(rawUrl || '').match(/sid[\/=](\d+)/i);
  return m ? m[1] : '';
}

function normCardNum(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
  return /^\d+$/.test(cleaned) ? cleaned.replace(/^0+(?=\d)/, '') : cleaned;
}

function normSeriesName(raw: unknown): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\s*[-–—]\s*checklist\s*$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function seriesMatch(a: string, b: string): 'exact' | 'partial' | 'none' {
  if (!a || !b) return 'none';
  if (a === b) return 'exact';
  if (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a))) {
    return 'partial';
  }
  const ta = a.split(' ').filter((t) => t.length >= 2);
  const tb = b.split(' ').filter((t) => t.length >= 2);
  if (ta.length >= 2 && tb.length >= 2) {
    const shorter = ta.length <= tb.length ? ta : tb;
    const longerSet = new Set(ta.length <= tb.length ? tb : ta);
    if (shorter.every((t) => longerSet.has(t))) {
      return 'partial';
    }
  }
  return 'none';
}

function normPlayerTokens(raw: unknown): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function playersOverlap(a: unknown, b: unknown): boolean {
  const ta = normPlayerTokens(a);
  const tb = normPlayerTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;
  const setB = new Set(tb);
  return ta.some((t) => setB.has(t));
}

export function doesCardMatchChecklistEntry(
  card: CollectionItem,
  checklist: Pick<CardChecklist, 'title' | 'seriesUrl'>,
  entry: Pick<CardChecklistEntry, 'itemId' | 'tcdbUrl' | 'cardNumber' | 'player' | 'title'>
): boolean {
  if (card.collectionType !== 'cards') return false;
  if (entry.itemId && entry.itemId === card.id) return true;

  const cardTcdbUrl = String(card.customFields?.tcdbUrl || '').trim();
  const entryTcdbUrl = String(entry.tcdbUrl || '').trim();

  // Tier 1: Exact TCDB Card ID (cid) or normalized TCDB URL
  const cardCid = extractTcdbCid(cardTcdbUrl);
  const entryCid = extractTcdbCid(entryTcdbUrl);
  if (cardCid && entryCid && cardCid === entryCid) return true;
  if (cardTcdbUrl && entryTcdbUrl) {
    const normA = cardTcdbUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();
    const normB = entryTcdbUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();
    if (normA === normB) return true;
  }

  const cardNum = normCardNum(card.customFields?.cardNumber);
  const entryNum = normCardNum(entry.cardNumber);
  if (!cardNum || !entryNum || cardNum !== entryNum) return false;

  // Tier 2: Same TCDB Set ID (sid) + matching card number
  const cardSid = extractTcdbSid(cardTcdbUrl);
  const listSid = extractTcdbSid(checklist.seriesUrl) || extractTcdbSid(entryTcdbUrl);
  if (cardSid && listSid && cardSid === listSid) return true;

  // Tier 3: Matching set/series title + matching card number
  const cardSeries = normSeriesName(card.customFields?.series);
  const listTitle = normSeriesName(checklist.title);
  const sm = seriesMatch(cardSeries, listTitle);
  if (sm === 'exact') return true;
  if (sm === 'partial') {
    return playersOverlap(card.creator || card.title, entry.player || entry.title);
  }
  return false;
}

export interface ImportedCardMatchCandidate {
  title?: string;
  player?: string;
  series?: string;
  cardNumber?: string;
  releaseYear?: number;
  tcdbUrl?: string;
}

export interface CardMatchCandidate {
  item: CollectionItem;
  score: number;
  tier: 'exact' | 'probable';
  reasons: string[];
}

export interface CardMatchEvaluation {
  confidence: 'exact' | 'ambiguous' | 'none';
  bestMatch: CollectionItem | null;
  candidates: CardMatchCandidate[];
}

/**
 * Evaluates existing trading cards in the vault against an incoming TCDB / bookmarklet
 * card import. Returns `'exact'` only when a single unambiguous card matches; returns
 * `'ambiguous'` when multiple copies or probable matches exist so the UI can ask the user.
 */
export function evaluateCardImportMatches(
  items: CollectionItem[],
  candidate: ImportedCardMatchCandidate
): CardMatchEvaluation {
  const cards = items.filter((i) => i.collectionType === 'cards');
  if (cards.length === 0) {
    return { confidence: 'none', bestMatch: null, candidates: [] };
  }

  const candUrl = String(candidate.tcdbUrl || '').trim();
  const candCid = extractTcdbCid(candUrl);
  const candSid = extractTcdbSid(candUrl);
  const candNum = normCardNum(candidate.cardNumber);
  const candSeries = normSeriesName(candidate.series);
  const candSeriesWithYear =
    candidate.releaseYear && candSeries && !candSeries.includes(String(candidate.releaseYear))
      ? normSeriesName(`${candidate.releaseYear} ${candidate.series}`)
      : candSeries;
  const candPlayer = candidate.player || candidate.title || '';
  const normCandUrl = candUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();

  const matches: CardMatchCandidate[] = [];

  for (const item of cards) {
    const reasons: string[] = [];
    let score = 0;
    let exact = false;

    const itemUrl = String(item.customFields?.tcdbUrl || '').trim();
    const itemCid = extractTcdbCid(itemUrl);
    const itemSid = extractTcdbSid(itemUrl);
    const normItemUrl = itemUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();

    // Tier 1: Exact TCDB Card ID (cid) or normalized TCDB URL
    if ((candCid && itemCid && candCid === itemCid) || (normCandUrl && normItemUrl && normCandUrl === normItemUrl)) {
      score = Math.max(score, 100);
      exact = true;
      reasons.push('Same TCDB card ID');
    }

    const itemNum = normCardNum(item.customFields?.cardNumber);
    const numMatches = Boolean(candNum && itemNum && candNum === itemNum);

    // Tier 2: Same TCDB Set ID (sid) + matching card number
    if (numMatches && candSid && itemSid && candSid === itemSid) {
      score = Math.max(score, 95);
      exact = true;
      reasons.push(`Same TCDB set & card #${candNum}`);
    }

    // Tier 3: Series + card number + player checks
    const rawItemSeries = normSeriesName(item.customFields?.series);
    const itemSeriesWithYear =
      item.releaseYear && rawItemSeries && !rawItemSeries.includes(String(item.releaseYear))
        ? normSeriesName(`${item.releaseYear} ${item.customFields?.series}`)
        : rawItemSeries;
    const matchKind =
      candSeries
        ? seriesMatch(rawItemSeries, candSeries) !== 'none'
          ? seriesMatch(rawItemSeries, candSeries)
          : seriesMatch(itemSeriesWithYear, candSeriesWithYear)
        : 'none';
    const playerMatch = playersOverlap(item.creator || item.title, candPlayer);
    const yearMatches =
      Boolean(candidate.releaseYear && item.releaseYear) &&
      Number(candidate.releaseYear) === Number(item.releaseYear);

    if (numMatches && matchKind === 'exact') {
      score = Math.max(score, 92);
      exact = true;
      if (!reasons.some((r) => r.includes('card #'))) {
        reasons.push(`Same set & card #${candNum}`);
      }
    } else if (numMatches && matchKind === 'partial' && playerMatch) {
      score = Math.max(score, 78);
      reasons.push(`Similar set, same card #${candNum} & player`);
    } else if (numMatches && playerMatch) {
      score = Math.max(score, yearMatches ? 74 : 66);
      reasons.push(`Same player & card #${candNum}`);
      if (yearMatches) reasons.push('Same year');
    } else if (!candNum && matchKind !== 'none' && playerMatch && yearMatches) {
      score = Math.max(score, 68);
      reasons.push('Same player, set & year');
    }

    if (score >= 60 && reasons.length > 0) {
      matches.push({
        item,
        score,
        tier: exact ? 'exact' : 'probable',
        reasons: Array.from(new Set(reasons)),
      });
    }
  }

  matches.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier === 'exact' ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    const ownedA = a.item.status === 'owned' ? 1 : 0;
    const ownedB = b.item.status === 'owned' ? 1 : 0;
    if (ownedB !== ownedA) return ownedB - ownedA;
    return String(b.item.updatedAt || '').localeCompare(String(a.item.updatedAt || ''));
  });

  if (matches.length === 0) {
    return { confidence: 'none', bestMatch: null, candidates: [] };
  }

  const exactMatches = matches.filter((m) => m.tier === 'exact');
  if (exactMatches.length === 1) {
    return {
      confidence: 'exact',
      bestMatch: exactMatches[0].item,
      candidates: matches.slice(0, 6),
    };
  }

  return {
    confidence: 'ambiguous',
    bestMatch: null,
    candidates: matches.slice(0, 6),
  };
}

/**
 * Finds a single unambiguous existing trading card in the vault matching an incoming
 * TCDB / HTML / bookmarklet import. Returns null when none or multiple/uncertain matches exist.
 */
export function findMatchingVaultCard(
  items: CollectionItem[],
  candidate: ImportedCardMatchCandidate
): CollectionItem | null {
  const result = evaluateCardImportMatches(items, candidate);
  return result.confidence === 'exact' ? result.bestMatch : null;
}

export function loadBrowserChecklistsStorage(): CardChecklist[] {
  try {
    const raw = localStorage.getItem(BROWSER_CHECKLISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBrowserChecklistsStorage(lists: CardChecklist[]): void {
  try {
    localStorage.setItem(BROWSER_CHECKLISTS_STORAGE_KEY, JSON.stringify(lists));
  } catch {
    // ignore storage quota failures
  }
}

/**
 * In Browser Offline Vault mode, automatically marks any matching checklist entries as owned
 * when a card is saved to the vault.
 */
export function markBrowserChecklistsForCard(card: CollectionItem): ChecklistMatchNotice[] {
  if (card.collectionType !== 'cards' || card.status !== 'owned') return [];
  const lists = loadBrowserChecklistsStorage();
  if (lists.length === 0) return [];

  const cardBackUrl =
    typeof card.customFields?.backCoverUrl === 'string' ? card.customFields.backCoverUrl.trim() : '';
  const cardFrontUrl = String(card.coverUrl || '').trim();
  const matched: ChecklistMatchNotice[] = [];
  let changed = false;

  const nextLists = lists.map((list) => {
    let listChanged = false;
    const nextEntries = list.entries.map((entry) => {
      if (!doesCardMatchChecklistEntry(card, list, entry)) return entry;
      listChanged = true;
      changed = true;
      if (!entry.owned) {
        matched.push({
          checklistId: list.id,
          checklistTitle: list.title,
          entryId: entry.id,
        });
      }
      const nextFront =
        cardFrontUrl && (!entry.frontImageUrl || /tcdb\.com/i.test(entry.frontImageUrl))
          ? cardFrontUrl
          : entry.frontImageUrl;
      const nextBack =
        cardBackUrl && (!entry.backImageUrl || /tcdb\.com/i.test(entry.backImageUrl))
          ? cardBackUrl
          : entry.backImageUrl;
      const nextVal = card.currentValue > 0 ? card.currentValue : entry.estimatedValue;
      return {
        ...entry,
        owned: true,
        itemId: card.id,
        frontImageUrl: nextFront,
        backImageUrl: nextBack,
        estimatedValue: nextVal,
      };
    });

    if (!listChanged) return list;
    return {
      ...list,
      entries: nextEntries,
      ownedCount: nextEntries.filter((e) => e.owned).length,
      updatedAt: new Date().toISOString(),
    };
  });

  if (changed) {
    saveBrowserChecklistsStorage(nextLists);
  }
  return matched;
}
