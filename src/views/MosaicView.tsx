import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AspectRatioMode, Channel, EpgProgram } from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import { buildCleanGroups, normalizeText } from '../utils/catalog';
import { BrutalButton, ChannelLogoBadge } from '../components/BrutalUI';
import { PlaybackStatus, VideoPlayer, VideoPlayerHandle } from '../components/VideoPlayer';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

export type MosaicLayout = '2x2' | '2x1';
export type MosaicStreamMode = 'focus' | 'multi';

const LS_MOSAIC_SLOTS = 'volt_mosaic_slots_v1';
const LS_MOSAIC_LAYOUT = 'volt_mosaic_layout_v1';
const LS_MOSAIC_STREAM_MODE = 'volt_mosaic_stream_mode_v1';

export function loadSavedMosaicSlotIds(): string[] {
  try {
    const raw = localStorage.getItem(LS_MOSAIC_SLOTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 4) : [];
  } catch {
    return [];
  }
}

export function saveMosaicSlotIds(ids: string[]): void {
  try {
    localStorage.setItem(LS_MOSAIC_SLOTS, JSON.stringify(ids.slice(0, 4)));
  } catch {
    // ignore storage errors
  }
}

function loadSavedLayout(): MosaicLayout {
  try {
    const val = localStorage.getItem(LS_MOSAIC_LAYOUT);
    return val === '2x1' ? '2x1' : '2x2';
  } catch {
    return '2x2';
  }
}

function loadSavedStreamMode(): MosaicStreamMode {
  try {
    const val = localStorage.getItem(LS_MOSAIC_STREAM_MODE);
    return val === 'multi' ? 'multi' : 'focus';
  } catch {
    return 'focus';
  }
}

interface MosaicViewProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  aspectRatio: AspectRatioMode;
  slotIds: string[];
  onChangeSlotIds: (nextIds: string[]) => void;
  onWatchFullscreen: (channel: Channel) => void;
  pickerOpen: boolean;
  onSetPickerOpen: (open: boolean) => void;
  scope?: string;
}

interface MosaicTileProps {
  slotIndex: number;
  layout: MosaicLayout;
  streamMode: MosaicStreamMode;
  channel: Channel | null;
  epgTitle: string;
  epgNextTitle: string;
  epgProgressPct: number;
  aspectRatio: AspectRatioMode;
  isAudioActive: boolean;
  scope: string;
  playerRef: React.RefObject<VideoPlayerHandle>;
  onFocusSlot: (index: number) => void;
  onWatchFullscreen: (channel: Channel) => void;
  onOpenPickerForSlot: (index: number) => void;
  onArrow: (dir: Direction) => boolean | string | void;
}

const MosaicTile: React.FC<MosaicTileProps> = React.memo(
  ({
    slotIndex,
    streamMode,
    channel,
    epgTitle,
    epgNextTitle,
    epgProgressPct,
    aspectRatio,
    isAudioActive,
    scope,
    playerRef,
    onFocusSlot,
    onWatchFullscreen,
    onOpenPickerForSlot,
    onArrow,
  }) => {
    const [status, setStatus] = useState<PlaybackStatus>('idle');
    const shouldMountVideo = Boolean(channel) && (streamMode === 'multi' || isAudioActive);

    const { focusProps } = useFocusable({
      id: `mosaic-slot-${slotIndex}`,
      scope,
      group: 'mosaic-grid',
      onFocus: () => onFocusSlot(slotIndex),
      onEnter: () => {
        if (channel) onWatchFullscreen(channel);
        else onOpenPickerForSlot(slotIndex);
      },
      onArrow,
    });

    return (
      <div
        {...focusProps}
        onClick={() => {
          onFocusSlot(slotIndex);
        }}
        onDoubleClick={() => {
          if (channel) onWatchFullscreen(channel);
        }}
        className={`tv-focusable-frame tv-focusable-static relative w-full h-full bg-[#0C0C10] overflow-hidden border-2 transition-colors ${
          isAudioActive ? 'border-volt z-10' : 'border-[#232329]'
        }`}
      >
        {shouldMountVideo && channel ? (
          <VideoPlayer
            ref={playerRef}
            channel={channel}
            aspectRatio={aspectRatio}
            muted={!isAudioActive}
            compact
            hideMutedBadge
            onStatusChange={(st) => setStatus(st)}
          />
        ) : channel ? (
          /* Standby Broadcast Wall Tile (never turns black on 1-decoder TVs / 1-connection IPTV!) */
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#14141C] via-[#0E0E13] to-[#09090B]">
            <div className="mb-3">
              <ChannelLogoBadge channel={channel} size="lg" />
            </div>
            <div className="font-tv-mono text-[11px] text-volt/90 uppercase tracking-widest">
              CH {String(channel.number).padStart(3, '0')} · {channel.group}
            </div>
            <div className="font-tv-display text-lg sm:text-xl text-paper mt-1 max-w-sm truncate">
              {channel.name}
            </div>
            <div className="font-tv-mono text-xs text-muted mt-1.5 max-w-sm truncate">
              {epgTitle}
            </div>
            <div className="mt-3 w-48 h-[3px] bg-[#232329] overflow-hidden">
              <div
                className="h-full bg-volt/70"
                style={{ width: `${Math.round(epgProgressPct)}%` }}
              />
            </div>
            <div className="font-tv-mono text-[10px] text-[#666672] mt-2 truncate max-w-xs">
              Next: {epgNextTitle}
            </div>
            <div className="mt-3 px-2.5 py-1 border border-[#26262E] bg-[#111114] font-tv-mono text-[10px] text-muted uppercase tracking-wider">
              Move focus here to watch live
            </div>
          </div>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#0C0C0F] p-4 text-center">
            <div className="font-tv-mono text-xs text-muted uppercase tracking-widest">
              Slot {slotIndex + 1} Empty
            </div>
            <div className="font-tv-display text-sm text-paper mt-1">
              Press OK to choose a channel
            </div>
          </div>
        )}

        {/* Top-Left Audio Focus Badge */}
        <div className="absolute top-2.5 left-2.5 z-20 flex items-center space-x-1.5 pointer-events-none">
          <span className="bg-black/85 border border-white/15 text-paper font-tv-mono text-[10px] px-2 py-0.5">
            #{slotIndex + 1}
          </span>
          {isAudioActive ? (
            <span className="bg-volt text-ink font-tv-mono font-bold text-[10px] uppercase tracking-wider px-2 py-0.5 flex items-center">
              <span className="w-1.5 h-1.5 bg-[#E11D48] inline-block mr-1.5 animate-hard-blink" />
              🔊 LIVE AUDIO
            </span>
          ) : (
            <span className="bg-black/80 border border-white/10 text-muted font-tv-mono text-[10px] uppercase px-2 py-0.5">
              {streamMode === 'multi' ? '🔇 MUTED' : '○ STANDBY'}
            </span>
          )}
          {shouldMountVideo && channel && status !== 'playing' && status !== 'idle' && (
            <span className="bg-black/80 border border-white/10 text-muted font-tv-mono text-[10px] uppercase px-2 py-0.5">
              {status}
            </span>
          )}
        </div>

        {/* Top-Right Quick Swap & Fullscreen Buttons */}
        <div className="absolute top-2.5 right-2.5 z-20 flex items-center space-x-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFocusSlot(slotIndex);
              onOpenPickerForSlot(slotIndex);
            }}
            className="bg-black/85 border border-white/20 hover:border-volt text-paper hover:text-volt font-tv-mono text-[10px] px-2 py-0.5 cursor-pointer"
          >
            ⇄ Swap
          </button>
          {channel && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onWatchFullscreen(channel);
              }}
              className="bg-black/85 border border-white/20 hover:border-volt text-paper hover:text-volt font-tv-mono text-[10px] px-2 py-0.5 cursor-pointer"
            >
              ⤢ Full
            </button>
          )}
        </div>

        {/* Bottom Editorial Channel Strip (shown over active video) */}
        {channel && shouldMountVideo && (
          <div
            className={`absolute inset-x-0 bottom-0 z-20 px-3 py-2 bg-gradient-to-t from-black/95 via-black/75 to-transparent flex items-center justify-between pointer-events-none ${
              isAudioActive ? 'opacity-100' : 'opacity-80'
            }`}
          >
            <div className="min-w-0 flex-1 pr-3">
              <div className="flex items-center space-x-2">
                <span className="font-tv-mono text-[11px] text-volt font-semibold shrink-0">
                  {String(channel.number).padStart(3, '0')}
                </span>
                <span className="font-tv-display text-sm sm:text-base text-paper truncate">
                  {channel.name}
                </span>
              </div>
              <div className="font-tv-mono text-[10px] text-muted truncate mt-0.5">
                {epgTitle}
              </div>
            </div>
            {isAudioActive && (
              <span className="font-tv-mono text-[10px] text-volt uppercase tracking-wider shrink-0">
                OK · Fullscreen
              </span>
            )}
          </div>
        )}
      </div>
    );
  }
);

MosaicTile.displayName = 'MosaicTile';

export const MosaicView: React.FC<MosaicViewProps> = ({
  channels,
  epgMap,
  nowMs,
  favoritesSet,
  recentChannelIds,
  aspectRatio,
  slotIds,
  onChangeSlotIds,
  onWatchFullscreen,
  pickerOpen,
  onSetPickerOpen,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [layout, setLayout] = useState<MosaicLayout>(() => loadSavedLayout());
  const [streamMode, setStreamMode] = useState<MosaicStreamMode>(() => loadSavedStreamMode());
  const [focusedSlot, setFocusedSlot] = useState<number>(0);
  const [pickerGroup, setPickerGroup] = useState<string>('ALL');
  const [pickerQuery, setPickerQuery] = useState<string>('');

  const slotRef0 = useRef<VideoPlayerHandle | null>(null);
  const slotRef1 = useRef<VideoPlayerHandle | null>(null);
  const slotRef2 = useRef<VideoPlayerHandle | null>(null);
  const slotRef3 = useRef<VideoPlayerHandle | null>(null);
  const slotRefs = [slotRef0, slotRef1, slotRef2, slotRef3];

  const slotCount = layout === '2x1' ? 2 : 4;

  // Build channel lookup & groups once per live channel list
  const { channelById, groupCategories, groupByChannelId } = useMemo(() => {
    const byId = new Map<string, Channel>();
    for (let i = 0; i < channels.length; i++) byId.set(channels[i].id, channels[i]);
    const { groups, groupByChannelId: map } = buildCleanGroups(channels, 'live');
    return { channelById: byId, groupCategories: groups, groupByChannelId: map };
  }, [channels]);

  // Resolve up to 4 active channels cleanly (auto-fill empty slots from Favorites -> Recent -> Top Live)
  const resolvedSlots = useMemo<Array<Channel | null>>(() => {
    const out: Array<Channel | null> = [null, null, null, null];
    const usedIds = new Set<string>();

    for (let i = 0; i < 4; i++) {
      const id = slotIds[i];
      if (id) {
        const ch = channelById.get(id);
        if (ch) {
          out[i] = ch;
          usedIds.add(ch.id);
        }
      }
    }

    const fallbackPool: Channel[] = [];
    favoritesSet.forEach((id) => {
      const ch = channelById.get(id);
      if (ch && !usedIds.has(ch.id)) fallbackPool.push(ch);
    });
    for (let i = 0; i < recentChannelIds.length; i++) {
      const ch = channelById.get(recentChannelIds[i]);
      if (ch && !usedIds.has(ch.id) && !fallbackPool.some((x) => x.id === ch.id)) {
        fallbackPool.push(ch);
      }
    }
    for (let i = 0; i < channels.length && fallbackPool.length < 12; i++) {
      const ch = channels[i];
      if (!usedIds.has(ch.id) && !fallbackPool.some((x) => x.id === ch.id)) {
        fallbackPool.push(ch);
      }
    }

    let fbIdx = 0;
    for (let i = 0; i < 4; i++) {
      if (!out[i] && fbIdx < fallbackPool.length) {
        out[i] = fallbackPool[fbIdx++];
      }
    }
    return out;
  }, [slotIds, channelById, favoritesSet, recentChannelIds, channels]);

  // Keep focusedSlot within current layout bounds
  useEffect(() => {
    if (focusedSlot >= slotCount) {
      setFocusedSlot(0);
    }
  }, [focusedSlot, slotCount]);

  // Auto-focus Slot 0 on mount so audio starts cleanly on Slot 1
  useEffect(() => {
    const t = window.setTimeout(() => {
      setFocus('mosaic-slot-0', { scroll: false });
    }, 60);
    return () => window.clearTimeout(t);
  }, [setFocus]);

  // Focus first picker item when Channel Picker opens
  useEffect(() => {
    if (pickerOpen) {
      const t = window.setTimeout(() => {
        setFocus('mosaic-picker-close', { scroll: false });
      }, 50);
      return () => window.clearTimeout(t);
    }
  }, [pickerOpen, setFocus]);

  const handleSetLayout = (next: MosaicLayout) => {
    setLayout(next);
    try {
      localStorage.setItem(LS_MOSAIC_LAYOUT, next);
    } catch {
      // ignore
    }
  };

  const handleToggleStreamMode = () => {
    const next: MosaicStreamMode = streamMode === 'focus' ? 'multi' : 'focus';
    setStreamMode(next);
    try {
      localStorage.setItem(LS_MOSAIC_STREAM_MODE, next);
    } catch {
      // ignore
    }
  };

  const handleAssignChannelToSlot = useCallback(
    (ch: Channel) => {
      const next = resolvedSlots.map((c) => c?.id || '');
      next[focusedSlot] = ch.id;
      onChangeSlotIds(next);
      onSetPickerOpen(false);
      window.setTimeout(() => {
        setFocus(`mosaic-slot-${focusedSlot}`, { scroll: false });
      }, 40);
    },
    [resolvedSlots, focusedSlot, onChangeSlotIds, onSetPickerOpen, setFocus]
  );

  const pickerChannels = useMemo(() => {
    if (!pickerOpen) return [] as Channel[];
    let base: Channel[];
    if (pickerGroup === 'FAVORITES') {
      base = channels.filter((c) => favoritesSet.has(c.id));
    } else if (pickerGroup === 'ALL') {
      base = channels;
    } else {
      base = channels.filter((c) => groupByChannelId.get(c.id) === pickerGroup);
    }

    const q = normalizeText(pickerQuery);
    if (!q) return base.slice(0, 60);

    const matched: Channel[] = [];
    for (let i = 0; i < base.length && matched.length < 60; i++) {
      if (normalizeText(base[i].name).includes(q)) {
        matched.push(base[i]);
      }
    }
    return matched;
  }, [pickerOpen, pickerGroup, pickerQuery, channels, favoritesSet, groupByChannelId]);

  const handleTileArrow = useCallback(
    (idx: number, dir: Direction): boolean | string | void => {
      if (layout === '2x1') {
        if (dir === 'LEFT') return idx === 1 ? 'mosaic-slot-0' : true;
        if (dir === 'RIGHT') return idx === 0 ? 'mosaic-slot-1' : true;
        if (dir === 'UP') return 'mosaic-btn-swap';
        if (dir === 'DOWN') return true;
        return false;
      }
      // 2x2 Quad deterministic navigation
      if (dir === 'LEFT') {
        if (idx === 1) return 'mosaic-slot-0';
        if (idx === 3) return 'mosaic-slot-2';
        return true;
      }
      if (dir === 'RIGHT') {
        if (idx === 0) return 'mosaic-slot-1';
        if (idx === 2) return 'mosaic-slot-3';
        return true;
      }
      if (dir === 'UP') {
        if (idx === 2) return 'mosaic-slot-0';
        if (idx === 3) return 'mosaic-slot-1';
        return 'mosaic-btn-swap';
      }
      if (dir === 'DOWN') {
        if (idx === 0) return 'mosaic-slot-2';
        if (idx === 1) return 'mosaic-slot-3';
        return true;
      }
      return false;
    },
    [layout]
  );

  const activeSlotChannel = resolvedSlots[focusedSlot] || null;

  return (
    <div className="w-full h-full flex flex-col bg-[#09090B] overflow-hidden relative">
      {/* Compact Multiview Control Header */}
      <div className="shrink-0 h-12 px-4 lg:px-7 border-b border-[#1D1D23] bg-[#0B0B0E] flex items-center justify-between">
        <div className="flex items-center space-x-3 min-w-0 pr-3">
          <span className="font-tv-mono text-xs text-volt uppercase tracking-widest shrink-0">
            ⊞ Multiview Mosaic
          </span>
          <span className="h-3.5 w-px bg-[#26262E] shrink-0" />
          <span className="font-tv-mono text-xs text-muted truncate">
            🔊 Audio on Slot #{focusedSlot + 1}
            {activeSlotChannel ? ` · ${activeSlotChannel.name}` : ''}
          </span>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <BrutalButton
            focusId="mosaic-btn-2x2"
            scope={scope}
            variant={layout === '2x2' ? 'volt' : 'dark'}
            onPress={() => handleSetLayout('2x2')}
            className="px-3 py-1 text-xs"
          >
            2×2 Quad
          </BrutalButton>
          <BrutalButton
            focusId="mosaic-btn-2x1"
            scope={scope}
            variant={layout === '2x1' ? 'volt' : 'dark'}
            onPress={() => handleSetLayout('2x1')}
            className="px-3 py-1 text-xs"
          >
            2×1 Dual
          </BrutalButton>
          <BrutalButton
            focusId="mosaic-btn-mode"
            scope={scope}
            variant={streamMode === 'multi' ? 'coral' : 'dark'}
            onPress={handleToggleStreamMode}
            className="px-3 py-1 text-xs"
          >
            {streamMode === 'focus' ? '1-Conn Focus Mode' : 'Multi-Stream (2+ Conn)'}
          </BrutalButton>
          <BrutalButton
            focusId="mosaic-btn-swap"
            scope={scope}
            variant="default"
            onPress={() => onSetPickerOpen(true)}
            className="px-3.5 py-1 text-xs"
          >
            ⇄ Change Slot #{focusedSlot + 1}
          </BrutalButton>
          <BrutalButton
            focusId="mosaic-btn-reload"
            scope={scope}
            variant="dark"
            onPress={() => slotRefs[focusedSlot]?.current?.retry()}
            className="px-3 py-1 text-xs"
          >
            ↻ Reload
          </BrutalButton>
          {activeSlotChannel && (
            <BrutalButton
              focusId="mosaic-btn-full"
              scope={scope}
              variant="volt"
              onPress={() => onWatchFullscreen(activeSlotChannel)}
              className="px-3.5 py-1 text-xs"
            >
              ⤢ Fullscreen
            </BrutalButton>
          )}
        </div>
      </div>

      {/* Full-Bleed Multiview Video Grid (2x2 or 2x1) */}
      <div
        className={`flex-1 min-h-0 p-2 bg-black grid ${
          layout === '2x1' ? 'grid-cols-2 grid-rows-1' : 'grid-cols-2 grid-rows-2'
        } gap-2`}
      >
        {Array.from({ length: slotCount }, (_, idx) => {
          const ch = resolvedSlots[idx];
          const epg = ch ? getChannelNowNext(ch, epgMap, nowMs) : null;
          return (
            <MosaicTile
              key={`slot-${idx}`}
              slotIndex={idx}
              layout={layout}
              streamMode={streamMode}
              channel={ch}
              epgTitle={epg ? epg.current.title : 'Live Broadcast'}
              epgNextTitle={epg ? epg.next.title : 'Scheduled Program'}
              epgProgressPct={epg ? epg.progressPct : 0}
              aspectRatio={aspectRatio}
              isAudioActive={focusedSlot === idx}
              scope={scope}
              playerRef={slotRefs[idx]}
              onFocusSlot={setFocusedSlot}
              onWatchFullscreen={onWatchFullscreen}
              onOpenPickerForSlot={(sIdx) => {
                setFocusedSlot(sIdx);
                onSetPickerOpen(true);
              }}
              onArrow={(dir) => handleTileArrow(idx, dir)}
            />
          );
        })}
      </div>

      {/* CHANNEL PICKER MODAL FOR SWAPPING ANY MOSAIC SLOT */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-3xl h-[82vh] bg-[#111114] border border-volt flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#232329] flex items-center justify-between shrink-0">
              <div>
                <div className="font-tv-mono text-[10px] text-volt uppercase tracking-widest">
                  Mosaic Slot #{focusedSlot + 1}
                </div>
                <h2 className="font-tv-display text-xl text-paper">Choose Live Channel</h2>
              </div>
              <BrutalButton
                focusId="mosaic-picker-close"
                scope="mosaic-picker"
                variant="volt"
                onPress={() => onSetPickerOpen(false)}
                className="px-4 py-1.5 text-xs"
              >
                ✕ Close (BACK)
              </BrutalButton>
            </div>

            {/* Filter Input + Category Chips */}
            <div className="px-6 py-3 border-b border-[#1D1D23] bg-[#0B0B0E] space-y-2.5 shrink-0">
              <input
                type="text"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Filter channels by name..."
                className="w-full bg-[#09090B] border border-[#2C2C35] px-3.5 py-2 font-tv-mono text-sm text-paper placeholder:text-[#52525B] outline-none"
              />
              <div className="no-scrollbar flex items-center space-x-1.5 overflow-x-auto">
                {[
                  { id: 'ALL', label: 'All Live' },
                  { id: 'FAVORITES', label: '★ Favorites' },
                  ...groupCategories.slice(0, 14).map((g) => ({ id: g.id, label: g.label })),
                ].map((g) => (
                  <BrutalButton
                    key={`mp-g-${g.id}`}
                    focusId={`mp-grp-${g.id}`}
                    scope="mosaic-picker"
                    variant={pickerGroup === g.id ? 'volt' : 'dark'}
                    onPress={() => setPickerGroup(g.id)}
                    className="px-3 py-1 text-xs shrink-0"
                  >
                    {g.label}
                  </BrutalButton>
                ))}
              </div>
            </div>

            {/* Selectable Channel Grid */}
            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 sm:grid-cols-2 gap-2 content-start">
              {pickerChannels.map((ch) => (
                <BrutalButton
                  key={`mp-ch-${ch.id}`}
                  focusId={`mp-ch-${ch.id}`}
                  scope="mosaic-picker"
                  variant="default"
                  onPress={() => handleAssignChannelToSlot(ch)}
                  className="w-full p-3 flex items-center justify-between text-left"
                >
                  <div className="flex items-center min-w-0 flex-1 pr-2">
                    <div className="mr-3 shrink-0">
                      <ChannelLogoBadge channel={ch} size="sm" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-tv-display text-sm text-paper focus-ink truncate">
                        {ch.name}
                      </div>
                      <div className="font-tv-mono text-[10px] text-muted focus-muted truncate">
                        CH {String(ch.number).padStart(3, '0')} · {ch.group}
                      </div>
                    </div>
                  </div>
                  <span className="font-tv-mono text-[10px] text-volt focus-ink uppercase shrink-0">
                    Pick
                  </span>
                </BrutalButton>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
