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
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function normSeriesName(raw: unknown): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\s*[-–—]\s*checklist\s*$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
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
  if (!cardSeries || !listTitle) return false;
  if (cardSeries === listTitle) return true;

  if (
    cardSeries.length >= 6 &&
    listTitle.length >= 6 &&
    (cardSeries.includes(listTitle) || listTitle.includes(cardSeries))
  ) {
    return playersOverlap(card.creator || card.title, entry.player || entry.title);
  }
  return false;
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
