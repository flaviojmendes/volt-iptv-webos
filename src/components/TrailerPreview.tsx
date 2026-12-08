import React, { useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { Channel } from '../types/iptv';

let hlsModPromise: Promise<typeof import('hls.js')> | null = null;
function loadHls(): Promise<typeof import('hls.js')> {
  if (!hlsModPromise) hlsModPromise = import('hls.js');
  return hlsModPromise;
}

function isWebOSOrSafari(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location?.protocol === 'file:' || (window as any).webOS?.platform?.tv) return true;
  const ua = navigator.userAgent || '';
  return /Web0S|webOS|SmartTV|NetCast/i.test(ua);
}

interface TrailerPreviewProps {
  channel: Channel;
  muted: boolean;
  /** Seek into VOD (~10% / 60s) so preview skips black studio logos and shows real footage */
  seekIntoContent?: boolean;
  className?: string;
  onPlayingChange?: (playing: boolean) => void;
}

/**
 * Ultra-lightweight, single-instance inline video trailer previewer.
 * - Strictly 8 MB max HLS buffer (vs 60 MB default) and zero back-buffer
 * - Silently stays hidden (`opacity-0`) until real video frames are painting (no black flash or error UI)
 * - Immediately tears down decoder & network connections on blur, scroll, tab hide, or unmount
 */
export const TrailerPreview: React.FC<TrailerPreviewProps> = React.memo(
  ({ channel, muted, seekIntoContent = true, className = '', onPlayingChange }) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const hlsRef = useRef<Hls | null>(null);
    const [hasFrames, setHasFrames] = useState(false);
    const hasSeekedRef = useRef(false);
    const onPlayingRef = useRef(onPlayingChange);
    onPlayingRef.current = onPlayingChange;

    useEffect(() => {
      const video = videoRef.current;
      if (video) {
        video.muted = muted;
        if (!muted) video.volume = 0.85;
      }
    }, [muted]);

    useEffect(() => {
      const video = videoRef.current;
      if (!video || !channel?.url) return;

      let cancelled = false;
      hasSeekedRef.current = false;
      setHasFrames(false);
      onPlayingRef.current?.(false);

      const destroyHls = () => {
        if (hlsRef.current) {
          try {
            hlsRef.current.destroy();
          } catch {
            // ignore
          }
          hlsRef.current = null;
        }
      };

      const onLoadedMetadata = () => {
        if (cancelled) return;
        if (seekIntoContent && !hasSeekedRef.current && isFinite(video.duration) && video.duration > 180) {
          hasSeekedRef.current = true;
          try {
            // Jump past opening logos into an actual scene (between 45s and 120s)
            video.currentTime = Math.min(120, Math.max(45, Math.floor(video.duration * 0.08)));
          } catch {
            // Non-seekable stream: play from start
          }
        }
      };

      const onPlaying = () => {
        if (cancelled) return;
        setHasFrames(true);
        onPlayingRef.current?.(true);
      };

      const onVisibility = () => {
        if (document.hidden) {
          video.pause();
        } else if (!cancelled) {
          video.play().catch(() => {});
        }
      };

      video.addEventListener('loadedmetadata', onLoadedMetadata);
      video.addEventListener('playing', onPlaying);
      document.addEventListener('visibilitychange', onVisibility);

      const startPlay = () => {
        video.muted = muted;
        if (!muted) video.volume = 0.85;
        video.play().catch(() => {
          // Autoplay policy fallback: force muted preview
          video.muted = true;
          video.play().catch(() => {});
        });
      };

      const urlLower = channel.url.toLowerCase();
      const isHls =
        channel.format === 'hls' || urlLower.includes('.m3u8') || urlLower.includes('/hls/');
      const canNativeHls = Boolean(
        video.canPlayType('application/vnd.apple.mpegurl') ||
          video.canPlayType('application/x-mpegURL')
      );
      const useHlsJs = isHls && !isWebOSOrSafari() && !canNativeHls;

      if (useHlsJs) {
        loadHls()
          .then(({ default: HlsCtor }) => {
            if (cancelled) return;
            if (!HlsCtor.isSupported()) {
              video.src = channel.url;
              video.load();
              startPlay();
              return;
            }
            const hls = new HlsCtor({
              enableWorker: true,
              lowLatencyMode: false,
              backBufferLength: 0,
              maxBufferLength: 6,
              maxMaxBufferLength: 10,
              maxBufferSize: 8 * 1000 * 1000,
              manifestLoadingMaxRetry: 0,
              levelLoadingMaxRetry: 0,
              fragLoadingMaxRetry: 1,
            });
            hlsRef.current = hls;
            hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
              if (!cancelled) startPlay();
            });
            hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
              if (data.fatal) {
                destroyHls();
              }
            });
            hls.loadSource(channel.url);
            hls.attachMedia(video);
          })
          .catch(() => {
            // Silent fallback: keep poster visible
          });
      } else {
        video.src = channel.url;
        video.load();
        startPlay();
      }

      return () => {
        cancelled = true;
        onPlayingRef.current?.(false);
        video.removeEventListener('loadedmetadata', onLoadedMetadata);
        video.removeEventListener('playing', onPlaying);
        document.removeEventListener('visibilitychange', onVisibility);
        destroyHls();
        video.pause();
        video.removeAttribute('src');
        video.load();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channel?.id, channel?.url, seekIntoContent]);

    return (
      <video
        ref={videoRef}
        playsInline
        autoPlay
        loop
        muted={muted}
        preload="metadata"
        className={`w-full h-full object-cover pointer-events-none transition-opacity duration-500 ${
          hasFrames ? 'opacity-100' : 'opacity-0'
        } ${className}`}
      />
    );
  }
);

TrailerPreview.displayName = 'TrailerPreview';
