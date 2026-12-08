import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { AspectRatioMode, Channel, PlayerTrack, StreamTelemetry } from '../types/iptv';

let hlsModulePromise: Promise<typeof import('hls.js')> | null = null;
function loadHlsModule(): Promise<typeof import('hls.js')> {
  if (!hlsModulePromise) {
    hlsModulePromise = import('hls.js');
  }
  return hlsModulePromise;
}

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'retrying' | 'error';

export interface VideoPlayerHandle {
  togglePlayPause: () => void;
  replay: () => void;
  seekBy: (seconds: number) => void;
  retry: () => void;
  setAudioTrack: (trackId: number) => void;
  setSubtitleTrack: (trackId: number) => void;
  toggleMute: () => boolean;
}

interface VideoPlayerProps {
  channel: Channel | null;
  aspectRatio: AspectRatioMode;
  muted?: boolean;
  compact?: boolean;
  hideMutedBadge?: boolean;
  /** Saved VOD timestamp (seconds) to automatically resume from on loadedmetadata */
  initialPositionSec?: number;
  preferredAudioLang?: string | null;
  preferredSubtitleLang?: string | null;
  onStatusChange?: (status: PlaybackStatus, retryAttempt: number, maxRetries: number, errMsg?: string) => void;
  onTelemetryChange?: (telemetry: StreamTelemetry) => void;
  onTracksChange?: (audio: PlayerTrack[], subtitles: PlayerTrack[]) => void;
  onProgressSave?: (channel: Channel, positionSec: number, durationSec: number) => void;
  onTimeTick?: (positionSec: number, durationSec: number) => void;
  onAutoFallbackNeeded?: (failedChannel: Channel) => boolean;
  onResumed?: (positionSec: number) => void;
  onRetryButtonClick?: () => void;
}

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2200;
const STALL_TIMEOUT_MS = 18000;

/**
 * LG webOS TVs run packaged apps from `file://` (origin: null) with a native
 * hardware Starfish media pipeline inside `<video>` that plays HLS (.m3u8),
 * MPEG-TS (.ts / extensionless IPTV URLs), and MP4/MKV directly WITHOUT CORS.
 * Using hls.js XHR first on webOS triggers CORS errors on 95% of IPTV servers.
 */
function isWebOSTVRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location?.protocol === 'file:') return true;
  if ((window as any).webOS?.platform?.tv) return true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /Web0S|webOS|SmartTV|NetCast/i.test(ua);
}

export const VideoPlayer = React.forwardRef<VideoPlayerHandle, VideoPlayerProps>(
  (
    {
      channel,
      aspectRatio,
      muted = false,
      compact = false,
      hideMutedBadge = false,
      initialPositionSec = 0,
      preferredAudioLang = null,
      preferredSubtitleLang = null,
      onStatusChange,
      onTelemetryChange,
      onTracksChange,
      onProgressSave,
      onTimeTick,
      onAutoFallbackNeeded,
      onResumed,
    },
    ref
  ) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const hlsRef = useRef<Hls | null>(null);
    const retryTimerRef = useRef<number | null>(null);
    const stallTimerRef = useRef<number | null>(null);
    const retryCountRef = useRef<number>(0);
    const userExplicitlyMutedRef = useRef<boolean>(muted);
    const autoMutedByPolicyRef = useRef<boolean>(false);

    const [status, setStatus] = useState<PlaybackStatus>('idle');
    const [retryAttempt, setRetryAttempt] = useState<number>(0);
    const [errorDetail, setErrorDetail] = useState<string>('');
    const [isMutedLocal, setIsMutedLocal] = useState<boolean>(muted);
    const [reloadToken, setReloadToken] = useState<number>(0);

    const callbacksRef = useRef({
      onStatusChange,
      onTelemetryChange,
      onTracksChange,
      onProgressSave,
      onTimeTick,
      onAutoFallbackNeeded,
      onResumed,
    });
    callbacksRef.current = {
      onStatusChange,
      onTelemetryChange,
      onTracksChange,
      onProgressSave,
      onTimeTick,
      onAutoFallbackNeeded,
      onResumed,
    };
    const initialPosRef = useRef<number>(initialPositionSec);
    initialPosRef.current = initialPositionSec;
    const prefLangsRef = useRef({ audio: preferredAudioLang, sub: preferredSubtitleLang });
    prefLangsRef.current = { audio: preferredAudioLang, sub: preferredSubtitleLang };
    const appliedPrefsForChannelRef = useRef<string | null>(null);

    const updateStatus = useCallback((next: PlaybackStatus, attempt = 0, msg = '') => {
      setStatus(next);
      setRetryAttempt(attempt);
      setErrorDetail(msg);
      callbacksRef.current.onStatusChange?.(next, attempt, MAX_RETRIES, msg);
    }, []);

    const clearTimers = useCallback(() => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (stallTimerRef.current !== null) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    }, []);

    const destroyHls = useCallback(() => {
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // ignore cleanup errors
        }
        hlsRef.current = null;
      }
    }, []);

    const emitTelemetry = useCallback((ch: Channel, hls: Hls | null, video: HTMLVideoElement | null) => {
      let width = video?.videoWidth || 0;
      let height = video?.videoHeight || 0;
      let fps = 0;
      let bitrateKbps = 0;
      let audioCodec = 'AAC';
      let videoCodec = 'H.264';
      const protocol: StreamTelemetry['protocol'] =
        ch.format === 'mp4' ? 'MP4' : ch.format === 'ts' ? 'MPEG-TS' : hls ? 'HLS' : 'NATIVE';

      if (hls && hls.levels && hls.levels.length > 0) {
        const idx = hls.currentLevel >= 0 ? hls.currentLevel : hls.loadLevel >= 0 ? hls.loadLevel : 0;
        const lvl = hls.levels[idx];
        if (lvl) {
          width = width || lvl.width || 1920;
          height = height || lvl.height || 1080;
          fps = lvl.frameRate ? Math.round(lvl.frameRate) : 30;
          bitrateKbps = lvl.bitrate ? Math.round(lvl.bitrate / 1000) : 0;
          if (lvl.audioCodec) {
            audioCodec = lvl.audioCodec.toLowerCase().includes('mp4a')
              ? 'AAC'
              : lvl.audioCodec.toUpperCase().slice(0, 8);
          }
          if (lvl.videoCodec) {
            videoCodec = lvl.videoCodec.toLowerCase().includes('avc')
              ? 'H.264'
              : lvl.videoCodec.toLowerCase().includes('hvc') || lvl.videoCodec.toLowerCase().includes('hev')
              ? 'HEVC'
              : lvl.videoCodec.toUpperCase().slice(0, 8);
          }
        }
      }

      callbacksRef.current.onTelemetryChange?.({
        protocol,
        width: width || 1920,
        height: height || 1080,
        fps: fps || 30,
        bitrateKbps,
        audioCodec,
        videoCodec,
      });
    }, []);

    const emitTracks = useCallback((hls: Hls | null, video: HTMLVideoElement | null) => {
      const audioTracks: PlayerTrack[] = [];
      const subtitleTracks: PlayerTrack[] = [{ id: -1, label: 'OFF (DISABLED)', active: true }];

      if (hls) {
        if (hls.audioTracks && hls.audioTracks.length > 0) {
          hls.audioTracks.forEach((t, i) => {
            audioTracks.push({
              id: i,
              label: (t.name || t.lang || `AUDIO TRACK ${i + 1}`).toUpperCase(),
              lang: t.lang,
              active: hls.audioTrack === i,
            });
          });
        }
        if (hls.subtitleTracks && hls.subtitleTracks.length > 0) {
          subtitleTracks[0].active = hls.subtitleTrack === -1;
          hls.subtitleTracks.forEach((t, i) => {
            subtitleTracks.push({
              id: i,
              label: (t.name || t.lang || `SUBTITLE ${i + 1}`).toUpperCase(),
              lang: t.lang,
              active: hls.subtitleTrack === i,
            });
          });
        }
      }

      if (audioTracks.length === 0 && video && (video as any).audioTracks && (video as any).audioTracks.length > 0) {
        const nativeAudio = (video as any).audioTracks;
        for (let i = 0; i < nativeAudio.length; i++) {
          const t = nativeAudio[i];
          audioTracks.push({
            id: i,
            label: (t.label || t.language || `Audio ${i + 1}`).toUpperCase(),
            lang: t.language,
            active: Boolean(t.enabled),
          });
        }
      }

      if (audioTracks.length === 0) {
        audioTracks.push({ id: 0, label: 'DEFAULT STEREO (AAC)', lang: 'en', active: true });
      }

      // Check native HTML5 textTracks if no HLS subtitle tracks found
      if (subtitleTracks.length === 1 && video && video.textTracks && video.textTracks.length > 0) {
        for (let i = 0; i < video.textTracks.length; i++) {
          const tt = video.textTracks[i];
          const isShowing = tt.mode === 'showing';
          if (isShowing) subtitleTracks[0].active = false;
          subtitleTracks.push({
            id: i,
            label: (tt.label || tt.language || `CAPTIONS ${i + 1}`).toUpperCase(),
            lang: tt.language,
            active: isShowing,
          });
        }
      }

      // Auto-apply saved Audio & Subtitle language preferences once per channel load
      const chKey = channel?.id || '';
      if (chKey && appliedPrefsForChannelRef.current !== chKey) {
        const prefAud = prefLangsRef.current.audio?.toLowerCase();
        const prefSub = prefLangsRef.current.sub?.toLowerCase();
        let didApply = false;

        if (prefAud && audioTracks.length > 1) {
          const matchAud = audioTracks.find(
            (t) =>
              (t.lang && t.lang.toLowerCase().startsWith(prefAud)) ||
              t.label.toLowerCase().includes(prefAud)
          );
          if (matchAud && !matchAud.active) {
            if (hls && hls.audioTracks.length > matchAud.id) {
              hls.audioTrack = matchAud.id;
              audioTracks.forEach((t) => (t.active = t.id === matchAud.id));
              didApply = true;
            } else if (video && (video as any).audioTracks) {
              const ats = (video as any).audioTracks;
              for (let i = 0; i < ats.length; i++) ats[i].enabled = i === matchAud.id;
              audioTracks.forEach((t) => (t.active = t.id === matchAud.id));
              didApply = true;
            }
          }
        }

        if (prefSub && subtitleTracks.length > 1) {
          const matchSub =
            prefSub === 'off'
              ? subtitleTracks.find((t) => t.id === -1)
              : subtitleTracks.find(
                  (t) =>
                    t.id >= 0 &&
                    ((t.lang && t.lang.toLowerCase().startsWith(prefSub)) ||
                      t.label.toLowerCase().includes(prefSub))
                );
          if (matchSub && !matchSub.active) {
            if (hls && hls.subtitleTracks.length > 0) {
              hls.subtitleTrack = matchSub.id;
              subtitleTracks.forEach((t) => (t.active = t.id === matchSub.id));
              didApply = true;
            } else if (video && video.textTracks) {
              const tts = video.textTracks;
              for (let i = 0; i < tts.length; i++) {
                tts[i].mode = i === matchSub.id ? 'showing' : 'hidden';
              }
              subtitleTracks.forEach((t) => (t.active = t.id === matchSub.id));
              didApply = true;
            }
          }
        }

        if (didApply || audioTracks.length > 1 || subtitleTracks.length > 1) {
          appliedPrefsForChannelRef.current = chKey;
        }
      }

      callbacksRef.current.onTracksChange?.(audioTracks, subtitleTracks);
    }, [channel?.id]);

    const scheduleRecovery = useCallback(
      (reason: string) => {
        clearTimers();
        const nextAttempt = retryCountRef.current + 1;
        if (nextAttempt > MAX_RETRIES) {
          retryCountRef.current = MAX_RETRIES;
          destroyHls();
          // Attempt seamless automatic quality fallback to an alternate live feed before showing Offline
          if (channel && callbacksRef.current.onAutoFallbackNeeded?.(channel)) {
            return;
          }
          updateStatus('error', MAX_RETRIES, reason);
          return;
        }

        retryCountRef.current = nextAttempt;
        updateStatus('retrying', nextAttempt, reason);

        retryTimerRef.current = window.setTimeout(() => {
          setReloadToken((t) => t + 1);
        }, RETRY_DELAY_MS);
      },
      [clearTimers, destroyHls, updateStatus]
    );

    const attemptAutoPlay = useCallback(async (video: HTMLVideoElement, wantMuted: boolean) => {
      video.volume = 1.0;
      const shouldStartMuted = wantMuted || userExplicitlyMutedRef.current;
      video.muted = shouldStartMuted;
      autoMutedByPolicyRef.current = false;
      try {
        await video.play();
        setIsMutedLocal(video.muted);
      } catch {
        // Browsers & webOS sometimes enforce muted autoplay until the first remote keypress
        try {
          video.muted = true;
          autoMutedByPolicyRef.current = !shouldStartMuted;
          setIsMutedLocal(true);
          await video.play();
        } catch {
          // Wait for manual OK press
        }
      }
    }, []);

    // Automatically restore full TV audio on the first remote keypress / click if autoplay policy forced mute
    useEffect(() => {
      const handleUserGestureUnmute = () => {
        const video = videoRef.current;
        if (!video) return;
        if (autoMutedByPolicyRef.current && !userExplicitlyMutedRef.current) {
          autoMutedByPolicyRef.current = false;
          video.muted = false;
          video.volume = 1.0;
          setIsMutedLocal(false);
          if (video.paused && video.readyState >= 2) {
            video.play().catch(() => {});
          }
        }
      };

      window.addEventListener('keydown', handleUserGestureUnmute, { capture: true, passive: true });
      window.addEventListener('pointerdown', handleUserGestureUnmute, { capture: true, passive: true });
      return () => {
        window.removeEventListener('keydown', handleUserGestureUnmute, { capture: true });
        window.removeEventListener('pointerdown', handleUserGestureUnmute, { capture: true });
      };
    }, []);

    useEffect(() => {
      userExplicitlyMutedRef.current = muted;
      setIsMutedLocal(muted);
      if (videoRef.current) {
        videoRef.current.muted = muted;
        if (!muted) videoRef.current.volume = 1.0;
      }
    }, [muted]);

    // Reset retry counter when channel changes
    useEffect(() => {
      retryCountRef.current = 0;
    }, [channel?.id]);

    // Main playback lifecycle effect
    useEffect(() => {
      const video = videoRef.current;
      clearTimers();
      destroyHls();

      if (!video || !channel) {
        updateStatus('idle', 0, '');
        return;
      }

      let cancelled = false;
      let hasResumed = false;
      let lastSavedAtMs = 0;
      let lastTickAtMs = 0;
      const isVod = channel.kind === 'movie' || channel.kind === 'series';

      const flushProgress = (force = false) => {
        if (!isVod || !callbacksRef.current.onProgressSave) return;
        const pos = video.currentTime;
        const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        if (!isFinite(pos) || pos < 5) return;
        const now = Date.now();
        if (!force && now - lastSavedAtMs < 5000) return;
        lastSavedAtMs = now;
        callbacksRef.current.onProgressSave(channel, pos, dur);
      };

      updateStatus(retryCountRef.current > 0 ? 'retrying' : 'loading', retryCountRef.current, '');

      // Watchdog for stalled/unreachable streams
      const armStallWatchdog = () => {
        if (stallTimerRef.current !== null) window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = window.setTimeout(() => {
          if (!cancelled && video.paused === false && video.readyState < 3) {
            scheduleRecovery('STREAM STALLED — BUFFER TIMEOUT');
          }
        }, STALL_TIMEOUT_MS);
      };
      armStallWatchdog();

      const onPlaying = () => {
        if (cancelled) return;
        clearTimers();
        retryCountRef.current = 0;
        updateStatus('playing', 0, '');
        emitTelemetry(channel, hlsRef.current, video);
        emitTracks(hlsRef.current, video);
      };

      const onPause = () => {
        flushProgress(true);
        if (!cancelled && !video.ended && status !== 'error' && status !== 'retrying') {
          updateStatus('paused', 0, '');
        }
      };

      const onEnded = () => {
        if (isVod && callbacksRef.current.onProgressSave) {
          const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : video.currentTime;
          callbacksRef.current.onProgressSave(channel, dur, dur);
        }
        if (!cancelled) {
          clearTimers();
          updateStatus('ended', 0, '');
        }
      };

      const onTimeUpdate = () => {
        if (!cancelled && isVod) {
          flushProgress(false);
          if (callbacksRef.current.onTimeTick) {
            const now = Date.now();
            if (now - lastTickAtMs >= 1000) {
              lastTickAtMs = now;
              const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
              callbacksRef.current.onTimeTick(video.currentTime || 0, dur);
            }
          }
        }
      };

      const onWaiting = () => {
        if (!cancelled) {
          armStallWatchdog();
        }
      };

      const onLoadedMetadata = () => {
        if (cancelled) return;
        // Restore exact saved VOD playback timestamp on first metadata load
        if (isVod && !hasResumed && initialPosRef.current > 5) {
          const target = initialPosRef.current;
          const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
          if (dur === 0 || target < dur - 15) {
            hasResumed = true;
            try {
              video.currentTime = target;
              callbacksRef.current.onResumed?.(target);
            } catch {
              // Ignore seek errors on non-seekable streams
            }
          }
        }
        emitTelemetry(channel, hlsRef.current, video);
        emitTracks(hlsRef.current, video);
      };

      const onVideoError = () => {
        if (cancelled) return;
        // Let hls.js handle its own fatal errors if active
        if (hlsRef.current) return;
        const code = video.error?.code;
        const detail =
          code === 2
            ? 'NETWORK STREAM ERROR'
            : code === 3
            ? 'MEDIA DECODE ERROR'
            : code === 4
            ? 'STREAM FORMAT NOT SUPPORTED OR OFFLINE'
            : 'PLAYBACK ERROR';
        scheduleRecovery(detail);
      };

      video.addEventListener('loadedmetadata', onLoadedMetadata);
      video.addEventListener('playing', onPlaying);
      video.addEventListener('pause', onPause);
      video.addEventListener('ended', onEnded);
      video.addEventListener('timeupdate', onTimeUpdate);
      video.addEventListener('waiting', onWaiting);
      video.addEventListener('error', onVideoError);

      // On retry #1, automatically try the HLS .m3u8 twin of raw MPEG-TS or extensionless XUI live URLs
      // (e.g. `http://host:80/user/pass/426067` -> `http://host:80/live/user/pass/426067.m3u8`)
      let activeStreamUrl = channel.url;
      if (retryCountRef.current === 1) {
        if (/\.ts(?:\?|$)/i.test(channel.url)) {
          activeStreamUrl = channel.url.replace(/\.ts(\?|$)/i, '.m3u8$1');
        } else if (
          channel.kind === 'live' &&
          !/\.(?:m3u8|mp4|mkv|webm|avi)(?:\?|$)/i.test(channel.url)
        ) {
          const xuiMatch = channel.url.match(/^(https?:\/\/[^/]+)\/([^/]+)\/([^/]+)\/(\d+)$/i);
          if (xuiMatch) {
            activeStreamUrl = `${xuiMatch[1]}/live/${xuiMatch[2]}/${xuiMatch[3]}/${xuiMatch[4]}.m3u8`;
          }
        }
      }

      const webosNativeFirst = isWebOSTVRuntime();
      const canPlayNativeHls = Boolean(
        video.canPlayType('application/vnd.apple.mpegurl') ||
          video.canPlayType('application/x-mpegURL')
      );
      const isHlsUrl =
        channel.format === 'hls' ||
        activeStreamUrl.toLowerCase().includes('.m3u8') ||
        activeStreamUrl.toLowerCase().includes('/hls/');

      // On LG webOS TV (and Safari), ALWAYS prefer native hardware <video> first
      // to bypass browser XHR CORS restrictions, decode in hardware, and avoid parsing ~520KB of hls.js!
      // Only lazy-load hls.js on desktop MSE browsers (Chrome/Firefox) for HLS manifests,
      // or as a secondary fallback on retry #2 if native playback couldn't parse an HLS stream.
      const shouldTryHlsJs =
        isHlsUrl && (!webosNativeFirst ? !canPlayNativeHls : retryCountRef.current === 2);

      const startNativePlayback = () => {
        video.src = activeStreamUrl;
        video.load();
        attemptAutoPlay(video, userExplicitlyMutedRef.current);
      };

      if (shouldTryHlsJs) {
        loadHlsModule()
          .then(({ default: HlsCtor }) => {
            if (cancelled) return;
            if (!HlsCtor.isSupported()) {
              startNativePlayback();
              return;
            }
            const hls = new HlsCtor({
              enableWorker: true,
              lowLatencyMode: false,
              backBufferLength: 10,
              maxBufferLength: 15,
              maxMaxBufferLength: 30,
              maxBufferSize: 20 * 1000 * 1000,
              manifestLoadingMaxRetry: 1,
              manifestLoadingTimeOut: 9000,
              levelLoadingMaxRetry: 1,
              fragLoadingMaxRetry: 2,
            });
            hlsRef.current = hls;

            hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
              if (cancelled) return;
              emitTelemetry(channel, hls, video);
              emitTracks(hls, video);
              attemptAutoPlay(video, userExplicitlyMutedRef.current);
            });

            hls.on(HlsCtor.Events.LEVEL_SWITCHED, () => {
              if (!cancelled) emitTelemetry(channel, hls, video);
            });

            hls.on(HlsCtor.Events.AUDIO_TRACKS_UPDATED, () => {
              if (!cancelled) emitTracks(hls, video);
            });

            hls.on(HlsCtor.Events.SUBTITLE_TRACKS_UPDATED, () => {
              if (!cancelled) emitTracks(hls, video);
            });

            hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
              if (cancelled || !data.fatal) return;

              if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR && retryCountRef.current < 1) {
                retryCountRef.current = 1;
                updateStatus('retrying', 1, 'RECOVERING MEDIA PIPELINE');
                hls.recoverMediaError();
                return;
              }

              // If hls.js hit a CORS/network failure on a device that can play natively, fall back to native <video>
              if (
                data.type === HlsCtor.ErrorTypes.NETWORK_ERROR &&
                (webosNativeFirst || canPlayNativeHls)
              ) {
                destroyHls();
                startNativePlayback();
                return;
              }

              const errLabel =
                data.type === HlsCtor.ErrorTypes.NETWORK_ERROR
                  ? `NETWORK / CORS ERROR (${data.details})`
                  : `PLAYBACK FAULT (${data.details})`;
              destroyHls();
              scheduleRecovery(errLabel);
            });

            hls.loadSource(activeStreamUrl);
            hls.attachMedia(video);
          })
          .catch(() => {
            if (!cancelled) startNativePlayback();
          });
      } else {
        // Native HTML5 <video> hardware pipeline (LG webOS Starfish HLS/MPEG-TS/MP4, zero CORS, zero hls.js heap)
        startNativePlayback();
      }

      return () => {
        flushProgress(true);
        cancelled = true;
        clearTimers();
        video.removeEventListener('loadedmetadata', onLoadedMetadata);
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('pause', onPause);
        video.removeEventListener('ended', onEnded);
        video.removeEventListener('timeupdate', onTimeUpdate);
        video.removeEventListener('waiting', onWaiting);
        video.removeEventListener('error', onVideoError);
        destroyHls();
        video.removeAttribute('src');
        video.load();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channel?.id, channel?.url, reloadToken]);

    useImperativeHandle(ref, () => ({
      togglePlayPause: () => {
        const video = videoRef.current;
        if (!video) return;
        if (video.ended) {
          video.currentTime = 0;
          video.play().catch(() => {});
          return;
        }
        if (video.paused) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      },
      replay: () => {
        const video = videoRef.current;
        if (!video) return;
        video.currentTime = 0;
        video.play().catch(() => {});
      },
      seekBy: (seconds: number) => {
        const video = videoRef.current;
        if (!video || !isFinite(video.duration) || video.duration <= 0) return;
        video.currentTime = Math.max(0, Math.min(video.duration - 0.5, video.currentTime + seconds));
      },
      retry: () => {
        retryCountRef.current = 0;
        clearTimers();
        setReloadToken((t) => t + 1);
      },
      setAudioTrack: (trackId: number) => {
        if (hlsRef.current && hlsRef.current.audioTracks.length > trackId) {
          hlsRef.current.audioTrack = trackId;
          emitTracks(hlsRef.current, videoRef.current);
        } else if (videoRef.current && (videoRef.current as any).audioTracks) {
          const ats = (videoRef.current as any).audioTracks;
          for (let i = 0; i < ats.length; i++) {
            ats[i].enabled = i === trackId;
          }
          emitTracks(null, videoRef.current);
        }
      },
      setSubtitleTrack: (trackId: number) => {
        if (hlsRef.current && hlsRef.current.subtitleTracks.length > 0) {
          hlsRef.current.subtitleTrack = trackId;
          emitTracks(hlsRef.current, videoRef.current);
        } else if (videoRef.current && videoRef.current.textTracks) {
          const tts = videoRef.current.textTracks;
          for (let i = 0; i < tts.length; i++) {
            tts[i].mode = i === trackId ? 'showing' : 'hidden';
          }
          emitTracks(null, videoRef.current);
        }
      },
      toggleMute: () => {
        const video = videoRef.current;
        if (!video) return false;
        const nextMuted = !video.muted;
        userExplicitlyMutedRef.current = nextMuted;
        autoMutedByPolicyRef.current = false;
        video.muted = nextMuted;
        if (!nextMuted) video.volume = 1.0;
        setIsMutedLocal(nextMuted);
        return nextMuted;
      },
    }));

    const aspectClass =
      aspectRatio === 'fill'
        ? 'w-full h-full object-cover'
        : aspectRatio === '4:3'
        ? 'h-full aspect-[4/3] mx-auto object-fill'
        : aspectRatio === 'original'
        ? 'max-w-full max-h-full object-none'
        : 'w-full h-full object-contain';

    return (
      <div className="relative w-full h-full bg-black overflow-hidden flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          autoPlay
          muted={isMutedLocal}
          className={aspectClass}
        />

        {/* Minimalist Loading Overlay */}
        {status === 'loading' && channel && (
          <div className="absolute inset-0 bg-[#09090B]/85 flex flex-col items-center justify-center p-6 pointer-events-none">
            <div className="text-center max-w-md">
              <div className="font-tv-mono text-xs text-muted tracking-widest uppercase">
                Tuning {String(channel.number).padStart(3, '0')} · {channel.format.toUpperCase()}
              </div>
              <div className="font-tv-display text-paper text-lg md:text-2xl mt-1 truncate">
                {channel.name}
              </div>
              <div className="mt-3 w-44 h-[2px] bg-[#232329] mx-auto overflow-hidden">
                <div className="h-full w-1/2 bg-volt animate-pulse" />
              </div>
            </div>
          </div>
        )}

        {/* Minimalist Signal Lost / Auto-Retry Overlay */}
        {(status === 'retrying' || status === 'error') && channel && (
          <div className="absolute inset-0 signal-lost-pattern flex flex-col items-center justify-center p-6 z-10">
            <div className="w-full max-w-md bg-[#111114] border border-[#3B1822]">
              <div className="h-[2px] w-full bg-[#E11D48]" />
              <div className={compact ? 'p-4' : 'p-6'}>
                <div className="flex items-center justify-between space-x-3 font-tv-mono text-xs">
                  <span className="text-[#FB7185] uppercase tracking-wider">
                    {status === 'retrying' ? 'Reconnecting' : 'Offline'}
                  </span>
                  <span className="text-muted">
                    CH {String(channel.number).padStart(3, '0')}
                  </span>
                </div>

                <div
                  className={`font-tv-display text-paper mt-2 leading-snug ${
                    compact ? 'text-lg' : 'text-2xl'
                  }`}
                >
                  {status === 'retrying'
                    ? `Signal lost — retrying (${retryAttempt}/${MAX_RETRIES})`
                    : `Stream unavailable (${MAX_RETRIES}/${MAX_RETRIES})`}
                </div>

                {errorDetail && (
                  <div className="font-tv-mono text-muted text-xs mt-1.5 truncate">
                    {errorDetail}
                  </div>
                )}

                <div className="mt-4 flex items-center space-x-3">
                  <div className="flex-1 h-[2px] bg-[#232329]">
                    <div
                      className="h-full bg-[#E11D48] transition-all"
                      style={{ width: `${(retryAttempt / MAX_RETRIES) * 100}%` }}
                    />
                  </div>
                  <span className="font-tv-mono text-muted text-xs">
                    {retryAttempt}/{MAX_RETRIES}
                  </span>
                </div>

                {status === 'error' && !compact && (
                  <div className="mt-4 font-tv-mono text-muted text-xs">
                    Press CH ± to switch channel or OK to retry.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Playback Completed / Replay Overlay */}
        {status === 'ended' && channel && (
          <div className="absolute inset-0 bg-[#09090B]/90 flex flex-col items-center justify-center p-6 z-20">
            <div className="border border-[#2C2C35] bg-[#111114] px-8 py-6 text-center">
              <div className="font-tv-mono text-muted text-xs uppercase tracking-widest">
                Playback complete · CH {String(channel.number).padStart(3, '0')}
              </div>
              <div className="font-tv-display text-paper text-xl md:text-2xl mt-1">
                {channel.name}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (videoRef.current) {
                    videoRef.current.currentTime = 0;
                    videoRef.current.play().catch(() => {});
                  }
                }}
                className="mt-5 bg-volt text-ink px-6 py-2.5 font-tv-display text-sm cursor-pointer hover:bg-paper"
              >
                ↻ Replay Content
              </button>
            </div>
          </div>
        )}

        {/* Subtle Muted Indicator */}
        {status === 'playing' && isMutedLocal && !hideMutedBadge && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (videoRef.current) {
                videoRef.current.muted = false;
                setIsMutedLocal(false);
              }
            }}
            className="absolute top-3 right-3 z-20 bg-black/80 border border-volt text-volt font-tv-mono text-xs px-3 py-1 hover:bg-volt hover:text-ink"
          >
            Muted · Click to unmute
          </button>
        )}
      </div>
    );
  }
);

VideoPlayer.displayName = 'VideoPlayer';
