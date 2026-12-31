import { CollectionItem } from '../types';

export const MAX_ITEM_TAGS = 10;
export const MAX_TAG_LENGTH = 40;

export interface VaultTagStat {
  tag: string;
  key: string;
  count: number;
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_TAG_LENGTH);
}

export function normalizeTagKey(raw: string): string {
  return normalizeTag(raw).toLowerCase();
}

/**
 * Deduplicates tags case-insensitively while preserving first-seen casing
 * and enforcing the server limit (max 10 tags, max 40 chars each).
 */
export function dedupeTags(rawTags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawTags) {
    const clean = normalizeTag(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_ITEM_TAGS) break;
  }
  return out;
}

/**
 * Aggregates tag usage counts across a list of items, sorted by frequency
 * descending and then alphabetically.
 */
export function getVaultTagStats(items: CollectionItem[]): VaultTagStat[] {
  const map = new Map<string, { tag: string; key: string; count: number; casingCounts: Map<string, number> }>();

  for (const item of items) {
    if (!Array.isArray(item.tags) || item.tags.length === 0) continue;
    const seenOnItem = new Set<string>();
    for (const raw of item.tags) {
      const clean = normalizeTag(raw);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenOnItem.has(key)) continue;
      seenOnItem.add(key);

      let entry = map.get(key);
      if (!entry) {
        entry = { tag: clean, key, count: 0, casingCounts: new Map() };
        map.set(key, entry);
      }
      entry.count += 1;
      entry.casingCounts.set(clean, (entry.casingCounts.get(clean) || 0) + 1);
    }
  }

  return Array.from(map.values())
    .map((entry) => {
      // Pick the most frequently used casing for display
      let bestTag = entry.tag;
      let bestCount = 0;
      for (const [label, c] of entry.casingCounts.entries()) {
        if (c > bestCount) {
          bestTag = label;
          bestCount = c;
        }
      }
      return { tag: bestTag, key: entry.key, count: entry.count };
    })
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.tag.localeCompare(b.tag);
    });
}

/**
 * Returns true if an item includes every selected tag key (case-insensitive AND match).
 */
export function itemMatchesTagKeys(item: CollectionItem, selectedKeys: string[]): boolean {
  if (selectedKeys.length === 0) return true;
  if (!Array.isArray(item.tags) || item.tags.length === 0) return false;
  const itemKeys = new Set(item.tags.map((t) => normalizeTagKey(t)).filter(Boolean));
  return selectedKeys.every((k) => itemKeys.has(k));
}
