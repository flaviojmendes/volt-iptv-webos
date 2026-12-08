import { metric } from '@vercel/functions';
import { Redis } from '@upstash/redis';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const IMG_W500 = 'https://image.tmdb.org/t/p/w500';
const IMG_W1280 = 'https://image.tmdb.org/t/p/w1280';
const IMG_W185 = 'https://image.tmdb.org/t/p/w185';
const IMG_STILL = 'https://image.tmdb.org/t/p/w500';

const REDIS_TTL_TITLE_SEC = 30 * 86_400; // 30 days
const REDIS_TTL_SEASON_SEC = 14 * 86_400; // 14 days
const REDIS_TTL_TRENDING_SEC = 12 * 3_600; // 12 hours
const REDIS_TTL_PERSON_SEC = 7 * 86_400; // 7 days
const REDIS_TTL_MISS_SEC = 3_600; // 1 hour negative cache

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
};

let _redis: Redis | null | undefined;
function getRedis(): Redis | null {
  if (_redis !== undefined) return _redis;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  _redis = url && token ? new Redis({ url, token }) : null;
  return _redis;
}

function safeMetric(name: string, value: number, tags: Record<string, string>) {
  try {
    if (typeof metric === 'function') metric(name, value, tags);
  } catch {
    // no-op outside Vercel Observability
  }
}

function normalizeKey(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

async function tmdbFetch(path: string, params: Record<string, string> = {}): Promise<any | null> {
  const readToken = process.env.TMDB_READ_TOKEN?.trim();
  const apiKey = process.env.TMDB_API_KEY?.trim();
  if (!readToken && !apiKey) return null;

  const url = new URL(`${TMDB_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (readToken) {
    headers.Authorization = `Bearer ${readToken}`;
  } else if (apiKey) {
    url.searchParams.set('api_key', apiKey);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url.toString(), { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractMovieCertification(releaseDates: any): string | undefined {
  const results = Array.isArray(releaseDates?.results) ? releaseDates.results : [];
  for (const country of ['BR', 'US']) {
    const entry = results.find((r: any) => r?.iso_3166_1 === country);
    if (entry && Array.isArray(entry.release_dates)) {
      const match = entry.release_dates.find(
        (d: any) => typeof d?.certification === 'string' && d.certification.trim().length > 0
      );
      if (match) return match.certification.trim();
    }
  }
  return undefined;
}

function extractTvCertification(contentRatings: any): string | undefined {
  const results = Array.isArray(contentRatings?.results) ? contentRatings.results : [];
  for (const country of ['BR', 'US']) {
    const entry = results.find((r: any) => r?.iso_3166_1 === country);
    if (entry && typeof entry.rating === 'string' && entry.rating.trim()) {
      return entry.rating.trim();
    }
  }
  return undefined;
}

function pickBestCandidate(results: any[], query: string, year: string, isMovie: boolean): any | null {
  if (!Array.isArray(results) || results.length === 0) return null;
  const normQ = normalizeKey(query);
  let best: any = null;
  let bestScore = -1;

  for (let i = 0; i < Math.min(results.length, 8); i++) {
    const r = results[i];
    const titles = isMovie
      ? [r.title, r.original_title]
      : [r.name, r.original_name];
    let score = 0;

    for (const t of titles) {
      if (!t) continue;
      const nt = normalizeKey(String(t));
      if (nt === normQ) score = Math.max(score, 120);
      else if (nt.startsWith(normQ) || normQ.startsWith(nt)) score = Math.max(score, 75);
      else if (nt.includes(normQ)) score = Math.max(score, 45);
    }

    const dateStr = String(isMovie ? r.release_date || '' : r.first_air_date || '');
    if (year && dateStr.startsWith(year)) score += 50;
    else if (year && dateStr.length >= 4 && Math.abs(parseInt(dateStr.slice(0, 4), 10) - parseInt(year, 10)) <= 1) {
      score += 20;
    }

    if (r.backdrop_path) score += 10;
    if (r.overview) score += 10;
    if (typeof r.popularity === 'number') score += Math.min(25, r.popularity / 10);
    if (typeof r.vote_count === 'number' && r.vote_count > 50) score += 10;

    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  return best || results[0];
}

function pickBestYoutubeTrailer(videos: any): string | undefined {
  const results = Array.isArray(videos?.results) ? videos.results : [];
  const yt = results.filter(
    (v: any) =>
      String(v?.site || '').toLowerCase() === 'youtube' &&
      typeof v?.key === 'string' &&
      v.key.trim().length > 0
  );
  if (yt.length === 0) return undefined;
  const preferred =
    yt.find((v: any) => v.type === 'Trailer' && v.official) ||
    yt.find((v: any) => v.type === 'Trailer') ||
    yt.find((v: any) => v.type === 'Teaser' && v.official) ||
    yt.find((v: any) => v.type === 'Teaser') ||
    yt[0];
  return preferred?.key ? String(preferred.key).trim() : undefined;
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const reqUrl = new URL(request.url);
  const kind = (reqUrl.searchParams.get('kind') || 'movie').toLowerCase();

  if (!process.env.TMDB_READ_TOKEN && !process.env.TMDB_API_KEY) {
    return new Response(
      JSON.stringify({ configured: false, metadata: null, error: 'TMDB credentials not configured' }),
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  }

  const redis = getRedis();

  // ==========================================================================
  // MODE 0: TRENDING & TOP-RATED CATALOG TITLES (for smart library rails)
  // ==========================================================================
  if (kind === 'trending') {
    const cacheKey = 'volt:tmdb:v2:trending';
    if (redis) {
      try {
        const cached = await redis.get<any>(cacheKey);
        if (cached) {
          safeMetric('volt.metadata.lookup', 1, { kind: 'trending', source: 'redis_hit' });
          return new Response(JSON.stringify({ configured: true, cached: true, trending: cached }), {
            status: 200,
            headers: CORS_HEADERS,
          });
        }
      } catch {
        // non-fatal
      }
    }

    const [tMov, tTv, topMov, topTv] = await Promise.all([
      tmdbFetch('/trending/movie/week', { language: 'pt-BR' }),
      tmdbFetch('/trending/tv/week', { language: 'pt-BR' }),
      tmdbFetch('/movie/top_rated', { language: 'pt-BR', page: '1' }),
      tmdbFetch('/tv/top_rated', { language: 'pt-BR', page: '1' }),
    ]);

    const extractTitles = (data: any, isMov: boolean) => {
      const arr = Array.isArray(data?.results) ? data.results : [];
      return arr.slice(0, 20).map((r: any) => ({
        title: String(isMov ? r.title || '' : r.name || '').trim(),
        originalTitle: String(isMov ? r.original_title || '' : r.original_name || '').trim(),
        rating: typeof r.vote_average === 'number' ? Number(r.vote_average.toFixed(1)) : undefined,
      }));
    };

    const trending = {
      movies: extractTitles(tMov, true),
      series: extractTitles(tTv, false),
      topRatedMovies: extractTitles(topMov, true),
      topRatedSeries: extractTitles(topTv, false),
    };

    if (redis && (trending.movies.length > 0 || trending.series.length > 0)) {
      redis.set(cacheKey, trending, { ex: REDIS_TTL_TRENDING_SEC }).catch(() => {});
    }

    safeMetric('volt.metadata.lookup', 1, { kind: 'trending', source: 'tmdb' });
    return new Response(JSON.stringify({ configured: true, cached: false, trending }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  // ==========================================================================
  // MODE 0B: PERSON CREDITS (Actor / Director discovery matched to user library)
  // ==========================================================================
  if (kind === 'person') {
    const personName = (reqUrl.searchParams.get('name') || '').trim();
    if (personName.length < 2) {
      return new Response(JSON.stringify({ configured: true, person: null, titles: [] }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    const cacheKey = `volt:tmdb:v2:person:${normalizeKey(personName)}`;
    if (redis) {
      try {
        const cached = await redis.get<any>(cacheKey);
        if (cached) {
          safeMetric('volt.metadata.lookup', 1, { kind: 'person', source: 'redis_hit' });
          return new Response(JSON.stringify({ configured: true, cached: true, ...cached }), {
            status: 200,
            headers: CORS_HEADERS,
          });
        }
      } catch {
        // non-fatal
      }
    }

    const search = await tmdbFetch('/search/person', {
      query: personName,
      language: 'pt-BR',
      include_adult: 'false',
    });
    const bestPerson = Array.isArray(search?.results) ? search.results[0] : null;
    if (!bestPerson?.id) {
      return new Response(JSON.stringify({ configured: true, cached: false, person: null, titles: [] }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    const credits = await tmdbFetch(`/person/${bestPerson.id}/combined_credits`, {
      language: 'pt-BR',
    });

    const rawList = [
      ...(Array.isArray(credits?.cast) ? credits.cast : []),
      ...(Array.isArray(credits?.crew)
        ? credits.crew.filter((c: any) => c?.job === 'Director' || c?.job === 'Creator')
        : []),
    ];

    rawList.sort((a: any, b: any) => (b?.popularity || 0) - (a?.popularity || 0));
    const seen = new Set<string>();
    const titles: Array<{ title: string; originalTitle?: string; mediaType: 'movie' | 'tv'; year?: string }> = [];

    for (let i = 0; i < rawList.length && titles.length < 60; i++) {
      const c = rawList[i];
      const mt = c?.media_type === 'tv' ? 'tv' : 'movie';
      const t = String(mt === 'movie' ? c.title || '' : c.name || '').trim();
      const orig = String(mt === 'movie' ? c.original_title || '' : c.original_name || '').trim();
      const dedupeKey = `${mt}:${normalizeKey(orig || t)}`;
      if (!t || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const dateStr = String(mt === 'movie' ? c.release_date || '' : c.first_air_date || '');
      titles.push({
        title: t,
        originalTitle: orig && orig !== t ? orig : undefined,
        mediaType: mt,
        year: dateStr.length >= 4 ? dateStr.slice(0, 4) : undefined,
      });
    }

    const payload = {
      person: {
        id: Number(bestPerson.id),
        name: String(bestPerson.name || personName),
        department: String(bestPerson.known_for_department || ''),
        profileUrl: bestPerson.profile_path ? `${IMG_W185}${bestPerson.profile_path}` : undefined,
      },
      titles,
    };

    if (redis) {
      redis.set(cacheKey, payload, { ex: REDIS_TTL_PERSON_SEC }).catch(() => {});
    }

    safeMetric('volt.metadata.lookup', 1, { kind: 'person', source: 'tmdb' });
    return new Response(JSON.stringify({ configured: true, cached: false, ...payload }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  // ==========================================================================
  // MODE A: TV SEASON EPISODES (official stills, pt-BR titles & episode synopses)
  // ==========================================================================
  if (kind === 'season') {
    const tmdbId = (reqUrl.searchParams.get('tmdbId') || '').replace(/\D/g, '');
    const season = (reqUrl.searchParams.get('season') || '1').replace(/\D/g, '') || '1';
    if (!tmdbId) {
      return new Response(JSON.stringify({ error: 'Missing tmdbId' }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const cacheKey = `volt:tmdb:v1:season:${tmdbId}:${season}`;
    if (redis) {
      try {
        const cached = await redis.get<any>(cacheKey);
        if (cached) {
          safeMetric('volt.metadata.lookup', 1, { kind: 'season', source: 'redis_hit' });
          return new Response(JSON.stringify({ configured: true, cached: true, episodes: cached }), {
            status: 200,
            headers: CORS_HEADERS,
          });
        }
      } catch {
        // Non-fatal
      }
    }

    const ptData = await tmdbFetch(`/tv/${tmdbId}/season/${season}`, { language: 'pt-BR' });
    const rawEps = Array.isArray(ptData?.episodes) ? ptData.episodes : [];

    // Fetch en-US only if many episodes lack Portuguese overviews
    const missingOverviewCount = rawEps.filter((e: any) => !e?.overview).length;
    let enMap: Map<number, any> | null = null;
    if (rawEps.length > 0 && missingOverviewCount > rawEps.length / 2) {
      const enData = await tmdbFetch(`/tv/${tmdbId}/season/${season}`, { language: 'en-US' });
      if (Array.isArray(enData?.episodes)) {
        enMap = new Map(enData.episodes.map((e: any) => [Number(e.episode_number), e]));
      }
    }

    const episodes = rawEps.map((e: any) => {
      const epNum = Number(e.episode_number) || 0;
      const enFallback = enMap?.get(epNum);
      return {
        episode: epNum,
        name: String(e.name || enFallback?.name || '').trim() || undefined,
        synopsis: String(e.overview || enFallback?.overview || '').trim() || undefined,
        stillUrl: e.still_path ? `${IMG_STILL}${e.still_path}` : undefined,
        runtimeMin: typeof e.runtime === 'number' && e.runtime > 0 ? e.runtime : undefined,
        rating:
          typeof e.vote_average === 'number' && e.vote_average > 0
            ? Number(e.vote_average.toFixed(1))
            : undefined,
        airDate: typeof e.air_date === 'string' && e.air_date ? e.air_date : undefined,
      };
    });

    if (redis && episodes.length > 0) {
      redis.set(cacheKey, episodes, { ex: REDIS_TTL_SEASON_SEC }).catch(() => {});
    }

    safeMetric('volt.metadata.lookup', 1, { kind: 'season', source: 'tmdb' });
    safeMetric('volt.metadata.lookup_ms', Math.round(performance.now() - startedAt), { kind: 'season' });

    return new Response(JSON.stringify({ configured: true, cached: false, episodes }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  // ==========================================================================
  // MODE B: MOVIE OR TV SHOW FULL METADATA (pt-BR + en-US fallback)
  // ==========================================================================
  const rawTitle = (reqUrl.searchParams.get('title') || '').trim();
  const year = (reqUrl.searchParams.get('year') || '').replace(/\D/g, '').slice(0, 4);
  if (rawTitle.length < 2) {
    return new Response(JSON.stringify({ configured: true, metadata: null }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  const isMovie = kind !== 'series' && kind !== 'tv';
  const normKind = isMovie ? 'movie' : 'series';
  const cacheKey = `volt:tmdb:v2:${normKind}:${normalizeKey(rawTitle)}:${year || 'any'}`;

  if (redis) {
    try {
      const cached = await redis.get<any>(cacheKey);
      if (cached !== null && cached !== undefined) {
        safeMetric('volt.metadata.lookup', 1, { kind: normKind, source: 'redis_hit' });
        return new Response(
          JSON.stringify({ configured: true, cached: true, metadata: cached === '__MISS__' ? null : cached }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    } catch {
      // Non-fatal
    }
  }

  const searchPath = isMovie ? '/search/movie' : '/search/tv';
  const yearParam = isMovie ? 'year' : 'first_air_date_year';

  let searchData = await tmdbFetch(searchPath, {
    query: rawTitle,
    language: 'pt-BR',
    include_adult: 'false',
    ...(year ? { [yearParam]: year } : {}),
  });

  if (!searchData?.results?.length && year) {
    // Retry without strict year constraint (IPTV year tags are sometimes off by 1 year)
    searchData = await tmdbFetch(searchPath, {
      query: rawTitle,
      language: 'pt-BR',
      include_adult: 'false',
    });
  }

  const best = pickBestCandidate(searchData?.results || [], rawTitle, year, isMovie);
  if (!best?.id) {
    if (redis) redis.set(cacheKey, '__MISS__', { ex: REDIS_TTL_MISS_SEC }).catch(() => {});
    safeMetric('volt.metadata.lookup', 1, { kind: normKind, source: 'miss' });
    return new Response(JSON.stringify({ configured: true, cached: false, metadata: null }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  const detailPath = isMovie ? `/movie/${best.id}` : `/tv/${best.id}`;
  const append = isMovie
    ? 'credits,release_dates,external_ids,videos,recommendations'
    : 'credits,content_ratings,external_ids,videos,recommendations';

  const details = await tmdbFetch(detailPath, {
    language: 'pt-BR',
    append_to_response: append,
  });

  if (!details) {
    return new Response(JSON.stringify({ configured: true, cached: false, metadata: null }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  // Fallback to en-US overview & videos if Portuguese overview or trailer is missing on TMDB
  let synopsis = String(details.overview || '').trim();
  let tagline = String(details.tagline || '').trim();
  let trailerKey = pickBestYoutubeTrailer(details.videos);
  if (!synopsis || !trailerKey) {
    const enDetails = await tmdbFetch(detailPath, {
      language: 'en-US',
      append_to_response: !trailerKey ? 'videos' : '',
    });
    if (!synopsis && enDetails?.overview) synopsis = String(enDetails.overview).trim();
    if (!tagline && enDetails?.tagline) tagline = String(enDetails.tagline).trim();
    if (!trailerKey) trailerKey = pickBestYoutubeTrailer(enDetails?.videos);
  }

  const recommendations = Array.isArray(details.recommendations?.results)
    ? details.recommendations.results.slice(0, 14).map((r: any) => {
        const dt = String(isMovie ? r.release_date || '' : r.first_air_date || '');
        return {
          title: String(isMovie ? r.title || '' : r.name || '').trim(),
          originalTitle: String(isMovie ? r.original_title || '' : r.original_name || '').trim() || undefined,
          year: dt.length >= 4 ? dt.slice(0, 4) : undefined,
        };
      }).filter((r: any) => r.title)
    : [];

  const genres = Array.isArray(details.genres)
    ? details.genres
        .map((g: any) => String(g?.name || '').trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const crew = Array.isArray(details.credits?.crew) ? details.credits.crew : [];
  const directorObj = isMovie
    ? crew.find((c: any) => c?.job === 'Director')
    : Array.isArray(details.created_by) && details.created_by[0]
    ? details.created_by[0]
    : crew.find((c: any) => c?.job === 'Executive Producer');

  const cast = Array.isArray(details.credits?.cast)
    ? details.credits.cast.slice(0, 6).map((c: any) => ({
        name: String(c?.name || '').trim(),
        character: c?.character ? String(c.character).trim() : undefined,
        profileUrl: c?.profile_path ? `${IMG_W185}${c.profile_path}` : undefined,
      }))
    : [];

  const runtimeMin = isMovie
    ? typeof details.runtime === 'number' && details.runtime > 0
      ? details.runtime
      : undefined
    : Array.isArray(details.episode_run_time) && details.episode_run_time[0] > 0
    ? Number(details.episode_run_time[0])
    : undefined;

  const releaseDateStr = String(isMovie ? details.release_date || '' : details.first_air_date || '');
  const metadata = {
    source: 'tmdb',
    tmdbId: Number(details.id),
    imdbId: details.external_ids?.imdb_id || details.imdb_id || undefined,
    title: String(isMovie ? details.title || rawTitle : details.name || rawTitle).trim(),
    originalTitle: String(isMovie ? details.original_title || '' : details.original_name || '').trim() || undefined,
    tagline: tagline || undefined,
    synopsis: synopsis || undefined,
    rating:
      typeof details.vote_average === 'number' && details.vote_average > 0
        ? Number(details.vote_average.toFixed(1))
        : undefined,
    voteCount: typeof details.vote_count === 'number' ? details.vote_count : undefined,
    runtimeMin,
    advisoryRating: isMovie
      ? extractMovieCertification(details.release_dates)
      : extractTvCertification(details.content_ratings),
    genre: genres[0] || undefined,
    genres,
    director: directorObj?.name ? String(directorObj.name).trim() : undefined,
    cast: cast.filter((c: any) => c.name),
    backdropUrl: details.backdrop_path ? `${IMG_W1280}${details.backdrop_path}` : undefined,
    posterUrl: details.poster_path ? `${IMG_W500}${details.poster_path}` : undefined,
    artworkUrl: details.poster_path ? `${IMG_W500}${details.poster_path}` : undefined,
    releaseYear: releaseDateStr.length >= 4 ? releaseDateStr.slice(0, 4) : undefined,
    trailerKey,
    trailerUrl: trailerKey ? `https://www.youtube.com/watch?v=${trailerKey}` : undefined,
    recommendations,
  };

  if (redis) {
    redis.set(cacheKey, metadata, { ex: REDIS_TTL_TITLE_SEC }).catch(() => {});
  }

  safeMetric('volt.metadata.lookup', 1, { kind: normKind, source: 'tmdb' });
  safeMetric('volt.metadata.lookup_ms', Math.round(performance.now() - startedAt), { kind: normKind });

  return new Response(JSON.stringify({ configured: true, cached: false, metadata }), {
    status: 200,
    headers: CORS_HEADERS,
  });
}
