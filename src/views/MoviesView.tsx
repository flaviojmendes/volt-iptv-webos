import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, WatchProgressEntry } from '../types/iptv';
import { buildCleanGroups, cleanGroupLabel, normalizeText } from '../utils/catalog';
import { formatPlaybackTime, formatTimeLeft } from '../storage/db';
import {
  cleanSearchTitle,
  fetchTitleMetadata,
  TitleMetadata,
  TrendingCatalogData,
} from '../services/metadata';
import { BrutalButton } from '../components/BrutalUI';
import { TrailerPreview } from '../components/TrailerPreview';
import { CatalogItem, CatalogRail, NetflixCatalog } from '../components/NetflixCatalog';
import { useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface MoviesViewProps {
  movies: Channel[];
  selectedMovie: Channel | null;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  watchProgress: WatchProgressEntry[];
  trendingData?: TrendingCatalogData | null;
  onSelectMovie: (movie: Channel | null) => void;
  onPlayMovie: (movie: Channel) => void;
  onStartOverMovie: (movie: Channel) => void;
  onToggleFavorite: (movie: Channel) => void;
  onSelectPerson?: (name: string) => void;
  onOpenTrailer?: (title: string, youtubeKey: string) => void;
  onCastToTv?: (movie: Channel) => void;
  scope?: string;
}

const RAIL_ITEM_CAP = 36;
const MAX_GENRE_RAILS = 16;
const RE_4K = /\b(?:4K|UHD|2160P)\b/i;
const RE_SUB = /\[L\]|\bLEG(?:ENDADO)?\b/i;

function formatRuntime(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

// ============================================================================
// RELATED MOVIE CARD ("MORE LIKE THIS" IN MOVIE DETAIL)
// ============================================================================

interface RelatedMovieCardProps {
  movie: Channel;
  logo?: string;
  groupLabel: string;
  scope: string;
  onSelect: (m: Channel) => void;
}

const RelatedMovieCard: React.FC<RelatedMovieCardProps> = React.memo(
  ({ movie, logo, groupLabel, scope, onSelect }) => {
    const [imgErr, setImgErr] = useState(false);
    const { focusProps } = useFocusable({
      id: `movie-rel-${movie.id}`,
      scope,
      group: 'movie-related',
      onEnter: () => onSelect(movie),
    });

    return (
      <div
        {...focusProps}
        className="tv-focusable-frame w-[200px] sm:w-[230px] lg:w-[252px] shrink-0 bg-[#111114] border border-[#232329] overflow-hidden cursor-pointer hover:border-[#4A4A56]"
      >
        <div className="relative w-full h-[112px] sm:h-[128px] lg:h-[140px] bg-gradient-to-br from-[#171722] via-[#101017] to-[#09090B] overflow-hidden flex items-center justify-center">
          <div className="tv-card-sheen" />
          {logo && !imgErr ? (
            <img
              src={logo}
              alt={movie.name}
              loading="lazy"
              decoding="async"
              onError={() => setImgErr(true)}
              className="tv-card-art absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div className="w-full h-full p-3 flex flex-col justify-between">
              <span className="font-tv-mono text-[10px] text-white/40 uppercase tracking-widest truncate">
                {groupLabel}
              </span>
              <span className="font-tv-display text-sm text-paper/90 line-clamp-2 leading-tight">
                {movie.name}
              </span>
              <span className="h-[2px] w-6 bg-volt/60" />
            </div>
          )}
          {movie.year && (
            <span className="absolute top-2 left-2 bg-black/80 text-paper font-tv-mono text-[10px] px-1.5 py-0.5">
              {movie.year}
            </span>
          )}
        </div>
        <div className="px-3 py-2 bg-[#111114] border-t border-[#1C1C22]">
          <div className="font-tv-display text-xs sm:text-sm text-paper truncate">{movie.name}</div>
          <div className="font-tv-mono text-[10px] text-muted truncate mt-0.5">
            {[movie.year, groupLabel].filter(Boolean).join(' · ')}
          </div>
        </div>
      </div>
    );
  }
);

RelatedMovieCard.displayName = 'RelatedMovieCard';

// ============================================================================
// MAIN MOVIES VIEW (STAGE 1: NETFLIX CATALOG · STAGE 2: MOVIE DETAIL + SYNOPSIS)
// ============================================================================

export const MoviesView: React.FC<MoviesViewProps> = ({
  movies,
  selectedMovie,
  favoritesSet,
  recentChannelIds,
  watchProgress,
  trendingData = null,
  onSelectMovie,
  onPlayMovie,
  onStartOverMovie,
  onToggleFavorite,
  onSelectPerson,
  onOpenTrailer,
  onCastToTv,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();

  // Stage 2: Movie Detail live metadata + trailer state
  const [detailMeta, setDetailMeta] = useState<TitleMetadata | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [detailTrailerActive, setDetailTrailerActive] = useState(false);
  const [detailTrailerPlaying, setDetailTrailerPlaying] = useState(false);
  const [detailMuted, setDetailMuted] = useState(true);
  const detailTrailerTimerRef = useRef<number | null>(null);

  // Fast lookup map for saved movie playback progress
  const { progressById, progressByUrl } = useMemo(() => {
    const byId = new Map<string, WatchProgressEntry>();
    const byUrl = new Map<string, WatchProgressEntry>();
    for (let i = 0; i < watchProgress.length; i++) {
      const p = watchProgress[i];
      if (p.kind !== 'movie') continue;
      byId.set(p.channelId, p);
      if (p.url) byUrl.set(p.url, p);
    }
    return { progressById: byId, progressByUrl: byUrl };
  }, [watchProgress]);

  // Partition genres ONCE when `movies` changes & detect reused/broken provider fallback posters
  const {
    genreGroups,
    groupByChannelId,
    movieById,
    movieByUrl,
    moviesByGroupId,
    newReleaseMovies,
    uhdMovies,
    brokenLogos,
  } = useMemo(() => {
    const { groups, groupByChannelId: map } = buildCleanGroups(movies, 'movie');
    const byId = new Map<string, Channel>();
    const byUrl = new Map<string, Channel>();
    const byGroup = new Map<string, Channel[]>();
    const recentYear: Channel[] = [];
    const fourK: Channel[] = [];
    const logoCounts = new Map<string, number>();

    for (let i = 0; i < movies.length; i++) {
      const m = movies[i];
      const gId = map.get(m.id) || 'general';
      byId.set(m.id, m);
      byUrl.set(m.url, m);
      if (m.logo) {
        logoCounts.set(m.logo, (logoCounts.get(m.logo) || 0) + 1);
      }

      let bucket = byGroup.get(gId);
      if (!bucket) {
        bucket = [];
        byGroup.set(gId, bucket);
      }
      bucket.push(m);

      const yearNum = m.year ? parseInt(m.year, 10) : 0;
      if (yearNum >= 2025 && recentYear.length < 80) recentYear.push(m);
      if (fourK.length < 80 && (RE_4K.test(m.name) || RE_4K.test(m.group))) fourK.push(m);
    }

    const badLogos = new Set<string>();
    logoCounts.forEach((cnt, url) => {
      if (cnt >= 3) badLogos.add(url);
    });

    return {
      genreGroups: groups,
      groupByChannelId: map,
      movieById: byId,
      movieByUrl: byUrl,
      moviesByGroupId: byGroup,
      newReleaseMovies: recentYear,
      uhdMovies: fourK,
      brokenLogos: badLogos,
    };
  }, [movies]);

  // Fetch rich synopsis, director, runtime & age rating whenever a movie detail screen opens
  useEffect(() => {
    if (detailTrailerTimerRef.current !== null) {
      window.clearTimeout(detailTrailerTimerRef.current);
      detailTrailerTimerRef.current = null;
    }
    setDetailTrailerActive(false);
    setDetailTrailerPlaying(false);

    if (!selectedMovie) {
      setDetailMeta(null);
      setLoadingMeta(false);
      return;
    }

    let cancelled = false;
    setDetailMeta(null);
    setLoadingMeta(true);

    fetchTitleMetadata(selectedMovie.name, selectedMovie.year, 'movie')
      .then((res) => {
        if (!cancelled) {
          setDetailMeta(res);
          setLoadingMeta(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingMeta(false);
      });

    // Focus the primary Play/Resume button immediately so TV remote is 1-click ready
    const focusTimer = window.setTimeout(() => {
      setFocus('movie-detail-play', { scroll: false });
    }, 60);

    // Gently start muted live video preview inside the detail hero backdrop
    detailTrailerTimerRef.current = window.setTimeout(() => {
      if (!cancelled) setDetailTrailerActive(true);
    }, 950);

    return () => {
      cancelled = true;
      window.clearTimeout(focusTimer);
      if (detailTrailerTimerRef.current !== null) {
        window.clearTimeout(detailTrailerTimerRef.current);
        detailTrailerTimerRef.current = null;
      }
    };
  }, [selectedMovie, setFocus]);

  const toCatalogItem = useCallback(
    (m: Channel, gId: string): CatalogItem => {
      const cleanGrp = cleanGroupLabel(m.group, 'movie');
      const is4K = RE_4K.test(m.name) || RE_4K.test(cleanGrp);
      const yearNum = m.year ? parseInt(m.year, 10) : 0;
      const prog = progressById.get(m.id) || progressByUrl.get(m.url);
      const badge = prog
        ? `RESUME ${formatPlaybackTime(prog.positionSec)}`
        : is4K
        ? '4K UHD'
        : yearNum >= 2025
        ? `${yearNum} NEW`
        : undefined;

      return {
        id: m.id,
        title: m.name,
        group: cleanGrp,
        groupId: gId,
        logo: m.logo && !brokenLogos.has(m.logo) ? m.logo : undefined,
        year: m.year,
        badge,
        metaLine: [m.year, cleanGrp, m.format.toUpperCase()].filter(Boolean).join(' · '),
        channel: m,
        favoriteId: m.id,
        progressPct: prog?.progressPct,
        resumeLabel: prog ? formatTimeLeft(prog.positionSec, prog.durationSec) : undefined,
      };
    },
    [progressById, progressByUrl, brokenLogos]
  );

  const { continueWatchingItems, favoriteItems } = useMemo(() => {
    const cw: CatalogItem[] = [];
    const seenCw = new Set<string>();

    for (let i = 0; i < watchProgress.length; i++) {
      const p = watchProgress[i];
      if (p.kind !== 'movie') continue;
      const m = movieById.get(p.channelId) || movieByUrl.get(p.url);
      if (m && !seenCw.has(m.id)) {
        seenCw.add(m.id);
        cw.push(toCatalogItem(m, groupByChannelId.get(m.id) || 'general'));
      }
    }
    for (let i = 0; i < recentChannelIds.length; i++) {
      const m = movieById.get(recentChannelIds[i]);
      if (m && !seenCw.has(m.id)) {
        seenCw.add(m.id);
        cw.push(toCatalogItem(m, groupByChannelId.get(m.id) || 'general'));
      }
    }

    const favs: CatalogItem[] = [];
    if (favoritesSet.size > 0) {
      favoritesSet.forEach((id) => {
        const m = movieById.get(id);
        if (m) favs.push(toCatalogItem(m, groupByChannelId.get(m.id) || 'general'));
      });
    }

    return { continueWatchingItems: cw, favoriteItems: favs };
  }, [watchProgress, recentChannelIds, favoritesSet, movieById, movieByUrl, groupByChannelId, toCatalogItem]);

  const heroSeedItems = useMemo<CatalogItem[]>(() => {
    if (continueWatchingItems.length > 0) return [continueWatchingItems[0]];
    if (newReleaseMovies.length > 0) {
      const m = newReleaseMovies[0];
      return [toCatalogItem(m, groupByChannelId.get(m.id) || 'general')];
    }
    if (movies.length > 0) {
      const m = movies[0];
      return [toCatalogItem(m, groupByChannelId.get(m.id) || 'general')];
    }
    return [];
  }, [continueWatchingItems, newReleaseMovies, movies, groupByChannelId, toCatalogItem]);

  // Match TMDB Trending & Top Rated movies against user's own IPTV library (fast O(N) once)
  const { trendingMovieItems, topRatedMovieItems } = useMemo(() => {
    if (!trendingData || movies.length === 0) {
      return { trendingMovieItems: [] as CatalogItem[], topRatedMovieItems: [] as CatalogItem[] };
    }
    const buildSet = (arr: Array<{ title: string; originalTitle?: string; rating?: number }>) => {
      const map = new Map<string, number | undefined>();
      for (let i = 0; i < arr.length; i++) {
        if (arr[i].title) map.set(normalizeText(arr[i].title), arr[i].rating);
        if (arr[i].originalTitle) map.set(normalizeText(arr[i].originalTitle!), arr[i].rating);
      }
      return map;
    };

    const tMap = buildSet(trendingData.movies);
    const rMap = buildSet(trendingData.topRatedMovies);
    const tList: CatalogItem[] = [];
    const rList: CatalogItem[] = [];
    const seenT = new Set<string>();
    const seenR = new Set<string>();

    for (let i = 0; i < movies.length; i++) {
      const m = movies[i];
      const norm = normalizeText(cleanSearchTitle(m.name));
      if (tList.length < 24 && tMap.has(norm) && !seenT.has(norm)) {
        seenT.add(norm);
        const item = toCatalogItem(m, groupByChannelId.get(m.id) || 'general');
        const rt = tMap.get(norm);
        tList.push({ ...item, badge: rt ? `★ ${rt.toFixed(1)} TRENDING` : 'TRENDING' });
      }
      if (rList.length < 24 && rMap.has(norm) && !seenR.has(norm)) {
        seenR.add(norm);
        const item = toCatalogItem(m, groupByChannelId.get(m.id) || 'general');
        const rt = rMap.get(norm);
        rList.push({ ...item, badge: rt ? `★ ${rt.toFixed(1)} TOP` : 'TOP RATED' });
      }
    }
    return { trendingMovieItems: tList, topRatedMovieItems: rList };
  }, [trendingData, movies, groupByChannelId, toCatalogItem]);

  const rails = useMemo<CatalogRail[]>(() => {
    const list: CatalogRail[] = [];

    if (continueWatchingItems.length > 0) {
      list.push({
        id: 'rail-continue',
        title: 'Continue Watching',
        totalCount: continueWatchingItems.length,
        items: continueWatchingItems.slice(0, RAIL_ITEM_CAP),
        seeAllGenreId: 'RECENT',
      });
    }

    if (favoriteItems.length > 0) {
      list.push({
        id: 'rail-favorites',
        title: 'My List',
        totalCount: favoriteItems.length,
        items: favoriteItems.slice(0, RAIL_ITEM_CAP),
        seeAllGenreId: 'FAVORITES',
      });
    }

    if (trendingMovieItems.length >= 3) {
      list.push({
        id: 'rail-tmdb-trending',
        title: 'Trending Now (TMDB)',
        totalCount: trendingMovieItems.length,
        items: trendingMovieItems,
      });
    }

    if (topRatedMovieItems.length >= 3) {
      list.push({
        id: 'rail-tmdb-toprated',
        title: 'Top Rated Movies (TMDB)',
        totalCount: topRatedMovieItems.length,
        items: topRatedMovieItems,
      });
    }

    if (newReleaseMovies.length >= 4) {
      list.push({
        id: 'rail-new-releases',
        title: 'New Releases',
        totalCount: newReleaseMovies.length,
        items: newReleaseMovies
          .slice(0, RAIL_ITEM_CAP)
          .map((m) => toCatalogItem(m, groupByChannelId.get(m.id) || 'general')),
      });
    }

    if (uhdMovies.length >= 4) {
      list.push({
        id: 'rail-4k',
        title: '4K & Ultra HD',
        totalCount: uhdMovies.length,
        items: uhdMovies
          .slice(0, RAIL_ITEM_CAP)
          .map((m) => toCatalogItem(m, groupByChannelId.get(m.id) || 'general')),
      });
    }

    const maxGenres = Math.min(genreGroups.length, MAX_GENRE_RAILS);
    for (let i = 0; i < maxGenres; i++) {
      const g = genreGroups[i];
      const bucket = moviesByGroupId.get(g.id) || [];
      if (bucket.length === 0) continue;
      list.push({
        id: `rail-genre-${g.id}`,
        title: g.label,
        totalCount: bucket.length,
        items: bucket.slice(0, RAIL_ITEM_CAP).map((m) => toCatalogItem(m, g.id)),
        seeAllGenreId: g.id,
      });
    }

    if (list.length < 4 && movies.length > 48) {
      const offset = Math.min(40, Math.floor(movies.length / 4));
      list.push({
        id: 'rail-spotlight-picks',
        title: 'Editor Picks',
        totalCount: movies.length,
        items: movies
          .slice(offset, offset + RAIL_ITEM_CAP)
          .map((m) => toCatalogItem(m, groupByChannelId.get(m.id) || 'general')),
      });
    }

    return list;
  }, [
    continueWatchingItems,
    favoriteItems,
    trendingMovieItems,
    topRatedMovieItems,
    newReleaseMovies,
    uhdMovies,
    genreGroups,
    moviesByGroupId,
    movies,
    groupByChannelId,
    toCatalogItem,
  ]);

  const getItemsForGenre = useCallback(
    (genreId: string): CatalogItem[] => {
      if (genreId === 'FAVORITES') return favoriteItems;
      if (genreId === 'RECENT') return continueWatchingItems;
      const bucket = moviesByGroupId.get(genreId) || [];
      return bucket.map((m) => toCatalogItem(m, genreId));
    },
    [favoriteItems, continueWatchingItems, moviesByGroupId, toCatalogItem]
  );

  const handlePlay = useCallback(
    (item: CatalogItem) => {
      onPlayMovie(item.channel);
    },
    [onPlayMovie]
  );

  const handleOpenDetail = useCallback(
    (item: CatalogItem) => {
      onSelectMovie(item.channel);
    },
    [onSelectMovie]
  );

  const handleStartOver = useCallback(
    (item: CatalogItem) => {
      onStartOverMovie(item.channel);
    },
    [onStartOverMovie]
  );

  const handleToggleFav = useCallback(
    (item: CatalogItem) => {
      onToggleFavorite(item.channel);
    },
    [onToggleFavorite]
  );

  const relatedMovies = useMemo(() => {
    if (!selectedMovie) return [] as Channel[];
    const out: Channel[] = [];
    const seenIds = new Set<string>([selectedMovie.id]);

    // First prioritize TMDB-recommended titles that actually exist in the user's IPTV playlist
    if (detailMeta?.recommendations && detailMeta.recommendations.length > 0) {
      const recSet = new Set<string>();
      for (let i = 0; i < detailMeta.recommendations.length; i++) {
        const r = detailMeta.recommendations[i];
        if (r.title) recSet.add(normalizeText(r.title));
        if (r.originalTitle) recSet.add(normalizeText(r.originalTitle));
      }
      for (let i = 0; i < movies.length && out.length < 10; i++) {
        const m = movies[i];
        if (seenIds.has(m.id)) continue;
        const norm = normalizeText(cleanSearchTitle(m.name));
        if (recSet.has(norm)) {
          seenIds.add(m.id);
          out.push(m);
        }
      }
    }

    // Fill remaining slots with same-genre movies
    const gId = groupByChannelId.get(selectedMovie.id);
    const bucket = (gId ? moviesByGroupId.get(gId) : null) || movies;
    for (let i = 0; i < bucket.length && out.length < 12; i++) {
      if (!seenIds.has(bucket[i].id)) {
        seenIds.add(bucket[i].id);
        out.push(bucket[i]);
      }
    }
    return out;
  }, [selectedMovie, detailMeta?.recommendations, groupByChannelId, moviesByGroupId, movies]);

  // ==========================================================================
  // STAGE 2: NETFLIX MOVIE DETAIL SCREEN (SYNOPSIS, DETAILS, TRAILER & PLAY)
  // ==========================================================================
  if (selectedMovie) {
    const cleanGrp = cleanGroupLabel(selectedMovie.group, 'movie');
    const prog = progressById.get(selectedMovie.id) || progressByUrl.get(selectedMovie.url);
    const isFav = favoritesSet.has(selectedMovie.id);
    const is4K = RE_4K.test(selectedMovie.name) || RE_4K.test(cleanGrp);
    const isSubtitled = RE_SUB.test(selectedMovie.name) || /legendad/i.test(cleanGrp);
    const displayYear = selectedMovie.year || detailMeta?.releaseYear;
    const displayGenres =
      detailMeta?.genres && detailMeta.genres.length > 0
        ? detailMeta.genres.join(' · ')
        : detailMeta?.genre || cleanGrp;
    const displayTitle = detailMeta?.title || cleanSearchTitle(selectedMovie.name) || selectedMovie.name;
    const posterUrl =
      detailMeta?.posterUrl ||
      (selectedMovie.logo && !brokenLogos.has(selectedMovie.logo) ? selectedMovie.logo : undefined) ||
      detailMeta?.artworkUrl;
    const heroBackdropUrl = detailMeta?.backdropUrl || posterUrl;

    return (
      <div
        key={`movie-detail-${selectedMovie.id}`}
        className="tv-view-enter w-full h-full flex flex-col bg-[#09090B] overflow-y-auto overflow-x-hidden"
      >
        {/* Full-Width Cinematic Movie Hero Stage */}
        <div className="relative w-full min-h-[360px] lg:min-h-[450px] border-b border-[#232329] bg-[#0C0C0F] overflow-hidden flex items-end shrink-0">
          {heroBackdropUrl && (
            <img
              src={heroBackdropUrl}
              alt={displayTitle}
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
            />
          )}

          {detailTrailerActive && (
            <div className="absolute inset-0 z-10">
              <TrailerPreview
                channel={selectedMovie}
                muted={detailMuted}
                seekIntoContent
                onPlayingChange={setDetailTrailerPlaying}
              />
            </div>
          )}

          {/* Deep Cinema Vignette Scrims */}
          <div className="absolute inset-0 z-10 bg-gradient-to-r from-[#09090B] via-[#09090B]/85 to-[#09090B]/25 pointer-events-none" />
          <div className="absolute inset-0 z-10 bg-gradient-to-t from-[#09090B] via-[#09090B]/30 to-transparent pointer-events-none" />

          {/* Top Navigation Bar inside Detail */}
          <div className="absolute top-4 left-4 right-4 lg:top-6 lg:left-8 lg:right-8 z-20 flex items-center justify-between">
            <BrutalButton
              focusId="movie-detail-back"
              scope={scope}
              variant="dark"
              onPress={() => onSelectMovie(null)}
              className="px-4 py-2 text-xs sm:text-sm bg-black/75"
            >
              ← All Movies
            </BrutalButton>

            <div className="flex items-center space-x-2">
              {detailTrailerActive && detailTrailerPlaying && (
                <span className="bg-black/75 border border-volt/50 text-volt font-tv-mono text-[10px] uppercase tracking-widest px-2.5 py-1 flex items-center">
                  <span className="w-1.5 h-1.5 bg-volt inline-block mr-1.5 animate-hard-blink" />
                  Preview
                </span>
              )}
              <button
                type="button"
                onClick={() => setDetailMuted((m) => !m)}
                className="bg-black/75 border border-white/15 hover:border-volt text-paper font-tv-mono text-xs px-3 py-1.5 cursor-pointer"
              >
                {detailMuted ? '🔇 Muted' : '🔊 Sound On'}
              </button>
            </div>
          </div>

          {/* Foreground Movie Metadata + Synopsis + Play Actions */}
          <div className="relative z-20 w-full max-w-4xl px-4 pt-20 pb-7 lg:px-10 lg:pb-9 flex items-end space-x-6">
            {posterUrl && (
              <div className="hidden md:block w-36 h-52 shrink-0 border border-[#2C2C35] bg-[#111114] overflow-hidden">
                <img
                  src={posterUrl}
                  alt={displayTitle}
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="min-w-0 flex-1">
              {/* Crisp Netflix Metadata Strip */}
              <div className="flex items-center flex-wrap space-x-2 font-tv-mono text-xs text-muted">
                <span className="bg-volt text-ink font-bold uppercase tracking-widest px-2 py-0.5">
                  Movie
                </span>
                {detailMeta?.rating && (
                  <span className="text-volt font-bold">
                    ★ {detailMeta.rating.toFixed(1)}
                  </span>
                )}
                {displayYear && <span className="text-paper font-semibold">{displayYear}</span>}
                {detailMeta?.runtimeMin && (
                  <>
                    <span>·</span>
                    <span className="text-paper/90">{formatRuntime(detailMeta.runtimeMin)}</span>
                  </>
                )}
                {detailMeta?.advisoryRating && (
                  <span className="border border-[#3F3F4A] text-paper px-1.5 py-0.5 text-[10px]">
                    {detailMeta.advisoryRating}
                  </span>
                )}
                <span>·</span>
                <span className="text-paper/85">{displayGenres}</span>
                <span>·</span>
                <span className="border border-[#2C2C35] px-1.5 py-0.5 text-[10px] uppercase">
                  {is4K ? '4K UHD' : selectedMovie.format.toUpperCase()}
                </span>
                <span className="border border-[#2C2C35] px-1.5 py-0.5 text-[10px]">
                  {isSubtitled ? 'Legendado' : 'Dublado'}
                </span>
              </div>

              <h1 className="font-tv-display text-2xl sm:text-4xl lg:text-5xl text-paper mt-2.5 leading-tight">
                {displayTitle}
              </h1>

              {detailMeta?.tagline && (
                <div className="font-tv-sans text-xs sm:text-sm text-volt/90 italic mt-1">
                  “{detailMeta.tagline}”
                </div>
              )}

              {/* Real Synopsis / Overview */}
              <div className="mt-3 max-w-2xl">
                {loadingMeta ? (
                  <div className="space-y-2 py-1">
                    <div className="h-3.5 w-full bg-white/10 animate-pulse" />
                    <div className="h-3.5 w-5/6 bg-white/10 animate-pulse" />
                    <div className="h-3.5 w-2/3 bg-white/10 animate-pulse" />
                  </div>
                ) : detailMeta?.synopsis ? (
                  <p className="text-sm sm:text-base text-paper/85 leading-relaxed line-clamp-4">
                    {detailMeta.synopsis}
                  </p>
                ) : (
                  <p className="text-sm text-muted leading-relaxed">
                    {selectedMovie.description ||
                      `${displayTitle}${displayYear ? ` (${displayYear})` : ''} · ${cleanGrp} · ${
                        isSubtitled ? 'Áudio original com legendas' : 'Áudio dublado'
                      } (${selectedMovie.format.toUpperCase()}).`}
                  </p>
                )}

                <div className="mt-2.5 space-y-1.5 font-tv-mono text-xs text-muted">
                  {detailMeta?.director && (
                    <div className="flex items-center flex-wrap space-x-1.5">
                      <span>Direção:</span>
                      <button
                        type="button"
                        onClick={() => onSelectPerson?.(detailMeta.director!)}
                        className="text-paper/90 hover:text-volt underline underline-offset-2 cursor-pointer"
                      >
                        {detailMeta.director}
                      </button>
                    </div>
                  )}
                  {detailMeta?.cast && detailMeta.cast.length > 0 && (
                    <div className="flex items-center flex-wrap">
                      <span className="mr-1.5">Elenco:</span>
                      {detailMeta.cast.map((c, idx) => (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => onSelectPerson?.(c.name)}
                          className="mr-1.5 mb-1 px-2 py-0.5 bg-white/5 border border-white/10 hover:border-volt text-paper/90 hover:text-volt text-[11px] cursor-pointer"
                        >
                          {c.name}
                          {idx < 0 ? '' : ''}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Continue Watching Progress Bar */}
              {prog && prog.progressPct > 0 && (
                <div className="mt-3.5 flex items-center space-x-3">
                  <div className="w-44 h-[3px] bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-volt"
                      style={{
                        width: `${Math.min(100, Math.max(3, Math.round(prog.progressPct)))}%`,
                      }}
                    />
                  </div>
                  <span className="font-tv-mono text-xs text-volt">
                    {formatPlaybackTime(prog.positionSec)} ·{' '}
                    {formatTimeLeft(prog.positionSec, prog.durationSec)}
                  </span>
                </div>
              )}

              {/* Primary Movie Actions */}
              <div className="mt-5 flex flex-wrap items-center space-x-2.5">
                <BrutalButton
                  focusId="movie-detail-play"
                  scope={scope}
                  variant="volt"
                  onPress={() => onPlayMovie(selectedMovie)}
                  className="px-7 py-3 text-sm sm:text-base"
                >
                  {prog && prog.progressPct > 0
                    ? `▶ Resume (${formatPlaybackTime(prog.positionSec)})`
                    : '▶ Play Movie'}
                </BrutalButton>

                {prog && prog.progressPct > 0 && (
                  <BrutalButton
                    focusId="movie-detail-restart"
                    scope={scope}
                    variant="dark"
                    onPress={() => onStartOverMovie(selectedMovie)}
                    className="px-5 py-3 text-sm"
                  >
                    ↺ Start Over
                  </BrutalButton>
                )}

                <BrutalButton
                  focusId="movie-detail-fav"
                  scope={scope}
                  variant={isFav ? 'coral' : 'default'}
                  onPress={() => onToggleFavorite(selectedMovie)}
                  className="px-5 py-3 text-sm sm:text-base"
                >
                  {isFav ? '✓ In My List' : '+ My List'}
                </BrutalButton>

                {detailMeta?.trailerKey && onOpenTrailer && (
                  <BrutalButton
                    focusId="movie-detail-trailer"
                    scope={scope}
                    variant="dark"
                    onPress={() => onOpenTrailer(displayTitle, detailMeta.trailerKey!)}
                    className="px-5 py-3 text-sm"
                  >
                    🎬 Trailer
                  </BrutalButton>
                )}

                {onCastToTv && (
                  <BrutalButton
                    focusId="movie-detail-cast"
                    scope={scope}
                    variant="dark"
                    onPress={() => onCastToTv(selectedMovie)}
                    className="px-5 py-3 text-sm"
                  >
                    📺 Play on TV
                  </BrutalButton>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* More Like This Horizontal Row */}
        {relatedMovies.length > 0 && (
          <div className="px-4 py-6 lg:px-10 lg:py-7 pb-10">
            <div className="flex items-baseline justify-between mb-3.5">
              <h2 className="font-tv-display text-base sm:text-lg lg:text-xl text-paper">
                More Like This · {cleanGrp}
              </h2>
              <span className="font-tv-mono text-xs text-muted">BACK to return</span>
            </div>

            <div className="no-scrollbar flex items-start space-x-3 lg:space-x-4 overflow-x-auto py-1">
              {relatedMovies.map((m) => (
                <RelatedMovieCard
                  key={m.id}
                  movie={m}
                  logo={m.logo && !brokenLogos.has(m.logo) ? m.logo : undefined}
                  groupLabel={cleanGrp}
                  scope={scope}
                  onSelect={(next) => onSelectMovie(next)}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==========================================================================
  // STAGE 1: NETFLIX MOVIES BROWSE CATALOG
  // ==========================================================================
  return (
    <NetflixCatalog
      kind="movie"
      allItems={heroSeedItems}
      genreGroups={genreGroups}
      rails={rails}
      favoritesSet={favoritesSet}
      recentCount={continueWatchingItems.length}
      favoriteCount={favoriteItems.length}
      getItemsForGenre={getItemsForGenre}
      onPrimaryAction={handlePlay}
      onSecondaryAction={handleOpenDetail}
      onStartOver={handleStartOver}
      primaryActionLabel={(item) =>
        item.progressPct && item.progressPct > 0 ? '▶ Resume Movie' : '▶ Play Movie'
      }
      secondaryActionLabel="ⓘ More Info & Synopsis"
      onToggleFavorite={handleToggleFav}
      scope={scope}
    />
  );
};
