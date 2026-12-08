import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AspectRatioMode,
  Channel,
  ChannelVariant,
  EpgProgram,
  PlayerTrack,
  StreamTelemetry,
} from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import { buildCleanGroups, cleanGroupLabel } from '../utils/catalog';
import { BrutalButton, formatClockTime } from '../components/BrutalUI';
import { VirtualizedChannelList } from '../components/VirtualizedChannelList';
import { PlaybackStatus, VideoPlayer, VideoPlayerHandle } from '../components/VideoPlayer';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';
import { useIsMobile } from '../utils/useIsMobile';

interface LiveTVViewProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  activeChannel: Channel | null;
  aspectRatio: AspectRatioMode;
  isLoading?: boolean;
  loadingMessage?: string;
  dedupeEnabled?: boolean;
  duplicateCount?: number;
  variantsByChannelId?: Map<string, ChannelVariant[]>;
  hiddenGroups?: string[];
  lockedGroups?: string[];
  parentalPinSet?: boolean;
  unlockedGroups?: Set<string>;
  onToggleDedupe?: () => void;
  onHideGroup?: (groupId: string, label: string) => void;
  onRequestUnlockGroup?: (groupId: string, label: string, onUnlocked: () => void) => void;
  onAutoFallbackNeeded?: (failedChannel: Channel) => boolean;
  onAddToMosaic?: (channel: Channel) => void;
  onCastToTv?: (channel: Channel) => void;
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
}

interface GroupRowProps {
  cat: CategoryItem;
  isSelected: boolean;
  isLocked?: boolean;
  scope: string;
  onSelect: () => void;
  onArrowRight: () => string | false;
}

const GroupRow: React.FC<GroupRowProps> = React.memo(
  ({ cat, isSelected, isLocked = false, scope, onSelect, onArrowRight }) => {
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
        <span className="truncate text-sm md:text-base focus-ink pr-3">
          {isLocked ? `🔒 ${cat.label}` : cat.label}
        </span>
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
  isLoading = false,
  loadingMessage = 'Loading channels…',
  dedupeEnabled = true,
  duplicateCount = 0,
  variantsByChannelId,
  hiddenGroups = [],
  lockedGroups = [],
  parentalPinSet = false,
  unlockedGroups,
  onToggleDedupe,
  onHideGroup,
  onRequestUnlockGroup,
  onAutoFallbackNeeded,
  onAddToMosaic,
  onCastToTv,
  onTuneChannel,
  onToggleFavorite,
  onOpenEpg,
  onTelemetryChange,
  onTracksChange,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const isMobile = useIsMobile();
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [highlightedChannel, setHighlightedChannel] = useState<Channel | null>(
    (activeChannel && channels.some((c) => c.id === activeChannel.id) ? activeChannel : channels[0]) ||
      null
  );
  const [previewChannel, setPreviewChannel] = useState<Channel | null>(
    (activeChannel && channels.some((c) => c.id === activeChannel.id) ? activeChannel : channels[0]) ||
      null
  );
  const [previewStatus, setPreviewStatus] = useState<PlaybackStatus>('idle');
  const [telemetry, setTelemetry] = useState<StreamTelemetry | null>(null);

  const playerRef = useRef<VideoPlayerHandle | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (activeChannel && channels.some((c) => c.id === activeChannel.id)) {
      setHighlightedChannel(activeChannel);
      setPreviewChannel(activeChannel);
    } else if (channels.length > 0 && (!previewChannel || !channels.some((c) => c.id === previewChannel.id))) {
      setHighlightedChannel(channels[0]);
      setPreviewChannel(channels[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChannel?.id, channels]);

  const hiddenSet = useMemo(() => new Set(hiddenGroups), [hiddenGroups]);
  const lockedSet = useMemo(() => new Set(lockedGroups), [lockedGroups]);

  // Clean, deduplicated Live TV groups — respecting user-hidden categories
  const { groupCategories, groupByChannelId, liveIdSet, visibleChannels } = useMemo(() => {
    const { groups, groupByChannelId: map } = buildCleanGroups(channels, 'live');
    const visibleGrps = groups.filter((g) => !hiddenSet.has(g.id));
    const visCh =
      hiddenSet.size === 0
        ? channels
        : channels.filter((c) => !hiddenSet.has(map.get(c.id) || ''));
    const ids = new Set<string>();
    for (let i = 0; i < visCh.length; i++) ids.add(visCh[i].id);
    return {
      groupCategories: visibleGrps,
      groupByChannelId: map,
      liveIdSet: ids,
      visibleChannels: visCh,
    };
  }, [channels, hiddenSet]);

  const isGroupCurrentlyLocked = useCallback(
    (groupId: string) =>
      parentalPinSet && lockedSet.has(groupId) && !unlockedGroups?.has(groupId),
    [parentalPinSet, lockedSet, unlockedGroups]
  );

  const systemCategories = useMemo<CategoryItem[]>(() => {
    let favCount = 0;
    if (favoritesSet.size > 0) {
      favoritesSet.forEach((id) => {
        if (liveIdSet.has(id)) favCount++;
      });
    }
    let recentCount = 0;
    for (let i = 0; i < recentChannelIds.length; i++) {
      if (liveIdSet.has(recentChannelIds[i])) recentCount++;
    }
    return [
      { id: 'ALL', label: 'All Live', count: visibleChannels.length },
      { id: 'FAVORITES', label: 'Favorites', count: favCount },
      { id: 'RECENT', label: 'Recent', count: recentCount },
    ];
  }, [visibleChannels.length, favoritesSet, recentChannelIds, liveIdSet]);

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
    if (selectedCategory === 'ALL') {
      if (!parentalPinSet) return visibleChannels;
      return visibleChannels.filter((c) => !isGroupCurrentlyLocked(groupByChannelId.get(c.id) || ''));
    }
    if (selectedCategory === 'FAVORITES') {
      return visibleChannels.filter((c) => favoritesSet.has(c.id));
    }
    if (selectedCategory === 'RECENT') {
      const byId = new Map<string, Channel>();
      for (const c of visibleChannels) byId.set(c.id, c);
      return recentChannelIds.map((id) => byId.get(id)).filter((c): c is Channel => Boolean(c));
    }
    if (isGroupCurrentlyLocked(selectedCategory)) return [];
    return visibleChannels.filter((c) => groupByChannelId.get(c.id) === selectedCategory);
  }, [
    visibleChannels,
    selectedCategory,
    favoritesSet,
    recentChannelIds,
    groupByChannelId,
    parentalPinSet,
    isGroupCurrentlyLocked,
  ]);

  // Debounce React highlight state by 120ms so rapid D-Pad channel surfing runs at 0 React renders (60fps!)
  const handleHighlightChannel = useCallback((ch: Channel) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      startTransition(() => {
        setHighlightedChannel(ch);
      });
    }, 120);

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      setPreviewChannel(ch);
    }, 580);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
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

  const handleSelectGroup = useCallback(
    (catId: string) => {
      const applySelection = () => {
        setSelectedCategory(catId);
        const nextList =
          catId === 'ALL'
            ? visibleChannels
            : catId === 'FAVORITES'
            ? visibleChannels.filter((c) => favoritesSet.has(c.id))
            : catId === 'RECENT'
            ? (() => {
                const byId = new Map<string, Channel>();
                for (const c of visibleChannels) byId.set(c.id, c);
                return recentChannelIds.map((id) => byId.get(id)).filter((c): c is Channel => Boolean(c));
              })()
            : visibleChannels.filter((c) => groupByChannelId.get(c.id) === catId);

        const first = nextList[0];
        if (first) {
          handleHighlightChannel(first);
          window.setTimeout(() => {
            setFocus(`ch-row-${first.id}`, { scroll: false });
          }, 40);
        }
      };

      if (isGroupCurrentlyLocked(catId) && onRequestUnlockGroup) {
        const label = groupCategories.find((g) => g.id === catId)?.label || catId;
        onRequestUnlockGroup(catId, label, applySelection);
        return;
      }
      applySelection();
    },
    [
      visibleChannels,
      favoritesSet,
      recentChannelIds,
      groupByChannelId,
      handleHighlightChannel,
      setFocus,
      isGroupCurrentlyLocked,
      onRequestUnlockGroup,
      groupCategories,
    ]
  );

  const selectedCategoryLabel = useMemo(() => {
    if (selectedCategory === 'ALL') return 'All Live';
    if (selectedCategory === 'FAVORITES') return 'Favorites';
    if (selectedCategory === 'RECENT') return 'Recent';
    return groupCategories.find((g) => g.id === selectedCategory)?.label || selectedCategory;
  }, [selectedCategory, groupCategories]);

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
    <div className="w-full h-full flex flex-col lg:flex-row overflow-hidden bg-[#09090B]">
      {/* MOBILE TOP: Sticky 16:9 Live Preview + Horizontal Group Pills (< lg) */}
      <div className="lg:hidden shrink-0 flex flex-col border-b border-[#232329] bg-[#0B0B0E]">
        <div
          onClick={() => {
            if (currentInfoChannel) onTuneChannel(currentInfoChannel, true);
          }}
          className="relative w-full bg-black border-b border-[#1D1D23]"
          style={{ aspectRatio: '16 / 9', maxHeight: '34vh' }}
        >
          {isMobile && (
            <VideoPlayer
              ref={playerRef}
              channel={previewChannel}
              aspectRatio={aspectRatio}
              muted={false}
              compact
              onStatusChange={(st) => setPreviewStatus(st)}
              onTelemetryChange={handleTelemetry}
              onTracksChange={onTracksChange}
              onAutoFallbackNeeded={onAutoFallbackNeeded}
            />
          )}
          <div className="absolute top-2.5 left-2.5 z-20 flex items-center space-x-2 pointer-events-none">
            <span className="bg-black/75 border border-white/10 text-paper font-tv-mono text-[10px] px-2 py-0.5 flex items-center">
              <span className="w-1.5 h-1.5 bg-[#E11D48] inline-block mr-1.5 animate-hard-blink" />
              {previewStatus === 'playing' ? 'LIVE' : previewStatus.toUpperCase()}
            </span>
          </div>
          {currentInfoChannel && (
            <div className="absolute bottom-2.5 right-2.5 z-20 bg-black/80 border border-white/15 text-paper font-tv-mono text-[10px] px-2.5 py-1">
              Fullscreen ⤢
            </div>
          )}
        </div>

        {/* Active channel strip on mobile */}
        {currentInfoChannel && (
          <div className="px-4 py-2.5 flex items-center justify-between space-x-3 border-b border-[#1A1A20]">
            <div className="min-w-0 flex-1">
              <div className="font-tv-display text-sm text-paper truncate">
                {currentInfoChannel.name}
              </div>
              <div className="font-tv-mono text-[11px] text-muted truncate">
                {cleanGroupLabel(currentInfoChannel.group, 'live')}
                {epg ? ` · ${epg.current.title}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onToggleFavorite(currentInfoChannel)}
              className="px-2.5 py-1 border border-[#26262E] font-tv-mono text-xs text-paper shrink-0"
            >
              {favoritesSet.has(currentInfoChannel.id) ? '★' : '☆'}
            </button>
          </div>
        )}

        {/* Horizontal Swipeable Live Groups Strip */}
        <div className="no-scrollbar flex items-center space-x-1.5 overflow-x-auto px-3 py-2">
          {[...systemCategories, ...groupCategories].map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={`mob-${cat.id}`}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 font-tv-mono text-xs whitespace-nowrap border shrink-0 ${
                  active
                    ? 'bg-volt text-ink border-volt font-semibold'
                    : 'bg-[#111114] text-muted border-[#232329]'
                }`}
              >
                {cat.label} ({cat.count})
              </button>
            );
          })}
        </div>
      </div>

      {/* DESKTOP / TV ZONE 1 (23%): CLEAN LIVE GROUPS RAIL (lg+) */}
      <aside className="hidden lg:flex w-[23%] min-w-[230px] h-full flex-col border-r border-[#232329] bg-[#0B0B0E] overflow-hidden">
        <div className="flex-1 overflow-y-auto py-3">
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

          <div className="px-5 pt-3 pb-2 border-t border-[#1D1D23] flex items-center justify-between">
            <span className="font-tv-mono text-[11px] uppercase tracking-widest text-[#666672]">
              Live Groups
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
                isLocked={isGroupCurrentlyLocked(cat.id)}
                scope={scope}
                onSelect={() => handleSelectGroup(cat.id)}
                onArrowRight={handleGroupRight}
              />
            ))}
          </div>
        </div>
      </aside>

      {/* ZONE 2 (Mobile full width / Desktop 37%): VIRTUALIZED LIVE CHANNEL LIST */}
      <section className="flex-1 lg:flex-none lg:w-[37%] min-h-0 lg:h-full flex flex-col lg:border-r border-[#232329] bg-[#09090B] overflow-hidden">
        <div className="hidden lg:flex px-5 py-3 border-b border-[#1D1D23] items-center justify-between shrink-0">
          <div className="flex items-center space-x-2 min-w-0 pr-2">
            <span className="font-tv-display text-sm md:text-base text-paper truncate">
              {selectedCategoryLabel}
            </span>
            <span className="font-tv-mono text-xs text-muted shrink-0">
              ({filteredChannels.length.toLocaleString()})
            </span>
          </div>
          <div className="flex items-center space-x-1.5 shrink-0">
            {onToggleDedupe && (
              <button
                type="button"
                onClick={onToggleDedupe}
                title="Group duplicate 4K/FHD/HD/SD feeds into one channel"
                className={`px-2 py-0.5 border font-tv-mono text-[10px] uppercase cursor-pointer ${
                  dedupeEnabled
                    ? 'border-volt/50 text-volt bg-[#141418]'
                    : 'border-[#26262E] text-muted'
                }`}
              >
                {dedupeEnabled
                  ? duplicateCount > 0
                    ? `Clean −${duplicateCount}`
                    : 'Clean On'
                  : 'Raw List'}
              </button>
            )}
            {onHideGroup &&
              selectedCategory !== 'ALL' &&
              selectedCategory !== 'FAVORITES' &&
              selectedCategory !== 'RECENT' && (
                <button
                  type="button"
                  onClick={() => {
                    onHideGroup(selectedCategory, selectedCategoryLabel);
                    setSelectedCategory('ALL');
                  }}
                  title="Hide this group from sidebar"
                  className="px-2 py-0.5 border border-[#26262E] hover:border-[#E11D48] text-muted hover:text-[#FB7185] font-tv-mono text-[10px] uppercase cursor-pointer"
                >
                  Hide
                </button>
              )}
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <VirtualizedChannelList
            channels={filteredChannels}
            epgMap={epgMap}
            nowMs={nowMs}
            favoritesSet={favoritesSet}
            activeChannelId={previewChannel?.id || null}
            highlightedChannelId={highlightedChannel?.id || null}
            isLoading={isLoading}
            loadingMessage={loadingMessage}
            onHighlightChannel={handleHighlightChannel}
            onSelectChannel={(ch) => {
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                if (previewChannel?.id === ch.id) {
                  onTuneChannel(ch, true);
                } else {
                  setHighlightedChannel(ch);
                  setPreviewChannel(ch);
                }
              } else {
                onTuneChannel(ch, true);
              }
            }}
            onExitLeft={handleExitListLeft}
            onExitRight={handleExitListRight}
            scope={scope}
          />
        </div>
      </section>

      {/* DESKTOP / TV ZONE 3 (40%): CINEMATIC LIVE PREVIEW + EDITORIAL EPG PANEL (lg+) */}
      <section className="hidden lg:flex w-[40%] h-full flex-col bg-[#09090B] p-6 overflow-hidden">
        <div
          {...previewFocusProps}
          className="tv-focusable-frame tv-focusable-static relative w-full bg-black border border-[#232329] shrink-0"
          style={{ aspectRatio: '16 / 9', maxHeight: '46%' }}
        >
          {!isMobile && (
            <VideoPlayer
              ref={playerRef}
              channel={previewChannel}
              aspectRatio={aspectRatio}
              muted={false}
              compact
              onStatusChange={(st) => setPreviewStatus(st)}
              onTelemetryChange={handleTelemetry}
              onTracksChange={onTracksChange}
              onAutoFallbackNeeded={onAutoFallbackNeeded}
            />
          )}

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

          <div className="absolute bottom-3 right-3 z-20 bg-black/75 border border-white/10 text-muted font-tv-mono text-[11px] px-2.5 py-0.5 pointer-events-none">
            OK · Fullscreen
          </div>
        </div>

        <div className="flex-1 pt-5 flex flex-col justify-between min-h-0 overflow-hidden">
          {currentInfoChannel && epg ? (
            <>
              <div className="min-h-0">
                <div className="flex items-center space-x-2.5 font-tv-mono text-xs text-muted">
                  <span className="text-volt font-semibold">
                    {String(currentInfoChannel.number).padStart(3, '0')}
                  </span>
                  <span>·</span>
                  <span className="truncate">{cleanGroupLabel(currentInfoChannel.group, 'live')}</span>
                  <span>·</span>
                  <span>{currentInfoChannel.resolution || currentInfoChannel.format.toUpperCase()}</span>
                </div>

                <h2
                  className="font-tv-display text-paper leading-tight mt-1.5 truncate"
                  style={{ fontSize: 'var(--text-title)' }}
                >
                  {currentInfoChannel.name}
                </h2>

                {variantsByChannelId &&
                  (variantsByChannelId.get(currentInfoChannel.id)?.length || 0) > 1 && (
                    <div className="mt-2 flex items-center flex-wrap space-x-1.5">
                      <span className="font-tv-mono text-[10px] text-[#666672] uppercase mr-1">
                        Feeds:
                      </span>
                      {(variantsByChannelId.get(currentInfoChannel.id) || []).slice(0, 5).map((v) => {
                        const isCurVar = previewChannel?.id === v.channel.id;
                        return (
                          <button
                            key={v.channel.id}
                            type="button"
                            onClick={() => {
                              setHighlightedChannel(v.channel);
                              setPreviewChannel(v.channel);
                            }}
                            className={`px-2 py-0.5 font-tv-mono text-[10px] border cursor-pointer ${
                              isCurVar
                                ? 'bg-volt text-ink border-volt font-bold'
                                : 'bg-[#111114] text-muted border-[#26262E] hover:border-paper'
                            }`}
                          >
                            {v.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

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

              <div className={`mt-4 pt-4 border-t border-[#1D1D23] grid ${onAddToMosaic ? 'grid-cols-4' : 'grid-cols-3'} gap-2 shrink-0`}>
                <BrutalButton
                  focusId="preview-watch-btn"
                  scope={scope}
                  variant="volt"
                  onPress={() => onTuneChannel(previewChannel || currentInfoChannel, true)}
                  className="py-2.5 text-xs md:text-sm justify-center"
                >
                  Watch
                </BrutalButton>
                {onAddToMosaic && (
                  <BrutalButton
                    focusId="preview-mosaic-btn"
                    scope={scope}
                    variant="dark"
                    onPress={() => onAddToMosaic(previewChannel || currentInfoChannel)}
                    className="py-2.5 text-xs md:text-sm justify-center"
                  >
                    ⊞ Mosaic
                  </BrutalButton>
                )}
                <BrutalButton
                  focusId="preview-fav-btn"
                  scope={scope}
                  variant={favoritesSet.has(currentInfoChannel.id) ? 'coral' : 'default'}
                  onPress={() => onToggleFavorite(currentInfoChannel)}
                  className="py-2.5 text-xs md:text-sm justify-center"
                >
                  {favoritesSet.has(currentInfoChannel.id) ? '★ Saved' : '☆ Fav'}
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
          ) : isLoading ? (
            <div className="space-y-3 pt-2">
              <div className="flex items-center space-x-2.5 font-tv-mono text-xs text-volt uppercase tracking-widest">
                <span className="w-2 h-2 bg-volt inline-block animate-hard-blink" />
                <span>{loadingMessage}</span>
              </div>
              <div className="w-48 h-[3px] bg-[#1F1F26] overflow-hidden">
                <div className="h-full w-1/2 bg-volt animate-pulse" />
              </div>
              <div className="font-tv-mono text-xs text-muted">
                Preparing your live channels and preview…
              </div>
            </div>
          ) : (
            <div className="font-tv-mono text-muted text-sm">Select a channel to preview</div>
          )}
        </div>
      </section>
    </div>
  );
};
