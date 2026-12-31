import {
  ComicVineLimiter,
  ComicVineRateLimitError,
  defaultComicVineLimiter,
} from './comicVineLimiter.ts';

export interface ComicLookupHints {
  series?: string;
  issue?: string;
  year?: number;
  publisher?: string;
  comicVineId?: string;
}

export interface ParsedComicQuery {
  series: string;
  issue: string;
  issueBase: string;
  year?: number;
  publisher: string;
}

export interface ComicVineCandidate {
  title: string;
  subtitle?: string;
  creator?: string;
  publisher?: string;
  releaseYear?: number;
  barcode?: string;
  format?: string;
  genre?: string;
  coverUrl?: string;
  estimatedValue?: number;
  metadataSource: string;
  externalId?: string;
  externalIdSource?: string;
  sourceUrl?: string;
}

export interface ComicVineVolume {
  id: number;
  name?: string;
  start_year?: string | number | null;
  count_of_issues?: number | null;
  site_detail_url?: string | null;
  publisher?: { name?: string } | null;
  image?: {
    medium_url?: string;
    small_url?: string;
    original_url?: string;
    super_url?: string;
  } | null;
}

export interface ComicVineIssue {
  id: number;
  name?: string | null;
  issue_number?: string | number | null;
  cover_date?: string | null;
  site_detail_url?: string | null;
  volume?: {
    id?: number;
    name?: string;
    publisher?: { name?: string } | null;
  } | null;
  publisher?: { name?: string } | null;
  image?: {
    medium_url?: string;
    small_url?: string;
    original_url?: string;
    super_url?: string;
  } | null;
  person_credits?: Array<{ name?: string; role?: string }> | null;
}

function cleanText(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeImageUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 580) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/^http:\/\//, 'https://');
    }
  } catch {
    return '';
  }
  return '';
}

function parseYear(raw: unknown): number | undefined {
  if (typeof raw === 'number' && raw >= 1800 && raw <= 2100) return Math.round(raw);
  if (typeof raw === 'string') {
    const match = raw.match(/\b(18|19|20)\d{2}\b/);
    if (match) return Number(match[0]);
  }
  return undefined;
}

/** Remove Comic Vine filter syntax delimiters (, : ; |) that break `filter=name:...`. */
export function sanitizeFilterValue(raw: string): string {
  return raw
    .replace(/\bvol(?:ume)?\.?\s*\d+\b/gi, ' ')
    .replace(/\(\s*(?:18|19|20)\d{2}\s*\)/g, ' ')
    .replace(/[,:;|#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

export function normalizeComicSeries(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bvol(?:ume)?\.?\s*\d+\b/g, ' ')
    .replace(/\(\s*(?:18|19|20)\d{2}\s*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeIssueNumber(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).trim().toLowerCase();
  s = s.replace(/^#/, '').trim();
  if (/^\d+$/.test(s)) {
    return String(parseInt(s, 10));
  }
  // e.g. "001A" -> "1a"
  const m = s.match(/^0*(\d+)([a-z]+)$/);
  if (m) return `${parseInt(m[1], 10)}${m[2]}`;
  return s;
}

export function toBaseIssueNumber(raw: string | number | null | undefined): string {
  const norm = normalizeIssueNumber(raw);
  const m = norm.match(/^(-?\d+)[a-z]+$/);
  return m ? m[1] : norm;
}

export function parseComicQuery(query: string, hints: ComicLookupHints = {}): ParsedComicQuery {
  let series = cleanText(hints.series || '', 140);
  let issue = cleanText(hints.issue || '', 30);
  const publisher = cleanText(hints.publisher || '', 120);
  let year = hints.year && hints.year >= 1900 && hints.year <= 2100 ? Math.round(hints.year) : undefined;

  const rawQ = cleanText(query, 160);

  if (!year && rawQ) {
    const yearParen = rawQ.match(/\(((?:19|20)\d{2})\)/);
    if (yearParen) year = Number(yearParen[1]);
  }

  if (!series || !issue) {
    // Strip trailing (YYYY) and ", Vol. X" before splitting series & issue
    const cleaned = rawQ
      .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, '')
      .replace(/,\s*vol(?:ume)?\.?\s*\d+/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Case 1: explicit "#<issue>" anywhere near the end
    const hashMatch = cleaned.match(/^(.+?)\s+#([A-Za-z0-9\-./½]+)$/);
    if (hashMatch) {
      if (!series) series = hashMatch[1].trim();
      if (!issue) issue = hashMatch[2].trim();
    } else {
      // Case 2: trailing issue number (e.g. "Action Comics 684" or "Amazing Spider-Man 300A")
      const tailMatch = cleaned.match(/^(.+?)\s+(\d{1,4}[A-Za-z]?|½)$/);
      if (tailMatch && /[a-zA-Z]/.test(tailMatch[1])) {
        const candidateNum = Number(tailMatch[2].replace(/[A-Za-z]$/, ''));
        // Do not mistake a trailing 4-digit year (without issue) for an issue number unless it's clearly < 1900
        if (!year && candidateNum >= 1930 && candidateNum <= 2035 && tailMatch[2].length === 4) {
          if (!series) series = tailMatch[1].trim();
          year = candidateNum;
        } else {
          if (!series) series = tailMatch[1].trim();
          if (!issue) issue = tailMatch[2].trim();
        }
      } else if (!series) {
        series = cleaned;
      }
    }
  }

  const normIssue = normalizeIssueNumber(issue);
  return {
    series: series.replace(/,\s*vol(?:ume)?\.?\s*\d+/gi, '').trim(),
    issue: normIssue,
    issueBase: toBaseIssueNumber(normIssue),
    year,
    publisher,
  };
}

function seriesMatchScore(targetNorm: string, candidateRaw: string): number {
  const candNorm = normalizeComicSeries(candidateRaw);
  if (!targetNorm || !candNorm) return -1;
  if (candNorm === targetNorm) return 100;

  const targetTokens = targetNorm.split(' ').filter(Boolean);
  const candTokens = candNorm.split(' ').filter(Boolean);

  // Exact prefix/subset match where candidate adds a short qualifier (e.g. "Spider-Man" vs "Spider-Man Annual")
  // Never match unrelated franchises or spin-offs that completely replace tokens.
  const allTargetInCand = targetTokens.every((t) => candTokens.includes(t));
  if (allTargetInCand) {
    const extraTokens = candTokens.length - targetTokens.length;
    if (extraTokens <= 0) return 95;
    // Penalize extra words sharply so "Ultimate Spider-Man" or "Spider-Man 2099" lose to "Spider-Man"
    return Math.max(20, 72 - extraTokens * 18);
  }

  // Allow candidate missing minor subtitle word only when target is long (e.g. "Batman The Long Halloween" vs "Batman Long Halloween")
  if (targetTokens.length >= 3) {
    const overlap = targetTokens.filter((t) => candTokens.includes(t)).length;
    if (overlap === targetTokens.length - 1 && candTokens.length === targetTokens.length - 1) {
      return 60;
    }
  }

  return -1;
}

export function scoreAndRankVolumes(
  volumes: ComicVineVolume[],
  parsed: ParsedComicQuery
): Array<{ volume: ComicVineVolume; score: number }> {
  const targetNorm = normalizeComicSeries(parsed.series);
  const targetPub = parsed.publisher ? normalizeComicSeries(parsed.publisher) : '';
  const targetIssueNum = /^\d+$/.test(parsed.issueBase) ? Number(parsed.issueBase) : null;

  const scored: Array<{ volume: ComicVineVolume; score: number }> = [];

  for (const vol of volumes) {
    const name = cleanText(vol?.name || '', 200);
    const nameScore = seriesMatchScore(targetNorm, name);
    if (nameScore < 0) continue;

    let score = nameScore;
    const startYear = parseYear(vol?.start_year);
    const issueCount =
      typeof vol?.count_of_issues === 'number' && vol.count_of_issues >= 0
        ? vol.count_of_issues
        : null;

    if (targetPub && vol?.publisher?.name) {
      const volPub = normalizeComicSeries(vol.publisher.name);
      if (volPub && (volPub === targetPub || volPub.includes(targetPub) || targetPub.includes(volPub))) {
        score += 30;
      } else {
        score -= 18;
      }
    }

    if (parsed.year && startYear) {
      if (parsed.issueBase) {
        if (startYear === parsed.year) {
          score += 35;
        } else if (startYear < parsed.year) {
          // Ongoing run started before the issue's cover year
          score += 20;
          const gap = parsed.year - startYear;
          if (targetIssueNum && issueCount !== null && issueCount >= targetIssueNum) {
            score += 18;
          }
          // Slightly prefer a more recent run that still plausibly holds this issue
          score += Math.max(0, 10 - Math.floor(gap / 10));
        } else {
          // Volume hadn't started yet when this issue came out
          score -= 80;
        }
      } else {
        const diff = Math.abs(startYear - parsed.year);
        if (diff === 0) score += 45;
        else if (diff <= 1) score += 25;
        else if (diff <= 3) score += 10;
        else score -= Math.min(35, diff);
      }
    }

    if (targetIssueNum !== null && issueCount !== null && issueCount > 0) {
      if (issueCount >= targetIssueNum) {
        score += 22;
      } else if (issueCount < targetIssueNum * 0.5) {
        // Much shorter volume than the requested issue number
        score -= 30;
      }
    }

    if (sanitizeImageUrl(vol?.image?.medium_url || vol?.image?.original_url || vol?.image?.small_url)) {
      score += 4;
    }

    scored.push({ volume: vol, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored;
}

function issueMatchesQuery(issueNumRaw: string | number | null | undefined, parsed: ParsedComicQuery): boolean {
  if (!parsed.issueBase) return true;
  const candNorm = normalizeIssueNumber(issueNumRaw);
  const candBase = toBaseIssueNumber(issueNumRaw);
  return candNorm === parsed.issue || candBase === parsed.issueBase;
}

function formatCreators(credits: ComicVineIssue['person_credits']): string {
  if (!Array.isArray(credits) || credits.length === 0) return '';
  const names: string[] = [];
  for (const c of credits) {
    const name = cleanText(c?.name, 60);
    if (name && !names.includes(name)) names.push(name);
    if (names.length >= 3) break;
  }
  return names.join(', ');
}

export function scoreAndConvertIssues(
  issues: ComicVineIssue[],
  parsed: ParsedComicQuery,
  volumeMap: Map<number, { volume: ComicVineVolume; score: number }>,
  barcode = ''
): ComicVineCandidate[] {
  const targetNorm = normalizeComicSeries(parsed.series);
  const ranked: Array<{ candidate: ComicVineCandidate; score: number }> = [];

  for (const issue of issues) {
    if (!issueMatchesQuery(issue.issue_number, parsed)) continue;

    const volId = Number(issue?.volume?.id || 0);
    const volEntry = volumeMap.get(volId);
    const volName = cleanText(volEntry?.volume?.name || issue?.volume?.name || '', 160);
    const nameScore = volEntry ? volEntry.score : seriesMatchScore(targetNorm, volName);
    if (nameScore < 0) continue;

    let score = nameScore;
    const coverYear = parseYear(issue.cover_date);

    if (parsed.year && coverYear) {
      const diff = Math.abs(coverYear - parsed.year);
      if (diff === 0) score += 70;
      else if (diff === 1) score += 35;
      else if (diff <= 2) score += 10;
      else score -= Math.min(60, diff * 4);
    }

    if (parsed.issue && normalizeIssueNumber(issue.issue_number) === parsed.issue) {
      score += 12;
    }

    const coverUrl = sanitizeImageUrl(
      issue?.image?.medium_url || issue?.image?.original_url || issue?.image?.small_url
    );
    if (coverUrl) score += 8;

    const publisherName = cleanText(
      volEntry?.volume?.publisher?.name ||
        issue?.volume?.publisher?.name ||
        issue?.publisher?.name ||
        '',
      140
    );

    const issueLabel = cleanText(String(issue.issue_number ?? ''), 20);
    const storyName = cleanText(issue.name || '', 160);
    const displayTitle = volName
      ? issueLabel
        ? `${volName} #${issueLabel}`
        : volName
      : storyName || `${parsed.series} #${issueLabel}`;

    const subtitle =
      storyName && normalizeComicSeries(storyName) !== normalizeComicSeries(volName)
        ? storyName
        : issueLabel
          ? `Issue #${issueLabel}`
          : '';

    ranked.push({
      score,
      candidate: {
        title: displayTitle.slice(0, 200),
        subtitle,
        creator: formatCreators(issue.person_credits),
        publisher: publisherName,
        releaseYear: coverYear ?? parseYear(volEntry?.volume?.start_year),
        barcode,
        format: 'Single Issue',
        genre: 'Comic',
        coverUrl,
        estimatedValue: 22,
        metadataSource: 'Comic Vine',
        externalId: Number.isFinite(Number(issue.id)) && Number(issue.id) > 0
          ? `4000-${Number(issue.id)}`
          : undefined,
        externalIdSource: Number.isFinite(Number(issue.id)) && Number(issue.id) > 0
          ? 'Comic Vine'
          : undefined,
        sourceUrl:
          sanitizeImageUrl(issue.site_detail_url) ||
          (Number.isFinite(Number(issue.id)) && Number(issue.id) > 0
            ? `https://comicvine.gamespot.com/c/4000-${Number(issue.id)}/`
            : undefined),
      },
    });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked.map((r) => r.candidate);
}

export function normalizeComicVineId(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const direct = s.match(/^(4000|4050)-(\d{1,12})$/);
  if (direct) return `${direct[1]}-${direct[2]}`;
  try {
    const parsed = new URL(s);
    if (/(^|\.)comicvine\.gamespot\.com$/i.test(parsed.hostname)) {
      const urlMatch = parsed.pathname.match(/(?:^|\/)(4000|4050)-(\d{1,12})(?:\/|$)/);
      if (urlMatch) return `${urlMatch[1]}-${urlMatch[2]}`;
    }
  } catch {
    // Ignore non-URL strings
  }
  return '';
}

function formatVolumeCandidate(volume: ComicVineVolume, fallbackTitle: string, barcode: string): ComicVineCandidate {
  const idNum = Number(volume.id);
  const validId = Number.isFinite(idNum) && idNum > 0;
  return {
    title: cleanText(volume.name || fallbackTitle, 200),
    subtitle: volume.count_of_issues ? `${volume.count_of_issues} issues` : '',
    creator: '',
    publisher: cleanText(volume.publisher?.name || '', 140),
    releaseYear: parseYear(volume.start_year),
    barcode,
    format: 'Comic Series / Volume',
    genre: 'Comic',
    coverUrl: sanitizeImageUrl(
      volume.image?.medium_url || volume.image?.original_url || volume.image?.small_url
    ),
    estimatedValue: 22,
    metadataSource: 'Comic Vine',
    externalId: validId ? `4050-${idNum}` : undefined,
    externalIdSource: validId ? 'Comic Vine' : undefined,
    sourceUrl:
      sanitizeImageUrl(volume.site_detail_url) ||
      (validId ? `https://comicvine.gamespot.com/c/4050-${idNum}/` : undefined),
  };
}

function storeIssuesInCache(
  limiter: ComicVineLimiter,
  issues: ComicVineIssue[],
  fallbackVolumeId?: number
): void {
  for (const issue of issues) {
    const volId = Number(issue?.volume?.id || fallbackVolumeId || 0);
    if (!Number.isFinite(volId) || volId <= 0) continue;
    const entry = limiter.getOrCreateVolumeIssues<ComicVineIssue>(volId);
    const base = toBaseIssueNumber(issue.issue_number);
    if (!base) continue;
    const existing = entry.byIssueBase.get(base) || [];
    if (!existing.some((x) => x.id === issue.id)) {
      existing.push(issue);
      entry.byIssueBase.set(base, existing);
    }
  }
}

export async function lookupComicVineAccurate(
  query: string,
  barcode: string,
  apiKey: string,
  hints: ComicLookupHints = {},
  fetchJson: (url: string) => Promise<any>,
  limiter: ComicVineLimiter = defaultComicVineLimiter
): Promise<ComicVineCandidate[]> {
  // Direct exact lookup when item already stores a verified Comic Vine ID (e.g. 4000-12345 or 4050-6789)
  const directId = normalizeComicVineId(hints.comicVineId);
  if (directId) {
    try {
      const isIssue = directId.startsWith('4000-');
      const endpoint = isIssue ? 'issue' : 'volume';
      let record = limiter.getCachedDirectEntity<any>(directId);
      if (!record) {
        const fieldList = isIssue
          ? 'id,name,issue_number,cover_date,site_detail_url,image,volume,person_credits'
          : 'id,name,start_year,count_of_issues,site_detail_url,publisher,image';
        const directUrl =
          `https://comicvine.gamespot.com/api/${endpoint}/${encodeURIComponent(directId)}/` +
          `?api_key=${encodeURIComponent(apiKey)}&format=json&field_list=${fieldList}`;
        const directData = await limiter.runRequest(endpoint, directUrl, fetchJson);
        record = directData?.results;
        if (record && record.id) {
          limiter.setCachedDirectEntity(directId, record);
        }
      }
      if (record && record.id) {
        if (isIssue) {
          const issue = record as ComicVineIssue;
          const volName = cleanText(issue?.volume?.name || '', 160);
          const issueLabel = cleanText(String(issue.issue_number ?? ''), 20);
          const storyName = cleanText(issue.name || '', 160);
          const displayTitle = volName
            ? issueLabel
              ? `${volName} #${issueLabel}`
              : volName
            : storyName || query;
          const subtitle =
            storyName && normalizeComicSeries(storyName) !== normalizeComicSeries(volName)
              ? storyName
              : issueLabel
                ? `Issue #${issueLabel}`
                : '';
          return [
            {
              title: displayTitle.slice(0, 200),
              subtitle,
              creator: formatCreators(issue.person_credits),
              publisher: cleanText(issue?.volume?.publisher?.name || issue?.publisher?.name || '', 140),
              releaseYear: parseYear(issue.cover_date),
              barcode,
              format: 'Single Issue',
              genre: 'Comic',
              coverUrl: sanitizeImageUrl(
                issue?.image?.medium_url || issue?.image?.original_url || issue?.image?.small_url
              ),
              estimatedValue: 22,
              metadataSource: 'Comic Vine',
              externalId: `4000-${Number(issue.id)}`,
              externalIdSource: 'Comic Vine',
              sourceUrl:
                sanitizeImageUrl(issue.site_detail_url) ||
                `https://comicvine.gamespot.com/c/4000-${Number(issue.id)}/`,
            },
          ];
        }
        return [formatVolumeCandidate(record as ComicVineVolume, query, barcode)];
      }
    } catch (err) {
      if (err instanceof ComicVineRateLimitError) throw err;
      // Fall through to series/issue search if direct ID fetch fails for a non-rate-limit reason
    }
  }

  const parsed = parseComicQuery(query, hints);
  if (!parsed.series) return [];

  const filterName = sanitizeFilterValue(parsed.series).replace(/^the\s+/i, '').trim();
  if (!filterName) return [];

  const volumeCacheKey = filterName.toLowerCase();
  const volumeMap = new Map<number, { volume: ComicVineVolume; score: number }>();

  // Step 1: Resolve exact series via /api/volumes/?filter=name:... (cached 24h per normalized series)
  try {
    const cachedVols = limiter.getCachedVolumeSearch<ComicVineVolume>(volumeCacheKey);
    let vols: ComicVineVolume[];
    if (cachedVols !== undefined) {
      vols = cachedVols;
    } else {
      const volUrl =
        `https://comicvine.gamespot.com/api/volumes/?api_key=${encodeURIComponent(apiKey)}` +
        `&format=json&filter=name:${encodeURIComponent(filterName)}` +
        `&field_list=id,name,start_year,count_of_issues,site_detail_url,publisher,image&limit=30`;
      const volData = await limiter.runRequest('volumes', volUrl, fetchJson);
      vols = Array.isArray(volData?.results) ? volData.results : [];
      limiter.setCachedVolumeSearch(volumeCacheKey, vols);
    }

    const rankedVols = scoreAndRankVolumes(vols, parsed);
    for (const entry of rankedVols.slice(0, 15)) {
      if (entry.volume?.id) volumeMap.set(entry.volume.id, entry);
    }

    // Step 2a: Specific issue number requested -> serve from cache first, bulk-cache <=100-issue volumes
    if (parsed.issueBase && rankedVols.length > 0) {
      const candidateVols = rankedVols.slice(0, 15).filter((v) => Number.isFinite(v.volume.id) && v.volume.id > 0);
      const cachedIssues: ComicVineIssue[] = [];
      const unqueriedVolIds: number[] = [];

      for (const entry of candidateVols) {
        const volId = entry.volume.id;
        const volCache = limiter.getCachedVolumeIssues<ComicVineIssue>(volId);
        if (volCache && (volCache.bulkLoaded || volCache.queriedIssues.has(parsed.issueBase))) {
          const hits = volCache.byIssueBase.get(parsed.issueBase);
          if (hits && hits.length > 0) {
            cachedIssues.push(...hits);
          }
        } else {
          unqueriedVolIds.push(volId);
        }
      }

      if (cachedIssues.length > 0 && unqueriedVolIds.length === 0) {
        limiter.recordCacheHit();
        const matched = scoreAndConvertIssues(cachedIssues, parsed, volumeMap, barcode);
        if (matched.length > 0) return matched.slice(0, 8);
      }

      // If the top-ranked volume has <=100 issues and is not yet bulk-loaded, fetch all its issues in 1 API call.
      // Subsequent issues from the same series then resolve with 0 upstream Comic Vine calls.
      const topEntry = candidateVols[0];
      const topVolId = topEntry?.volume?.id;
      const topCount = typeof topEntry?.volume?.count_of_issues === 'number' ? topEntry.volume.count_of_issues : 0;
      const topCache = topVolId ? limiter.getCachedVolumeIssues<ComicVineIssue>(topVolId) : undefined;

      if (topVolId && topCount > 0 && topCount <= 100 && !topCache?.bulkLoaded) {
        const bulkUrl =
          `https://comicvine.gamespot.com/api/issues/?api_key=${encodeURIComponent(apiKey)}` +
          `&format=json&filter=volume:${topVolId}` +
          `&field_list=id,name,issue_number,cover_date,site_detail_url,image,volume,person_credits&limit=100`;
        const bulkData = await limiter.runRequest('issues', bulkUrl, fetchJson);
        const bulkIssues: ComicVineIssue[] = Array.isArray(bulkData?.results) ? bulkData.results : [];
        const entry = limiter.getOrCreateVolumeIssues<ComicVineIssue>(topVolId);
        entry.totalResults = Number(bulkData?.number_of_total_results) || bulkIssues.length;
        entry.bulkLoaded = bulkIssues.length >= entry.totalResults;
        storeIssuesInCache(limiter, bulkIssues, topVolId);

        const hits = entry.byIssueBase.get(parsed.issueBase) || [];
        if (hits.length > 0) {
          const matched = scoreAndConvertIssues(hits, parsed, volumeMap, barcode);
          if (matched.length > 0) return matched.slice(0, 8);
        }
        // Remove topVolId from remaining unqueried list if fully loaded
        if (entry.bulkLoaded) {
          const idx = unqueriedVolIds.indexOf(topVolId);
          if (idx >= 0) unqueriedVolIds.splice(idx, 1);
        }
      }

      // If we already have a confident cached hit from the top volume, return it without extra API calls
      if (cachedIssues.length > 0) {
        const matched = scoreAndConvertIssues(cachedIssues, parsed, volumeMap, barcode);
        if (matched.length > 0) {
          limiter.recordCacheHit();
          return matched.slice(0, 8);
        }
      }

      // Targeted single-issue query across remaining unqueried matched volumes
      if (unqueriedVolIds.length > 0) {
        const issueUrl =
          `https://comicvine.gamespot.com/api/issues/?api_key=${encodeURIComponent(apiKey)}` +
          `&format=json&filter=volume:${encodeURIComponent(unqueriedVolIds.join('|'))},issue_number:${encodeURIComponent(parsed.issueBase)}` +
          `&field_list=id,name,issue_number,cover_date,site_detail_url,image,volume,person_credits&limit=25`;
        const issueData = await limiter.runRequest('issues', issueUrl, fetchJson);
        const issues: ComicVineIssue[] = Array.isArray(issueData?.results) ? issueData.results : [];
        storeIssuesInCache(limiter, issues);
        for (const vid of unqueriedVolIds) {
          limiter.getOrCreateVolumeIssues<ComicVineIssue>(vid).queriedIssues.add(parsed.issueBase);
        }
        const matched = scoreAndConvertIssues(issues, parsed, volumeMap, barcode);
        if (matched.length > 0) {
          return matched.slice(0, 8);
        }
      }
    }

    // Step 2b: No issue number requested -> return strictly matched volumes
    if (!parsed.issueBase && rankedVols.length > 0) {
      return rankedVols
        .slice(0, 8)
        .map(({ volume }) => formatVolumeCandidate(volume, parsed.series, barcode));
    }
  } catch (err) {
    if (err instanceof ComicVineRateLimitError) throw err;
    // Fall through to strictly-filtered search below only for non-rate-limit errors
  }

  // Step 3: Fallback to /api/search/ BUT strictly verify series name + exact issue number
  try {
    const resources = parsed.issueBase ? 'issue' : 'volume';
    const searchQuery = parsed.issueBase ? `${parsed.series} ${parsed.issueBase}` : parsed.series;
    const searchUrl =
      `https://comicvine.gamespot.com/api/search/?api_key=${encodeURIComponent(apiKey)}` +
      `&format=json&resources=${resources}&query=${encodeURIComponent(searchQuery)}&limit=15`;
    const data = await limiter.runRequest('search', searchUrl, fetchJson);
    const items: any[] = Array.isArray(data?.results) ? data.results : [];

    if (parsed.issueBase) {
      storeIssuesInCache(limiter, items as ComicVineIssue[]);
      return scoreAndConvertIssues(items as ComicVineIssue[], parsed, volumeMap, barcode).slice(0, 8);
    }

    const rankedVols = scoreAndRankVolumes(items as ComicVineVolume[], parsed);
    return rankedVols
      .slice(0, 8)
      .map(({ volume }) => formatVolumeCandidate(volume, parsed.series, barcode));
  } catch (err) {
    if (err instanceof ComicVineRateLimitError) throw err;
    return [];
  }
}
