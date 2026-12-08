import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, EpgProgram } from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';
import { ChannelLogoBadge } from './BrutalUI';
import { smoothScrollTo } from '../utils/smoothScroll';

interface VirtualizedChannelListProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  activeChannelId: string | null;
  highlightedChannelId: string | null;
  isLoading?: boolean;
  loadingMessage?: string;
  onHighlightChannel: (channel: Channel) => void;
  onSelectChannel: (channel: Channel) => void;
  onExitLeft: () => string | void;
  onExitRight: () => string | void;
  scope?: string;
}

const ROW_HEIGHT = 74;
const OVERSCAN = 3;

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
          return false;
        }
        if (dir === 'DOWN') {
          if (index < totalCount - 1) {
            onStepIndex(index + 1);
            return true;
          }
          return true;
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
          height: `${ROW_HEIGHT}px`,
          transform: `translate3d(0, ${index * ROW_HEIGHT}px, 0)`,
        }}
      >
        <div
          {...focusProps}
          className={`tv-focusable w-full h-full flex items-center px-5 border-b border-[#1A1A20] ${
            isPlaying ? 'bg-[#141418]' : 'bg-transparent'
          }`}
        >
          {/* Quiet Active Left Accent Bar */}
          {isPlaying && (
            <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-volt pointer-events-none" />
          )}

          <div className="tv-channel-row-inner flex items-center flex-1 min-w-0">
            {/* Minimal Tabular Channel Number */}
            <span className="font-tv-mono text-xs text-[#666672] focus-muted w-10 shrink-0">
              {String(channel.number).padStart(3, '0')}
            </span>

            {/* Clean Full-Color Logo */}
            <div className="mr-3.5 shrink-0">
              <ChannelLogoBadge channel={channel} size="sm" />
            </div>

            {/* Editorial Channel Title + Quiet Show Title */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between space-x-2">
                <span
                  className="font-tv-display truncate leading-snug focus-ink text-paper"
                  style={{ fontSize: 'var(--text-body)' }}
                >
                  {channel.name}
                </span>
                <div className="flex items-center space-x-2 shrink-0">
                  {isFavorite && (
                    <span className="font-tv-mono text-xs text-volt focus-ink">★</span>
                  )}
                  {isPlaying && (
                    <span className="w-2 h-2 bg-[#E11D48] focus-badge-invert inline-block" />
                  )}
                </div>
              </div>

              <div className="flex items-center mt-1 space-x-3">
                <span className="font-tv-mono text-xs text-muted focus-muted truncate flex-1">
                  {epg.current.title}
                </span>
                <div className="focus-progress-track w-14 h-[3px] bg-[#232329] shrink-0 overflow-hidden">
                  <div
                    className="focus-progress-fill h-full bg-[#52525B]"
                    style={{ width: `${Math.round(epg.progressPct)}%` }}
                  />
                </div>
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
  isLoading = false,
  loadingMessage = 'Loading channels…',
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
  const lastRowBucketRef = useRef<number>(0);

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
        const onRowScroll = (top: number) => {
          const bucket = Math.floor(top / ROW_HEIGHT);
          if (bucket !== lastRowBucketRef.current) {
            lastRowBucketRef.current = bucket;
            setScrollTop(top);
          }
        };
        if (targetTop < el.scrollTop + 20) {
          const nextScroll = Math.max(0, targetTop - 20);
          smoothScrollTo(el, {
            top: nextScroll,
            durationMs: 135,
            onUpdate: onRowScroll,
          });
        } else if (targetBottom > el.scrollTop + viewportHeight - 20) {
          const nextScroll = Math.max(0, targetBottom - viewportHeight + 24);
          smoothScrollTo(el, {
            top: nextScroll,
            durationMs: 135,
            onUpdate: onRowScroll,
          });
        }
      }

      const focusId = `ch-row-${targetChannel.id}`;
      pendingFocusIdRef.current = focusId;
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
    if (isLoading) {
      return (
        <div className="h-full flex flex-col justify-between p-5 overflow-hidden">
          <div className="pb-4 border-b border-[#1D1D23] flex items-center space-x-3">
            <span className="w-2 h-2 bg-volt inline-block animate-hard-blink shrink-0" />
            <span className="font-tv-mono text-xs text-volt uppercase tracking-widest truncate">
              {loadingMessage}
            </span>
          </div>
          <div className="flex-1 py-3 space-y-3 overflow-hidden">
            {Array.from({ length: 8 }, (_, idx) => (
              <div
                key={idx}
                className="flex items-center space-x-3.5 px-2 py-2.5 border-b border-[#18181E]"
              >
                <div className="w-8 h-3 bg-[#1A1A22] animate-pulse shrink-0" />
                <div className="w-10 h-10 bg-[#1A1A22] animate-pulse shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-3/4 bg-[#1F1F28] animate-pulse" />
                  <div className="h-2.5 w-1/2 bg-[#16161D] animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="text-center max-w-xs">
          <div className="font-tv-display text-lg text-paper">No channels here</div>
          <div className="font-tv-mono text-xs text-muted mt-2 leading-relaxed">
            Press Red to favorite channels or pick another group on the left.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="relative w-full h-full overflow-y-auto overflow-x-hidden"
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
