import React from 'react';
import { AppView, Channel, PlayerTrack, PlaylistMeta } from '../types/iptv';
import { BrutalButton, formatFullClock } from './BrutalUI';

interface TopNavBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  nowMs: number;
  activePlaylist: PlaylistMeta | null;
  channelCount: number;
  liveCount?: number;
  movieCount?: number;
  seriesShowCount?: number;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeView,
  onSelectView,
  nowMs,
  activePlaylist,
  channelCount,
  liveCount = 0,
  movieCount = 0,
  seriesShowCount = 0,
}) => {
  const navItems: Array<{ view: AppView; label: string; count?: number }> = [
    { view: 'live', label: 'Live TV', count: liveCount > 0 ? liveCount : undefined },
    { view: 'movies', label: 'Movies', count: movieCount > 0 ? movieCount : undefined },
    { view: 'series', label: 'Series', count: seriesShowCount > 0 ? seriesShowCount : undefined },
    { view: 'epg', label: 'Guide' },
    { view: 'search', label: 'Search' },
    { view: 'onboarding', label: 'Playlists' },
  ];

  return (
    <header className="w-full h-14 shrink-0 bg-[#09090B] border-b border-[#232329] px-7 flex items-center justify-between">
      {/* Minimalist Architectural Wordmark + Quiet Playlist Context */}
      <div className="flex items-center space-x-4 min-w-0">
        <div className="flex items-center space-x-2 shrink-0">
          <span className="w-2.5 h-2.5 bg-volt inline-block" />
          <span className="font-tv-display text-lg font-bold tracking-tight text-paper">
            VOLT
          </span>
        </div>

        <span className="h-4 w-px bg-[#232329] hidden xl:inline-block shrink-0" />

        <span className="hidden xl:inline-block font-tv-mono text-xs text-muted truncate max-w-[240px]">
          {activePlaylist
            ? `${activePlaylist.name} · ${channelCount.toLocaleString()}`
            : 'No playlist'}
        </span>
      </div>

      {/* Quiet Editorial Navigation Tabs */}
      <nav className="flex items-center space-x-1">
        {navItems.map((item) => {
          const isCurrent = activeView === item.view;
          return (
            <BrutalButton
              key={item.view}
              focusId={`nav-${item.view}`}
              group="top-nav"
              variant="ghost"
              active={isCurrent}
              onPress={() => onSelectView(item.view)}
              className={`px-4 py-2 text-sm md:text-base relative ${
                isCurrent ? 'text-paper font-semibold' : 'text-muted'
              }`}
            >
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="font-tv-mono text-[11px] text-[#666672] focus-muted ml-2">
                  {item.count >= 1000 ? `${(item.count / 1000).toFixed(1)}k` : item.count}
                </span>
              )}
              {isCurrent && (
                <span className="absolute bottom-0 left-3 right-3 h-[2px] bg-volt pointer-events-none" />
              )}
            </BrutalButton>
          );
        })}
      </nav>

      {/* Quiet Monospace Clock */}
      <div className="flex items-center space-x-2.5 shrink-0">
        <span className="font-tv-mono text-sm md:text-base text-muted font-medium">
          {formatFullClock(nowMs)}
        </span>
      </div>
    </header>
  );
};

interface RemoteLegendBarProps {
  onColorPress: (color: 'RED' | 'GREEN' | 'YELLOW' | 'BLUE') => void;
  isFavorite?: boolean;
}

export const RemoteLegendBar: React.FC<RemoteLegendBarProps> = ({
  onColorPress,
  isFavorite = false,
}) => {
  return (
    <footer className="w-full h-9 shrink-0 bg-[#09090B] border-t border-[#1D1D23] px-7 flex items-center justify-between font-tv-mono text-xs text-muted">
      <div className="flex items-center space-x-6">
        <button
          type="button"
          onClick={() => onColorPress('RED')}
          className="flex items-center hover:text-paper cursor-pointer transition-colors"
        >
          <span className="w-2 h-2 bg-[#E11D48] inline-block mr-2" />
          <span>{isFavorite ? 'Unfavorite' : 'Favorite'}</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('GREEN')}
          className="flex items-center hover:text-paper cursor-pointer transition-colors"
        >
          <span className="w-2 h-2 bg-volt inline-block mr-2" />
          <span>Guide</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('YELLOW')}
          className="flex items-center hover:text-paper cursor-pointer transition-colors"
        >
          <span className="w-2 h-2 bg-[#F59E0B] inline-block mr-2" />
          <span>Audio &amp; Subs</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('BLUE')}
          className="flex items-center hover:text-paper cursor-pointer transition-colors"
        >
          <span className="w-2 h-2 bg-[#38BDF8] inline-block mr-2" />
          <span>Search</span>
        </button>
      </div>

      <div className="hidden lg:flex items-center space-x-5 text-[#666672]">
        <span>OK Watch</span>
        <span>CH ± Zap</span>
        <span>0–9 Direct</span>
        <span>Back Return</span>
      </div>
    </footer>
  );
};

interface NumericZapHudProps {
  digits: string;
  matchedChannel: Channel | null;
}

export const NumericZapHud: React.FC<NumericZapHudProps> = ({ digits, matchedChannel }) => {
  if (!digits) return null;

  return (
    <div className="fixed top-6 right-7 z-50 w-72 bg-[#111114] border border-volt p-5">
      <div className="font-tv-mono text-[11px] text-volt uppercase tracking-widest mb-2">
        Channel Jump
      </div>
      <div className="font-tv-mono font-bold text-paper text-4xl tracking-widest leading-none">
        {digits.padEnd(3, '_')}
      </div>
      <div className="mt-3 pt-2.5 border-t border-[#232329] font-tv-display text-sm text-muted truncate">
        {matchedChannel ? matchedChannel.name : 'No channel at this number'}
      </div>
    </div>
  );
};

interface AudioSubtitleModalProps {
  isOpen: boolean;
  audioTracks: PlayerTrack[];
  subtitleTracks: PlayerTrack[];
  onSelectAudio: (id: number) => void;
  onSelectSubtitle: (id: number) => void;
  onClose: () => void;
}

export const AudioSubtitleModal: React.FC<AudioSubtitleModalProps> = ({
  isOpen,
  audioTracks,
  subtitleTracks,
  onSelectAudio,
  onSelectSubtitle,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-8">
      <div className="w-full max-w-2xl bg-[#111114] border border-[#2C2C35]">
        <div className="px-7 py-5 border-b border-[#232329] flex items-center justify-between">
          <div>
            <div className="font-tv-mono text-xs text-muted uppercase tracking-widest">Playback</div>
            <h2 className="font-tv-display text-2xl text-paper mt-0.5">Audio &amp; Subtitles</h2>
          </div>
          <span className="font-tv-mono text-xs text-muted">BACK to close</span>
        </div>

        <div className="p-7 grid grid-cols-2 gap-6">
          <div>
            <div className="font-tv-mono text-xs text-muted uppercase tracking-wider mb-3">
              Audio ({audioTracks.length})
            </div>
            <div className="space-y-2">
              {audioTracks.map((t) => (
                <BrutalButton
                  key={`aud-${t.id}`}
                  focusId={`modal-audio-${t.id}`}
                  scope="audio-modal"
                  active={t.active}
                  onPress={() => onSelectAudio(t.id)}
                  className="w-full justify-between text-sm px-4 py-3"
                >
                  <span className="truncate">{t.label}</span>
                  {t.active && (
                    <span className="font-tv-mono text-xs text-volt focus-ink ml-2">Active</span>
                  )}
                </BrutalButton>
              ))}
            </div>
          </div>

          <div>
            <div className="font-tv-mono text-xs text-muted uppercase tracking-wider mb-3">
              Subtitles ({subtitleTracks.length})
            </div>
            <div className="space-y-2">
              {subtitleTracks.map((t) => (
                <BrutalButton
                  key={`sub-${t.id}`}
                  focusId={`modal-sub-${t.id}`}
                  scope="audio-modal"
                  active={t.active}
                  onPress={() => onSelectSubtitle(t.id)}
                  className="w-full justify-between text-sm px-4 py-3"
                >
                  <span className="truncate">{t.label}</span>
                  {t.active && (
                    <span className="font-tv-mono text-xs text-volt focus-ink ml-2">Active</span>
                  )}
                </BrutalButton>
              ))}
            </div>
          </div>
        </div>

        <div className="px-7 py-4 border-t border-[#232329] flex justify-end">
          <BrutalButton
            focusId="modal-audio-close"
            scope="audio-modal"
            variant="volt"
            onPress={onClose}
            className="px-7 py-2.5 text-sm"
          >
            Done
          </BrutalButton>
        </div>
      </div>
    </div>
  );
};

interface ExitConfirmModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirmExit: () => void;
}

export const ExitConfirmModal: React.FC<ExitConfirmModalProps> = ({
  isOpen,
  onCancel,
  onConfirmExit,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-8">
      <div className="w-full max-w-md bg-[#111114] border border-[#2C2C35]">
        <div className="h-[2px] bg-[#E11D48]" />
        <div className="p-8">
          <div className="font-tv-mono text-xs text-muted uppercase tracking-widest">
            LG webOS
          </div>
          <h2 className="font-tv-display text-paper text-3xl mt-1">Exit VOLT?</h2>
          <p className="font-tv-sans text-muted text-sm mt-2 leading-relaxed">
            Your playlists, favorites, and watch history are saved locally on your TV.
          </p>

          <div className="mt-7 grid grid-cols-2 gap-3">
            <BrutalButton
              focusId="exit-cancel"
              scope="exit-modal"
              variant="volt"
              onPress={onCancel}
              className="py-3 text-sm justify-center"
            >
              Stay
            </BrutalButton>
            <BrutalButton
              focusId="exit-confirm"
              scope="exit-modal"
              variant="coral"
              onPress={onConfirmExit}
              className="py-3 text-sm justify-center"
            >
              Exit App
            </BrutalButton>
          </div>
        </div>
      </div>
    </div>
  );
};

export const BrutalToast: React.FC<{ message: string | null }> = ({ message }) => {
  if (!message) return null;
  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-[#141418] text-paper border border-volt px-5 py-2 font-tv-mono text-xs md:text-sm whitespace-nowrap">
      {message}
    </div>
  );
};
