export interface TitleMetadata {
  synopsis?: string;
  director?: string;
  runtimeMin?: number;
  advisoryRating?: string;
  genre?: string;
  artworkUrl?: string;
  releaseYear?: string;
}

const TAG_CLEAN_RE =
  /\s*\[(?:L|LEG|DUB|DUBLADO|LEGENDADO|4K|UHD|FHD|HD|SD|H265|HEVC|DUAL|MULTI|NACIONAL|HDR|DV|1080P|720P|2160P|CAM|TS)\]\s*/gi;
const YEAR_RE = /\s*[\[(]((?:19|20)\d{2})[\])]\s*/g;
const TRAILING_QUAL_RE = /\s+(?:4K|UHD|FHD|HD|SD|H265|HEVC|LEG|DUB|DUBLADO|LEGENDADO)\s*$/i;

const metaCache = new Map<string, TitleMetadata | null>();

export function cleanSearchTitle(rawName: string): string {
  return (rawName || '')
    .replace(TAG_CLEAN_RE, ' ')
    .replace(YEAR_RE, ' ')
    .replace(TRAILING_QUAL_RE, '')
    .replace(/[\s\-–—:|/]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<any | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, { signal: controller?.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

async function queryItunes(
  cleanTitle: string,
  year: string | undefined,
  kind: 'movie' | 'series',
  country: 'br' | 'us'
): Promise<TitleMetadata | null> {
  const media = kind === 'movie' ? 'movie' : 'tvShow';
  const entity = kind === 'movie' ? 'movie' : 'tvSeason';
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    cleanTitle
  )}&media=${media}&entity=${entity}&country=${country}&limit=6`;

  const data = await fetchJsonWithTimeout(url, 3800);
  const results = Array.isArray(data?.results) ? data.results : [];
  if (results.length === 0) return null;

  const lowerClean = cleanTitle.toLowerCase();

  // Score matches by exact/prefix title similarity and matching release year
  let best: any = null;
  let bestScore = -1;

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const rTitle = String(r.trackName || r.collectionName || '').toLowerCase();
    const rDesc = String(r.longDescription || r.shortDescription || r.description || '').trim();
    if (!rDesc) continue;

    let score = 0;
    if (rTitle === lowerClean) score += 100;
    else if (rTitle.startsWith(lowerClean) || lowerClean.startsWith(rTitle)) score += 60;
    else if (rTitle.includes(lowerClean)) score += 35;
    else score += 10;

    if (year && typeof r.releaseDate === 'string' && r.releaseDate.startsWith(year)) {
      score += 45;
    }
    if (rDesc.length > 80) score += 15;

    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  if (!best || bestScore < 20) return null;

  const synopsis = String(best.longDescription || best.shortDescription || best.description || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const runtimeMs = typeof best.trackTimeMillis === 'number' ? best.trackTimeMillis : 0;
  const runtimeMin = runtimeMs > 60000 ? Math.round(runtimeMs / 60000) : undefined;
  const rawArt = typeof best.artworkUrl100 === 'string' ? best.artworkUrl100 : undefined;
  const artworkUrl = rawArt ? rawArt.replace(/100x100bb/i, '600x600bb') : undefined;
  const releaseYear =
    typeof best.releaseDate === 'string' && best.releaseDate.length >= 4
      ? best.releaseDate.slice(0, 4)
      : undefined;

  return {
    synopsis: synopsis || undefined,
    director: kind === 'movie' && best.artistName ? String(best.artistName) : undefined,
    runtimeMin,
    advisoryRating: best.contentAdvisoryRating ? String(best.contentAdvisoryRating) : undefined,
    genre: best.primaryGenreName ? String(best.primaryGenreName) : undefined,
    artworkUrl,
    releaseYear,
  };
}

async function queryWikipediaSummary(
  cleanTitle: string,
  kind: 'movie' | 'series',
  lang: 'pt' | 'en'
): Promise<TitleMetadata | null> {
  const hint =
    lang === 'pt'
      ? kind === 'movie'
        ? `${cleanTitle} filme`
        : `${cleanTitle} série`
      : kind === 'movie'
      ? `${cleanTitle} film`
      : `${cleanTitle} TV series`;

  const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    hint
  )}&srlimit=3&format=json&origin=*`;
  const searchData = await fetchJsonWithTimeout(searchUrl, 3500);
  const firstHit = searchData?.query?.search?.[0];
  if (!firstHit?.title) return null;

  const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    firstHit.title
  )}`;
  const summaryData = await fetchJsonWithTimeout(summaryUrl, 3500);
  const extract = typeof summaryData?.extract === 'string' ? summaryData.extract.trim() : '';
  if (!extract || extract.length < 40) return null;

  return {
    synopsis: extract,
    artworkUrl: summaryData?.originalimage?.source || summaryData?.thumbnail?.source || undefined,
  };
}

/**
 * Fetches rich Movie / Series metadata (synopsis, runtime, rating, director, genre) on demand
 * with a bounded in-memory LRU cache (max 120 items) and zero API key requirement.
 */
export async function fetchTitleMetadata(
  rawTitle: string,
  year: string | undefined,
  kind: 'movie' | 'series'
): Promise<TitleMetadata | null> {
  const cleanTitle = cleanSearchTitle(rawTitle);
  if (cleanTitle.length < 2) return null;

  const cacheKey = `${kind}|${cleanTitle.toLowerCase()}|${year || ''}`;
  if (metaCache.has(cacheKey)) {
    return metaCache.get(cacheKey) || null;
  }

  let result = await queryItunes(cleanTitle, year, kind, 'br');
  if (!result) {
    result = await queryItunes(cleanTitle, year, kind, 'us');
  }
  if (!result) {
    result = await queryWikipediaSummary(cleanTitle, kind, 'pt');
  }
  if (!result) {
    result = await queryWikipediaSummary(cleanTitle, kind, 'en');
  }

  if (metaCache.size >= 120) {
    const oldestKey = metaCache.keys().next().value;
    if (oldestKey) metaCache.delete(oldestKey);
  }
  metaCache.set(cacheKey, result);
  return result;
}
