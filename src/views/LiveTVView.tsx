import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AspectRatioMode, Channel, EpgProgram, PlayerTrack, StreamTelemetry } from '../types/iptv';
import { getChannelNowNext } from '../data/demoStreams';
import { BrutalButton, formatClockTime } from '../components/BrutalUI';
import { VirtualizedChannelList } from '../components/VirtualizedChannelList';
import { PlaybackStatus, VideoPlayer, VideoPlayerHandle } from '../components/VideoPlayer';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface LiveTVViewProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  activeChannel: Channel | null;
  aspectRatio: AspectRatioMode;
  onTuneChannel: (channel: Channel, goFullscreen: boolean) => void;
  onToggleFavorite: (channel: Channel) => void;
  onOpenEpg: () => void;
  onTelemetryChange: (t: StreamTelemetry) => void;
  onTracksChange: (a: PlayerTrack[], s: PlayerTrack[]) => void;
  scope?: string;
}

interface CategoryItem {
  id: string;
  label: string;
  count: number;
  accent?: 'volt' | 'coral' | 'cyan';
}

export const LiveTVView: React.FC<LiveTVViewProps> = ({
  channels,
  epgMap,
  nowMs,
  favoritesSet,
  recentChannelIds,
  activeChannel,
  aspectRatio,
  onTuneChannel,
  onToggleFavorite,
  onOpenEpg,
  onTelemetryChange,
  onTracksChange,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [highlightedChannel, setHighlightedChannel] = useState<Channel | null>(
    activeChannel || channels[0] || null
  );
  const [previewChannel, setPreviewChannel] = useState<Channel | null>(
    activeChannel || channels[0] || null
  );
  const [previewStatus, setPreviewStatus] = useState<PlaybackStatus>('idle');
  const [telemetry, setTelemetry] = useState<StreamTelemetry | null>(null);

  const playerRef = useRef<VideoPlayerHandle | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  // Sync highlighted channel when activeChannel changes externally (e.g. CH+/CH- or numeric zap)
  useEffect(() => {
    if (activeChannel) {
      setHighlightedChannel(activeChannel);
      setPreviewChannel(activeChannel);
    }
  }, [activeChannel?.id]);

  // Build deterministic category list: ALL, FAVORITES, RECENT + standard & dynamic group-titles
  const categories = useMemo<CategoryItem[]>(() => {
    const groupCounts = new Map<string, number>();
    for (let i = 0; i < channels.length; i++) {
      const g = channels[i].group || 'GENERAL';
      groupCounts.set(g, (groupCounts.get(g) || 0) + 1);
    }

    const base: CategoryItem[] = [
      { id: 'ALL', label: 'ALL CHANNELS', count: channels.length, accent: 'volt' },
      { id: 'FAVORITES', label: 'FAVORITES', count: favoritesSet.size, accent: 'coral' },
      { id: 'RECENT', label: 'RECENT', count: recentChannelIds.length, accent: 'cyan' },
    ];

    const priorityOrder = ['NEWS', 'SPORTS', 'MOVIES', 'SERIES', 'SCIENCE', 'MUSIC'];
    const added = new Set<string>();

    for (const p of priorityOrder) {
      if (groupCounts.has(p)) {
        base.push({ id: p, label: p, count: groupCounts.get(p) || 0 });
        added.add(p);
      }
    }

    const rest = Array.from(groupCounts.keys())
      .filter((k) => !added.has(k))
      .sort();
    for (const r of rest) {
      base.push({ id: r, label: r, count: groupCounts.get(r) || 0 });
    }

    return base;
  }, [channels, favoritesSet.size, recentChannelIds.length]);

  const filteredChannels = useMemo(() => {
    if (selectedCategory === 'ALL') return channels;
    if (selectedCategory === 'FAVORITES') {
      return channels.filter((c) => favoritesSet.has(c.id));
    }
    if (selectedCategory === 'RECENT') {
      const byId = new Map<string, Channel>();
      for (const c of channels) byId.set(c.id, c);
      return recentChannelIds.map((id) => byId.get(id)).filter((c): c is Channel => Boolean(c));
    }
    return channels.filter((c) => c.group === selectedCategory);
  }, [channels, selectedCategory, favoritesSet, recentChannelIds]);

  // 400ms Debounce Auto-Play Preview on highlighted channel
  const handleHighlightChannel = useCallback((ch: Channel) => {
    setHighlightedChannel(ch);
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      setPreviewChannel(ch);
    }, 400);
  }, []);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    };
  }, []);

  // Focus first channel on initial mount if none focused
  useEffect(() => {
    const first = filteredChannels[0];
    if (first) {
      const id = `ch-row-${(highlightedChannel && filteredChannels.some((c) => c.id === highlightedChannel.id)
        ? highlightedChannel.id
        : first.id)}`;
      const t = window.setTimeout(() => setFocus(id, { scroll: false }), 60);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentInfoChannel = highlightedChannel || previewChannel || filteredChannels[0] || null;
  const epg = useMemo(
    () => (currentInfoChannel ? getChannelNowNext(currentInfoChannel, epgMap, nowMs) : null),
    [currentInfoChannel, epgMap, nowMs]
  );

  const handleExitListLeft = useCallback(() => {
    return `cat-${selectedCategory}`;
  }, [selectedCategory]);

  const handleExitListRight = useCallback(() => {
    return 'preview-window';
  }, []);

  const { focusProps: previewFocusProps } = useFocusable({
    id: 'preview-window',
    scope,
    group: 'preview',
    onEnter: () => {
      if (currentInfoChannel) onTuneChannel(currentInfoChannel, true);
    },
    onArrow: (dir: Direction) => {
      if (dir === 'LEFT' && currentInfoChannel) {
        return `ch-row-${currentInfoChannel.id}`;
      }
      return false;
    },
  });

  const handleTelemetry = useCallback(
    (t: StreamTelemetry) => {
      setTelemetry(t);
      onTelemetryChange(t);
    },
    [onTelemetryChange]
  );

  return (
    <div className="w-full h-full flex overflow-hidden bg-obsidian p-4 space-x-4">
      {/* COLUMN 1 (20%): VERTICAL CATEGORY RAIL */}
      <aside className="w-[20%] min-w-[200px] h-full flex flex-col brutal-panel-dark p-3 overflow-hidden">
        <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b-[3px] border-paper">
          <span className="font-tv-display text-sm md:text-base text-volt">CATEGORIES</span>
          <span className="font-tv-mono text-xs text-muted">{categories.length}</span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {categories.map((cat) => {
            const isSelected = selectedCategory === cat.id;
            return (
              <BrutalButton
                key={cat.id}
                focusId={`cat-${cat.id}`}
                scope={scope}
                group="category-rail"
                active={isSelected}
                variant={isSelected ? 'volt' : 'default'}
                onPress={() => {
                  setSelectedCategory(cat.id);
                }}
                onArrow={(dir) => {
                  if (dir === 'RIGHT') {
                    const target = filteredChannels[0];
                    return target ? `ch-row-${target.id}` : false;
                  }
                  return false;
                }}
                className="w-full justify-between px-3 py-2.5 text-sm md:text-base"
              >
                <span className="truncate">{cat.label}</span>
                <span className="focus-badge-invert font-tv-mono text-xs bg-obsidian text-paper border border-paper px-1.5 py-0.5 ml-2 shrink-0">
                  {cat.count}
                </span>
              </BrutalButton>
            );
          })}
        </div>
      </aside>

      {/* COLUMN 2 (35%): VIRTUALIZED CHANNEL LIST (10,000+ READY @ 60FPS) */}
      <section className="w-[35%] h-full flex flex-col brutal-panel-dark p-3 overflow-hidden">
        <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b-[3px] border-paper">
          <span className="font-tv-display text-sm md:text-base text-paper truncate">
            {selectedCategory} CHANNELS
          </span>
          <span className="font-tv-mono text-xs bg-volt text-ink font-extrabold px-2 py-0.5">
            {filteredChannels.length.toLocaleString()}
          </span>
        </div>

        <div className="flex-1 min-h-0">
          <VirtualizedChannelList
            channels={filteredChannels}
            epgMap={epgMap}
            nowMs={nowMs}
            favoritesSet={favoritesSet}
            activeChannelId={previewChannel?.id || null}
            highlightedChannelId={highlightedChannel?.id || null}
            onHighlightChannel={handleHighlightChannel}
            onSelectChannel={(ch) => onTuneChannel(ch, true)}
            onExitLeft={handleExitListLeft}
            onExitRight={handleExitListRight}
            scope={scope}
          />
        </div>
      </section>

      {/* COLUMN 3 (45%): LIVE MINI-PLAYER PREVIEW + CURRENT/NEXT EPG DETAILS */}
      <section className="w-[45%] h-full flex flex-col space-y-4 overflow-hidden">
        {/* Top: Live Mini-Player Preview (16:9 framed, OK expands to fullscreen) */}
        <div
          {...previewFocusProps}
          className="tv-focusable-frame relative w-full bg-black border-[3px] border-paper shadow-brutal shrink-0"
          style={{ aspectRatio: '16 / 9', maxHeight: '45%' }}
        >
          <VideoPlayer
            ref={playerRef}
            channel={previewChannel}
            aspectRatio={aspectRatio}
            muted={false}
            compact
            onStatusChange={(st) => setPreviewStatus(st)}
            onTelemetryChange={handleTelemetry}
            onTracksChange={onTracksChange}
          />

          {/* Top-Left Live Preview Stamp */}
          <div className="absolute top-3 left-3 z-20 flex items-center space-x-2 pointer-events-none">
            <span className="bg-coral text-ink border-2 border-ink font-tv-mono font-extrabold text-xs px-2 py-0.5 flex items-center">
              <span className="w-2 h-2 bg-ink inline-block mr-1.5 animate-hard-blink" />
              {previewStatus === 'playing' ? 'LIVE PREVIEW' : previewStatus.toUpperCase()}
            </span>
            {telemetry && previewStatus === 'playing' && (
              <span className="bg-obsidian/90 text-volt border-2 border-volt font-tv-mono font-bold text-xs px-2 py-0.5">
                {telemetry.protocol} • {telemetry.height}P {telemetry.fps}FPS
              </span>
            )}
          </div>

          {/* Bottom-Right Expand Hint */}
          <div className="absolute bottom-3 right-3 z-20 bg-obsidian/90 border-2 border-paper text-paper font-tv-mono font-bold text-xs px-2.5 py-1 pointer-events-none">
            [OK] EXPAND FULLSCREEN
          </div>
        </div>

        {/* Bottom: Current & Next EPG Details Card */}
        <div className="flex-1 brutal-panel p-3.5 flex flex-col justify-between min-h-0 overflow-hidden">
          {currentInfoChannel && epg ? (
            <>
              <div className="min-h-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center space-x-2">
                      <span className="bg-volt text-ink font-tv-mono font-extrabold text-xs px-2 py-0.5">
                        CH {String(currentInfoChannel.number).padStart(3, '0')}
                      </span>
                      <span className="bg-obsidian border border-paper text-cyan font-tv-mono text-xs px-2 py-0.5">
                        {currentInfoChannel.group}
                      </span>
                      <span className="bg-obsidian border border-gridline text-muted font-tv-mono text-xs px-2 py-0.5">
                        {currentInfoChannel.resolution || currentInfoChannel.format.toUpperCase()}
                      </span>
                    </div>
                    <h2
                      className="font-tv-display text-paper leading-tight mt-1.5 truncate"
                      style={{ fontSize: 'var(--text-title)' }}
                    >
                      {currentInfoChannel.name}
                    </h2>
                  </div>
                </div>

                {/* NOW PLAYING Block */}
                <div className="mt-2.5 bg-obsidian border-2 border-paper p-2.5">
                  <div className="flex items-center justify-between font-tv-mono text-xs">
                    <span className="text-volt font-extrabold">● ON NOW</span>
                    <span className="text-paper font-bold">
                      {formatClockTime(epg.current.start)} – {formatClockTime(epg.current.end)} ({Math.round(epg.progressPct)}%)
                    </span>
                  </div>
                  <div className="font-tv-display text-base md:text-lg text-paper mt-0.5 truncate">
                    {epg.current.title}
                  </div>
                  <p className="font-tv-mono text-xs text-muted mt-0.5 truncate">
                    {epg.current.description}
                  </p>
                  <div className="mt-2 w-full h-2.5 bg-panel border-2 border-paper overflow-hidden">
                    <div
                      className="h-full bg-volt"
                      style={{ width: `${Math.round(epg.progressPct)}%` }}
                    />
                  </div>
                </div>

                {/* UP NEXT Block */}
                <div className="mt-2 bg-panelAlt border-2 border-gridline px-3 py-1.5 flex items-center justify-between">
                  <div className="min-w-0 mr-3 flex items-center">
                    <span className="font-tv-mono text-xs text-cyan font-bold mr-2 shrink-0">UP NEXT:</span>
                    <span className="font-tv-display text-xs md:text-sm text-paper truncate">
                      {epg.next.title}
                    </span>
                  </div>
                  <span className="font-tv-mono text-xs text-muted shrink-0">
                    {formatClockTime(epg.next.start)}
                  </span>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="mt-2.5 pt-2.5 border-t-2 border-gridline grid grid-cols-3 gap-2.5 shrink-0">
                <BrutalButton
                  focusId="preview-watch-btn"
                  scope={scope}
                  variant="volt"
                  onPress={() => onTuneChannel(currentInfoChannel, true)}
                  className="py-2 text-xs md:text-sm justify-center"
                >
                  ▶ FULLSCREEN
                </BrutalButton>
                <BrutalButton
                  focusId="preview-fav-btn"
                  scope={scope}
                  variant={favoritesSet.has(currentInfoChannel.id) ? 'coral' : 'default'}
                  onPress={() => onToggleFavorite(currentInfoChannel)}
                  className="py-2 text-xs md:text-sm justify-center"
                >
                  {favoritesSet.has(currentInfoChannel.id) ? '★ FAVORITED' : '☆ FAVORITE'}
                </BrutalButton>
                <BrutalButton
                  focusId="preview-epg-btn"
                  scope={scope}
                  variant="cyan"
                  onPress={onOpenEpg}
                  className="py-2 text-xs md:text-sm justify-center"
                >
                  ⊞ EPG GUIDE
                </BrutalButton>
              </div>
            </>
          ) : (
            <div className="font-tv-mono text-muted text-sm">SELECT A CHANNEL TO PREVIEW</div>
          )}
        </div>
      </section>
    </div>
  );
};
