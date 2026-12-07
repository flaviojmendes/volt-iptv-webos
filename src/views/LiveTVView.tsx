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
  isSystem?: boolean;
}

interface GroupRowProps {
  cat: CategoryItem;
  isSelected: boolean;
  scope: string;
  onSelect: () => void;
  onArrowRight: () => string | false;
}

const GroupRow: React.FC<GroupRowProps> = React.memo(
  ({ cat, isSelected, scope, onSelect, onArrowRight }) => {
    const { focusProps } = useFocusable({
      id: `cat-${cat.id}`,
      scope,
      group: 'category-rail',
      onEnter: onSelect,
      onArrow: (dir: Direction) => {
        if (dir === 'RIGHT') return onArrowRight();
        return false;
      },
    });

    return (
      <button
        type="button"
        {...focusProps}
        onClick={onSelect}
        className={`tv-focusable w-full flex items-center justify-between px-5 py-3 text-left relative ${
          isSelected ? 'bg-[#16161B] text-paper font-semibold' : 'bg-transparent text-muted'
        }`}
      >
        {isSelected && (
          <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-volt pointer-events-none" />
        )}
        <span className="truncate text-sm md:text-base focus-ink pr-3">{cat.label}</span>
        <span className="font-tv-mono text-xs text-[#666672] focus-muted shrink-0">
          {cat.count.toLocaleString()}
        </span>
      </button>
    );
  }
);

GroupRow.displayName = 'GroupRow';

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

  useEffect(() => {
    if (activeChannel) {
      setHighlightedChannel(activeChannel);
      setPreviewChannel(activeChannel);
    }
  }, [activeChannel?.id]);

  // Preserve natural playlist group order so IPTV provider sections stay organized
  const { systemCategories, groupCategories } = useMemo(() => {
    const groupCounts = new Map<string, number>();
    const groupOrder: string[] = [];

    for (let i = 0; i < channels.length; i++) {
      const g = (channels[i].group || 'General').trim() || 'General';
      if (!groupCounts.has(g)) {
        groupOrder.push(g);
        groupCounts.set(g, 1);
      } else {
        groupCounts.set(g, (groupCounts.get(g) || 0) + 1);
      }
    }

    const sys: CategoryItem[] = [
      { id: 'ALL', label: 'All Channels', count: channels.length, isSystem: true },
      { id: 'FAVORITES', label: 'Favorites', count: favoritesSet.size, isSystem: true },
      { id: 'RECENT', label: 'Recent', count: recentChannelIds.length, isSystem: true },
    ];

    const groups: CategoryItem[] = groupOrder.map((g) => ({
      id: g,
      label: g,
      count: groupCounts.get(g) || 0,
    }));

    return { systemCategories: sys, groupCategories: groups };
  }, [channels, favoritesSet.size, recentChannelIds.length]);

  // Reset selectedCategory to ALL when switching playlists if old group doesn't exist
  useEffect(() => {
    if (
      selectedCategory !== 'ALL' &&
      selectedCategory !== 'FAVORITES' &&
      selectedCategory !== 'RECENT' &&
      !groupCategories.some((g) => g.id === selectedCategory)
    ) {
      setSelectedCategory('ALL');
    }
  }, [groupCategories, selectedCategory]);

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
    return channels.filter((c) => (c.group || 'General').trim() === selectedCategory);
  }, [channels, selectedCategory, favoritesSet, recentChannelIds]);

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

  useEffect(() => {
    const first = filteredChannels[0];
    if (first) {
      const id = `ch-row-${
        highlightedChannel && filteredChannels.some((c) => c.id === highlightedChannel.id)
          ? highlightedChannel.id
          : first.id
      }`;
      const t = window.setTimeout(() => setFocus(id, { scroll: false }), 60);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Selecting a group filters the list and moves focus smoothly to the first channel in that group
  const handleSelectGroup = useCallback(
    (catId: string) => {
      setSelectedCategory(catId);
      const nextList =
        catId === 'ALL'
          ? channels
          : catId === 'FAVORITES'
          ? channels.filter((c) => favoritesSet.has(c.id))
          : catId === 'RECENT'
          ? (() => {
              const byId = new Map<string, Channel>();
              for (const c of channels) byId.set(c.id, c);
              return recentChannelIds.map((id) => byId.get(id)).filter((c): c is Channel => Boolean(c));
            })()
          : channels.filter((c) => (c.group || 'General').trim() === catId);

      const first = nextList[0];
      if (first) {
        handleHighlightChannel(first);
        window.setTimeout(() => {
          setFocus(`ch-row-${first.id}`, { scroll: false });
        }, 40);
      }
    },
    [channels, favoritesSet, recentChannelIds, handleHighlightChannel, setFocus]
  );

  const selectedCategoryLabel =
    selectedCategory === 'ALL'
      ? 'All Channels'
      : selectedCategory === 'FAVORITES'
      ? 'Favorites'
      : selectedCategory === 'RECENT'
      ? 'Recent'
      : selectedCategory;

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

  const handleGroupRight = useCallback(() => {
    const target = filteredChannels[0];
    return target ? (`ch-row-${target.id}` as const) : false;
  }, [filteredChannels]);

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
    <div className="w-full h-full flex overflow-hidden bg-[#09090B]">
      {/* ZONE 1 (23%): CLEAN ARCHITECTURAL GROUPS RAIL */}
      <aside className="w-[23%] min-w-[230px] h-full flex flex-col border-r border-[#232329] bg-[#0B0B0E] overflow-hidden">
        <div className="flex-1 overflow-y-auto py-3">
          {/* Pinned Views */}
          <div className="mb-2">
            {systemCategories.map((cat) => (
              <GroupRow
                key={cat.id}
                cat={cat}
                isSelected={selectedCategory === cat.id}
                scope={scope}
                onSelect={() => handleSelectGroup(cat.id)}
                onArrowRight={handleGroupRight}
              />
            ))}
          </div>

          {/* Hairline Divider + Dynamic Playlist Groups */}
          <div className="px-5 pt-3 pb-2 border-t border-[#1D1D23] flex items-center justify-between">
            <span className="font-tv-mono text-[11px] uppercase tracking-widest text-[#666672]">
              Groups
            </span>
            <span className="font-tv-mono text-[11px] text-[#666672]">
              {groupCategories.length}
            </span>
          </div>

          <div>
            {groupCategories.map((cat) => (
              <GroupRow
                key={cat.id}
                cat={cat}
                isSelected={selectedCategory === cat.id}
                scope={scope}
                onSelect={() => handleSelectGroup(cat.id)}
                onArrowRight={handleGroupRight}
              />
            ))}
          </div>
        </div>
      </aside>

      {/* ZONE 2 (37%): VIRTUALIZED CHANNEL LIST */}
      <section className="w-[37%] h-full flex flex-col border-r border-[#232329] bg-[#09090B] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1D1D23] flex items-center justify-between shrink-0">
          <span className="font-tv-display text-sm md:text-base text-paper truncate pr-3">
            {selectedCategoryLabel}
          </span>
          <span className="font-tv-mono text-xs text-muted shrink-0">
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

      {/* ZONE 3 (40%): CINEMATIC LIVE PREVIEW + EDITORIAL EPG PANEL */}
      <section className="w-[40%] h-full flex flex-col bg-[#09090B] p-6 overflow-hidden">
        {/* Clean Unobstructed 16:9 Live Preview */}
        <div
          {...previewFocusProps}
          className="tv-focusable-frame relative w-full bg-black border border-[#232329] shrink-0"
          style={{ aspectRatio: '16 / 9', maxHeight: '46%' }}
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

          {/* Quiet Top-Left Live Indicator */}
          <div className="absolute top-3 left-3 z-20 flex items-center space-x-2 pointer-events-none">
            <span className="bg-black/75 border border-white/10 text-paper font-tv-mono text-[11px] px-2 py-0.5 flex items-center">
              <span className="w-1.5 h-1.5 bg-[#E11D48] inline-block mr-1.5 animate-hard-blink" />
              {previewStatus === 'playing' ? 'LIVE' : previewStatus.toUpperCase()}
            </span>
            {telemetry && previewStatus === 'playing' && (
              <span className="bg-black/75 border border-white/10 text-muted font-tv-mono text-[11px] px-2 py-0.5">
                {telemetry.height}p
              </span>
            )}
          </div>

          {/* Quiet Bottom-Right OK Hint */}
          <div className="absolute bottom-3 right-3 z-20 bg-black/75 border border-white/10 text-muted font-tv-mono text-[11px] px-2.5 py-0.5 pointer-events-none">
            OK · Fullscreen
          </div>
        </div>

        {/* Clean Editorial Program Info */}
        <div className="flex-1 pt-5 flex flex-col justify-between min-h-0 overflow-hidden">
          {currentInfoChannel && epg ? (
            <>
              <div className="min-h-0">
                <div className="flex items-center space-x-2.5 font-tv-mono text-xs text-muted">
                  <span className="text-volt font-semibold">
                    {String(currentInfoChannel.number).padStart(3, '0')}
                  </span>
                  <span>·</span>
                  <span className="truncate">{currentInfoChannel.group}</span>
                  <span>·</span>
                  <span>{currentInfoChannel.resolution || currentInfoChannel.format.toUpperCase()}</span>
                </div>

                <h2
                  className="font-tv-display text-paper leading-tight mt-1.5 truncate"
                  style={{ fontSize: 'var(--text-title)' }}
                >
                  {currentInfoChannel.name}
                </h2>

                {/* Current Program */}
                <div className="mt-4 pt-4 border-t border-[#1D1D23]">
                  <div className="flex items-center justify-between font-tv-mono text-xs text-muted">
                    <span className="text-paper font-medium">On now</span>
                    <span>
                      {formatClockTime(epg.current.start)} – {formatClockTime(epg.current.end)}
                    </span>
                  </div>
                  <div className="font-tv-display text-base md:text-lg text-paper mt-1 truncate">
                    {epg.current.title}
                  </div>
                  <p className="text-xs md:text-sm text-muted mt-1 line-clamp-2 leading-relaxed">
                    {epg.current.description}
                  </p>
                  <div className="mt-3 w-full h-[3px] bg-[#1F1F26] overflow-hidden">
                    <div
                      className="h-full bg-volt"
                      style={{ width: `${Math.round(epg.progressPct)}%` }}
                    />
                  </div>
                </div>

                {/* Up Next */}
                <div className="mt-3.5 flex items-center justify-between text-xs text-muted">
                  <div className="min-w-0 mr-3 flex items-center">
                    <span className="font-tv-mono uppercase tracking-wider text-[#666672] mr-2 shrink-0">
                      Next
                    </span>
                    <span className="truncate text-paper/80">{epg.next.title}</span>
                  </div>
                  <span className="font-tv-mono shrink-0">{formatClockTime(epg.next.start)}</span>
                </div>
              </div>

              {/* Clean Minimal Action Strip */}
              <div className="mt-4 pt-4 border-t border-[#1D1D23] grid grid-cols-3 gap-2.5 shrink-0">
                <BrutalButton
                  focusId="preview-watch-btn"
                  scope={scope}
                  variant="volt"
                  onPress={() => onTuneChannel(currentInfoChannel, true)}
                  className="py-2.5 text-xs md:text-sm justify-center"
                >
                  Watch
                </BrutalButton>
                <BrutalButton
                  focusId="preview-fav-btn"
                  scope={scope}
                  variant={favoritesSet.has(currentInfoChannel.id) ? 'coral' : 'default'}
                  onPress={() => onToggleFavorite(currentInfoChannel)}
                  className="py-2.5 text-xs md:text-sm justify-center"
                >
                  {favoritesSet.has(currentInfoChannel.id) ? '★ Saved' : '☆ Favorite'}
                </BrutalButton>
                <BrutalButton
                  focusId="preview-epg-btn"
                  scope={scope}
                  variant="default"
                  onPress={onOpenEpg}
                  className="py-2.5 text-xs md:text-sm justify-center"
                >
                  Guide
                </BrutalButton>
              </div>
            </>
          ) : (
            <div className="font-tv-mono text-muted text-sm">Select a channel to preview</div>
          )}
        </div>
      </section>
    </div>
  );
};
