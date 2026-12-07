import React from 'react';
import { AppView, Channel, PlayerTrack, PlaylistMeta } from '../types/iptv';
import { BrutalButton, formatFullClock } from './BrutalUI';

interface TopNavBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  nowMs: number;
  activePlaylist: PlaylistMeta | null;
  channelCount: number;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeView,
  onSelectView,
  nowMs,
  activePlaylist,
  channelCount,
}) => {
  const navItems: Array<{ view: AppView; label: string; tag: string }> = [
    { view: 'live', label: 'LIVE TV', tag: '01' },
    { view: 'epg', label: 'EPG GUIDE', tag: '02' },
    { view: 'search', label: 'SEARCH', tag: '03' },
    { view: 'onboarding', label: 'PLAYLISTS', tag: '04' },
  ];

  return (
    <header className="w-full shrink-0 bg-obsidian border-b-[3px] border-paper px-5 py-2.5 flex items-center justify-between">
      {/* Brand Stamp */}
      <div className="flex items-center">
        <div className="bg-volt text-ink border-[3px] border-paper px-3 py-1 shadow-brutal-sm mr-4">
          <span className="font-tv-display text-lg md:text-2xl tracking-tight leading-none">
            VOLT//TV
          </span>
        </div>
        <div className="hidden xl:flex flex-col">
          <span className="font-tv-mono text-xs text-volt font-bold uppercase tracking-wider">
            LG webOS 10-FT ENGINE
          </span>
          <span className="font-tv-mono text-xs text-muted truncate max-w-[320px]">
            {activePlaylist
              ? `${activePlaylist.name} • ${channelCount.toLocaleString()} CH`
              : 'NO PLAYLIST LOADED'}
          </span>
        </div>
      </div>

      {/* Flat Navigation Pills */}
      <nav className="flex items-center space-x-3">
        {navItems.map((item) => {
          const isCurrent = activeView === item.view;
          return (
            <BrutalButton
              key={item.view}
              focusId={`nav-${item.view}`}
              group="top-nav"
              active={isCurrent}
              variant={isCurrent ? 'volt' : 'default'}
              onPress={() => onSelectView(item.view)}
              className="px-4 py-2 text-sm md:text-base"
            >
              <span className="font-tv-mono text-xs opacity-70 mr-2">[{item.tag}]</span>
              <span>{item.label}</span>
            </BrutalButton>
          );
        })}
      </nav>

      {/* Monospace Wall-Clock */}
      <div className="flex items-center">
        <div className="bg-panel border-[3px] border-paper px-3 py-1.5 shadow-brutal-sm flex items-center">
          <span className="w-2.5 h-2.5 bg-coral inline-block mr-2.5 animate-hard-blink" />
          <span className="font-tv-mono font-bold text-paper text-base md:text-lg">
            {formatFullClock(nowMs)}
          </span>
        </div>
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
    <footer className="w-full shrink-0 bg-panelAlt border-t-[3px] border-paper px-5 py-2 flex items-center justify-between font-tv-mono text-xs md:text-sm">
      <div className="flex items-center space-x-5">
        <button
          type="button"
          onClick={() => onColorPress('RED')}
          className="flex items-center hover:text-volt cursor-pointer"
        >
          <span className="w-4 h-4 bg-coral border-2 border-paper inline-block mr-2" />
          <span className="text-paper font-bold">{isFavorite ? 'UNFAV [R]' : 'FAVORITE [R]'}</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('GREEN')}
          className="flex items-center hover:text-volt cursor-pointer"
        >
          <span className="w-4 h-4 bg-volt border-2 border-paper inline-block mr-2" />
          <span className="text-paper font-bold">EPG GUIDE [G]</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('YELLOW')}
          className="flex items-center hover:text-volt cursor-pointer"
        >
          <span className="w-4 h-4 bg-[#FFCC00] border-2 border-paper inline-block mr-2" />
          <span className="text-paper font-bold">AUDIO/SUBS [Y]</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('BLUE')}
          className="flex items-center hover:text-volt cursor-pointer"
        >
          <span className="w-4 h-4 bg-cyan border-2 border-paper inline-block mr-2" />
          <span className="text-paper font-bold">SEARCH [B]</span>
        </button>
      </div>

      <div className="hidden lg:flex items-center space-x-4 text-muted">
        <span>[D-PAD] NAVIGATE</span>
        <span>[OK] WATCH</span>
        <span>[CH +/-] ZAP</span>
        <span>[0-9] DIRECT CH</span>
        <span>[BACK] RETURN</span>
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
    <div className="fixed top-6 right-6 z-50 w-80 bg-obsidian border-4 border-volt shadow-brutal-volt">
      <div className="bg-volt text-ink px-4 py-1.5 font-tv-mono font-extrabold text-xs flex justify-between">
        <span>DIRECT CHANNEL ENTRY</span>
        <span>AUTO-TUNE 1.5S</span>
      </div>
      <div className="p-4">
        <div className="font-tv-mono font-extrabold text-volt text-5xl tracking-widest leading-none">
          CH {digits.padEnd(3, '_')}
        </div>
        <div className="mt-3 pt-2 border-t-2 border-gridline font-tv-display text-sm text-paper truncate">
          {matchedChannel ? matchedChannel.name : 'NO CHANNEL AT THIS NUMBER'}
        </div>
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
      <div className="w-full max-w-3xl bg-obsidian border-4 border-volt shadow-brutal-volt">
        <div className="bg-volt text-ink px-6 py-3 flex items-center justify-between border-b-4 border-ink">
          <span className="font-tv-display text-2xl">AUDIO &amp; SUBTITLES // TRACKS</span>
          <span className="font-tv-mono font-bold text-sm">[BACK] TO CLOSE</span>
        </div>

        <div className="p-6 grid grid-cols-2 gap-6">
          {/* Audio Column */}
          <div>
            <div className="font-tv-mono text-cyan font-bold text-sm mb-3 uppercase">
              AUDIO STREAMS ({audioTracks.length})
            </div>
            <div className="space-y-3">
              {audioTracks.map((t) => (
                <BrutalButton
                  key={`aud-${t.id}`}
                  focusId={`modal-audio-${t.id}`}
                  scope="audio-modal"
                  active={t.active}
                  onPress={() => onSelectAudio(t.id)}
                  className="w-full justify-between text-base"
                >
                  <span className="truncate">{t.label}</span>
                  <span className="font-tv-mono text-xs ml-2">
                    {t.active ? '[ACTIVE]' : ''}
                  </span>
                </BrutalButton>
              ))}
            </div>
          </div>

          {/* Subtitles Column */}
          <div>
            <div className="font-tv-mono text-coral font-bold text-sm mb-3 uppercase">
              CAPTIONS / SUBTITLES ({subtitleTracks.length})
            </div>
            <div className="space-y-3">
              {subtitleTracks.map((t) => (
                <BrutalButton
                  key={`sub-${t.id}`}
                  focusId={`modal-sub-${t.id}`}
                  scope="audio-modal"
                  active={t.active}
                  onPress={() => onSelectSubtitle(t.id)}
                  className="w-full justify-between text-base"
                >
                  <span className="truncate">{t.label}</span>
                  <span className="font-tv-mono text-xs ml-2">
                    {t.active ? '[ACTIVE]' : ''}
                  </span>
                </BrutalButton>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-panel border-t-[3px] border-paper flex justify-end">
          <BrutalButton
            focusId="modal-audio-close"
            scope="audio-modal"
            variant="volt"
            onPress={onClose}
            className="px-8"
          >
            DONE &amp; RETURN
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
      <div className="w-full max-w-xl bg-obsidian border-4 border-coral shadow-brutal-coral">
        <div className="h-3 hazard-stripe-coral border-b-2 border-ink" />
        <div className="p-8">
          <div className="font-tv-mono text-coral font-bold text-sm mb-2">
            LG webOS SYSTEM // EXIT CONFIRMATION
          </div>
          <div className="font-tv-display text-paper text-4xl leading-tight">
            EXIT VOLT IPTV?
          </div>
          <p className="font-tv-mono text-muted text-base mt-3">
            YOUR PLAYLISTS, FAVORITES, AND WATCH HISTORY ARE SAVED TO LOCAL STORAGE.
          </p>

          <div className="mt-8 grid grid-cols-2 gap-4">
            <BrutalButton
              focusId="exit-cancel"
              scope="exit-modal"
              variant="volt"
              onPress={onCancel}
              className="py-4 text-lg justify-center"
            >
              STAY IN APP
            </BrutalButton>
            <BrutalButton
              focusId="exit-confirm"
              scope="exit-modal"
              variant="coral"
              onPress={onConfirmExit}
              className="py-4 text-lg justify-center"
            >
              EXIT TO TV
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
    <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-volt text-ink border-4 border-ink shadow-brutal-lg px-5 py-2.5 font-tv-mono font-extrabold text-sm md:text-base uppercase whitespace-nowrap">
      // {message}
    </div>
  );
};
