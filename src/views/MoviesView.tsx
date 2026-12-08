import React, { useCallback, useMemo } from 'react';
import { Channel, WatchProgressEntry } from '../types/iptv';
import { buildCleanGroups, cleanGroupLabel } from '../utils/catalog';
import { formatPlaybackTime, formatTimeLeft } from '../storage/db';
import { CatalogItem, CatalogRail, NetflixCatalog } from '../components/NetflixCatalog';

interface MoviesViewProps {
  movies: Channel[];
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  watchProgress: WatchProgressEntry[];
  onPlayMovie: (movie: Channel) => void;
  onStartOverMovie: (movie: Channel) => void;
  onToggleFavorite: (movie: Channel) => void;
  scope?: string;
}

const RAIL_ITEM_CAP = 36;
const MAX_GENRE_RAILS = 16;
const RE_4K = /\b(?:4K|UHD|2160P)\b/i;

export const MoviesView: React.FC<MoviesViewProps> = ({
  movies,
  favoritesSet,
  recentChannelIds,
  watchProgress,
  onPlayMovie,
  onStartOverMovie,
  onToggleFavorite,
  scope = 'root',
}) => {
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

    // First: exact saved watch progress entries (most recent first)
    for (let i = 0; i < watchProgress.length; i++) {
      const p = watchProgress[i];
      if (p.kind !== 'movie') continue;
      const m = movieById.get(p.channelId) || movieByUrl.get(p.url);
      if (m && !seenCw.has(m.id)) {
        seenCw.add(m.id);
        cw.push(toCatalogItem(m, groupByChannelId.get(m.id) || 'general'));
      }
    }
    // Second: recently opened movies without a saved timestamp yet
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

  // Lightweight featured seed list (first item for hero + rails) — avoids mapping 50K items upfront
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
      onStartOver={handleStartOver}
      primaryActionLabel={(item) =>
        item.progressPct && item.progressPct > 0 ? '▶ Resume Movie' : '▶ Play Movie'
      }
      onToggleFavorite={handleToggleFav}
      scope={scope}
    />
  );
};
