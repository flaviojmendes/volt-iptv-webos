import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AspectRatioMode,
  Channel,
  ChannelVariant,
  EpgProgram,
  PlayerTrack,
  StreamTelemetry,
} from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import { BrutalButton, ChannelLogoBadge, formatClockTime } from '../components/BrutalUI';
import { LiveClock } from '../components/Overlays';
import { formatPlaybackTime } from '../storage/db';
import { PlaybackStatus, VideoPlayer, VideoPlayerHandle } from '../components/VideoPlayer';
import { useSpatialNavigation } from '../navigation/SpatialNavigation';

export interface NextEpisodeInfo {
  channel: Channel;
  episodeLabel: string;
  title: string;
  stillUrl?: string;
  synopsis?: string;
}

export type SleepTimerMode = 'off' | '15m' | '30m' | '60m' | 'end_of_ep';

const SLEEP_CYCLE: SleepTimerMode[] = ['off', '15m', '30m', '60m', 'end_of_ep'];

interface FullscreenPlayerViewProps {
  channel: Channel;
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  isFavorite: boolean;
  aspectRatio: AspectRatioMode;
  osdVisible: boolean;
  playerRef: React.RefObject<VideoPlayerHandle>;
  initialPositionSec?: number;
  preferredAudioLang?: string | null;
  preferredSubtitleLang?: string | null;
  variants?: ChannelVariant[];
  hasPreviousChannel?: boolean;
  nextEpisode?: NextEpisodeInfo | null;
  onSwitchVariant?: (variantChannel: Channel) => void;
  onAutoFallbackNeeded?: (failedChannel: Channel) => boolean;
  onPreviousChannel?: () => void;
  onPlayNextEpisode?: (nextChannel: Channel) => void;
  onMinimizeToMiniPlayer?: () => void;
  onOpenMosaicWithChannel?: (channel: Channel) => void;
  onProgressSave?: (channel: Channel, positionSec: number, durationSec: number) => void;
  onResumed?: (positionSec: number) => void;
  onToggleFavorite: () => void;
  onOpenEpg: () => void;
  onCycleAspectRatio: () => void;
  onOpenAudioModal: () => void;
  onMinimizeToGuide: () => void;
  onChannelStep: (delta: 1 | -1) => void;
  onTelemetryChange: (t: StreamTelemetry) => void;
  onTracksChange: (a: PlayerTrack[], s: PlayerTrack[]) => void;
  onSleepTriggered?: () => void;
  scope?: string;
}

const OLED_SCREENSAVER_DELAY_MS = 5 * 60 * 1000; // 5 minutes paused -> pure black OLED saver

export const FullscreenPlayerView: React.FC<FullscreenPlayerViewProps> = ({
  channel,
  epgMap,
  nowMs,
  isFavorite,
  aspectRatio,
  osdVisible,
  playerRef,
  initialPositionSec = 0,
  preferredAudioLang = null,
  preferredSubtitleLang = null,
  variants = [],
  hasPreviousChannel = false,
  nextEpisode = null,
  onSwitchVariant,
  onAutoFallbackNeeded,
  onPreviousChannel,
  onPlayNextEpisode,
  onMinimizeToMiniPlayer,
  onOpenMosaicWithChannel,
  onProgressSave,
  onResumed,
  onToggleFavorite,
  onOpenEpg,
  onCycleAspectRatio,
  onOpenAudioModal,
  onMinimizeToGuide,
  onChannelStep,
  onTelemetryChange,
  onTracksChange,
  onSleepTriggered,
  scope = 'fullscreen',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [status, setStatus] = useState<PlaybackStatus>('loading');
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [vodPos, setVodPos] = useState<{ pos: number; dur: number }>({
    pos: initialPositionSec,
    dur: 0,
  });

  // Next Episode Auto-Play Overlay (Binge Mode)
  const [nextEpDismissed, setNextEpDismissed] = useState<boolean>(false);
  const [nextEpVisible, setNextEpVisible] = useState<boolean>(false);
  const [nextEpCountdown, setNextEpCountdown] = useState<number>(10);

  // Sleep Timer State
  const [sleepMode, setSleepMode] = useState<SleepTimerMode>('off');
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepMinsLeft, setSleepMinsLeft] = useState<number>(0);

  // OLED Burn-In Guard Screensaver when paused for 5+ min
  const [oledSaverActive, setOledSaverActive] = useState<boolean>(false);
  const oledTimerRef = useRef<number | null>(null);

  const isVod = channel.kind === 'movie' || channel.kind === 'series';
  const [telemetry, setTelemetry] = useState<StreamTelemetry>({
    protocol: channel.format === 'mp4' ? 'MP4' : 'HLS',
    width: 1920,
    height: 1080,
    fps: 60,
    bitrateKbps: 0,
    audioCodec: 'AAC',
    videoCodec: 'H.264',
  });

  const epg = useMemo(() => getChannelNowNext(channel, epgMap, nowMs), [channel, epgMap, nowMs]);
  const prevOsdRef = useRef(osdVisible);

  // Reset per-episode overlays when active channel changes
  useEffect(() => {
    setNextEpDismissed(false);
    setNextEpVisible(false);
    setNextEpCountdown(10);
    setOledSaverActive(false);
    setVodPos({ pos: initialPositionSec, dur: 0 });
  }, [channel.id, initialPositionSec]);

  useEffect(() => {
    if (osdVisible && !prevOsdRef.current) {
      window.setTimeout(() => setFocus('osd-btn-channels', { scroll: false }), 30);
    }
    prevOsdRef.current = osdVisible;
  }, [osdVisible, setFocus]);

  useEffect(() => {
    window.setTimeout(() => setFocus('osd-btn-channels', { scroll: false }), 50);
  }, [setFocus]);

  // Trigger Next Episode Auto-Play in final 25s or when episode ends
  const handleTimeTick = useCallback(
    (pos: number, dur: number) => {
      setVodPos({ pos, dur });
      if (
        channel.kind === 'series' &&
        nextEpisode &&
        !nextEpDismissed &&
        !nextEpVisible &&
        dur > 90 &&
        dur - pos <= 25 &&
        sleepMode !== 'end_of_ep'
      ) {
        setNextEpVisible(true);
        setNextEpCountdown(10);
      }
    },
    [channel.kind, nextEpisode, nextEpDismissed, nextEpVisible, sleepMode]
  );

  // Handle episode ended -> either trigger Sleep Timer (end_of_ep) or show Next Episode immediately
  useEffect(() => {
    if (status !== 'ended') return;
    if (sleepMode === 'end_of_ep') {
      setSleepMode('off');
      setSleepEndsAt(null);
      onSleepTriggered?.();
      return;
    }
    if (channel.kind === 'series' && nextEpisode && !nextEpDismissed) {
      setNextEpVisible(true);
      setNextEpCountdown(8);
    }
  }, [status, sleepMode, channel.kind, nextEpisode, nextEpDismissed, onSleepTriggered]);

  // Next Episode 1-second countdown
  useEffect(() => {
    if (!nextEpVisible || !nextEpisode || nextEpDismissed) return;
    window.setTimeout(() => setFocus('next-ep-play-now', { scroll: false }), 40);
    const id = window.setInterval(() => {
      setNextEpCountdown((sec) => {
        if (sec <= 1) {
          window.clearInterval(id);
          onPlayNextEpisode?.(nextEpisode.channel);
          return 0;
        }
        return sec - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [nextEpVisible, nextEpisode, nextEpDismissed, onPlayNextEpisode, setFocus]);

  // Sleep Timer countdown ticker
  useEffect(() => {
    if (!sleepEndsAt) {
      setSleepMinsLeft(0);
      return;
    }
    const update = () => {
      const remMs = sleepEndsAt - Date.now();
      if (remMs <= 0) {
        setSleepMode('off');
        setSleepEndsAt(null);
        setSleepMinsLeft(0);
        playerRef.current?.togglePlayPause();
        onSleepTriggered?.();
        return;
      }
      setSleepMinsLeft(Math.max(1, Math.ceil(remMs / 60_000)));
    };
    update();
    const id = window.setInterval(update, 15_000);
    return () => window.clearInterval(id);
  }, [sleepEndsAt, onSleepTriggered, playerRef]);

  const handleCycleSleepTimer = () => {
    const idx = SLEEP_CYCLE.indexOf(sleepMode);
    let next = SLEEP_CYCLE[(idx + 1) % SLEEP_CYCLE.length];
    if (next === 'end_of_ep' && !isVod) next = 'off';
    setSleepMode(next);
    if (next === '15m') setSleepEndsAt(Date.now() + 15 * 60_000);
    else if (next === '30m') setSleepEndsAt(Date.now() + 30 * 60_000);
    else if (next === '60m') setSleepEndsAt(Date.now() + 60 * 60_000);
    else setSleepEndsAt(null);
  };

  // OLED Burn-In Guard: arm 5-minute pause timer
  useEffect(() => {
    if (oledTimerRef.current !== null) {
      window.clearTimeout(oledTimerRef.current);
      oledTimerRef.current = null;
    }
    if (status === 'paused') {
      oledTimerRef.current = window.setTimeout(() => {
        setOledSaverActive(true);
      }, OLED_SCREENSAVER_DELAY_MS);
    } else {
      setOledSaverActive(false);
    }
    return () => {
      if (oledTimerRef.current !== null) window.clearTimeout(oledTimerRef.current);
    };
  }, [status]);

  // Wake OLED screensaver immediately on any user interaction
  useEffect(() => {
    if (!oledSaverActive) return;
    const wake = () => setOledSaverActive(false);
    window.addEventListener('keydown', wake, { capture: true });
    window.addEventListener('pointerdown', wake, { capture: true });
    return () => {
      window.removeEventListener('keydown', wake, { capture: true });
      window.removeEventListener('pointerdown', wake, { capture: true });
    };
  }, [oledSaverActive]);

  const handleTelemetry = (t: StreamTelemetry) => {
    setTelemetry(t);
    onTelemetryChange(t);
  };

  const currentVariantIdx = variants.findIndex((v) => v.channel.id === channel.id);
  const currentVariantLabel =
    currentVariantIdx >= 0 ? variants[currentVariantIdx].label : channel.resolution || 'HD';

  const handleCycleQualityVariant = () => {
    if (variants.length < 2 || !onSwitchVariant) return;
    const nextIdx = (Math.max(0, currentVariantIdx) + 1) % variants.length;
    onSwitchVariant(variants[nextIdx].channel);
  };

  const sleepLabel =
    sleepMode === 'off'
      ? 'Sleep: Off'
      : sleepMode === 'end_of_ep'
      ? '🌙 End of Ep'
      : `🌙 ${sleepMinsLeft || parseInt(sleepMode, 10)}m`;

  return (
    <div className="fixed inset-0 z-30 bg-black overflow-hidden">
      {/* Full-Viewport Video Surface */}
      <div className="w-full h-full">
        <VideoPlayer
          ref={playerRef}
          channel={channel}
          aspectRatio={aspectRatio}
          muted={false}
          initialPositionSec={initialPositionSec}
          preferredAudioLang={preferredAudioLang}
          preferredSubtitleLang={preferredSubtitleLang}
          onStatusChange={(st) => setStatus(st)}
          onTelemetryChange={handleTelemetry}
          onTracksChange={onTracksChange}
          onProgressSave={(ch, pos, dur) => {
            setVodPos({ pos, dur });
            onProgressSave?.(ch, pos, dur);
          }}
          onTimeTick={handleTimeTick}
          onAutoFallbackNeeded={onAutoFallbackNeeded}
          onResumed={onResumed}
        />
      </div>

      {/* OLED BURN-IN GUARD SCREENSAVER (pitch-black drifting clock after 5m paused) */}
      {oledSaverActive && (
        <div
          onClick={() => setOledSaverActive(false)}
          className="fixed inset-0 z-50 bg-black cursor-pointer select-none"
        >
          <div className="animate-oled-drift inline-block">
            <div className="font-tv-mono text-5xl text-paper/35 tracking-wider">
              <LiveClock />
            </div>
            <div className="font-tv-display text-sm text-muted/45 mt-2 max-w-xs truncate">
              Paused · {channel.name}
            </div>
            <div className="font-tv-mono text-[10px] text-[#4A4A55] uppercase tracking-widest mt-1">
              OLED Guard · Press any key to resume
            </div>
          </div>
        </div>
      )}

      {/* NETFLIX-STYLE NEXT EPISODE AUTO-PLAY CARD (BINGE MODE) */}
      {nextEpVisible && nextEpisode && !nextEpDismissed && (
        <div className="fixed bottom-28 right-5 lg:bottom-36 lg:right-9 z-50 w-[320px] sm:w-[380px] bg-[#0B0B0E]/95 border border-volt p-4 shadow-2xl">
          <div className="flex items-center justify-between font-tv-mono text-[11px] text-volt uppercase tracking-widest mb-2.5">
            <span>Up Next in {nextEpCountdown}s</span>
            <span>{nextEpisode.episodeLabel}</span>
          </div>

          <div className="flex items-start space-x-3">
            {nextEpisode.stillUrl && (
              <div className="w-28 h-[64px] shrink-0 bg-[#141418] border border-[#26262E] overflow-hidden">
                <img
                  src={nextEpisode.stillUrl}
                  alt={nextEpisode.title}
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="font-tv-display text-sm sm:text-base text-paper leading-snug line-clamp-2">
                {nextEpisode.title}
              </div>
              {nextEpisode.synopsis && (
                <p className="text-[11px] text-muted mt-1 line-clamp-2 leading-relaxed">
                  {nextEpisode.synopsis}
                </p>
              )}
            </div>
          </div>

          <div className="mt-3.5 flex items-center space-x-2">
            <BrutalButton
              focusId="next-ep-play-now"
              scope={scope}
              variant="volt"
              onPress={() => onPlayNextEpisode?.(nextEpisode.channel)}
              className="flex-1 py-2 text-xs justify-center"
            >
              ▶ Play Next Now
            </BrutalButton>
            <BrutalButton
              focusId="next-ep-cancel"
              scope={scope}
              variant="dark"
              onPress={() => {
                setNextEpDismissed(true);
                setNextEpVisible(false);
              }}
              className="px-4 py-2 text-xs justify-center"
            >
              Cancel
            </BrutalButton>
          </div>
        </div>
      )}

      {/* QUIET TOP STATUS STRIP (Auto-hides after 4s) */}
      <div
        className={`fixed top-0 left-0 right-0 z-40 px-4 py-3 lg:px-8 lg:py-6 transition-opacity duration-200 ${
          osdVisible || status === 'error' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between space-x-2">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onMinimizeToGuide}
              className="lg:hidden bg-[#09090B]/90 border border-[#2C2C35] text-paper font-tv-mono text-xs px-3 py-1.5"
            >
              ← Back
            </button>
            <div className="bg-[#09090B]/90 border border-[#232329] px-3 lg:px-4 py-1.5 lg:py-2 flex items-center space-x-2.5 font-tv-mono text-xs">
              <span className="flex items-center text-paper font-semibold">
                <span className="w-2 h-2 bg-[#E11D48] inline-block mr-2 animate-hard-blink" />
                {status === 'paused' ? 'PAUSED' : isVod ? 'VOD' : 'LIVE'}
              </span>
              <span className="hidden sm:inline text-[#3F3F4A]">|</span>
              <span className="hidden sm:inline text-muted">
                {telemetry.protocol} · {telemetry.width}×{telemetry.height} · {telemetry.fps}fps
                {telemetry.bitrateKbps > 0 ? ` · ${(telemetry.bitrateKbps / 1000).toFixed(1)} Mbps` : ''}
              </span>
              {sleepMode !== 'off' && (
                <>
                  <span className="text-[#3F3F4A]">|</span>
                  <span className="text-volt">{sleepLabel}</span>
                </>
              )}
            </div>
          </div>

          <div className="bg-[#09090B]/90 border border-[#232329] px-3 lg:px-4 py-1.5 lg:py-2 flex items-center space-x-4 font-tv-mono text-xs">
            <span className="hidden lg:inline text-muted">
              CH ± Zap · L Prev CH · BACK Guide
            </span>
            <LiveClock className="text-paper font-semibold text-xs lg:text-sm" />
          </div>
        </div>
      </div>

      {/* MINIMALIST ARCHITECTURAL BOTTOM OSD BAR */}
      <div
        className={`fixed bottom-0 left-0 right-0 z-40 px-3 pb-3 lg:px-8 lg:pb-7 transition-transform duration-200 ${
          osdVisible || status === 'error'
            ? 'translate-y-0 opacity-100'
            : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="bg-[#09090B]/95 border border-[#26262E] p-4 lg:p-6">
          <div className="flex items-center justify-between space-x-6">
            <div className="flex items-center min-w-0 flex-1">
              {/* Quiet Channel Number */}
              <div className="pr-5 mr-5 border-r border-[#232329] shrink-0 text-right">
                <div className="font-tv-mono text-[10px] text-muted uppercase tracking-widest">
                  CH
                </div>
                <div className="font-tv-mono text-3xl font-bold text-volt leading-none mt-0.5">
                  {String(channel.number).padStart(3, '0')}
                </div>
              </div>

              <div className="mr-4 shrink-0">
                <ChannelLogoBadge channel={channel} size="lg" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center space-x-3">
                  <h1 className="font-tv-display text-paper text-2xl md:text-3xl truncate leading-tight">
                    {channel.name}
                  </h1>
                  <span className="font-tv-mono text-xs text-muted border border-[#26262E] px-2 py-0.5 shrink-0">
                    {channel.group}
                  </span>
                </div>

                <div className="mt-1.5 flex items-center space-x-4 text-sm">
                  {isVod ? (
                    <>
                      <span className="text-paper/90 truncate">
                        {channel.kind === 'series' && channel.season && channel.episode
                          ? `Season ${channel.season} · Episode ${channel.episode}`
                          : channel.year
                          ? `On Demand · ${channel.year}`
                          : 'On Demand'}
                      </span>
                      <span className="font-tv-mono text-xs text-muted shrink-0">
                        {formatPlaybackTime(vodPos.pos)}
                        {vodPos.dur > 0 ? ` / ${formatPlaybackTime(vodPos.dur)}` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-paper/90 truncate">{epg.current.title}</span>
                      <span className="font-tv-mono text-xs text-muted shrink-0">
                        {formatClockTime(epg.current.start)} – {formatClockTime(epg.current.end)}
                      </span>
                      <span className="font-tv-mono text-xs text-[#666672] hidden xl:inline truncate">
                        Next: {epg.next.title}
                      </span>
                    </>
                  )}
                </div>

                <div className="mt-2.5 w-full h-[3px] bg-[#1F1F26] overflow-hidden">
                  <div
                    className="h-full bg-volt"
                    style={{
                      width: `${
                        isVod
                          ? vodPos.dur > 0
                            ? Math.min(100, Math.round((vodPos.pos / vodPos.dur) * 100))
                            : 0
                          : Math.round(epg.progressPct)
                      }%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Channel Step Controls */}
            <div className="flex flex-col space-y-1.5 shrink-0">
              <BrutalButton
                focusId="osd-btn-ch-up"
                scope={scope}
                variant="dark"
                onPress={() => onChannelStep(1)}
                className="px-4 py-1.5 text-xs justify-center"
              >
                ▲ CH +
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-ch-down"
                scope={scope}
                variant="dark"
                onPress={() => onChannelStep(-1)}
                className="px-4 py-1.5 text-xs justify-center"
              >
                ▼ CH −
              </BrutalButton>
            </div>
          </div>

          {/* Clean Flat Action Strip */}
          <div className="mt-5 pt-4 border-t border-[#1D1D23] flex flex-wrap items-center justify-between">
            <div className="flex flex-wrap items-center space-x-2">
              <BrutalButton
                focusId="osd-btn-playpause"
                scope={scope}
                variant="volt"
                onPress={() => {
                  if (status === 'ended') {
                    playerRef.current?.replay();
                  } else {
                    playerRef.current?.togglePlayPause();
                  }
                }}
                className="px-4 py-2 text-xs md:text-sm"
              >
                {status === 'ended' ? '↻ Replay' : status === 'paused' ? '▶ Play' : '❚❚ Pause'}
              </BrutalButton>
              {isVod && (
                <BrutalButton
                  focusId="osd-btn-restart"
                  scope={scope}
                  variant="default"
                  onPress={() => {
                    playerRef.current?.replay();
                    setVodPos((p) => ({ ...p, pos: 0 }));
                  }}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  ↺ Restart
                </BrutalButton>
              )}
              {!isVod && hasPreviousChannel && onPreviousChannel && (
                <BrutalButton
                  focusId="osd-btn-prev-ch"
                  scope={scope}
                  variant="default"
                  onPress={onPreviousChannel}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  ⇄ Prev CH
                </BrutalButton>
              )}
              {!isVod && variants.length > 1 && onSwitchVariant && (
                <BrutalButton
                  focusId="osd-btn-quality"
                  scope={scope}
                  variant="default"
                  onPress={handleCycleQualityVariant}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  Feed · {currentVariantLabel} ({variants.length})
                </BrutalButton>
              )}
              {!isVod && onMinimizeToMiniPlayer && (
                <BrutalButton
                  focusId="osd-btn-mini"
                  scope={scope}
                  variant="default"
                  onPress={onMinimizeToMiniPlayer}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  ▣ Mini
                </BrutalButton>
              )}
              {!isVod && onOpenMosaicWithChannel && (
                <BrutalButton
                  focusId="osd-btn-mosaic"
                  scope={scope}
                  variant="default"
                  onPress={() => onOpenMosaicWithChannel(channel)}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  ⊞ Mosaic
                </BrutalButton>
              )}
              <BrutalButton
                focusId="osd-btn-channels"
                scope={scope}
                variant="default"
                onPress={onMinimizeToGuide}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                Channels
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-mute"
                scope={scope}
                variant={isMuted ? 'coral' : 'default'}
                onPress={() => {
                  const nextMuted = playerRef.current?.toggleMute() ?? false;
                  setIsMuted(nextMuted);
                }}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                {isMuted ? 'Muted' : 'Sound'}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-fav"
                scope={scope}
                variant={isFavorite ? 'coral' : 'default'}
                onPress={onToggleFavorite}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                {isFavorite ? '★ Saved' : '☆ Favorite'}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-epg"
                scope={scope}
                variant="default"
                onPress={onOpenEpg}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                Guide
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-aspect"
                scope={scope}
                variant="default"
                onPress={onCycleAspectRatio}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                {aspectRatio}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-audio"
                scope={scope}
                variant="default"
                onPress={onOpenAudioModal}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                Audio / Subs
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-sleep"
                scope={scope}
                variant={sleepMode !== 'off' ? 'coral' : 'dark'}
                onPress={handleCycleSleepTimer}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                {sleepLabel}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-retry"
                scope={scope}
                variant="dark"
                onPress={() => playerRef.current?.retry()}
                className="px-3.5 py-2 text-xs md:text-sm"
              >
                Reload
              </BrutalButton>
            </div>

            <div className="font-tv-mono text-xs text-[#666672] hidden 2xl:block">
              0–9 Direct · L Prev CH · Color Keys
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
