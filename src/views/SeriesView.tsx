import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, SeriesEpisode, SeriesShow } from '../types/iptv';
import { GroupSummary, normalizeText } from '../utils/catalog';
import { BrutalButton } from '../components/BrutalUI';
import { TrailerPreview } from '../components/TrailerPreview';
import { CatalogItem, CatalogRail, NetflixCatalog } from '../components/NetflixCatalog';
import { useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface SeriesViewProps {
  shows: SeriesShow[];
  groups: GroupSummary[];
  selectedShow: SeriesShow | null;
  favoritesSet: Set<string>;
  onSelectShow: (show: SeriesShow | null) => void;
  onPlayEpisode: (episodeChannel: Channel) => void;
  onToggleFavorite: (channel: Channel) => void;
  scope?: string;
}

const RAIL_ITEM_CAP = 36;
const MAX_GROUP_RAILS = 16;
const EP_PREVIEW_DELAY_MS = 700;

// ============================================================================
// NETFLIX-STYLE EPISODE CARD WITH INLINE THUMBNAIL-TO-TRAILER PREVIEW
// ============================================================================

interface EpisodeCardProps {
  episode: SeriesEpisode;
  showLogo?: string;
  scope: string;
  isTrailerActive: boolean;
  previewMuted: boolean;
  onToggleMuted: () => void;
  onHoverOrFocus: (epId: string) => void;
  onHoverLeave: (epId: string) => void;
  onPlay: (ch: Channel) => void;
}

const EpisodeCard: React.FC<EpisodeCardProps> = React.memo(
  ({
    episode,
    showLogo,
    scope,
    isTrailerActive,
    previewMuted,
    onToggleMuted,
    onHoverOrFocus,
    onHoverLeave,
    onPlay,
  }) => {
    const epId = episode.channel.id;
    const [imgErr, setImgErr] = useState(false);
    const [playing, setPlaying] = useState(false);
    const thumb = episode.channel.logo || showLogo;

    useEffect(() => {
      if (!isTrailerActive) setPlaying(false);
    }, [isTrailerActive]);

    const { focusProps } = useFocusable({
      id: `series-ep-${epId}`,
      scope,
      group: 'series-episodes',
      onFocus: () => onHoverOrFocus(epId),
      onEnter: () => onPlay(episode.channel),
    });

    return (
      <div
        {...focusProps}
        onMouseEnter={() => {
          focusProps.onMouseEnter();
          onHoverOrFocus(epId);
        }}
        onMouseLeave={() => onHoverLeave(epId)}
        className={`tv-focusable-frame group flex flex-col sm:flex-row bg-[#111114] border overflow-hidden transition-colors ${
          isTrailerActive ? 'border-volt bg-[#15151A]' : 'border-[#232329] hover:border-[#3F3F4A]'
        }`}
      >
        {/* 16:9 Episode Thumbnail -> Morphs into Live Preview */}
        <div className="relative w-full sm:w-52 lg:w-60 aspect-video shrink-0 bg-[#0C0C0F] overflow-hidden flex items-center justify-center">
          {thumb && !imgErr ? (
            <img
              src={thumb}
              alt={episode.channel.name}
              loading="lazy"
              decoding="async"
              onError={() => setImgErr(true)}
              className="w-full h-full object-cover opacity-80"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#181822] via-[#111117] to-[#09090B] flex flex-col items-center justify-center p-3">
              <span className="font-tv-mono text-xs text-volt tracking-widest">
                {episode.episodeLabel}
              </span>
            </div>
          )}

          {isTrailerActive && (
            <div className="absolute inset-0 z-10 bg-black/20">
              <TrailerPreview
                channel={episode.channel}
                muted={previewMuted}
                seekIntoContent
                onPlayingChange={setPlaying}
              />
            </div>
          )}

          <div className="absolute top-2 left-2 z-20 pointer-events-none">
            {isTrailerActive && playing ? (
              <span className="bg-black/80 border border-volt/60 text-volt font-tv-mono text-[9px] uppercase tracking-widest px-1.5 py-0.5 flex items-center">
                <span className="w-1.5 h-1.5 bg-volt inline-block mr-1 animate-hard-blink" />
                Preview
              </span>
            ) : (
              <span className="bg-black/80 text-paper font-tv-mono text-[10px] px-1.5 py-0.5">
                {episode.episodeLabel}
              </span>
            )}
          </div>

          {isTrailerActive && playing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMuted();
              }}
              className="absolute top-2 right-2 z-20 bg-black/85 border border-white/20 text-paper hover:border-volt font-tv-mono text-[10px] px-1.5 py-0.5 cursor-pointer"
            >
              {previewMuted ? '🔇' : '🔊'}
            </button>
          )}

          <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
            <span
              className={`bg-black/75 border border-white/25 text-paper w-9 h-9 flex items-center justify-center font-tv-mono text-xs transition-opacity ${
                isTrailerActive && playing ? 'opacity-0' : 'opacity-80 group-hover:opacity-100'
              }`}
            >
              ▶
            </span>
          </div>
        </div>

        {/* Episode Metadata */}
        <div className="flex-1 min-w-0 p-3.5 sm:p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 font-tv-mono text-[11px] text-muted">
              <span className="text-volt font-semibold">
                Episode {String(episode.episode).padStart(2, '0')}
              </span>
              <span className="uppercase">{episode.channel.format}</span>
            </div>
            <div className="font-tv-display text-sm sm:text-base text-paper mt-1 line-clamp-2 leading-snug">
              {episode.channel.name}
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between font-tv-mono text-[11px] text-muted">
            <span>{isTrailerActive && playing ? 'Playing preview…' : 'Hover or focus to preview'}</span>
            <span className="text-paper/80 group-hover:text-volt">▶ Play</span>
          </div>
        </div>
      </div>
    );
  }
);

EpisodeCard.displayName = 'EpisodeCard';

// ============================================================================
// MAIN SERIES VIEW (STAGE 1: NETFLIX SHOW CATALOG · STAGE 2: SHOW DETAIL)
// ============================================================================

export const SeriesView: React.FC<SeriesViewProps> = ({
  shows,
  groups,
  selectedShow,
  favoritesSet,
  onSelectShow,
  onPlayEpisode,
  onToggleFavorite,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(1);
  const [detailPreviewTarget, setDetailPreviewTarget] = useState<
    { mode: 'hero' } | { mode: 'episode'; epId: string } | null
  >(null);
  const [detailMuted, setDetailMuted] = useState(true);
  const [heroDetailPlaying, setHeroDetailPlaying] = useState(false);
  const detailTimerRef = useRef<number | null>(null);

  const clearDetailTimer = useCallback(() => {
    if (detailTimerRef.current !== null) {
      window.clearTimeout(detailTimerRef.current);
      detailTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearDetailTimer();
    if (selectedShow) {
      const firstSeason = selectedShow.seasons[0]?.seasonNumber ?? 1;
      setSelectedSeasonNum(firstSeason);
      setHeroDetailPlaying(false);
      setDetailPreviewTarget(null);

      // Start hero trailer preview for Episode 1 after short settle delay
      detailTimerRef.current = window.setTimeout(() => {
        setDetailPreviewTarget({ mode: 'hero' });
      }, 900);

      const firstEp = selectedShow.seasons[0]?.episodes[0];
      if (firstEp) {
        const t = window.setTimeout(
          () => setFocus(`series-ep-${firstEp.channel.id}`, { scroll: false }),
          70
        );
        return () => {
          window.clearTimeout(t);
          clearDetailTimer();
        };
      }
    }
    return clearDetailTimer;
  }, [selectedShow, setFocus, clearDetailTimer]);

  const handleEpisodeHover = useCallback(
    (epId: string) => {
      clearDetailTimer();
      setDetailPreviewTarget((prev) =>
        prev?.mode === 'episode' && prev.epId === epId ? prev : null
      );
      detailTimerRef.current = window.setTimeout(() => {
        setDetailPreviewTarget({ mode: 'episode', epId });
      }, EP_PREVIEW_DELAY_MS);
    },
    [clearDetailTimer]
  );

  const handleEpisodeLeave = useCallback(
    (epId: string) => {
      clearDetailTimer();
      setDetailPreviewTarget((prev) =>
        prev?.mode === 'episode' && prev.epId === epId ? null : prev
      );
    },
    [clearDetailTimer]
  );

  // Stage 1: Map deduplicated SeriesShow[] -> CatalogItem[] for NetflixCatalog
  const { catalogItems, showById, itemsByGroupKey, multiSeasonShows, newSeries } = useMemo(() => {
    const items: CatalogItem[] = new Array(shows.length);
    const byId = new Map<string, SeriesShow>();
    const byGroup = new Map<string, CatalogItem[]>();
    const binge: CatalogItem[] = [];
    const recent: CatalogItem[] = [];

    for (let i = 0; i < shows.length; i++) {
      const s = shows[i];
      const gKey = normalizeText(s.group) || 'series';
      const seasonLabel = `${s.seasons.length} ${s.seasons.length === 1 ? 'Season' : 'Seasons'}`;
      const yearNum = s.year ? parseInt(s.year, 10) : 0;

      const item: CatalogItem = {
        id: s.id,
        title: s.title,
        group: s.group,
        groupId: gKey,
        logo: s.logo,
        year: s.year,
        badge: seasonLabel,
        metaLine: [seasonLabel, `${s.totalEpisodes} Ep`, s.year].filter(Boolean).join(' · '),
        channel: s.firstChannel,
        favoriteId: s.firstChannel.id,
      };
      items[i] = item;
      byId.set(s.id, s);

      let bucket = byGroup.get(gKey);
      if (!bucket) {
        bucket = [];
        byGroup.set(gKey, bucket);
      }
      bucket.push(item);

      if (s.seasons.length >= 3 && binge.length < 120) {
        binge.push(item);
      }
      if (yearNum >= 2025 && recent.length < 120) {
        recent.push(item);
      }
    }

    return {
      catalogItems: items,
      showById: byId,
      itemsByGroupKey: byGroup,
      multiSeasonShows: binge,
      newSeries: recent,
    };
  }, [shows]);

  const favoriteItems = useMemo(() => {
    if (favoritesSet.size === 0) return [] as CatalogItem[];
    return catalogItems.filter((item) => favoritesSet.has(item.favoriteId));
  }, [catalogItems, favoritesSet]);

  const rails = useMemo<CatalogRail[]>(() => {
    const list: CatalogRail[] = [];

    if (favoriteItems.length > 0) {
      list.push({
        id: 'series-rail-fav',
        title: 'My List',
        totalCount: favoriteItems.length,
        items: favoriteItems.slice(0, RAIL_ITEM_CAP),
        seeAllGenreId: 'FAVORITES',
      });
    }

    if (newSeries.length >= 4) {
      list.push({
        id: 'series-rail-new',
        title: 'New Series',
        totalCount: newSeries.length,
        items: newSeries.slice(0, RAIL_ITEM_CAP),
      });
    }

    if (multiSeasonShows.length >= 4) {
      list.push({
        id: 'series-rail-binge',
        title: 'Binge-Worthy Multi-Season',
        totalCount: multiSeasonShows.length,
        items: multiSeasonShows.slice(0, RAIL_ITEM_CAP),
      });
    }

    const maxG = Math.min(groups.length, MAX_GROUP_RAILS);
    for (let i = 0; i < maxG; i++) {
      const g = groups[i];
      const bucket = itemsByGroupKey.get(g.id) || [];
      if (bucket.length === 0) continue;
      list.push({
        id: `series-rail-g-${g.id}`,
        title: g.label,
        totalCount: bucket.length,
        items: bucket.slice(0, RAIL_ITEM_CAP),
        seeAllGenreId: g.id,
      });
    }

    return list;
  }, [favoriteItems, newSeries, multiSeasonShows, groups, itemsByGroupKey]);

  const getItemsForGenre = useCallback(
    (genreId: string): CatalogItem[] => {
      if (genreId === 'FAVORITES') return favoriteItems;
      return itemsByGroupKey.get(genreId) || [];
    },
    [favoriteItems, itemsByGroupKey]
  );

  const handlePlayFirst = useCallback(
    (item: CatalogItem) => {
      onPlayEpisode(item.channel);
    },
    [onPlayEpisode]
  );

  const handleOpenShow = useCallback(
    (item: CatalogItem) => {
      const show = showById.get(item.id);
      if (show) onSelectShow(show);
    },
    [showById, onSelectShow]
  );

  const handleToggleFav = useCallback(
    (item: CatalogItem) => {
      onToggleFavorite(item.channel);
    },
    [onToggleFavorite]
  );

  // ==========================================================================
  // STAGE 2: NETFLIX SHOW DETAIL STAGE (HERO TRAILER + SEASONS + EPISODE CARDS)
  // ==========================================================================
  if (selectedShow) {
    const activeSeason =
      selectedShow.seasons.find((s) => s.seasonNumber === selectedSeasonNum) ||
      selectedShow.seasons[0];
    const isFav = favoritesSet.has(selectedShow.firstChannel.id);
    const activeEpKey =
      detailPreviewTarget?.mode === 'episode' ? detailPreviewTarget.epId : null;
    const isHeroDetailPreview = detailPreviewTarget?.mode === 'hero';

    return (
      <div
        onScroll={() => {
          clearDetailTimer();
          setDetailPreviewTarget(null);
        }}
        className="w-full h-full flex flex-col bg-[#09090B] overflow-y-auto overflow-x-hidden"
      >
        {/* Full-Width Cinematic Show Hero Banner with Live S01E01 Trailer Preview */}
        <div className="relative w-full min-h-[240px] lg:min-h-[320px] border-b border-[#232329] bg-[#0C0C0F] overflow-hidden flex items-end shrink-0">
          {selectedShow.logo && (
            <img
              src={selectedShow.logo}
              alt={selectedShow.title}
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover opacity-45"
            />
          )}

          {isHeroDetailPreview && (
            <div className="absolute inset-0 z-10">
              <TrailerPreview
                channel={selectedShow.firstChannel}
                muted={detailMuted}
                seekIntoContent
                onPlayingChange={setHeroDetailPlaying}
              />
            </div>
          )}

          <div className="absolute inset-0 z-10 bg-gradient-to-r from-[#09090B] via-[#09090B]/80 to-[#09090B]/25 pointer-events-none" />
          <div className="absolute inset-0 z-10 bg-gradient-to-t from-[#09090B] via-[#09090B]/20 to-transparent pointer-events-none" />

          {/* Top-Left Back + Top-Right Preview Sound Toggle */}
          <div className="absolute top-4 left-4 right-4 lg:top-6 lg:left-8 lg:right-8 z-20 flex items-center justify-between">
            <BrutalButton
              focusId="series-back-btn"
              scope={scope}
              variant="dark"
              onPress={() => onSelectShow(null)}
              className="px-4 py-2 text-xs sm:text-sm bg-black/75"
            >
              ← All Series
            </BrutalButton>

            <div className="flex items-center space-x-2">
              {isHeroDetailPreview && heroDetailPlaying && (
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

          {/* Foreground Show Info & Actions */}
          <div className="relative z-20 w-full max-w-4xl px-4 pt-16 pb-6 lg:px-8 lg:pb-8">
            <div className="flex items-center flex-wrap gap-2 font-tv-mono text-xs text-muted">
              <span className="bg-volt text-ink font-bold uppercase tracking-widest px-2 py-0.5">
                Series
              </span>
              <span className="text-paper/90">{selectedShow.group}</span>
              {selectedShow.year && (
                <>
                  <span>·</span>
                  <span>{selectedShow.year}</span>
                </>
              )}
              <span>·</span>
              <span>
                {selectedShow.seasons.length}{' '}
                {selectedShow.seasons.length === 1 ? 'Season' : 'Seasons'}
              </span>
              <span>·</span>
              <span>{selectedShow.totalEpisodes} Episodes</span>
            </div>

            <h1 className="font-tv-display text-2xl sm:text-4xl lg:text-5xl text-paper mt-2 leading-tight">
              {selectedShow.title}
            </h1>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <BrutalButton
                focusId="series-play-first"
                scope={scope}
                variant="volt"
                onPress={() => onPlayEpisode(selectedShow.firstChannel)}
                className="px-6 py-2.5 sm:py-3 text-sm sm:text-base"
              >
                ▶ Play S{String(selectedShow.seasons[0]?.seasonNumber ?? 1).padStart(2, '0')} E01
              </BrutalButton>
              <BrutalButton
                focusId="series-fav-btn"
                scope={scope}
                variant={isFav ? 'coral' : 'default'}
                onPress={() => onToggleFavorite(selectedShow.firstChannel)}
                className="px-5 py-2.5 sm:py-3 text-sm sm:text-base"
              >
                {isFav ? '✓ In My List' : '+ My List'}
              </BrutalButton>
            </div>
          </div>
        </div>

        {/* Sticky Season Selector Tabs */}
        <div className="sticky top-0 z-30 bg-[#0B0B0E]/95 border-b border-[#1D1D23] px-4 lg:px-8 py-3 flex items-center space-x-2 overflow-x-auto no-scrollbar shrink-0">
          {selectedShow.seasons.map((season) => {
            const isCur = season.seasonNumber === activeSeason?.seasonNumber;
            return (
              <BrutalButton
                key={season.seasonNumber}
                focusId={`series-season-${season.seasonNumber}`}
                scope={scope}
                group="series-seasons"
                variant={isCur ? 'volt' : 'dark'}
                onPress={() => setSelectedSeasonNum(season.seasonNumber)}
                className="px-4 py-1.5 text-xs md:text-sm shrink-0"
              >
                Season {season.seasonNumber}
                <span className="font-tv-mono text-[11px] opacity-70 ml-1.5">
                  ({season.episodes.length})
                </span>
              </BrutalButton>
            );
          })}
        </div>

        {/* Netflix-Style Episode List with Hover/Focus Trailer Thumbnails */}
        <div className="px-4 py-5 lg:px-8 lg:py-6 pb-10">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
            {(activeSeason?.episodes || []).map((ep) => (
              <EpisodeCard
                key={ep.channel.id}
                episode={ep}
                showLogo={selectedShow.logo}
                scope={scope}
                isTrailerActive={activeEpKey === ep.channel.id}
                previewMuted={detailMuted}
                onToggleMuted={() => setDetailMuted((m) => !m)}
                onHoverOrFocus={handleEpisodeHover}
                onHoverLeave={handleEpisodeLeave}
                onPlay={onPlayEpisode}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // STAGE 1: NETFLIX TV SERIES BROWSE CATALOG
  // ==========================================================================
  return (
    <NetflixCatalog
      kind="series"
      allItems={catalogItems}
      genreGroups={groups}
      rails={rails}
      favoritesSet={favoritesSet}
      recentCount={0}
      favoriteCount={favoriteItems.length}
      getItemsForGenre={getItemsForGenre}
      onPrimaryAction={handlePlayFirst}
      onSecondaryAction={handleOpenShow}
      primaryActionLabel={() => '▶ Play S01 E01'}
      secondaryActionLabel="Episodes & Seasons"
      onToggleFavorite={handleToggleFav}
      scope={scope}
    />
  );
};
