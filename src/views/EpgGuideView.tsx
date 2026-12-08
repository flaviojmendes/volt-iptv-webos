import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AspectRatioMode, Channel, EpgProgram } from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import { buildCleanGroups, cleanGroupLabel } from '../utils/catalog';
import { smoothScrollTo } from '../utils/smoothScroll';
import { BrutalButton, ChannelLogoBadge, formatClockTime } from '../components/BrutalUI';
import { PlaybackStatus, VideoPlayer } from '../components/VideoPlayer';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface EpgGuideViewProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  activeChannelId: string | null;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  aspectRatio: AspectRatioMode;
  hasRealXmltv?: boolean;
  onTuneChannel: (channel: Channel, goFullscreen: boolean) => void;
  onToggleFavorite?: (channel: Channel) => void;
  onAddToMosaic?: (channel: Channel) => void;
  onOpenEpgSettings?: () => void;
  scope?: string;
}

const ROW_HEIGHT = 74;
const OVERSCAN = 2;
const PX_PER_MINUTE = 6.2;
const TOTAL_HOURS = 8;
const CHANNEL_COL_WIDTH = 282;

function formatMinsLeft(endMs: number, nowMs: number): string {
  const mins = Math.max(1, Math.round((endMs - nowMs) / 60_000));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m left` : `${h}h left`;
  }
  return `${mins}m left`;
}

interface EpgCellProps {
  focusId: string;
  scope: string;
  program: EpgProgram;
  channel: Channel;
  leftPx: number;
  widthPx: number;
  state: 'past' | 'live' | 'upcoming';
  progressPct: number;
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
    state,
    progressPct,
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

    const isLive = state === 'live';
    const isPast = state === 'past';

    return (
      <div
        {...focusProps}
        style={{
          position: 'absolute',
          left: `${leftPx}px`,
          top: '5px',
          bottom: '5px',
          width: `${Math.max(88, widthPx - 5)}px`,
        }}
        className={`tv-focusable px-3.5 py-2 border flex flex-col justify-between overflow-hidden ${
          isLive
            ? 'bg-[#17171E] border-[#323240]'
            : isPast
            ? 'bg-[#0A0A0D] border-[#18181E] opacity-50'
            : 'bg-[#101015] border-[#1E1E26]'
        }`}
      >
        {isLive && (
          <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-volt pointer-events-none" />
        )}

        <div className="flex items-center justify-between space-x-2">
          <span className="font-tv-display text-sm md:text-base text-paper focus-ink truncate leading-tight">
            {program.title}
          </span>
          {isLive && (
            <span className="bg-volt/15 border border-volt/50 text-volt focus-badge-invert font-tv-mono text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 shrink-0">
              Live
            </span>
          )}
        </div>

        <div className="flex items-center justify-between space-x-2 font-tv-mono text-[11px] text-muted focus-muted">
          <span className="truncate">
            {formatClockTime(program.start)} – {formatClockTime(program.end)}
          </span>
          {program.category && widthPx > 170 && (
            <span className="truncate opacity-70 hidden sm:inline">{program.category}</span>
          )}
        </div>

        {/* Live elapsed progress bar along bottom edge */}
        {isLive && (
          <div className="focus-progress-track absolute left-0 right-0 bottom-0 h-[3px] bg-[#262630] pointer-events-none">
            <div
              className="focus-progress-fill h-full bg-volt"
              style={{ width: `${Math.min(100, Math.max(2, Math.round(progressPct)))}%` }}
            />
          </div>
        )}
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
  favoritesSet,
  recentChannelIds,
  aspectRatio,
  hasRealXmltv = false,
  onTuneChannel,
  onToggleFavorite,
  onAddToMosaic,
  onOpenEpgSettings,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(460);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [previewStatus, setPreviewStatus] = useState<PlaybackStatus>('idle');

  const pendingFocusRef = useRef<string | null>(null);
  const lastRowBucketRef = useRef<number>(0);
  const focusedTimeMsRef = useRef<number>(nowMs);
  const infoTimerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);

  // Clean category index for Guide filtering
  const { groupCategories, groupByChannelId } = useMemo(() => {
    const { groups, groupByChannelId: map } = buildCleanGroups(channels, 'live');
    return { groupCategories: groups, groupByChannelId: map };
  }, [channels]);

  const filteredChannels = useMemo(() => {
    if (selectedCategory === 'ALL') return channels;
    if (selectedCategory === 'FAVORITES') {
      return channels.filter((c) => favoritesSet.has(c.id));
    }
    if (selectedCategory === 'RECENT') {
      const byId = new Map<string, Channel>();
      for (let i = 0; i < channels.length; i++) byId.set(channels[i].id, channels[i]);
      return recentChannelIds.map((id) => byId.get(id)).filter((c): c is Channel => Boolean(c));
    }
    return channels.filter((c) => groupByChannelId.get(c.id) === selectedCategory);
  }, [channels, selectedCategory, favoritesSet, recentChannelIds, groupByChannelId]);

  const timelineStartMs = useMemo(() => {
    const d = new Date(nowMs);
    d.setMinutes(0, 0, 0);
    return d.getTime() - 30 * 60 * 1000; // 30m past context, 7.5h ahead
  }, [Math.floor(nowMs / (30 * 60 * 1000))]);

  const totalMinutes = TOTAL_HOURS * 60;
  const timelineWidthPx = totalMinutes * PX_PER_MINUTE;
  const nowOffsetPx = Math.max(
    0,
    Math.min(timelineWidthPx, ((nowMs - timelineStartMs) / 60000) * PX_PER_MINUTE)
  );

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
    () =>
      filteredChannels.find((c) => c.id === activeChannelId) ||
      filteredChannels[0] ||
      channels[0] ||
      null,
    [filteredChannels, activeChannelId, channels]
  );

  const [selectedInfo, setSelectedInfo] = useState<{
    channel: Channel | null;
    program: EpgProgram | null;
  }>(() => ({
    channel: initialChannel,
    program: initialChannel ? getChannelNowNext(initialChannel, epgMap, nowMs).current : null,
  }));

  const [previewChannel, setPreviewChannel] = useState<Channel | null>(initialChannel);

  const handleFocusProgram = useCallback((ch: Channel, prog: EpgProgram) => {
    // Remember the focused time slot so pressing UP/DOWN preserves the time column!
    const midTime = Math.max(prog.start, Math.min(prog.end - 1, (prog.start + prog.end) / 2));
    focusedTimeMsRef.current = nowMs >= prog.start && nowMs < prog.end ? nowMs : midTime;

    // Debounce top inspector slightly (85ms) so rapid D-Pad scrolling runs at 0 extra React renders
    if (infoTimerRef.current !== null) window.clearTimeout(infoTimerRef.current);
    infoTimerRef.current = window.setTimeout(() => {
      startTransition(() => {
        setSelectedInfo({ channel: ch, program: prog });
      });
    }, 85);

    // Debounce Live PiP video preview (680ms) so scrolling never spawns/kills decoders
    if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(() => {
      setPreviewChannel((prev) => (prev?.id === ch.id ? prev : ch));
    }, 680);
  }, [nowMs]);

  useEffect(() => {
    return () => {
      if (infoTimerRef.current !== null) window.clearTimeout(infoTimerRef.current);
      if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight || 460);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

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

  // Jump cleanly to a specific timestamp along the timeline
  const scrollToTimestamp = useCallback(
    (targetMs: number, animate = true) => {
      const el = scrollRef.current;
      if (!el) return;
      focusedTimeMsRef.current = targetMs;
      const targetPx = Math.max(0, ((targetMs - timelineStartMs) / 60000) * PX_PER_MINUTE - 70);
      if (animate) {
        smoothScrollTo(el, { left: targetPx, durationMs: 220 });
      } else {
        el.scrollLeft = targetPx;
      }
    },
    [timelineStartMs]
  );

  // On mount or category switch: align timeline to NOW and scroll to active channel (or row 0)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || filteredChannels.length === 0) return;

    const targetRowIdx = Math.max(
      0,
      activeChannelId ? filteredChannels.findIndex((c) => c.id === activeChannelId) : 0
    );
    const targetCh = filteredChannels[targetRowIdx] || filteredChannels[0];
    const targetTop = Math.max(0, targetRowIdx * ROW_HEIGHT - 74);

    el.scrollTop = targetTop;
    setScrollTop(targetTop);
    scrollToTimestamp(nowMs, false);

    const progs = getRowPrograms(targetCh);
    const live = progs.find((p) => nowMs >= p.start && nowMs < p.end) || progs[0];
    if (live) {
      setSelectedInfo({ channel: targetCh, program: live });
      setPreviewChannel(targetCh);
      const targetId = `epg-${targetCh.id}-${live.id}`;
      pendingFocusRef.current = targetId;
      const t = window.setTimeout(() => setFocus(targetId, { scroll: false }), 70);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategory]);

  const totalHeight = filteredChannels.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(filteredChannels.length, startIndex + visibleCount);

  useEffect(() => {
    if (pendingFocusRef.current) {
      const targetId = pendingFocusRef.current;
      pendingFocusRef.current = null;
      requestAnimationFrame(() => setFocus(targetId, { scroll: false }));
    }
  }, [startIndex, endIndex, setFocus]);

  // Smooth 60fps vertical row stepping that PRESERVES the user's current time column!
  const stepVerticalRow = useCallback(
    (targetRowIndex: number) => {
      if (targetRowIndex < 0 || targetRowIndex >= filteredChannels.length) return;
      const targetCh = filteredChannels[targetRowIndex];
      const el = scrollRef.current;
      if (el) {
        const rowTop = targetRowIndex * ROW_HEIGHT;
        const rowBottom = rowTop + ROW_HEIGHT;
        const onRowUpdate = (top: number) => {
          const bucket = Math.floor(top / ROW_HEIGHT);
          if (bucket !== lastRowBucketRef.current) {
            lastRowBucketRef.current = bucket;
            setScrollTop(top);
          }
        };
        if (rowTop < el.scrollTop + 48) {
          smoothScrollTo(el, {
            top: Math.max(0, rowTop - 48),
            durationMs: 135,
            onUpdate: onRowUpdate,
          });
        } else if (rowBottom > el.scrollTop + viewportHeight - 16) {
          smoothScrollTo(el, {
            top: Math.max(0, rowBottom - viewportHeight + 24),
            durationMs: 135,
            onUpdate: onRowUpdate,
          });
        }
      }

      const progs = getRowPrograms(targetCh);
      const refTime = focusedTimeMsRef.current;
      const matched =
        progs.find((p) => refTime >= p.start && refTime < p.end) ||
        progs.find((p) => nowMs >= p.start && nowMs < p.end) ||
        progs[0];

      if (matched) {
        const targetId = `epg-${targetCh.id}-${matched.id}`;
        pendingFocusRef.current = targetId;
        setFocus(targetId, { scroll: false });
      }
    },
    [filteredChannels, viewportHeight, getRowPrograms, nowMs, setFocus]
  );

  const visibleChannels = useMemo(
    () => filteredChannels.slice(startIndex, endIndex),
    [filteredChannels, startIndex, endIndex]
  );

  // Primetime (today 20:00 local)
  const primetimeMs = useMemo(() => {
    const d = new Date(nowMs);
    d.setHours(20, 0, 0, 0);
    return Math.max(nowMs, d.getTime());
  }, [nowMs]);

  const inspCh = selectedInfo.channel;
  const inspProg = selectedInfo.program;
  const inspIsLive = Boolean(inspProg && nowMs >= inspProg.start && nowMs < inspProg.end);
  const inspIsPast = Boolean(inspProg && nowMs >= inspProg.end);
  const inspProgressPct =
    inspProg && inspIsLive
      ? Math.max(0, Math.min(100, ((nowMs - inspProg.start) / (inspProg.end - inspProg.start)) * 100))
      : 0;

  const categoryPills = useMemo(() => {
    const favCount = channels.filter((c) => favoritesSet.has(c.id)).length;
    const base = [
      { id: 'ALL', label: 'All Live', count: channels.length },
      ...(favCount > 0 ? [{ id: 'FAVORITES', label: '★ Favorites', count: favCount }] : []),
      ...(recentChannelIds.length > 0
        ? [{ id: 'RECENT', label: 'Recent', count: recentChannelIds.length }]
        : []),
    ];
    return [...base, ...groupCategories.slice(0, 18)];
  }, [channels, favoritesSet, recentChannelIds.length, groupCategories]);

  return (
    <div className="w-full h-full flex flex-col bg-[#09090B] overflow-hidden">
      {/* 1. CINEMATIC PROGRAM INSPECTOR + LIVE PREVIEW PiP (YouTube TV / Sky Style) */}
      <div className="px-4 lg:px-7 py-3.5 lg:py-4 border-b border-[#232329] bg-[#0C0C10] shrink-0 flex items-center justify-between space-x-6">
        {inspCh && inspProg ? (
          <>
            <div className="min-w-0 flex-1">
              {/* Channel + Timing Metadata Strip */}
              <div className="flex items-center flex-wrap space-x-2 font-tv-mono text-xs text-muted">
                <span className="text-volt font-bold">
                  CH {String(inspCh.number).padStart(3, '0')}
                </span>
                <span>·</span>
                <span className="text-paper font-medium truncate max-w-[220px]">{inspCh.name}</span>
                <span>·</span>
                <span className="truncate">{cleanGroupLabel(inspCh.group, 'live')}</span>
                <span>·</span>
                {inspIsLive ? (
                  <span className="bg-volt text-ink font-bold px-1.5 py-0.5 text-[10px] uppercase tracking-wider">
                    ● On Now · {formatMinsLeft(inspProg.end, nowMs)}
                  </span>
                ) : inspIsPast ? (
                  <span className="border border-[#2C2C35] text-muted px-1.5 py-0.5 text-[10px] uppercase">
                    Ended
                  </span>
                ) : (
                  <span className="border border-volt/40 text-volt px-1.5 py-0.5 text-[10px] uppercase">
                    Starts {formatClockTime(inspProg.start)}
                  </span>
                )}
              </div>

              {/* Program Title + Description */}
              <h1 className="font-tv-display text-xl sm:text-2xl lg:text-3xl text-paper truncate mt-1.5 leading-tight">
                {inspProg.title}
              </h1>
              <p className="text-xs sm:text-sm text-muted mt-1 line-clamp-2 max-w-3xl leading-relaxed">
                {inspProg.description}
              </p>

              {/* Progress Bar + Time Range + Quick Actions */}
              <div className="mt-3 flex flex-wrap items-center justify-between">
                <div className="flex items-center space-x-3 mr-4 mb-1">
                  <span className="font-tv-mono text-xs text-paper/90 shrink-0">
                    {formatClockTime(inspProg.start)} – {formatClockTime(inspProg.end)}
                  </span>
                  {inspIsLive && (
                    <div className="w-36 h-[3px] bg-[#232329] overflow-hidden shrink-0">
                      <div
                        className="h-full bg-volt"
                        style={{ width: `${Math.round(inspProgressPct)}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center space-x-2">
                  <BrutalButton
                    focusId="epg-watch-selected"
                    scope={scope}
                    variant="volt"
                    onPress={() => onTuneChannel(inspCh, true)}
                    className="px-4 py-1.5 text-xs"
                  >
                    ▶ Watch Now
                  </BrutalButton>
                  {onToggleFavorite && (
                    <BrutalButton
                      focusId="epg-fav-selected"
                      scope={scope}
                      variant={favoritesSet.has(inspCh.id) ? 'coral' : 'default'}
                      onPress={() => onToggleFavorite(inspCh)}
                      className="px-3.5 py-1.5 text-xs"
                    >
                      {favoritesSet.has(inspCh.id) ? '★ Saved' : '☆ Favorite'}
                    </BrutalButton>
                  )}
                  {onAddToMosaic && (
                    <BrutalButton
                      focusId="epg-mosaic-selected"
                      scope={scope}
                      variant="dark"
                      onPress={() => onAddToMosaic(inspCh)}
                      className="px-3.5 py-1.5 text-xs"
                    >
                      ⊞ Mosaic
                    </BrutalButton>
                  )}
                </div>
              </div>
            </div>

            {/* Right: 16:9 Live Preview Window (explicit size for LG webOS Chromium) */}
            <div
              onClick={() => onTuneChannel(previewChannel || inspCh, true)}
              className="hidden lg:block relative w-[264px] h-[148px] shrink-0 bg-black border border-[#2C2C35] overflow-hidden cursor-pointer hover:border-volt"
            >
              <VideoPlayer
                channel={previewChannel}
                aspectRatio={aspectRatio}
                muted={false}
                compact
                onStatusChange={(st) => setPreviewStatus(st)}
              />
              <div className="absolute top-2 left-2 z-20 pointer-events-none">
                <span className="bg-black/80 border border-white/15 text-paper font-tv-mono text-[10px] px-1.5 py-0.5 flex items-center">
                  <span className="w-1.5 h-1.5 bg-[#E11D48] inline-block mr-1 animate-hard-blink" />
                  {previewStatus === 'playing' ? 'LIVE' : previewStatus.toUpperCase()}
                </span>
              </div>
              <div className="absolute bottom-2 right-2 z-20 bg-black/80 text-volt font-tv-mono text-[10px] px-1.5 py-0.5 pointer-events-none">
                OK · Fullscreen
              </div>
            </div>
          </>
        ) : (
          <div className="font-tv-mono text-muted text-sm py-6">No guide data available</div>
        )}
      </div>

      {/* 2. CATEGORY FILTER BAR + TIME JUMP CONTROLS */}
      <div className="shrink-0 px-4 lg:px-7 py-2 border-b border-[#1D1D23] bg-[#0B0B0E] flex items-center justify-between space-x-4">
        <div className="no-scrollbar flex items-center space-x-1.5 overflow-x-auto flex-1 min-w-0">
          {categoryPills.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <BrutalButton
                key={`epg-cat-${cat.id}`}
                focusId={`epg-cat-${cat.id}`}
                scope={scope}
                group="epg-cats"
                variant={active ? 'volt' : 'dark'}
                onPress={() => setSelectedCategory(cat.id)}
                className="px-3 py-1 text-xs shrink-0"
              >
                <span>{cat.label}</span>
                <span className="font-tv-mono text-[10px] opacity-70 ml-1.5">
                  {cat.count}
                </span>
              </BrutalButton>
            );
          })}
        </div>

        <div className="hidden md:flex items-center space-x-1.5 shrink-0">
          <BrutalButton
            focusId="epg-jump-now"
            scope={scope}
            variant="volt"
            onPress={() => scrollToTimestamp(nowMs, true)}
            className="px-3 py-1 text-xs"
          >
            ● Now
          </BrutalButton>
          <BrutalButton
            focusId="epg-jump-1h"
            scope={scope}
            variant="dark"
            onPress={() => scrollToTimestamp(nowMs + 60 * 60_000, true)}
            className="px-2.5 py-1 text-xs"
          >
            +1h
          </BrutalButton>
          <BrutalButton
            focusId="epg-jump-2h"
            scope={scope}
            variant="dark"
            onPress={() => scrollToTimestamp(nowMs + 120 * 60_000, true)}
            className="px-2.5 py-1 text-xs"
          >
            +2h
          </BrutalButton>
          <BrutalButton
            focusId="epg-jump-prime"
            scope={scope}
            variant="dark"
            onPress={() => scrollToTimestamp(primetimeMs, true)}
            className="px-2.5 py-1 text-xs"
          >
            20:00
          </BrutalButton>
          {!hasRealXmltv && onOpenEpgSettings && (
            <BrutalButton
              focusId="epg-add-xmltv"
              scope={scope}
              variant="dark"
              onPress={onOpenEpgSettings}
              className="px-2.5 py-1 text-xs border-volt/40 text-volt"
            >
              + XMLTV
            </BrutalButton>
          )}
        </div>
      </div>

      {/* 3. VIRTUALIZED HORIZONTAL + VERTICAL EPG TIMELINE GRID */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          const bucket = Math.floor(top / ROW_HEIGHT);
          if (bucket !== lastRowBucketRef.current) {
            lastRowBucketRef.current = bucket;
            setScrollTop(top);
          }
        }}
        className="flex-1 min-h-0 overflow-auto relative bg-[#09090B]"
      >
        {filteredChannels.length === 0 ? (
          <div className="h-full flex items-center justify-center p-8 text-center">
            <div>
              <div className="font-tv-display text-lg text-paper">No channels in this category</div>
              <div className="font-tv-mono text-xs text-muted mt-1">
                Pick another category pill above to view live schedules.
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              width: `${CHANNEL_COL_WIDTH + timelineWidthPx}px`,
              minHeight: `${totalHeight + 44}px`,
              position: 'relative',
            }}
          >
            {/* Sticky Timeline Header */}
            <div className="sticky top-0 z-30 h-11 bg-[#0C0C10] border-b border-[#232329] flex">
              <div
                style={{ width: `${CHANNEL_COL_WIDTH}px` }}
                className="sticky left-0 z-40 shrink-0 bg-[#0C0C10] border-r border-[#232329] px-5 flex items-center justify-between"
              >
                <span className="font-tv-mono text-xs uppercase tracking-widest text-muted">
                  {hasRealXmltv ? '● XMLTV Guide' : 'Channels'}
                </span>
                <span className="font-tv-mono text-xs text-volt">
                  {filteredChannels.length.toLocaleString()}
                </span>
              </div>

              <div className="relative flex-1 bg-[#0C0C10]">
                {timeSlots.map((slot) => (
                  <div
                    key={slot.ts}
                    style={{ left: `${slot.leftPx}px`, width: `${30 * PX_PER_MINUTE}px` }}
                    className="absolute top-0 bottom-0 border-r border-[#1A1A22] px-3 flex items-center font-tv-mono text-xs text-muted"
                  >
                    {formatClockTime(slot.ts)}
                  </div>
                ))}

                <div
                  style={{ left: `${nowOffsetPx}px` }}
                  className="absolute top-0 bottom-0 -translate-x-1/2 z-30 flex items-center pointer-events-none"
                >
                  <span className="bg-volt text-ink font-tv-mono font-bold text-[11px] px-2 py-0.5">
                    {formatClockTime(nowMs)}
                  </span>
                </div>
              </div>
            </div>

            {/* Razor-sharp 2px #CCFF00 NOW Playhead Line */}
            <div
              style={{
                left: `${CHANNEL_COL_WIDTH + nowOffsetPx}px`,
                top: '44px',
                height: `${totalHeight}px`,
              }}
              className="absolute w-[2px] bg-volt/85 z-20 pointer-events-none"
            />

            {/* Virtualized EPG Channel Rows */}
            <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
              {visibleChannels.map((ch, idx) => {
                const rowIndex = startIndex + idx;
                const progs = getRowPrograms(ch);
                const isActive = ch.id === activeChannelId;
                const isInspected = inspCh?.id === ch.id;
                const isFav = favoritesSet.has(ch.id);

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
                    className="flex border-b border-[#18181E]"
                  >
                    {/* Sticky Left Channel Badge Column */}
                    <div
                      style={{ width: `${CHANNEL_COL_WIDTH}px` }}
                      onClick={() => onTuneChannel(ch, true)}
                      className={`sticky left-0 z-20 shrink-0 border-r border-[#232329] px-4 flex items-center cursor-pointer relative ${
                        isInspected
                          ? 'bg-[#17171F]'
                          : isActive
                          ? 'bg-[#131318]'
                          : 'bg-[#09090B]'
                      }`}
                    >
                      {(isInspected || isActive) && (
                        <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-volt pointer-events-none" />
                      )}
                      <span className="font-tv-mono text-xs text-[#666672] w-8 shrink-0">
                        {String(ch.number).padStart(3, '0')}
                      </span>
                      <div className="mr-3 shrink-0">
                        <ChannelLogoBadge channel={ch} size="sm" />
                      </div>
                      <div className="min-w-0 flex-1 pr-2">
                        <div className="font-tv-display text-sm text-paper truncate">{ch.name}</div>
                        <div className="font-tv-mono text-[10px] text-muted truncate">
                          {cleanGroupLabel(ch.group, 'live')}
                        </div>
                      </div>
                      <div className="flex items-center space-x-1.5 shrink-0">
                        {isFav && <span className="font-tv-mono text-xs text-volt">★</span>}
                        {isActive && <span className="w-2 h-2 bg-[#E11D48] inline-block" />}
                      </div>
                    </div>

                    {/* Timeline Program Cells */}
                    <div className="relative flex-1 bg-[#09090B]">
                      {progs.map((prog, pIdx) => {
                        const clampedStart = Math.max(prog.start, timelineStartMs);
                        const clampedEnd = Math.min(
                          prog.end,
                          timelineStartMs + totalMinutes * 60000
                        );
                        const leftPx = ((clampedStart - timelineStartMs) / 60000) * PX_PER_MINUTE;
                        const widthPx = ((clampedEnd - clampedStart) / 60000) * PX_PER_MINUTE;
                        const state: 'past' | 'live' | 'upcoming' =
                          nowMs >= prog.start && nowMs < prog.end
                            ? 'live'
                            : nowMs >= prog.end
                            ? 'past'
                            : 'upcoming';
                        const progressPct =
                          state === 'live'
                            ? ((nowMs - prog.start) / Math.max(1, prog.end - prog.start)) * 100
                            : 0;

                        return (
                          <EpgCell
                            key={prog.id}
                            focusId={`epg-${ch.id}-${prog.id}`}
                            scope={scope}
                            program={prog}
                            channel={ch}
                            leftPx={leftPx}
                            widthPx={widthPx}
                            state={state}
                            progressPct={progressPct}
                            onFocusProgram={handleFocusProgram}
                            onSelectChannel={(c) => onTuneChannel(c, true)}
                            onArrow={(dir) => {
                              if (dir === 'UP') {
                                if (rowIndex > 0) {
                                  stepVerticalRow(rowIndex - 1);
                                  return true;
                                }
                                return `epg-cat-${selectedCategory}`;
                              }
                              if (dir === 'DOWN') {
                                if (rowIndex < filteredChannels.length - 1) {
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
        )}
      </div>
    </div>
  );
};
