import { getCompanionBaseUrl } from '../config/companion';

export interface CastMember {
  name: string;
  character?: string;
  profileUrl?: string;
}

export interface RecommendedTitleRef {
  title: string;
  originalTitle?: string;
  year?: string;
}

export interface TitleMetadata {
  source?: 'tmdb' | 'itunes' | 'wikipedia';
  tmdbId?: number;
  imdbId?: string;
  title?: string;
  originalTitle?: string;
  tagline?: string;
  synopsis?: string;
  rating?: number;
  voteCount?: number;
  director?: string;
  runtimeMin?: number;
  advisoryRating?: string;
  genre?: string;
  genres?: string[];
  cast?: CastMember[];
  backdropUrl?: string;
  posterUrl?: string;
  artworkUrl?: string;
  releaseYear?: string;
  trailerKey?: string;
  trailerUrl?: string;
  recommendations?: RecommendedTitleRef[];
}

export interface TrendingTitleItem {
  title: string;
  originalTitle?: string;
  rating?: number;
}

export interface TrendingCatalogData {
  movies: TrendingTitleItem[];
  series: TrendingTitleItem[];
  topRatedMovies: TrendingTitleItem[];
  topRatedSeries: TrendingTitleItem[];
}

export interface PersonCreditsData {
  person: {
    id: number;
    name: string;
    department?: string;
    profileUrl?: string;
  } | null;
  titles: Array<{
    title: string;
    originalTitle?: string;
    mediaType: 'movie' | 'tv';
    year?: string;
  }>;
}

export interface SeasonEpisodeMeta {
  episode: number;
  name?: string;
  synopsis?: string;
  stillUrl?: string;
  runtimeMin?: number;
  rating?: number;
  airDate?: string;
}

const TAG_CLEAN_RE =
  /\s*\[(?:L|LEG|DUB|DUBLADO|LEGENDADO|4K|UHD|FHD|HD|SD|H265|HEVC|DUAL|MULTI|NACIONAL|HDR|DV|1080P|720P|2160P|CAM|TS)\]\s*/gi;
const YEAR_RE = /\s*[\[(]((?:19|20)\d{2})[\])]\s*/g;
const TRAILING_QUAL_RE = /\s+(?:4K|UHD|FHD|HD|SD|H265|HEVC|LEG|DUB|DUBLADO|LEGENDADO)\s*$/i;

const metaCache = new Map<string, TitleMetadata | null>();
const seasonCache = new Map<string, Map<number, SeasonEpisodeMeta>>();

export function cleanSearchTitle(rawName: string): string {
  return (rawName || '')
    .replace(TAG_CLEAN_RE, ' ')
    .replace(YEAR_RE, ' ')
    .replace(TRAILING_QUAL_RE, '')
    .replace(/[\s\-–—:|/]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any | null> {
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

async function queryBackendTmdb(
  cleanTitle: string,
  year: string | undefined,
  kind: 'movie' | 'series'
): Promise<TitleMetadata | null> {
  const baseUrl = getCompanionBaseUrl();
  const params = new URLSearchParams({
    kind,
    title: cleanTitle,
  });
  if (year) params.set('year', year);

  const data = await fetchJsonWithTimeout(`${baseUrl}/api/metadata?${params.toString()}`, 5500);
  if (data?.configured && data?.metadata) {
    return data.metadata as TitleMetadata;
  }
  return null;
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

    if (year && typeof r.releaseDate === 'string' && r.releaseDate.startsWith(year)) score += 45;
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
    source: 'itunes',
    synopsis: synopsis || undefined,
    director: kind === 'movie' && best.artistName ? String(best.artistName) : undefined,
    runtimeMin,
    advisoryRating: best.contentAdvisoryRating ? String(best.contentAdvisoryRating) : undefined,
    genre: best.primaryGenreName ? String(best.primaryGenreName) : undefined,
    genres: best.primaryGenreName ? [String(best.primaryGenreName)] : undefined,
    posterUrl: artworkUrl,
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
    source: 'wikipedia',
    synopsis: extract,
    artworkUrl: summaryData?.originalimage?.source || summaryData?.thumbnail?.source || undefined,
  };
}

/**
 * Fetches rich Movie / Series metadata:
 * 1. Primary: Redis-cached `/api/metadata` powered by TMDB (pt-BR synopsis, 16:9 backdrop,
 *    TMDB rating, Brazilian age certification, cast, director, runtime, and tmdbId)
 * 2. Fallback: iTunes BR/US -> Wikipedia PT/EN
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

  let result = await queryBackendTmdb(cleanTitle, year, kind);
  if (!result) {
    result = await queryItunes(cleanTitle, year, kind, 'br');
  }
  if (!result) {
    result = await queryItunes(cleanTitle, year, kind, 'us');
  }
  if (!result) {
    result = await queryWikipediaSummary(cleanTitle, kind, 'pt');
  }
  if (!result) {
    result = await queryWikipediaSummary(cleanTitle, kind, 'en');
  }

  if (metaCache.size >= 160) {
    const oldestKey = metaCache.keys().next().value;
    if (oldestKey) metaCache.delete(oldestKey);
  }
  metaCache.set(cacheKey, result);
  return result;
}

/**
 * Fetches per-episode TMDB metadata (official 16:9 still, pt-BR title, synopsis & runtime)
 * for a TV season, cached in-memory and in Redis for 14 days.
 */
export async function fetchSeasonMetadata(
  tmdbId: number,
  seasonNumber: number
): Promise<Map<number, SeasonEpisodeMeta>> {
  const cacheKey = `${tmdbId}:${seasonNumber}`;
  const existing = seasonCache.get(cacheKey);
  if (existing) return existing;

  const baseUrl = getCompanionBaseUrl();
  const data = await fetchJsonWithTimeout(
    `${baseUrl}/api/metadata?kind=season&tmdbId=${tmdbId}&season=${seasonNumber}`,
    5500
  );

  const map = new Map<number, SeasonEpisodeMeta>();
  const list = Array.isArray(data?.episodes) ? (data.episodes as SeasonEpisodeMeta[]) : [];
  for (let i = 0; i < list.length; i++) {
    const ep = list[i];
    if (ep && typeof ep.episode === 'number') {
      map.set(ep.episode, ep);
    }
  }

  if (seasonCache.size >= 60) {
    const oldest = seasonCache.keys().next().value;
    if (oldest) seasonCache.delete(oldest);
  }
  seasonCache.set(cacheKey, map);
  return map;
}

let trendingCache: TrendingCatalogData | null = null;
let trendingPromise: Promise<TrendingCatalogData | null> | null = null;

export async function fetchTrendingTitles(): Promise<TrendingCatalogData | null> {
  if (trendingCache) return trendingCache;
  if (trendingPromise) return trendingPromise;
  const baseUrl = getCompanionBaseUrl();
  trendingPromise = fetchJsonWithTimeout(`${baseUrl}/api/metadata?kind=trending`, 5500)
    .then((data) => {
      if (data?.configured && data?.trending) {
        trendingCache = data.trending as TrendingCatalogData;
        return trendingCache;
      }
      return null;
    })
    .finally(() => {
      trendingPromise = null;
    });
  return trendingPromise;
}

const personCache = new Map<string, PersonCreditsData>();

export async function fetchPersonCredits(name: string): Promise<PersonCreditsData> {
  const clean = name.trim();
  const key = clean.toLowerCase();
  if (personCache.has(key)) return personCache.get(key)!;

  const baseUrl = getCompanionBaseUrl();
  const data = await fetchJsonWithTimeout(
    `${baseUrl}/api/metadata?kind=person&name=${encodeURIComponent(clean)}`,
    6000
  );
  const res: PersonCreditsData = {
    person: data?.person || null,
    titles: Array.isArray(data?.titles) ? data.titles : [],
  };
  if (personCache.size >= 40) {
    const oldest = personCache.keys().next().value;
    if (oldest) personCache.delete(oldest);
  }
  personCache.set(key, res);
  return res;
}
