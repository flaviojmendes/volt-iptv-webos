import React, { useMemo } from 'react';
import { Channel, EpgProgram, SeriesShow, WatchProgressEntry } from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import { cleanGroupLabel, normalizeText } from '../utils/catalog';
import { formatPlaybackTime, formatTimeLeft } from '../storage/db';
import { cleanSearchTitle, TrendingCatalogData } from '../services/metadata';
import { BrutalButton, ChannelLogoBadge } from '../components/BrutalUI';
import { useFocusable } from '../navigation/SpatialNavigation';

interface HomeViewProps {
  liveChannels: Channel[];
  movies: Channel[];
  seriesShows: SeriesShow[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  watchProgress: WatchProgressEntry[];
  trendingData: TrendingCatalogData | null;
  onTuneChannel: (ch: Channel, goFullscreen: boolean) => void;
  onOpenMovie: (movie: Channel) => void;
  onOpenSeriesShow: (show: SeriesShow) => void;
  onNavigateView: (view: 'live' | 'movies' | 'series' | 'search') => void;
  scope?: string;
}

interface HomeCardProps {
  focusId: string;
  scope: string;
  group: string;
  title: string;
  subtitle: string;
  badge?: string;
  logo?: string;
  channelFallback?: Channel;
  progressPct?: number;
  onPress: () => void;
}

const HomeCard: React.FC<HomeCardProps> = React.memo(
  ({
    focusId,
    scope,
    group,
    title,
    subtitle,
    badge,
    logo,
    channelFallback,
    progressPct,
    onPress,
  }) => {
    const [imgErr, setImgErr] = React.useState(false);
    const { focusProps } = useFocusable({
      id: focusId,
      scope,
      group,
      onEnter: onPress,
    });

    return (
      <div
        {...focusProps}
        className="tv-focusable-frame w-[224px] sm:w-[252px] lg:w-[272px] shrink-0 bg-[#111114] border border-[#232329] overflow-hidden cursor-pointer hover:border-[#4A4A56]"
      >
        <div className="relative w-full h-[126px] sm:h-[140px] lg:h-[150px] bg-gradient-to-br from-[#171722] via-[#101017] to-[#09090B] overflow-hidden flex items-center justify-center">
          <div className="tv-card-sheen" />
          {logo && !imgErr ? (
            <img
              src={logo}
              alt={title}
              loading="lazy"
              decoding="async"
              onError={() => setImgErr(true)}
              className="tv-card-art absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : channelFallback ? (
            <div className="flex flex-col items-center justify-center p-4 text-center">
              <ChannelLogoBadge channel={channelFallback} size="lg" />
            </div>
          ) : (
            <div className="w-full h-full p-4 flex flex-col justify-between">
              <span className="font-tv-mono text-[10px] text-white/40 uppercase tracking-widest truncate">
                {subtitle}
              </span>
              <span className="font-tv-display text-base text-paper/90 line-clamp-2 leading-tight">
                {title}
              </span>
              <span className="h-[2px] w-7 bg-volt/70" />
            </div>
          )}

          {badge && (
            <span className="absolute top-2 left-2 z-10 bg-black/85 border border-white/15 text-volt font-tv-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5">
              {badge}
            </span>
          )}

          {progressPct !== undefined && progressPct > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25 z-10">
              <div
                className="h-full bg-volt"
                style={{ width: `${Math.min(100, Math.max(3, Math.round(progressPct)))}%` }}
              />
            </div>
          )}
        </div>

        <div className="px-3.5 py-2.5 bg-[#111114] border-t border-[#1C1C22]">
          <div className="font-tv-display text-sm text-paper truncate">{title}</div>
          <div className="font-tv-mono text-[11px] text-muted truncate mt-0.5">{subtitle}</div>
        </div>
      </div>
    );
  }
);

HomeCard.displayName = 'HomeCard';

export const HomeView: React.FC<HomeViewProps> = ({
  liveChannels,
  movies,
  seriesShows,
  epgMap,
  nowMs,
  favoritesSet,
  recentChannelIds,
  watchProgress,
  trendingData,
  onTuneChannel,
  onOpenMovie,
  onOpenSeriesShow,
  onNavigateView,
  scope = 'root',
}) => {
  const { liveById, movieById, movieByUrl, seriesByKey, channelById } = useMemo(() => {
    const lMap = new Map<string, Channel>();
    const mId = new Map<string, Channel>();
    const mUrl = new Map<string, Channel>();
    const allId = new Map<string, Channel>();
    const sKey = new Map<string, SeriesShow>();

    for (let i = 0; i < liveChannels.length; i++) {
      lMap.set(liveChannels[i].id, liveChannels[i]);
      allId.set(liveChannels[i].id, liveChannels[i]);
    }
    for (let i = 0; i < movies.length; i++) {
      mId.set(movies[i].id, movies[i]);
      mUrl.set(movies[i].url, movies[i]);
      allId.set(movies[i].id, movies[i]);
    }
    for (let i = 0; i < seriesShows.length; i++) {
      sKey.set(normalizeText(seriesShows[i].title), seriesShows[i]);
      allId.set(seriesShows[i].firstChannel.id, seriesShows[i].firstChannel);
    }

    return {
      liveById: lMap,
      movieById: mId,
      movieByUrl: mUrl,
      seriesByKey: sKey,
      channelById: allId,
    };
  }, [liveChannels, movies, seriesShows]);

  // 1. Unified Continue Watching (Movies + Series)
  const continueItems = useMemo(() => {
    const out: Array<{
      id: string;
      title: string;
      subtitle: string;
      badge: string;
      logo?: string;
      progressPct: number;
      onPress: () => void;
    }> = [];
    const seen = new Set<string>();

    for (let i = 0; i < watchProgress.length && out.length < 20; i++) {
      const p = watchProgress[i];
      if (p.kind === 'movie') {
        const m = movieById.get(p.channelId) || movieByUrl.get(p.url);
        if (!m || seen.has(`m:${m.id}`)) continue;
        seen.add(`m:${m.id}`);
        out.push({
          id: `cw-m-${m.id}`,
          title: m.name,
          subtitle: `${formatTimeLeft(p.positionSec, p.durationSec)} · Movie`,
          badge: `RESUME ${formatPlaybackTime(p.positionSec)}`,
          logo: m.logo,
          progressPct: p.progressPct,
          onPress: () => onTuneChannel(m, true),
        });
      } else if (p.kind === 'series') {
        const show = p.seriesKey ? seriesByKey.get(p.seriesKey) : undefined;
        const key = show ? `s:${show.id}` : `ep:${p.channelId}`;
        if (seen.has(key)) continue;
        seen.add(key);

        let epChannel: Channel | undefined;
        if (show) {
          for (let s = 0; s < show.seasons.length && !epChannel; s++) {
            const found = show.seasons[s].episodes.find(
              (e) =>
                e.channel.id === p.channelId ||
                e.channel.url === p.url ||
                (p.season && p.episode && e.season === p.season && e.episode === p.episode)
            );
            if (found) epChannel = found.channel;
          }
        }
        const epLabel =
          p.season && p.episode
            ? `S${String(p.season).padStart(2, '0')} E${String(p.episode).padStart(2, '0')}`
            : 'SERIES';

        out.push({
          id: `cw-s-${p.channelId}`,
          title: show?.title || p.title || 'Series Episode',
          subtitle: `${epLabel} · ${formatTimeLeft(p.positionSec, p.durationSec)}`,
          badge: `RESUME ${epLabel}`,
          logo: show?.logo,
          progressPct: p.progressPct,
          onPress: () => {
            if (epChannel) onTuneChannel(epChannel, true);
            else if (show) onOpenSeriesShow(show);
          },
        });
      }
    }
    return out;
  }, [watchProgress, movieById, movieByUrl, seriesByKey, onTuneChannel, onOpenSeriesShow]);

  // 2. Recent Live Channels
  const recentLive = useMemo(() => {
    const out: Channel[] = [];
    for (let i = 0; i < recentChannelIds.length && out.length < 16; i++) {
      const ch = liveById.get(recentChannelIds[i]);
      if (ch) out.push(ch);
    }
    if (out.length === 0) {
      return liveChannels.slice(0, 12);
    }
    return out;
  }, [recentChannelIds, liveById, liveChannels]);

  // 3. Unified My List (Favorites across Live + Movies + Series)
  const myListItems = useMemo(() => {
    const out: Array<{
      id: string;
      title: string;
      subtitle: string;
      badge: string;
      logo?: string;
      channelFallback?: Channel;
      onPress: () => void;
    }> = [];
    const showByFirstId = new Map<string, SeriesShow>();
    for (let i = 0; i < seriesShows.length; i++) {
      showByFirstId.set(seriesShows[i].firstChannel.id, seriesShows[i]);
    }

    favoritesSet.forEach((favId) => {
      if (out.length >= 24) return;
      const show = showByFirstId.get(favId);
      if (show) {
        out.push({
          id: `fav-s-${show.id}`,
          title: show.title,
          subtitle: `${show.seasons.length}S · ${show.totalEpisodes} Ep`,
          badge: 'SERIES',
          logo: show.logo,
          onPress: () => onOpenSeriesShow(show),
        });
        return;
      }
      const ch = channelById.get(favId);
      if (!ch) return;
      if (ch.kind === 'movie') {
        out.push({
          id: `fav-m-${ch.id}`,
          title: ch.name,
          subtitle: [ch.year, cleanGroupLabel(ch.group, 'movie')].filter(Boolean).join(' · '),
          badge: 'MOVIE',
          logo: ch.logo,
          onPress: () => onOpenMovie(ch),
        });
      } else {
        out.push({
          id: `fav-l-${ch.id}`,
          title: ch.name,
          subtitle: cleanGroupLabel(ch.group, 'live'),
          badge: `CH ${String(ch.number).padStart(3, '0')}`,
          channelFallback: ch,
          onPress: () => onTuneChannel(ch, true),
        });
      }
    });
    return out;
  }, [favoritesSet, seriesShows, channelById, onOpenMovie, onOpenSeriesShow, onTuneChannel]);

  // 4. TMDB Trending & Top Rated Matched Inside User's Own Playlist
  const trendingMatches = useMemo(() => {
    if (!trendingData || movies.length === 0) return [];
    const targetMap = new Map<string, { rating?: number }>();
    const combined = [...trendingData.movies, ...trendingData.topRatedMovies];
    for (let i = 0; i < combined.length; i++) {
      const item = combined[i];
      if (item.title) targetMap.set(normalizeText(item.title), { rating: item.rating });
      if (item.originalTitle) {
        targetMap.set(normalizeText(item.originalTitle), { rating: item.rating });
      }
    }

    const matched: Array<{ movie: Channel; rating?: number }> = [];
    const seen = new Set<string>();
    for (let i = 0; i < movies.length && matched.length < 18; i++) {
      const m = movies[i];
      const norm = normalizeText(cleanSearchTitle(m.name));
      const hit = targetMap.get(norm);
      if (hit && !seen.has(norm)) {
        seen.add(norm);
        matched.push({ movie: m, rating: hit.rating });
      }
    }
    return matched;
  }, [trendingData, movies]);

  return (
    <div className="w-full h-full overflow-y-auto overflow-x-hidden bg-[#09090B] pb-12">
      {/* Compact Editorial Hub Header + Quick Jumps */}
      <div className="px-4 sm:px-6 lg:px-8 pt-6 pb-5 border-b border-[#1D1D23] bg-[#0B0B0E]">
        <div className="flex flex-wrap items-end justify-between">
          <div className="mr-4 mb-2">
            <div className="font-tv-mono text-xs text-volt uppercase tracking-widest">
              VOLT // Home Hub
            </div>
            <h1 className="font-tv-display text-2xl sm:text-3xl text-paper mt-1">
              Jump Back In
            </h1>
          </div>

          <div className="flex flex-wrap items-center space-x-2 mb-1">
            <BrutalButton
              focusId="home-jump-live"
              scope={scope}
              variant="volt"
              onPress={() => onNavigateView('live')}
              className="px-4 py-2 text-xs sm:text-sm"
            >
              Live TV ({liveChannels.length.toLocaleString()})
            </BrutalButton>
            <BrutalButton
              focusId="home-jump-movies"
              scope={scope}
              variant="default"
              onPress={() => onNavigateView('movies')}
              className="px-4 py-2 text-xs sm:text-sm"
            >
              Movies ({movies.length.toLocaleString()})
            </BrutalButton>
            <BrutalButton
              focusId="home-jump-series"
              scope={scope}
              variant="default"
              onPress={() => onNavigateView('series')}
              className="px-4 py-2 text-xs sm:text-sm"
            >
              Series ({seriesShows.length.toLocaleString()})
            </BrutalButton>
            <BrutalButton
              focusId="home-jump-search"
              scope={scope}
              variant="dark"
              onPress={() => onNavigateView('search')}
              className="px-4 py-2 text-xs sm:text-sm"
            >
              Search
            </BrutalButton>
          </div>
        </div>
      </div>

      <div className="px-4 sm:px-6 lg:px-8 py-6 space-y-8">
        {/* RAIL 1: UNIFIED CONTINUE WATCHING */}
        {continueItems.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-tv-display text-base sm:text-lg lg:text-xl text-paper">
                Continue Watching
              </h2>
              <span className="font-tv-mono text-xs text-muted">{continueItems.length} in progress</span>
            </div>
            <div className="no-scrollbar flex items-start space-x-3 lg:space-x-4 overflow-x-auto py-1">
              {continueItems.map((item) => (
                <HomeCard
                  key={item.id}
                  focusId={`home-${item.id}`}
                  scope={scope}
                  group="home-continue"
                  title={item.title}
                  subtitle={item.subtitle}
                  badge={item.badge}
                  logo={item.logo}
                  progressPct={item.progressPct}
                  onPress={item.onPress}
                />
              ))}
            </div>
          </section>
        )}

        {/* RAIL 2: RECENT / TOP LIVE CHANNELS */}
        {recentLive.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-tv-display text-base sm:text-lg lg:text-xl text-paper">
                {recentChannelIds.length > 0 ? 'Recent Live Channels' : 'Live Channels'}
              </h2>
              <span className="font-tv-mono text-xs text-muted">OK to watch fullscreen</span>
            </div>
            <div className="no-scrollbar flex items-start space-x-3 lg:space-x-4 overflow-x-auto py-1">
              {recentLive.map((ch) => {
                const epg = getChannelNowNext(ch, epgMap, nowMs);
                return (
                  <HomeCard
                    key={`hlive-${ch.id}`}
                    focusId={`home-live-${ch.id}`}
                    scope={scope}
                    group="home-live"
                    title={ch.name}
                    subtitle={epg.current.title}
                    badge={`LIVE · ${String(ch.number).padStart(3, '0')}`}
                    channelFallback={ch}
                    progressPct={epg.progressPct}
                    onPress={() => onTuneChannel(ch, true)}
                  />
                );
              })}
            </div>
          </section>
        )}

        {/* RAIL 3: UNIFIED MY LIST */}
        {myListItems.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-tv-display text-base sm:text-lg lg:text-xl text-paper">
                My List
              </h2>
              <span className="font-tv-mono text-xs text-muted">{myListItems.length} saved</span>
            </div>
            <div className="no-scrollbar flex items-start space-x-3 lg:space-x-4 overflow-x-auto py-1">
              {myListItems.map((item) => (
                <HomeCard
                  key={item.id}
                  focusId={`home-${item.id}`}
                  scope={scope}
                  group="home-mylist"
                  title={item.title}
                  subtitle={item.subtitle}
                  badge={item.badge}
                  logo={item.logo}
                  channelFallback={item.channelFallback}
                  onPress={item.onPress}
                />
              ))}
            </div>
          </section>
        )}

        {/* RAIL 4: TMDB TRENDING & TOP RATED IN YOUR PLAYLIST */}
        {trendingMatches.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-tv-display text-base sm:text-lg lg:text-xl text-paper">
                Trending &amp; Top Rated in Your Library
              </h2>
              <span className="font-tv-mono text-xs text-volt">TMDB Verified</span>
            </div>
            <div className="no-scrollbar flex items-start space-x-3 lg:space-x-4 overflow-x-auto py-1">
              {trendingMatches.map(({ movie, rating }) => (
                <HomeCard
                  key={`htrend-${movie.id}`}
                  focusId={`home-trend-${movie.id}`}
                  scope={scope}
                  group="home-trending"
                  title={movie.name}
                  subtitle={[movie.year, cleanGroupLabel(movie.group, 'movie')]
                    .filter(Boolean)
                    .join(' · ')}
                  badge={rating ? `★ ${rating.toFixed(1)}` : 'TRENDING'}
                  logo={movie.logo}
                  onPress={() => onOpenMovie(movie)}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
