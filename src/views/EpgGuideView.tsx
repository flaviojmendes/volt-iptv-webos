import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, EpgProgram } from '../types/iptv';
import { getChannelNowNext } from '../data/demoStreams';
import { BrutalButton, ChannelLogoBadge, formatClockTime } from '../components/BrutalUI';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface EpgGuideViewProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  activeChannelId: string | null;
  onTuneChannel: (channel: Channel, goFullscreen: boolean) => void;
  scope?: string;
}

const ROW_HEIGHT = 76;
const OVERSCAN = 4;
const PX_PER_MINUTE = 6.5; // 195px per 30-min slot, crisp 10-foot readability
const TOTAL_HOURS = 6;     // -1h to +5h window
const CHANNEL_COL_WIDTH = 280;

interface EpgCellProps {
  focusId: string;
  scope: string;
  program: EpgProgram;
  channel: Channel;
  leftPx: number;
  widthPx: number;
  isLiveNow: boolean;
  onFocusProgram: (ch: Channel, prog: EpgProgram) => void;
  onSelectChannel: (ch: Channel) => void;
  onArrow: (dir: Direction) => boolean | string | void;
}

const EpgCell: React.FC<EpgCellProps> = React.memo(
  ({
    focusId,
    scope,
    program,
    channel,
    leftPx,
    widthPx,
    isLiveNow,
    onFocusProgram,
    onSelectChannel,
    onArrow,
  }) => {
    const { focusProps } = useFocusable({
      id: focusId,
      scope,
      group: 'epg-grid',
      onFocus: () => onFocusProgram(channel, program),
      onEnter: () => onSelectChannel(channel),
      onArrow,
    });

    return (
      <div
        {...focusProps}
        style={{
          position: 'absolute',
          left: `${leftPx}px`,
          top: '4px',
          bottom: '4px',
          width: `${Math.max(84, widthPx - 6)}px`,
        }}
        className={`tv-focusable px-3 py-1.5 border-[3px] flex flex-col justify-between overflow-hidden ${
          isLiveNow
            ? 'bg-panel border-volt'
            : 'bg-panelAlt border-gridline'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-tv-display text-sm md:text-base text-paper focus-ink truncate leading-tight">
            {program.title}
          </span>
          {isLiveNow && (
            <span className="focus-badge-invert bg-volt text-ink font-tv-mono font-extrabold text-[11px] px-1.5 py-0.5 shrink-0">
              NOW
            </span>
          )}
        </div>
        <div className="font-tv-mono text-xs text-muted focus-ink truncate">
          {formatClockTime(program.start)} – {formatClockTime(program.end)} • {program.category}
        </div>
      </div>
    );
  }
);

EpgCell.displayName = 'EpgCell';

export const EpgGuideView: React.FC<EpgGuideViewProps> = ({
  channels,
  epgMap,
  nowMs,
  activeChannelId,
  onTuneChannel,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const pendingFocusRef = useRef<string | null>(null);

  // Anchor timeline 1 hour before current hour
  const timelineStartMs = useMemo(() => {
    const d = new Date(nowMs);
    d.setMinutes(0, 0, 0);
    return d.getTime() - 60 * 60 * 1000;
  }, [Math.floor(nowMs / (30 * 60 * 1000))]);

  const totalMinutes = TOTAL_HOURS * 60;
  const timelineWidthPx = totalMinutes * PX_PER_MINUTE;
  const nowOffsetPx = Math.max(
    0,
    Math.min(timelineWidthPx, ((nowMs - timelineStartMs) / 60000) * PX_PER_MINUTE)
  );

  // Build 30-minute time slot headers
  const timeSlots = useMemo(() => {
    const slots: Array<{ ts: number; leftPx: number }> = [];
    for (let m = 0; m < totalMinutes; m += 30) {
      slots.push({
        ts: timelineStartMs + m * 60000,
        leftPx: m * PX_PER_MINUTE,
      });
    }
    return slots;
  }, [timelineStartMs, totalMinutes]);

  const initialChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || channels[0] || null,
    [channels, activeChannelId]
  );

  const [selectedInfo, setSelectedInfo] = useState<{
    channel: Channel | null;
    program: EpgProgram | null;
  }>(() => ({
    channel: initialChannel,
    program: initialChannel ? getChannelNowNext(initialChannel, epgMap, nowMs).current : null,
  }));

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight || 520);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Build visible schedule programs for a channel within the timeline window
  const getRowPrograms = useCallback(
    (ch: Channel): EpgProgram[] => {
      const timelineEndMs = timelineStartMs + totalMinutes * 60000;
      const existing = epgMap[ch.id];
      if (existing && existing.length > 0) {
        const filtered = existing.filter(
          (p) => p.end > timelineStartMs && p.start < timelineEndMs
        );
        if (filtered.length > 0) return filtered;
      }

      // On-the-fly deterministic 1-hour blocks for 10,000+ channels
      const nowNext = getChannelNowNext(ch, epgMap, nowMs);
      const blocks: EpgProgram[] = [];
      let cursor = timelineStartMs;
      let idx = 0;
      while (cursor < timelineEndMs) {
        const end = cursor + 60 * 60000;
        const tpl = idx % 2 === 0 ? nowNext.current : nowNext.next;
        blocks.push({
          ...tpl,
          id: `${ch.id}-slot-${idx}`,
          start: cursor,
          end,
        });
        cursor = end;
        idx++;
      }
      return blocks;
    },
    [epgMap, timelineStartMs, totalMinutes, nowMs]
  );

  const totalHeight = channels.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(channels.length, startIndex + visibleCount);

  useEffect(() => {
    if (pendingFocusRef.current) {
      const targetId = pendingFocusRef.current;
      pendingFocusRef.current = null;
      requestAnimationFrame(() => setFocus(targetId, { scroll: false }));
    }
  }, [startIndex, endIndex, setFocus]);

  // Focus first live cell on mount
  useEffect(() => {
    if (channels[0]) {
      const progs = getRowPrograms(channels[0]);
      const live = progs.find((p) => nowMs >= p.start && nowMs < p.end) || progs[0];
      if (live) {
        const t = window.setTimeout(() => setFocus(`epg-${channels[0].id}-${live.id}`), 80);
        return () => window.clearTimeout(t);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stepVerticalRow = useCallback(
    (targetRowIndex: number) => {
      if (targetRowIndex < 0 || targetRowIndex >= channels.length) return;
      const targetCh = channels[targetRowIndex];
      const el = scrollRef.current;
      if (el) {
        const rowTop = targetRowIndex * ROW_HEIGHT;
        const rowBottom = rowTop + ROW_HEIGHT;
        if (rowTop < el.scrollTop + 48) {
          const next = Math.max(0, rowTop - 48);
          el.scrollTop = next;
          setScrollTop(next);
        } else if (rowBottom > el.scrollTop + viewportHeight - 16) {
          const next = Math.max(0, rowBottom - viewportHeight + 24);
          el.scrollTop = next;
          setScrollTop(next);
        }
      }
      const progs = getRowPrograms(targetCh);
      const live = progs.find((p) => nowMs >= p.start && nowMs < p.end) || progs[0];
      if (live) {
        const targetId = `epg-${targetCh.id}-${live.id}`;
        pendingFocusRef.current = targetId;
        setFocus(targetId, { scroll: false });
      }
    },
    [channels, viewportHeight, getRowPrograms, nowMs, setFocus]
  );

  const visibleChannels = useMemo(
    () => channels.slice(startIndex, endIndex),
    [channels, startIndex, endIndex]
  );

  return (
    <div className="w-full h-full flex flex-col bg-obsidian p-4 space-y-4 overflow-hidden">
      {/* Top Program Inspector Banner */}
      <div className="brutal-panel p-4 shrink-0 flex items-center justify-between gap-6">
        {selectedInfo.channel && selectedInfo.program ? (
          <>
            <div className="flex items-center min-w-0 flex-1">
              <div className="mr-4">
                <ChannelLogoBadge channel={selectedInfo.channel} size="md" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center space-x-2 font-tv-mono text-xs">
                  <span className="bg-volt text-ink font-extrabold px-2 py-0.5">
                    CH {String(selectedInfo.channel.number).padStart(3, '0')}
                  </span>
                  <span className="text-cyan font-bold">{selectedInfo.channel.name}</span>
                  <span className="text-paper">
                    • {formatClockTime(selectedInfo.program.start)} – {formatClockTime(selectedInfo.program.end)}
                  </span>
                </div>
                <div className="font-tv-display text-xl md:text-2xl text-paper truncate mt-1">
                  {selectedInfo.program.title}
                </div>
                <div className="font-tv-mono text-xs md:text-sm text-muted truncate mt-0.5">
                  {selectedInfo.program.description}
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-3 shrink-0">
              <BrutalButton
                focusId="epg-jump-now"
                scope={scope}
                variant="default"
                onPress={() => {
                  if (scrollRef.current) {
                    scrollRef.current.scrollLeft = Math.max(0, nowOffsetPx - 240);
                  }
                }}
                className="px-4 py-2.5 text-sm"
              >
                ⌖ JUMP TO NOW
              </BrutalButton>
              <BrutalButton
                focusId="epg-watch-selected"
                scope={scope}
                variant="volt"
                onPress={() => {
                  if (selectedInfo.channel) onTuneChannel(selectedInfo.channel, true);
                }}
                className="px-5 py-2.5 text-sm"
              >
                ▶ WATCH LIVE
              </BrutalButton>
            </div>
          </>
        ) : (
          <div className="font-tv-mono text-muted">NO EPG DATA AVAILABLE</div>
        )}
      </div>

      {/* Main Horizontal + Virtualized Vertical EPG Grid */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 min-h-0 brutal-panel-dark overflow-auto relative"
      >
        <div
          style={{
            width: `${CHANNEL_COL_WIDTH + timelineWidthPx}px`,
            minHeight: `${totalHeight + 48}px`,
            position: 'relative',
          }}
        >
          {/* Sticky Timeline Header */}
          <div className="sticky top-0 z-30 h-12 bg-obsidian border-b-[3px] border-paper flex">
            <div
              style={{ width: `${CHANNEL_COL_WIDTH}px` }}
              className="sticky left-0 z-40 shrink-0 bg-obsidian border-r-[3px] border-paper px-4 flex items-center justify-between"
            >
              <span className="font-tv-display text-sm text-volt">EPG TIMELINE</span>
              <span className="font-tv-mono text-xs text-muted">
                {channels.length.toLocaleString()} CH
              </span>
            </div>

            <div className="relative flex-1 bg-panelAlt">
              {timeSlots.map((slot) => (
                <div
                  key={slot.ts}
                  style={{ left: `${slot.leftPx}px`, width: `${30 * PX_PER_MINUTE}px` }}
                  className="absolute top-0 bottom-0 border-r-2 border-gridline px-3 flex items-center font-tv-mono font-bold text-sm text-paper"
                >
                  {formatClockTime(slot.ts)}
                </div>
              ))}

              {/* NOW Marker Header Badge */}
              <div
                style={{ left: `${nowOffsetPx}px` }}
                className="absolute top-0 bottom-0 -translate-x-1/2 z-30 flex items-center pointer-events-none"
              >
                <span className="bg-volt text-ink font-tv-mono font-extrabold text-xs px-2 py-0.5 border-2 border-ink">
                  NOW {formatClockTime(nowMs)}
                </span>
              </div>
            </div>
          </div>

          {/* Sharp Vertical #CCFF00 NOW Marker Line spanning entire EPG grid */}
          <div
            style={{
              left: `${CHANNEL_COL_WIDTH + nowOffsetPx}px`,
              top: '48px',
              height: `${totalHeight}px`,
            }}
            className="absolute w-[4px] bg-volt z-20 pointer-events-none"
          />

          {/* Virtualized EPG Channel Rows */}
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            {visibleChannels.map((ch, idx) => {
              const rowIndex = startIndex + idx;
              const progs = getRowPrograms(ch);
              const isActive = ch.id === activeChannelId;

              return (
                <div
                  key={ch.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: `${ROW_HEIGHT}px`,
                    transform: `translate3d(0, ${rowIndex * ROW_HEIGHT}px, 0)`,
                  }}
                  className="flex border-b-2 border-gridline"
                >
                  {/* Sticky Left Channel Header */}
                  <div
                    style={{ width: `${CHANNEL_COL_WIDTH}px` }}
                    className={`sticky left-0 z-20 shrink-0 border-r-[3px] border-paper px-3 flex items-center ${
                      isActive ? 'bg-panel' : 'bg-obsidian'
                    }`}
                  >
                    <span className="font-tv-mono font-extrabold text-xs bg-panel border border-paper text-volt px-1.5 py-0.5 mr-2.5 shrink-0">
                      {String(ch.number).padStart(3, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-tv-display text-sm text-paper truncate">{ch.name}</div>
                      <div className="font-tv-mono text-[11px] text-muted truncate">{ch.group}</div>
                    </div>
                  </div>

                  {/* Horizontal Program Blocks */}
                  <div className="relative flex-1 bg-obsidian/70">
                    {progs.map((prog, pIdx) => {
                      const clampedStart = Math.max(prog.start, timelineStartMs);
                      const clampedEnd = Math.min(
                        prog.end,
                        timelineStartMs + totalMinutes * 60000
                      );
                      const leftPx = ((clampedStart - timelineStartMs) / 60000) * PX_PER_MINUTE;
                      const widthPx = ((clampedEnd - clampedStart) / 60000) * PX_PER_MINUTE;
                      const isLiveNow = nowMs >= prog.start && nowMs < prog.end;

                      return (
                        <EpgCell
                          key={prog.id}
                          focusId={`epg-${ch.id}-${prog.id}`}
                          scope={scope}
                          program={prog}
                          channel={ch}
                          leftPx={leftPx}
                          widthPx={widthPx}
                          isLiveNow={isLiveNow}
                          onFocusProgram={(c, p) => setSelectedInfo({ channel: c, program: p })}
                          onSelectChannel={(c) => onTuneChannel(c, true)}
                          onArrow={(dir) => {
                            if (dir === 'UP') {
                              if (rowIndex > 0) {
                                stepVerticalRow(rowIndex - 1);
                                return true;
                              }
                              return false;
                            }
                            if (dir === 'DOWN') {
                              if (rowIndex < channels.length - 1) {
                                stepVerticalRow(rowIndex + 1);
                                return true;
                              }
                              return true;
                            }
                            if (dir === 'LEFT' && pIdx > 0) {
                              return `epg-${ch.id}-${progs[pIdx - 1].id}`;
                            }
                            if (dir === 'RIGHT' && pIdx < progs.length - 1) {
                              return `epg-${ch.id}-${progs[pIdx + 1].id}`;
                            }
                            return false;
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
