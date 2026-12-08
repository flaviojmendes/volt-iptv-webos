import React, { useState } from 'react';
import { AspectRatioMode, Channel } from '../types/iptv';
import { PlaybackStatus, VideoPlayer } from './VideoPlayer';

interface MiniPlayerProps {
  channel: Channel;
  aspectRatio: AspectRatioMode;
  onExpand: () => void;
  onClose: () => void;
}

/**
 * Floating corner Live TV Mini-Player so users can keep watching a live match
 * or news channel while browsing Home, Movies, Series, Guide, or Search.
 * Uses explicit pixel dimensions (LG webOS Chromium < 84 safe) and single decoder.
 */
export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  channel,
  aspectRatio,
  onExpand,
  onClose,
}) => {
  const [status, setStatus] = useState<PlaybackStatus>('loading');

  return (
    <div
      className="fixed bottom-12 right-5 z-40 w-[288px] sm:w-[320px] bg-[#0B0B0E] border border-volt shadow-2xl overflow-hidden select-none"
      style={{ boxShadow: '0 12px 32px rgba(0,0,0,0.85)' }}
    >
      {/* 16:9 Live Video Surface (explicit height for webOS Chromium) */}
      <div
        onClick={onExpand}
        className="relative w-full h-[162px] sm:h-[180px] bg-black cursor-pointer overflow-hidden"
      >
        <VideoPlayer
          channel={channel}
          aspectRatio={aspectRatio}
          muted={false}
          compact
          onStatusChange={(st) => setStatus(st)}
        />

        <div className="absolute top-2 left-2 z-20 flex items-center space-x-1.5 pointer-events-none">
          <span className="bg-black/80 border border-white/15 text-paper font-tv-mono text-[10px] px-1.5 py-0.5 flex items-center">
            <span className="w-1.5 h-1.5 bg-[#E11D48] inline-block mr-1 animate-hard-blink" />
            {status === 'playing' ? 'LIVE' : status.toUpperCase()}
          </span>
        </div>

        <div className="absolute top-2 right-2 z-20 flex items-center space-x-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExpand();
            }}
            title="Expand to Fullscreen"
            className="bg-black/85 border border-white/20 hover:border-volt text-paper hover:text-volt font-tv-mono text-[10px] px-2 py-0.5 cursor-pointer"
          >
            ⤢ Full
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            title="Close Mini-Player"
            className="bg-black/85 border border-white/20 hover:border-[#E11D48] text-paper hover:text-[#FB7185] font-tv-mono text-[10px] px-2 py-0.5 cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Bottom Info Strip */}
      <div
        onClick={onExpand}
        className="px-3 py-2 bg-[#111114] border-t border-[#232329] flex items-center justify-between cursor-pointer"
      >
        <div className="min-w-0 flex-1 pr-2">
          <div className="font-tv-display text-xs text-paper truncate">{channel.name}</div>
          <div className="font-tv-mono text-[10px] text-muted truncate">
            CH {String(channel.number).padStart(3, '0')} · {channel.group}
          </div>
        </div>
        <span className="font-tv-mono text-[10px] text-volt uppercase shrink-0">Watching</span>
      </div>
    </div>
  );
};
