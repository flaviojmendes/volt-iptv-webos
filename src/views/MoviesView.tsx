import React, { useCallback, useMemo } from 'react';
import { Channel } from '../types/iptv';
import { buildCleanGroups, cleanGroupLabel } from '../utils/catalog';
import { CatalogItem, CatalogRail, NetflixCatalog } from '../components/NetflixCatalog';

interface MoviesViewProps {
  movies: Channel[];
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  onPlayMovie: (movie: Channel) => void;
  onToggleFavorite: (movie: Channel) => void;
  scope?: string;
}

const RAIL_ITEM_CAP = 36;
const MAX_GENRE_RAILS = 16;

export const MoviesView: React.FC<MoviesViewProps> = ({
  movies,
  favoritesSet,
  recentChannelIds,
  onPlayMovie,
  onToggleFavorite,
  scope = 'root',
}) => {
  const { genreGroups, groupByChannelId, catalogItems, itemById, itemsByGroupId, newReleases, uhdItems } =
    useMemo(() => {
      const { groups, groupByChannelId: map } = buildCleanGroups(movies, 'movie');
      const items: CatalogItem[] = new Array(movies.length);
      const byId = new Map<string, CatalogItem>();
      const byGroup = new Map<string, CatalogItem[]>();
      const recentYearItems: CatalogItem[] = [];
      const fourK: CatalogItem[] = [];

      for (let i = 0; i < movies.length; i++) {
        const m = movies[i];
        const cleanGrp = cleanGroupLabel(m.group, 'movie');
        const gId = map.get(m.id) || 'general';
        const is4K = /\b(?:4K|UHD|2160P)\b/i.test(m.name) || /\b(?:4K|UHD)\b/i.test(cleanGrp);
        const yearNum = m.year ? parseInt(m.year, 10) : 0;
        const badge = is4K ? '4K UHD' : yearNum >= 2025 ? `${yearNum} NEW` : undefined;

        const item: CatalogItem = {
          id: m.id,
          title: m.name,
          group: cleanGrp,
          groupId: gId,
          logo: m.logo,
          year: m.year,
          badge,
          metaLine: [m.year, cleanGrp, m.format.toUpperCase()].filter(Boolean).join(' · '),
          channel: m,
          favoriteId: m.id,
        };
        items[i] = item;
        byId.set(m.id, item);

        let bucket = byGroup.get(gId);
        if (!bucket) {
          bucket = [];
          byGroup.set(gId, bucket);
        }
        bucket.push(item);

        if (yearNum >= 2025 && recentYearItems.length < 120) {
          recentYearItems.push(item);
        }
        if (is4K && fourK.length < 120) {
          fourK.push(item);
        }
      }

      return {
        genreGroups: groups,
        groupByChannelId: map,
        catalogItems: items,
        itemById: byId,
        itemsByGroupId: byGroup,
        newReleases: recentYearItems,
        uhdItems: fourK,
      };
    }, [movies]);

  const { favoriteItems, recentItems } = useMemo(() => {
    const favs: CatalogItem[] = [];
    if (favoritesSet.size > 0) {
      favoritesSet.forEach((id) => {
        const item = itemById.get(id);
        if (item) favs.push(item);
      });
    }
    const recs: CatalogItem[] = [];
    for (let i = 0; i < recentChannelIds.length; i++) {
      const item = itemById.get(recentChannelIds[i]);
      if (item) recs.push(item);
    }
    return { favoriteItems: favs, recentItems: recs };
  }, [favoritesSet, recentChannelIds, itemById]);

  const rails = useMemo<CatalogRail[]>(() => {
    const list: CatalogRail[] = [];

    if (recentItems.length > 0) {
      list.push({
        id: 'rail-recent',
        title: 'Continue Watching',
        totalCount: recentItems.length,
        items: recentItems.slice(0, RAIL_ITEM_CAP),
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

    if (newReleases.length >= 4) {
      list.push({
        id: 'rail-new-releases',
        title: 'New Releases',
        totalCount: newReleases.length,
        items: newReleases.slice(0, RAIL_ITEM_CAP),
      });
    }

    if (uhdItems.length >= 4) {
      list.push({
        id: 'rail-4k',
        title: '4K & Ultra HD',
        totalCount: uhdItems.length,
        items: uhdItems.slice(0, RAIL_ITEM_CAP),
      });
    }

    const maxGenres = Math.min(genreGroups.length, MAX_GENRE_RAILS);
    for (let i = 0; i < maxGenres; i++) {
      const g = genreGroups[i];
      const bucket = itemsByGroupId.get(g.id) || [];
      if (bucket.length === 0) continue;
      list.push({
        id: `rail-genre-${g.id}`,
        title: g.label,
        totalCount: bucket.length,
        items: bucket.slice(0, RAIL_ITEM_CAP),
        seeAllGenreId: g.id,
      });
    }

    // If playlist had very few genre buckets, add a "Trending & Featured" rail from deeper in the catalog
    if (list.length < 4 && catalogItems.length > 48) {
      const offset = Math.min(40, Math.floor(catalogItems.length / 4));
      list.push({
        id: 'rail-spotlight-picks',
        title: 'Editor Picks',
        totalCount: catalogItems.length,
        items: catalogItems.slice(offset, offset + RAIL_ITEM_CAP),
      });
    }

    return list;
  }, [recentItems, favoriteItems, newReleases, uhdItems, genreGroups, itemsByGroupId, catalogItems]);

  const getItemsForGenre = useCallback(
    (genreId: string): CatalogItem[] => {
      if (genreId === 'FAVORITES') return favoriteItems;
      if (genreId === 'RECENT') return recentItems;
      return itemsByGroupId.get(genreId) || catalogItems.filter((c) => groupByChannelId.get(c.id) === genreId);
    },
    [favoriteItems, recentItems, itemsByGroupId, catalogItems, groupByChannelId]
  );

  const handlePlay = useCallback(
    (item: CatalogItem) => {
      onPlayMovie(item.channel);
    },
    [onPlayMovie]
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
      allItems={catalogItems}
      genreGroups={genreGroups}
      rails={rails}
      favoritesSet={favoritesSet}
      recentCount={recentItems.length}
      favoriteCount={favoriteItems.length}
      getItemsForGenre={getItemsForGenre}
      onPrimaryAction={handlePlay}
      primaryActionLabel={() => '▶ Play Movie'}
      onToggleFavorite={handleToggleFav}
      scope={scope}
    />
  );
};
