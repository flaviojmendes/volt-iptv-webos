import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, EpgProgram } from '../types/iptv';
import { getChannelNowNext } from '../data/demoStreams';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';
import { ChannelLogoBadge } from './BrutalUI';

interface VirtualizedChannelListProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  activeChannelId: string | null;
  highlightedChannelId: string | null;
  onHighlightChannel: (channel: Channel) => void;
  onSelectChannel: (channel: Channel) => void;
  onExitLeft: () => string | void;
  onExitRight: () => string | void;
  scope?: string;
}

const ROW_HEIGHT = 86;
const OVERSCAN = 6;

interface ChannelRowProps {
  channel: Channel;
  index: number;
  totalCount: number;
  isFavorite: boolean;
  isPlaying: boolean;
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  scope: string;
  onHighlight: (channel: Channel) => void;
  onSelect: (channel: Channel) => void;
  onStepIndex: (targetIndex: number) => void;
  onExitLeft: () => string | void;
  onExitRight: () => string | void;
}

const ChannelRow: React.FC<ChannelRowProps> = React.memo(
  ({
    channel,
    index,
    totalCount,
    isFavorite,
    isPlaying,
    epgMap,
    nowMs,
    scope,
    onHighlight,
    onSelect,
    onStepIndex,
    onExitLeft,
    onExitRight,
  }) => {
    const focusId = `ch-row-${channel.id}`;
    const epg = useMemo(
      () => getChannelNowNext(channel, epgMap, nowMs),
      [channel, epgMap, nowMs]
    );

    const handleArrow = useCallback(
      (dir: Direction): boolean | string | void => {
        if (dir === 'UP') {
          if (index > 0) {
            onStepIndex(index - 1);
            return true;
          }
          // Let spatial navigation move up to top header bar
          return false;
        }
        if (dir === 'DOWN') {
          if (index < totalCount - 1) {
            onStepIndex(index + 1);
            return true;
          }
          return true; // clamp at bottom of list
        }
        if (dir === 'LEFT') {
          return onExitLeft() || false;
        }
        if (dir === 'RIGHT') {
          return onExitRight() || false;
        }
        return false;
      },
      [index, totalCount, onStepIndex, onExitLeft, onExitRight]
    );

    const { focusProps } = useFocusable({
      id: focusId,
      scope,
      group: 'channel-list',
      onFocus: () => onHighlight(channel),
      onEnter: () => onSelect(channel),
      onArrow: handleArrow,
    });

    return (
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: `${ROW_HEIGHT - 8}px`,
          transform: `translate3d(0, ${index * ROW_HEIGHT}px, 0)`,
        }}
        className="px-1.5"
      >
        <div
          {...focusProps}
          className={`tv-focusable w-full h-full flex items-center px-3 border-[3px] ${
            isPlaying
              ? 'bg-panelAlt border-volt shadow-brutal-sm'
              : 'bg-panel border-paper shadow-brutal-sm'
          }`}
        >
          {/* Channel Number Monospace Badge */}
          <div className="focus-badge-invert shrink-0 w-14 py-1 bg-obsidian border-2 border-paper text-center font-tv-mono font-extrabold text-volt text-xs md:text-sm mr-2.5">
            {String(channel.number).padStart(3, '0')}
          </div>

          {/* Crisp Framed Logo / Monogram */}
          <div className="mr-2.5">
            <ChannelLogoBadge channel={channel} size="sm" />
          </div>

          {/* Name + Current Program + Mini Brutalist Progress Bar */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <span
                className="font-tv-display truncate uppercase leading-tight focus-ink text-paper"
                style={{ fontSize: 'var(--text-body)' }}
              >
                {channel.name}
              </span>
              <div className="flex items-center shrink-0 ml-2">
                {isPlaying && (
                  <span className="focus-badge-invert bg-coral text-ink font-tv-mono font-extrabold text-xs px-1.5 py-0.5 mr-1.5">
                    LIVE
                  </span>
                )}
                {isFavorite && (
                  <span className="focus-badge-invert bg-volt text-ink font-tv-mono font-extrabold text-xs px-1.5 py-0.5">
                    ★
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center mt-1.5">
              <span className="font-tv-mono text-xs text-muted focus-ink truncate mr-3 flex-1">
                {epg.current.title}
              </span>
              <div className="focus-progress-track w-20 h-2.5 bg-obsidian border border-paper shrink-0 overflow-hidden">
                <div
                  className="focus-progress-fill h-full bg-volt"
                  style={{ width: `${Math.round(epg.progressPct)}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

ChannelRow.displayName = 'ChannelRow';

export const VirtualizedChannelList: React.FC<VirtualizedChannelListProps> = ({
  channels,
  epgMap,
  nowMs,
  favoritesSet,
  activeChannelId,
  highlightedChannelId,
  onHighlightChannel,
  onSelectChannel,
  onExitLeft,
  onExitRight,
  scope = 'root',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { setFocus } = useSpatialNavigation();
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);
  const pendingFocusIdRef = useRef<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setViewportHeight(el.clientHeight || 640);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Reset scroll to top or active channel when list filters change
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const idx = highlightedChannelId
      ? channels.findIndex((c) => c.id === highlightedChannelId)
      : -1;
    if (idx >= 0) {
      const targetTop = Math.max(0, idx * ROW_HEIGHT - viewportHeight / 3);
      el.scrollTop = targetTop;
      setScrollTop(targetTop);
    } else {
      el.scrollTop = 0;
      setScrollTop(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels]);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  }, []);

  const totalHeight = channels.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(channels.length, startIndex + visibleCount);

  // Fulfill deferred virtual focus once the scrolled row mounts
  useEffect(() => {
    if (pendingFocusIdRef.current) {
      const targetId = pendingFocusIdRef.current;
      pendingFocusIdRef.current = null;
      requestAnimationFrame(() => {
        setFocus(targetId, { scroll: false });
      });
    }
  }, [startIndex, endIndex, setFocus]);

  const handleStepIndex = useCallback(
    (targetIndex: number) => {
      const targetChannel = channels[targetIndex];
      if (!targetChannel) return;
      const el = containerRef.current;
      const targetTop = targetIndex * ROW_HEIGHT;
      const targetBottom = targetTop + ROW_HEIGHT;

      if (el) {
        if (targetTop < el.scrollTop + 16) {
          const nextScroll = Math.max(0, targetTop - 16);
          el.scrollTop = nextScroll;
          setScrollTop(nextScroll);
        } else if (targetBottom > el.scrollTop + viewportHeight - 16) {
          const nextScroll = Math.max(0, targetBottom - viewportHeight + 24);
          el.scrollTop = nextScroll;
          setScrollTop(nextScroll);
        }
      }

      const focusId = `ch-row-${targetChannel.id}`;
      pendingFocusIdRef.current = focusId;
      // Attempt immediate focus if already mounted, otherwise effect focuses right after render
      setFocus(focusId, { scroll: false });
      onHighlightChannel(targetChannel);
    },
    [channels, viewportHeight, setFocus, onHighlightChannel]
  );

  const visibleSlice = useMemo(
    () => channels.slice(startIndex, endIndex),
    [channels, startIndex, endIndex]
  );

  if (channels.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="brutal-panel-dark p-6 text-center max-w-sm">
          <div className="font-tv-display text-xl text-volt">EMPTY CHANNEL LIST</div>
          <div className="font-tv-mono text-sm text-muted mt-2">
            NO CHANNELS IN THIS CATEGORY. PRESS [RED] TO FAVORITE CHANNELS OR SWITCH CATEGORY.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="relative w-full h-full overflow-y-auto overflow-x-hidden pr-1"
      style={{ willChange: 'scroll-position' }}
    >
      <div style={{ height: `${totalHeight}px`, position: 'relative', width: '100%' }}>
        {visibleSlice.map((ch, idx) => {
          const realIndex = startIndex + idx;
          return (
            <ChannelRow
              key={ch.id}
              channel={ch}
              index={realIndex}
              totalCount={channels.length}
              isFavorite={favoritesSet.has(ch.id)}
              isPlaying={ch.id === activeChannelId}
              epgMap={epgMap}
              nowMs={nowMs}
              scope={scope}
              onHighlight={onHighlightChannel}
              onSelect={onSelectChannel}
              onStepIndex={handleStepIndex}
              onExitLeft={onExitLeft}
              onExitRight={onExitRight}
            />
          );
        })}
      </div>
    </div>
  );
};
