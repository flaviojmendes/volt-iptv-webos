import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AspectRatioMode, Channel, EpgProgram, PlayerTrack, StreamTelemetry } from '../types/iptv';
import { getChannelNowNext } from '../data/demoStreams';
import { BrutalButton, ChannelLogoBadge, formatClockTime, formatFullClock } from '../components/BrutalUI';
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

  // When OSD opens, focus primary action button for instant D-Pad usability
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
          onStatusChange={(st) => setStatus(st)}
          onTelemetryChange={handleTelemetry}
          onTracksChange={onTracksChange}
        />
      </div>

      {/* TOP OSD BAR (Auto-hides after 4s inactivity) */}
      <div
        className={`fixed top-0 left-0 right-0 z-40 p-6 transition-opacity duration-150 ${
          osdVisible || status === 'error' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-start justify-between">
          <div className="bg-obsidian/95 border-[3px] border-paper shadow-brutal px-4 py-2.5 flex items-center space-x-3">
            <span className="bg-coral text-ink font-tv-mono font-extrabold text-sm px-2.5 py-0.5 flex items-center">
              <span className="w-2 h-2 bg-ink inline-block mr-2 animate-hard-blink" />
              {status === 'paused' ? 'PAUSED' : 'LIVE'}
            </span>
            <span className="font-tv-mono font-bold text-volt text-base">
              {telemetry.protocol} • {telemetry.width}x{telemetry.height} • {telemetry.fps}FPS • {telemetry.audioCodec}
              {telemetry.bitrateKbps > 0 ? ` • ${(telemetry.bitrateKbps / 1000).toFixed(1)} MBPS` : ''}
            </span>
          </div>

          <div className="bg-obsidian/95 border-[3px] border-paper shadow-brutal px-4 py-2.5 flex items-center space-x-4 font-tv-mono">
            <span className="text-muted text-sm">[CH+/-] ZAP • [BACK] PIP GUIDE</span>
            <span className="text-paper font-extrabold text-xl">{formatFullClock(nowMs)}</span>
          </div>
        </div>
      </div>

      {/* BOTTOM BRUTALIST OSD BAR */}
      <div
        className={`fixed bottom-0 left-0 right-0 z-40 p-6 transition-transform duration-150 ${
          osdVisible || status === 'error'
            ? 'translate-y-0 opacity-100'
            : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="bg-obsidian/95 border-4 border-paper shadow-brutal-lg p-5">
          {/* Top Row: Channel Badge + Logo + Title + Show Progress */}
          <div className="flex items-center justify-between gap-6">
            <div className="flex items-center min-w-0 flex-1">
              {/* Massive Channel Number Stamp */}
              <div className="bg-volt text-ink border-[3px] border-ink px-4 py-2.5 mr-4 shrink-0 text-center">
                <div className="font-tv-mono text-xs font-extrabold leading-none">CH</div>
                <div className="font-tv-mono text-3xl font-extrabold leading-none mt-0.5">
                  {String(channel.number).padStart(3, '0')}
                </div>
              </div>

              <div className="mr-4">
                <ChannelLogoBadge channel={channel} size="lg" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center space-x-3">
                  <h1 className="font-tv-display text-paper text-2xl md:text-4xl truncate leading-none">
                    {channel.name}
                  </h1>
                  <span className="bg-panel border-2 border-cyan text-cyan font-tv-mono font-bold text-xs px-2 py-0.5 shrink-0">
                    {channel.group}
                  </span>
                </div>

                {/* Current Program + Progress Bar */}
                <div className="mt-2 flex items-center space-x-4">
                  <span className="font-tv-display text-volt text-base md:text-lg truncate">
                    {epg.current.title}
                  </span>
                  <span className="font-tv-mono text-sm text-paper shrink-0">
                    {formatClockTime(epg.current.start)} – {formatClockTime(epg.current.end)}
                  </span>
                  <span className="font-tv-mono text-xs text-muted hidden xl:inline truncate">
                    NEXT: {epg.next.title}
                  </span>
                </div>

                <div className="mt-2 w-full h-3.5 bg-panel border-2 border-paper overflow-hidden">
                  <div
                    className="h-full bg-volt"
                    style={{ width: `${Math.round(epg.progressPct)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Channel Step Controls */}
            <div className="flex flex-col space-y-2 shrink-0">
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
                ▼ CH -
              </BrutalButton>
            </div>
          </div>

          {/* Bottom Row: Quick-Action Pill Buttons */}
          <div className="mt-4 pt-4 border-t-[3px] border-gridline flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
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
                className="px-4 py-2 text-sm"
              >
                {status === 'ended' ? '↻ REPLAY' : status === 'paused' ? '▶ PLAY' : '❚❚ PAUSE'}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-channels"
                scope={scope}
                variant="default"
                onPress={onMinimizeToGuide}
                className="px-4 py-2 text-sm"
              >
                ☰ CHANNELS
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-mute"
                scope={scope}
                variant={isMuted ? 'coral' : 'dark'}
                onPress={() => {
                  const nextMuted = playerRef.current?.toggleMute() ?? false;
                  setIsMuted(nextMuted);
                }}
                className="px-4 py-2 text-sm"
              >
                {isMuted ? '🔇 MUTED' : '🔊 SOUND'}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-fav"
                scope={scope}
                variant={isFavorite ? 'coral' : 'default'}
                onPress={onToggleFavorite}
                className="px-4 py-2 text-sm"
              >
                {isFavorite ? '★ FAVORITED' : '☆ FAVORITE'}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-epg"
                scope={scope}
                variant="cyan"
                onPress={onOpenEpg}
                className="px-4 py-2 text-sm"
              >
                ⊞ EPG GUIDE
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-aspect"
                scope={scope}
                variant="default"
                onPress={onCycleAspectRatio}
                className="px-4 py-2 text-sm"
              >
                ⤢ ASPECT: {aspectRatio.toUpperCase()}
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-audio"
                scope={scope}
                variant="default"
                onPress={onOpenAudioModal}
                className="px-4 py-2 text-sm"
              >
                ♪ AUDIO / SUBS
              </BrutalButton>
              <BrutalButton
                focusId="osd-btn-retry"
                scope={scope}
                variant="dark"
                onPress={() => playerRef.current?.retry()}
                className="px-4 py-2 text-sm"
              >
                ↻ RELOAD
              </BrutalButton>
            </div>

            <div className="font-tv-mono text-xs text-muted hidden 2xl:block">
              [SPACE] PLAY/PAUSE • [0-9] DIRECT CH • [R/G/Y/B] COLOR KEYS
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
