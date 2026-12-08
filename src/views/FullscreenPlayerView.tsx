import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AspectRatioMode, Channel, EpgProgram, PlayerTrack, StreamTelemetry } from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import { BrutalButton, ChannelLogoBadge, formatClockTime } from '../components/BrutalUI';
import { LiveClock } from '../components/Overlays';
import { formatPlaybackTime } from '../storage/db';
import { PlaybackStatus, VideoPlayer, VideoPlayerHandle } from '../components/VideoPlayer';
import { useSpatialNavigation } from '../navigation/SpatialNavigation';

interface FullscreenPlayerViewProps {
  channel: Channel;
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  isFavorite: boolean;
  aspectRatio: AspectRatioMode;
  osdVisible: boolean;
  playerRef: React.RefObject<VideoPlayerHandle>;
  initialPositionSec?: number;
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
  scope?: string;
}

export const FullscreenPlayerView: React.FC<FullscreenPlayerViewProps> = ({
  channel,
  epgMap,
  nowMs,
  isFavorite,
  aspectRatio,
  osdVisible,
  playerRef,
  initialPositionSec = 0,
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
  scope = 'fullscreen',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [status, setStatus] = useState<PlaybackStatus>('loading');
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [vodPos, setVodPos] = useState<{ pos: number; dur: number }>({
    pos: initialPositionSec,
    dur: 0,
  });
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

  useEffect(() => {
    if (osdVisible && !prevOsdRef.current) {
      window.setTimeout(() => setFocus('osd-btn-channels', { scroll: false }), 30);
    }
    prevOsdRef.current = osdVisible;
  }, [osdVisible, setFocus]);

  useEffect(() => {
    window.setTimeout(() => setFocus('osd-btn-channels', { scroll: false }), 50);
  }, [setFocus]);

  const handleTelemetry = (t: StreamTelemetry) => {
    setTelemetry(t);
    onTelemetryChange(t);
  };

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
          onStatusChange={(st) => setStatus(st)}
          onTelemetryChange={handleTelemetry}
          onTracksChange={onTracksChange}
          onProgressSave={(ch, pos, dur) => {
            setVodPos({ pos, dur });
            onProgressSave?.(ch, pos, dur);
          }}
          onResumed={onResumed}
        />
      </div>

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
                {status === 'paused' ? 'PAUSED' : 'LIVE'}
              </span>
              <span className="hidden sm:inline text-[#3F3F4A]">|</span>
              <span className="hidden sm:inline text-muted">
                {telemetry.protocol} · {telemetry.width}×{telemetry.height} · {telemetry.fps}fps
                {telemetry.bitrateKbps > 0 ? ` · ${(telemetry.bitrateKbps / 1000).toFixed(1)} Mbps` : ''}
              </span>
            </div>
          </div>

          <div className="bg-[#09090B]/90 border border-[#232329] px-3 lg:px-4 py-1.5 lg:py-2 flex items-center space-x-4 font-tv-mono text-xs">
            <span className="hidden lg:inline text-muted">CH ± Zap · BACK Guide</span>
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
                  className="px-4 py-2 text-xs md:text-sm"
                >
                  ↺ Start Over
                </BrutalButton>
              )}
              <BrutalButton
                focusId="osd-btn-channels"
                scope={scope}
                variant="default"
                onPress={onMinimizeToGuide}
                className="px-4 py-2 text-xs md:text-sm"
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
                className="px-4 py-2 text-xs md:text-sm"
              >
                {isMuted ? 'Muted' : 'Sound'}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-fav"
                scope={scope}
                variant={isFavorite ? 'coral' : 'default'}
                onPress={onToggleFavorite}
                className="px-4 py-2 text-xs md:text-sm"
              >
                {isFavorite ? '★ Saved' : '☆ Favorite'}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-epg"
                scope={scope}
                variant="default"
                onPress={onOpenEpg}
                className="px-4 py-2 text-xs md:text-sm"
              >
                Guide
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-aspect"
                scope={scope}
                variant="default"
                onPress={onCycleAspectRatio}
                className="px-4 py-2 text-xs md:text-sm"
              >
                Aspect · {aspectRatio}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-audio"
                scope={scope}
                variant="default"
                onPress={onOpenAudioModal}
                className="px-4 py-2 text-xs md:text-sm"
              >
                Audio / Subs
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-retry"
                scope={scope}
                variant="dark"
                onPress={() => playerRef.current?.retry()}
                className="px-4 py-2 text-xs md:text-sm"
              >
                Reload
              </BrutalButton>
            </div>

            <div className="font-tv-mono text-xs text-[#666672] hidden 2xl:block">
              0–9 Direct · Color Keys Active
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
