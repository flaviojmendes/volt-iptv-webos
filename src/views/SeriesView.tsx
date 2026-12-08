import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, SeriesEpisode, SeriesShow, WatchProgressEntry } from '../types/iptv';
import { GroupSummary, normalizeText } from '../utils/catalog';
import { formatPlaybackTime, formatTimeLeft } from '../storage/db';
import {
  fetchSeasonMetadata,
  fetchTitleMetadata,
  SeasonEpisodeMeta,
  TitleMetadata,
  TrendingCatalogData,
} from '../services/metadata';
import { BrutalButton } from '../components/BrutalUI';
import { TrailerPreview } from '../components/TrailerPreview';
import { CatalogItem, CatalogRail, NetflixCatalog } from '../components/NetflixCatalog';
import { useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface SeriesViewProps {
  shows: SeriesShow[];
  groups: GroupSummary[];
  isLoadingShows?: boolean;
  selectedShow: SeriesShow | null;
  favoritesSet: Set<string>;
  watchProgress: WatchProgressEntry[];
  trendingData?: TrendingCatalogData | null;
  onSelectShow: (show: SeriesShow | null) => void;
  onPlayEpisode: (episodeChannel: Channel) => void;
  onStartOverEpisode: (episodeChannel: Channel) => void;
  onToggleFavorite: (channel: Channel) => void;
  onSelectPerson?: (name: string) => void;
  onOpenTrailer?: (title: string, youtubeKey: string) => void;
  onCastToTv?: (episodeChannel: Channel) => void;
  scope?: string;
}

const RAIL_ITEM_CAP = 36;
const MAX_GROUP_RAILS = 16;
const EP_PREVIEW_DELAY_MS = 850;

// ============================================================================
// NETFLIX-STYLE EPISODE CARD WITH INLINE THUMBNAIL-TO-TRAILER & RESUME BAR
// ============================================================================

interface EpisodeCardProps {
  episode: SeriesEpisode;
  showLogo?: string;
  epMeta?: SeasonEpisodeMeta;
  progress?: WatchProgressEntry;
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
    epMeta,
    progress,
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
    const thumb = epMeta?.stillUrl || showLogo;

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
        {/* 16:9 Episode Thumbnail -> Morphs into Live Preview (explicit height for webOS Chromium) */}
        <div className="relative w-full h-[140px] sm:w-52 sm:h-[118px] lg:w-60 lg:h-[134px] shrink-0 bg-[#0C0C0F] overflow-hidden flex items-center justify-center">
          <div className="tv-card-sheen" />
          {thumb && !imgErr ? (
            <img
              src={thumb}
              alt={episode.channel.name}
              loading="lazy"
              decoding="async"
              onError={() => setImgErr(true)}
              className="tv-card-art absolute inset-0 w-full h-full object-cover object-center opacity-85"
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

          {progress && progress.progressPct > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25 z-20 pointer-events-none">
              <div
                className="h-full bg-volt"
                style={{ width: `${Math.min(100, Math.max(3, Math.round(progress.progressPct)))}%` }}
              />
            </div>
          )}
        </div>

        {/* Episode Metadata */}
        <div className="flex-1 min-w-0 p-3.5 sm:p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between space-x-2 font-tv-mono text-[11px] text-muted">
              <span className="text-volt font-semibold">
                Episode {String(episode.episode).padStart(2, '0')}
                {epMeta?.runtimeMin ? ` · ${epMeta.runtimeMin}m` : ''}
              </span>
              <span className="uppercase">
                {epMeta?.rating ? `★ ${epMeta.rating.toFixed(1)}` : episode.channel.format}
              </span>
            </div>
            <div className="font-tv-display text-sm sm:text-base text-paper mt-1 truncate leading-snug">
              {epMeta?.name || episode.channel.name}
            </div>
            {epMeta?.synopsis && (
              <p className="text-xs text-muted mt-1 line-clamp-2 leading-relaxed">
                {epMeta.synopsis}
              </p>
            )}
          </div>

          <div className="mt-2.5 flex items-center justify-between font-tv-mono text-[11px] text-muted">
            {progress ? (
              <span className="text-volt">
                Resume {formatPlaybackTime(progress.positionSec)} ·{' '}
                {formatTimeLeft(progress.positionSec, progress.durationSec)}
              </span>
            ) : (
              <span>{isTrailerActive && playing ? 'Playing preview…' : 'Focus to preview'}</span>
            )}
            <span className="text-paper/80 group-hover:text-volt">
              {progress ? '▶ Resume' : '▶ Play'}
            </span>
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
  isLoadingShows = false,
  selectedShow,
  favoritesSet,
  watchProgress,
  trendingData = null,
  onSelectShow,
  onPlayEpisode,
  onStartOverEpisode,
  onToggleFavorite,
  onSelectPerson,
  onOpenTrailer,
  onCastToTv,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(1);
  const [detailPreviewTarget, setDetailPreviewTarget] = useState<
    { mode: 'hero' } | { mode: 'episode'; epId: string } | null
  >(null);
  const [detailMuted, setDetailMuted] = useState(true);
  const [heroDetailPlaying, setHeroDetailPlaying] = useState(false);
  const [showMeta, setShowMeta] = useState<TitleMetadata | null>(null);
  const [seasonEpMeta, setSeasonEpMeta] = useState<Map<number, SeasonEpisodeMeta>>(new Map());
  const detailTimerRef = useRef<number | null>(null);

  // Index series episode progress by channelId, url, and normalized seriesKey
  const { epProgressById, epProgressByUrl, showProgressByKey } = useMemo(() => {
    const byId = new Map<string, WatchProgressEntry>();
    const byUrl = new Map<string, WatchProgressEntry>();
    const byShowKey = new Map<string, WatchProgressEntry>();

    for (let i = 0; i < watchProgress.length; i++) {
      const p = watchProgress[i];
      if (p.kind !== 'series') continue;
      byId.set(p.channelId, p);
      if (p.url) byUrl.set(p.url, p);
      if (p.seriesKey && !byShowKey.has(p.seriesKey)) {
        byShowKey.set(p.seriesKey, p);
      }
    }
    return { epProgressById: byId, epProgressByUrl: byUrl, showProgressByKey: byShowKey };
  }, [watchProgress]);

  const findShowResume = useCallback(
    (show: SeriesShow): { episode: SeriesEpisode; progress: WatchProgressEntry } | null => {
      if (epProgressById.size === 0 && showProgressByKey.size === 0) return null;

      // Fast O(1) check via normalized show title first (avoids scanning 360,000 episodes!)
      const showKey = normalizeText(show.title);
      const fallbackProg = showProgressByKey.get(showKey);
      if (fallbackProg) {
        const targetSeason =
          show.seasons.find((s) => s.seasonNumber === fallbackProg.season) || show.seasons[0];
        const targetEp =
          targetSeason?.episodes.find(
            (ep) =>
              ep.channel.id === fallbackProg.channelId ||
              ep.channel.url === fallbackProg.url ||
              ep.episode === fallbackProg.episode
          ) || targetSeason?.episodes[0];
        if (targetEp) return { episode: targetEp, progress: fallbackProg };
      }

      // Only scan episodes if there is a progress entry that lacked seriesKey
      let hasUnkeyed = false;
      epProgressById.forEach((p) => {
        if (!p.seriesKey) hasUnkeyed = true;
      });
      if (!hasUnkeyed) return null;

      let best: { episode: SeriesEpisode; progress: WatchProgressEntry } | null = null;
      for (let s = 0; s < show.seasons.length; s++) {
        const eps = show.seasons[s].episodes;
        for (let e = 0; e < eps.length; e++) {
          const ep = eps[e];
          const prog = epProgressById.get(ep.channel.id) || epProgressByUrl.get(ep.channel.url);
          if (prog && (!best || prog.updatedAt > best.progress.updatedAt)) {
            best = { episode: ep, progress: prog };
          }
        }
      }
      return best;
    },
    [epProgressById, epProgressByUrl, showProgressByKey]
  );

  const clearDetailTimer = useCallback(() => {
    if (detailTimerRef.current !== null) {
      window.clearTimeout(detailTimerRef.current);
      detailTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearDetailTimer();
    if (selectedShow) {
      let cancelled = false;
      setShowMeta(null);
      fetchTitleMetadata(selectedShow.title, selectedShow.year, 'series')
        .then((res) => {
          if (!cancelled) setShowMeta(res);
        })
        .catch(() => {});

      const resumed = findShowResume(selectedShow);
      const initialSeason =
        resumed?.episode.season ?? selectedShow.seasons[0]?.seasonNumber ?? 1;
      setSelectedSeasonNum(initialSeason);
      setHeroDetailPlaying(false);
      setDetailPreviewTarget(null);

      detailTimerRef.current = window.setTimeout(() => {
        setDetailPreviewTarget({ mode: 'hero' });
      }, 1100);

      const targetEp = resumed?.episode || selectedShow.seasons[0]?.episodes[0];
      if (targetEp) {
        const t = window.setTimeout(
          () => setFocus(`series-ep-${targetEp.channel.id}`, { scroll: false }),
          70
        );
        return () => {
          cancelled = true;
          window.clearTimeout(t);
          clearDetailTimer();
        };
      }
      return () => {
        cancelled = true;
        clearDetailTimer();
      };
    }
    setShowMeta(null);
    return clearDetailTimer;
  }, [selectedShow, setFocus, clearDetailTimer, findShowResume]);

  // Fetch TMDB per-episode stills, titles & synopses whenever tmdbId or active season changes
  useEffect(() => {
    if (!selectedShow || !showMeta?.tmdbId) {
      setSeasonEpMeta(new Map());
      return;
    }
    let cancelled = false;
    fetchSeasonMetadata(showMeta.tmdbId, selectedSeasonNum)
      .then((m) => {
        if (!cancelled) setSeasonEpMeta(m);
      })
      .catch(() => {
        if (!cancelled) setSeasonEpMeta(new Map());
      });
    return () => {
      cancelled = true;
    };
  }, [selectedShow, showMeta?.tmdbId, selectedSeasonNum]);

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

  // Stage 1: Map deduplicated SeriesShow[] -> CatalogItem[] with Continue Watching resume metadata
  const { catalogItems, continueWatchingItems, showById, itemsByGroupKey, multiSeasonShows, newSeries } =
    useMemo(() => {
      const items: CatalogItem[] = new Array(shows.length);
      const byId = new Map<string, SeriesShow>();
      const byGroup = new Map<string, CatalogItem[]>();
      const cwWithTs: Array<{ item: CatalogItem; updatedAt: number }> = [];
      const binge: CatalogItem[] = [];
      const recent: CatalogItem[] = [];

      for (let i = 0; i < shows.length; i++) {
        const s = shows[i];
        const gKey = normalizeText(s.group) || 'series';
        const seasonLabel = `${s.seasons.length} ${s.seasons.length === 1 ? 'Season' : 'Seasons'}`;
        const yearNum = s.year ? parseInt(s.year, 10) : 0;
        const resumed = findShowResume(s);

        const item: CatalogItem = {
          id: s.id,
          title: s.title,
          group: s.group,
          groupId: gKey,
          logo: s.logo,
          year: s.year,
          badge: resumed ? `RESUME ${resumed.episode.episodeLabel}` : seasonLabel,
          metaLine: [seasonLabel, `${s.totalEpisodes} Ep`, s.year].filter(Boolean).join(' · '),
          channel: resumed ? resumed.episode.channel : s.firstChannel,
          favoriteId: s.firstChannel.id,
          progressPct: resumed?.progress.progressPct,
          resumeLabel: resumed
            ? `${resumed.episode.episodeLabel} · ${formatTimeLeft(
                resumed.progress.positionSec,
                resumed.progress.durationSec
              )}`
            : undefined,
        };
        items[i] = item;
        byId.set(s.id, s);

        if (resumed) {
          cwWithTs.push({ item, updatedAt: resumed.progress.updatedAt });
        }

        let bucket = byGroup.get(gKey);
        if (!bucket) {
          bucket = [];
          byGroup.set(gKey, bucket);
        }
        bucket.push(item);

        if (s.seasons.length >= 3 && binge.length < 80) {
          binge.push(item);
        }
        if (yearNum >= 2025 && recent.length < 80) {
          recent.push(item);
        }
      }

      cwWithTs.sort((a, b) => b.updatedAt - a.updatedAt);

      return {
        catalogItems: items,
        continueWatchingItems: cwWithTs.map((x) => x.item),
        showById: byId,
        itemsByGroupKey: byGroup,
        multiSeasonShows: binge,
        newSeries: recent,
      };
    }, [shows, findShowResume]);

  const favoriteItems = useMemo(() => {
    if (favoritesSet.size === 0) return [] as CatalogItem[];
    return catalogItems.filter((item) => favoritesSet.has(item.favoriteId));
  }, [catalogItems, favoritesSet]);

  // O(1) TMDB Trending & Top Rated matching using normalized show map (< 0.1ms!)
  const { trendingSeriesItems, topRatedSeriesItems } = useMemo(() => {
    if (!trendingData || catalogItems.length === 0) {
      return { trendingSeriesItems: [] as CatalogItem[], topRatedSeriesItems: [] as CatalogItem[] };
    }
    const itemByNorm = new Map<string, CatalogItem>();
    for (let i = 0; i < catalogItems.length; i++) {
      const norm = normalizeText(catalogItems[i].title);
      if (norm && !itemByNorm.has(norm)) itemByNorm.set(norm, catalogItems[i]);
    }
    const matchList = (
      arr: Array<{ title: string; originalTitle?: string; rating?: number }>,
      suffix: string
    ) => {
      const out: CatalogItem[] = [];
      const seen = new Set<string>();
      for (let i = 0; i < arr.length && out.length < 20; i++) {
        const t = arr[i];
        const hit =
          (t.title && itemByNorm.get(normalizeText(t.title))) ||
          (t.originalTitle && itemByNorm.get(normalizeText(t.originalTitle))) ||
          null;
        if (hit && !seen.has(hit.id)) {
          seen.add(hit.id);
          out.push({ ...hit, badge: t.rating ? `★ ${t.rating.toFixed(1)} ${suffix}` : suffix });
        }
      }
      return out;
    };
    return {
      trendingSeriesItems: matchList(trendingData.series, 'TRENDING'),
      topRatedSeriesItems: matchList(trendingData.topRatedSeries, 'TOP'),
    };
  }, [trendingData, catalogItems]);

  const rails = useMemo<CatalogRail[]>(() => {
    const list: CatalogRail[] = [];

    if (continueWatchingItems.length > 0) {
      list.push({
        id: 'series-rail-continue',
        title: 'Continue Watching',
        totalCount: continueWatchingItems.length,
        items: continueWatchingItems.slice(0, RAIL_ITEM_CAP),
        seeAllGenreId: 'RECENT',
      });
    }

    if (favoriteItems.length > 0) {
      list.push({
        id: 'series-rail-fav',
        title: 'My List',
        totalCount: favoriteItems.length,
        items: favoriteItems.slice(0, RAIL_ITEM_CAP),
        seeAllGenreId: 'FAVORITES',
      });
    }

    if (trendingSeriesItems.length >= 3) {
      list.push({
        id: 'series-rail-tmdb-trending',
        title: 'Trending Series (TMDB)',
        totalCount: trendingSeriesItems.length,
        items: trendingSeriesItems,
      });
    }

    if (topRatedSeriesItems.length >= 3) {
      list.push({
        id: 'series-rail-tmdb-toprated',
        title: 'Top Rated Series (TMDB)',
        totalCount: topRatedSeriesItems.length,
        items: topRatedSeriesItems,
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
  }, [
    continueWatchingItems,
    favoriteItems,
    trendingSeriesItems,
    topRatedSeriesItems,
    newSeries,
    multiSeasonShows,
    groups,
    itemsByGroupKey,
  ]);

  const getItemsForGenre = useCallback(
    (genreId: string): CatalogItem[] => {
      if (genreId === 'FAVORITES') return favoriteItems;
      if (genreId === 'RECENT') return continueWatchingItems;
      return itemsByGroupKey.get(genreId) || [];
    },
    [favoriteItems, continueWatchingItems, itemsByGroupKey]
  );

  const handlePlayPrimary = useCallback(
    (item: CatalogItem) => {
      onPlayEpisode(item.channel);
    },
    [onPlayEpisode]
  );

  const handleStartOver = useCallback(
    (item: CatalogItem) => {
      onStartOverEpisode(item.channel);
    },
    [onStartOverEpisode]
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
    const showResume = findShowResume(selectedShow);
    const primaryChannel = showResume ? showResume.episode.channel : selectedShow.firstChannel;
    const activeEpKey =
      detailPreviewTarget?.mode === 'episode' ? detailPreviewTarget.epId : null;
    const isHeroDetailPreview = detailPreviewTarget?.mode === 'hero';

    const showHeroBg = showMeta?.backdropUrl || showMeta?.posterUrl || selectedShow.logo;

    return (
      <div
        key={`series-detail-${selectedShow.id}`}
        onScroll={() => {
          clearDetailTimer();
          setDetailPreviewTarget(null);
        }}
        className="tv-view-enter w-full h-full flex flex-col bg-[#09090B] overflow-y-auto overflow-x-hidden"
      >
        {/* Full-Width Cinematic Show Hero Banner with Live Trailer Preview */}
        <div className="relative w-full min-h-[260px] lg:min-h-[360px] border-b border-[#232329] bg-[#0C0C0F] overflow-hidden flex items-end shrink-0">
          {showHeroBg && (
            <img
              src={showHeroBg}
              alt={selectedShow.title}
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
            />
          )}

          {isHeroDetailPreview && (
            <div className="absolute inset-0 z-10">
              <TrailerPreview
                channel={primaryChannel}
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
            <div className="flex items-center flex-wrap space-x-2 font-tv-mono text-xs text-muted">
              <span className="bg-volt text-ink font-bold uppercase tracking-widest px-2 py-0.5">
                Series
              </span>
              {showMeta?.rating && (
                <span className="text-volt font-bold">★ {showMeta.rating.toFixed(1)}</span>
              )}
              {showMeta?.advisoryRating && (
                <span className="border border-[#3F3F4A] text-paper px-1.5 py-0.5 text-[10px]">
                  {showMeta.advisoryRating}
                </span>
              )}
              <span className="text-paper/90">
                {showMeta?.genres && showMeta.genres.length > 0
                  ? showMeta.genres.join(' · ')
                  : selectedShow.group}
              </span>
              {(selectedShow.year || showMeta?.releaseYear) && (
                <>
                  <span>·</span>
                  <span>{selectedShow.year || showMeta?.releaseYear}</span>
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
              {showMeta?.title || selectedShow.title}
            </h1>

            {showMeta?.synopsis && (
              <p className="mt-2.5 max-w-2xl text-xs sm:text-sm text-paper/85 leading-relaxed line-clamp-3">
                {showMeta.synopsis}
              </p>
            )}

            {showMeta?.cast && showMeta.cast.length > 0 && (
              <div className="mt-2 flex items-center flex-wrap font-tv-mono text-xs text-muted max-w-2xl">
                <span className="mr-1.5">Elenco:</span>
                {showMeta.cast.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    onClick={() => onSelectPerson?.(c.name)}
                    className="mr-1.5 mb-1 px-2 py-0.5 bg-white/5 border border-white/10 hover:border-volt text-paper/90 hover:text-volt text-[11px] cursor-pointer"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}

            {showResume && (
              <div className="mt-2.5 flex items-center space-x-3">
                <div className="w-40 h-[3px] bg-white/20 overflow-hidden">
                  <div
                    className="h-full bg-volt"
                    style={{
                      width: `${Math.min(100, Math.max(3, Math.round(showResume.progress.progressPct)))}%`,
                    }}
                  />
                </div>
                <span className="font-tv-mono text-xs text-volt">
                  {showResume.episode.episodeLabel} ·{' '}
                  {formatTimeLeft(showResume.progress.positionSec, showResume.progress.durationSec)}
                </span>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center space-x-2.5">
              <BrutalButton
                focusId="series-play-first"
                scope={scope}
                variant="volt"
                onPress={() => onPlayEpisode(primaryChannel)}
                className="px-6 py-2.5 sm:py-3 text-sm sm:text-base"
              >
                {showResume
                  ? `▶ Resume ${showResume.episode.episodeLabel}`
                  : `▶ Play S${String(selectedShow.seasons[0]?.seasonNumber ?? 1).padStart(2, '0')} E01`}
              </BrutalButton>
              {showResume && (
                <BrutalButton
                  focusId="series-restart-ep"
                  scope={scope}
                  variant="dark"
                  onPress={() => onStartOverEpisode(primaryChannel)}
                  className="px-4 py-2.5 sm:py-3 text-sm"
                >
                  ↺ Start Over
                </BrutalButton>
              )}
              <BrutalButton
                focusId="series-fav-btn"
                scope={scope}
                variant={isFav ? 'coral' : 'default'}
                onPress={() => onToggleFavorite(selectedShow.firstChannel)}
                className="px-5 py-2.5 sm:py-3 text-sm sm:text-base"
              >
                {isFav ? '✓ In My List' : '+ My List'}
              </BrutalButton>
              {showMeta?.trailerKey && onOpenTrailer && (
                <BrutalButton
                  focusId="series-trailer-btn"
                  scope={scope}
                  variant="dark"
                  onPress={() => onOpenTrailer(showMeta.title || selectedShow.title, showMeta.trailerKey!)}
                  className="px-4 py-2.5 sm:py-3 text-sm"
                >
                  🎬 Trailer
                </BrutalButton>
              )}
              {onCastToTv && (
                <BrutalButton
                  focusId="series-cast-btn"
                  scope={scope}
                  variant="dark"
                  onPress={() => onCastToTv(primaryChannel)}
                  className="px-4 py-2.5 sm:py-3 text-sm"
                >
                  📺 Play on TV
                </BrutalButton>
              )}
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

        {/* Netflix-Style Episode List with Hover/Focus Trailer Thumbnails & Progress Bars */}
        <div className="px-4 py-5 lg:px-8 lg:py-6 pb-10">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
            {(activeSeason?.episodes || []).map((ep) => {
              const epProg =
                epProgressById.get(ep.channel.id) || epProgressByUrl.get(ep.channel.url);
              return (
                <EpisodeCard
                  key={ep.channel.id}
                  episode={ep}
                  showLogo={showMeta?.backdropUrl || selectedShow.logo}
                  epMeta={seasonEpMeta.get(ep.episode)}
                  progress={epProg}
                  scope={scope}
                  isTrailerActive={activeEpKey === ep.channel.id}
                  previewMuted={detailMuted}
                  onToggleMuted={() => setDetailMuted((m) => !m)}
                  onHoverOrFocus={handleEpisodeHover}
                  onHoverLeave={handleEpisodeLeave}
                  onPlay={onPlayEpisode}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Pick a real featured show (with valid unique artwork & multiple episodes) for the Hero Spotlight
  const heroSeedItems = useMemo(() => {
    if (continueWatchingItems.length > 0) return [continueWatchingItems[0]];
    const featured =
      catalogItems.find((item) => Boolean(item.logo) && (showById.get(item.id)?.totalEpisodes || 0) >= 2) ||
      catalogItems.find((item) => (showById.get(item.id)?.totalEpisodes || 0) >= 2) ||
      catalogItems[0];
    return featured ? [featured] : [];
  }, [continueWatchingItems, catalogItems, showById]);

  // ==========================================================================
  // STAGE 1: NETFLIX TV SERIES BROWSE CATALOG
  // ==========================================================================
  return (
    <NetflixCatalog
      kind="series"
      allItems={heroSeedItems}
      genreGroups={groups}
      rails={rails}
      favoritesSet={favoritesSet}
      recentCount={continueWatchingItems.length}
      favoriteCount={favoriteItems.length}
      getItemsForGenre={getItemsForGenre}
      onPrimaryAction={handlePlayPrimary}
      onStartOver={handleStartOver}
      onSecondaryAction={handleOpenShow}
      primaryActionLabel={(item) =>
        item.progressPct && item.progressPct > 0
          ? `▶ Resume ${item.badge?.replace('RESUME ', '') || ''}`
          : '▶ Play S01 E01'
      }
      secondaryActionLabel="Episodes & Seasons"
      onToggleFavorite={handleToggleFav}
      isLoading={isLoadingShows}
      loadingLabel="Grouping TV shows & seasons…"
      scope={scope}
    />
  );
};
