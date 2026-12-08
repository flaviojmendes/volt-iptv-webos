import React, { useEffect, useState } from 'react';
import { AppView, Channel, PlayerTrack, PlaylistMeta, SubtitleStyle } from '../types/iptv';
import { BrutalButton, formatFullClock } from './BrutalUI';

/**
 * Self-contained minute-aligned clock so the root App tree never re-renders
 * just to update HH:MM in the header or fullscreen OSD.
 */
export const LiveClock: React.FC<{ className?: string }> = React.memo(({ className = '' }) => {
  const [timeStr, setTimeStr] = useState<string>(() => formatFullClock(Date.now()));

  useEffect(() => {
    let intervalId: number | null = null;
    const sync = () => setTimeStr(formatFullClock(Date.now()));
    const msToNextMinute = 60000 - (Date.now() % 60000) + 50;
    const timeoutId = window.setTimeout(() => {
      sync();
      intervalId = window.setInterval(sync, 60000);
    }, msToNextMinute);

    const onVisibility = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <span className={className}>{timeStr}</span>;
});

LiveClock.displayName = 'LiveClock';

interface TopNavBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  activePlaylist: PlaylistMeta | null;
  channelCount: number;
  liveCount?: number;
  movieCount?: number;
  seriesShowCount?: number;
  isLoading?: boolean;
}

export const TopNavBar: React.FC<TopNavBarProps> = React.memo(({
  activeView,
  onSelectView,
  activePlaylist,
  channelCount,
  liveCount = 0,
  movieCount = 0,
  seriesShowCount = 0,
  isLoading = false,
}) => {
  const navItems: Array<{ view: AppView; label: string; count?: number }> = [
    { view: 'home', label: 'Home' },
    { view: 'live', label: 'Live TV', count: liveCount > 0 ? liveCount : undefined },
    { view: 'movies', label: 'Movies', count: movieCount > 0 ? movieCount : undefined },
    { view: 'series', label: 'Series', count: seriesShowCount > 0 ? seriesShowCount : undefined },
    { view: 'epg', label: 'Guide' },
    { view: 'search', label: 'Search' },
    { view: 'onboarding', label: 'Playlists' },
  ];

  return (
    <header className="w-full h-12 lg:h-14 shrink-0 bg-[#09090B] border-b border-[#232329] px-4 lg:px-7 flex items-center justify-between">
      {/* Minimalist Architectural Wordmark + Quiet Playlist Context */}
      <div className="flex items-center space-x-3 lg:space-x-4 min-w-0">
        <div className="flex items-center space-x-2 shrink-0">
          <span className="w-2.5 h-2.5 bg-volt inline-block" />
          <span className="font-tv-display text-base lg:text-lg font-bold tracking-tight text-paper">
            VOLT
          </span>
        </div>

        <span className="h-4 w-px bg-[#232329] shrink-0" />

        <span className="font-tv-mono text-[11px] lg:text-xs text-muted truncate max-w-[160px] sm:max-w-[260px] flex items-center">
          {isLoading && channelCount === 0 ? (
            <>
              <span className="w-1.5 h-1.5 bg-volt inline-block mr-2 animate-hard-blink shrink-0" />
              <span className="text-volt">Loading playlist…</span>
            </>
          ) : activePlaylist ? (
            `${activePlaylist.name} · ${channelCount.toLocaleString()}`
          ) : (
            'No playlist'
          )}
        </span>
      </div>

      {/* Desktop / TV Editorial Navigation Tabs */}
      <nav className="hidden lg:flex items-center space-x-1">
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

      {/* Quiet Monospace Clock (+ Sync Portal link on mobile web) */}
      <div className="flex items-center space-x-3 shrink-0">
        {typeof window !== 'undefined' && window.location.pathname.startsWith('/watch') && (
          <a
            href="/"
            className="lg:hidden font-tv-mono text-[11px] text-volt border border-[#2C2C35] px-2 py-0.5"
          >
            TV Sync
          </a>
        )}
        <LiveClock className="font-tv-mono text-xs lg:text-base text-muted font-medium" />
      </div>
    </header>
  );
});

TopNavBar.displayName = 'TopNavBar';

interface RemoteLegendBarProps {
  onColorPress: (color: 'RED' | 'GREEN' | 'YELLOW' | 'BLUE') => void;
  isFavorite?: boolean;
  activeView?: AppView;
  onSelectView?: (view: AppView) => void;
}

export const RemoteLegendBar: React.FC<RemoteLegendBarProps> = React.memo(({
  onColorPress,
  isFavorite = false,
  activeView,
  onSelectView,
}) => {
  const mobileTabs: Array<{ view: AppView; label: string }> = [
    { view: 'home', label: 'Home' },
    { view: 'live', label: 'Live' },
    { view: 'movies', label: 'Movies' },
    { view: 'series', label: 'Series' },
    { view: 'search', label: 'Search' },
  ];

  return (
    <>
      {/* Mobile / Tablet Touch Bottom Nav (< lg) */}
      {onSelectView && (
        <nav
          className="lg:hidden relative z-30 w-full shrink-0 bg-[#0B0B0E] border-t border-[#232329] grid grid-cols-5"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {mobileTabs.map((t) => {
            const active = activeView === t.view;
            return (
              <button
                key={t.view}
                type="button"
                onClick={() => onSelectView(t.view)}
                className={`py-3.5 text-center font-tv-display text-xs relative transition-colors ${
                  active ? 'text-volt font-semibold bg-[#141418]' : 'text-muted'
                }`}
              >
                {active && (
                  <span className="absolute top-0 left-3 right-3 h-[2px] bg-volt" />
                )}
                {t.label}
              </button>
            );
          })}
        </nav>
      )}

      {/* Desktop / TV Remote Legend Strip (lg+) */}
      <footer className="hidden lg:flex w-full h-9 shrink-0 bg-[#09090B] border-t border-[#1D1D23] px-7 items-center justify-between font-tv-mono text-xs text-muted">
      <div className="flex items-center space-x-6">
        <button
          type="button"
          onClick={() => onColorPress('RED')}
          className="bg-transparent border-0 p-0 flex items-center hover:text-paper cursor-pointer transition-colors"
        >
          <span className="w-2 h-2 bg-[#E11D48] inline-block mr-2" />
          <span>{isFavorite ? 'Unfavorite' : 'Favorite'}</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('GREEN')}
          className="bg-transparent border-0 p-0 flex items-center hover:text-paper cursor-pointer transition-colors"
        >
          <span className="w-2 h-2 bg-volt inline-block mr-2" />
          <span>Guide</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('YELLOW')}
          className="bg-transparent border-0 p-0 flex items-center hover:text-paper cursor-pointer transition-colors"
        >
          <span className="w-2 h-2 bg-[#F59E0B] inline-block mr-2" />
          <span>Audio &amp; Subs</span>
        </button>

        <button
          type="button"
          onClick={() => onColorPress('BLUE')}
          className="bg-transparent border-0 p-0 flex items-center hover:text-paper cursor-pointer transition-colors"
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
    </>
  );
});

RemoteLegendBar.displayName = 'RemoteLegendBar';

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
  subtitleStyle?: SubtitleStyle;
  onSelectAudio: (id: number) => void;
  onSelectSubtitle: (id: number) => void;
  onChangeSubtitleStyle?: (style: SubtitleStyle) => void;
  onClose: () => void;
}

export const AudioSubtitleModal: React.FC<AudioSubtitleModalProps> = ({
  isOpen,
  audioTracks,
  subtitleTracks,
  subtitleStyle = { size: 'md', bgOpacity: 'half', color: 'white' },
  onSelectAudio,
  onSelectSubtitle,
  onChangeSubtitleStyle,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6 sm:p-8">
      <div className="w-full max-w-2xl bg-[#111114] border border-[#2C2C35] max-h-[90vh] overflow-y-auto">
        <div className="px-7 py-5 border-b border-[#232329] flex items-center justify-between">
          <div>
            <div className="font-tv-mono text-xs text-muted uppercase tracking-widest">
              Playback · Preferences Saved Automatically
            </div>
            <h2 className="font-tv-display text-2xl text-paper mt-0.5">Audio &amp; Subtitles</h2>
          </div>
          <span className="font-tv-mono text-xs text-muted">BACK to close</span>
        </div>

        <div className="p-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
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

        {onChangeSubtitleStyle && (
          <div className="px-7 pb-6 pt-4 border-t border-[#1D1D23] space-y-3">
            <div className="font-tv-mono text-xs text-muted uppercase tracking-wider">
              Subtitle Appearance
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="font-tv-mono text-[10px] text-[#666672] uppercase mb-1.5">Size</div>
                <div className="flex items-center space-x-1.5">
                  {(['sm', 'md', 'lg'] as const).map((sz) => (
                    <BrutalButton
                      key={`sub-sz-${sz}`}
                      focusId={`modal-sub-sz-${sz}`}
                      scope="audio-modal"
                      variant={subtitleStyle.size === sz ? 'volt' : 'dark'}
                      onPress={() => onChangeSubtitleStyle({ ...subtitleStyle, size: sz })}
                      className="flex-1 py-1.5 text-xs justify-center uppercase"
                    >
                      {sz}
                    </BrutalButton>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-tv-mono text-[10px] text-[#666672] uppercase mb-1.5">Background</div>
                <div className="flex items-center space-x-1.5">
                  {(
                    [
                      { id: 'none', label: 'Off' },
                      { id: 'half', label: '50%' },
                      { id: 'solid', label: 'Solid' },
                    ] as const
                  ).map((bg) => (
                    <BrutalButton
                      key={`sub-bg-${bg.id}`}
                      focusId={`modal-sub-bg-${bg.id}`}
                      scope="audio-modal"
                      variant={subtitleStyle.bgOpacity === bg.id ? 'volt' : 'dark'}
                      onPress={() => onChangeSubtitleStyle({ ...subtitleStyle, bgOpacity: bg.id })}
                      className="flex-1 py-1.5 text-xs justify-center"
                    >
                      {bg.label}
                    </BrutalButton>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-tv-mono text-[10px] text-[#666672] uppercase mb-1.5">Color</div>
                <div className="flex items-center space-x-1.5">
                  {(
                    [
                      { id: 'white', label: 'White' },
                      { id: 'yellow', label: 'Yellow' },
                    ] as const
                  ).map((col) => (
                    <BrutalButton
                      key={`sub-col-${col.id}`}
                      focusId={`modal-sub-col-${col.id}`}
                      scope="audio-modal"
                      variant={subtitleStyle.color === col.id ? 'volt' : 'dark'}
                      onPress={() => onChangeSubtitleStyle({ ...subtitleStyle, color: col.id })}
                      className="flex-1 py-1.5 text-xs justify-center"
                    >
                      {col.label}
                    </BrutalButton>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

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

interface PinModalProps {
  isOpen: boolean;
  mode: 'verify' | 'setup';
  title: string;
  subtitle?: string;
  errorMsg?: string | null;
  onSubmitPin: (pin: string) => void;
  onCancel: () => void;
}

export const PinModal: React.FC<PinModalProps> = ({
  isOpen,
  mode,
  title,
  subtitle,
  errorMsg,
  onSubmitPin,
  onCancel,
}) => {
  const [digits, setDigits] = useState('');

  useEffect(() => {
    if (isOpen) setDigits('');
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const pushDigit = (d: string) => {
    const next = (digits + d).slice(0, 4);
    setDigits(next);
    if (next.length === 4) {
      window.setTimeout(() => {
        onSubmitPin(next);
        setDigits('');
      }, 120);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-[#111114] border border-[#2C2C35]">
        <div className="h-[2px] bg-volt" />
        <div className="p-6">
          <div className="font-tv-mono text-[11px] text-volt uppercase tracking-widest">
            Parental Control
          </div>
          <h2 className="font-tv-display text-2xl text-paper mt-1">{title}</h2>
          {subtitle && <p className="text-xs text-muted mt-1">{subtitle}</p>}

          {/* 4-Digit Visual Indicator */}
          <div className="mt-5 flex items-center justify-center space-x-3">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={`w-12 h-12 border flex items-center justify-center font-tv-mono text-2xl ${
                  digits.length > idx
                    ? 'border-volt bg-[#18181F] text-volt'
                    : 'border-[#2C2C35] bg-[#09090B] text-[#3F3F4A]'
                }`}
              >
                {digits.length > idx ? '●' : '·'}
              </div>
            ))}
          </div>

          {errorMsg && (
            <div className="mt-3 text-center font-tv-mono text-xs text-[#FB7185]">{errorMsg}</div>
          )}

          {/* 10-Foot Remote Friendly Number Pad */}
          <div className="mt-5 grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <BrutalButton
                key={`pin-${d}`}
                focusId={`pin-key-${d}`}
                scope="pin-modal"
                variant="dark"
                onPress={() => pushDigit(d)}
                className="py-3 text-base justify-center font-tv-mono"
              >
                {d}
              </BrutalButton>
            ))}
            <BrutalButton
              focusId="pin-key-cancel"
              scope="pin-modal"
              variant="default"
              onPress={onCancel}
              className="py-3 text-xs justify-center font-tv-mono"
            >
              Cancel
            </BrutalButton>
            <BrutalButton
              focusId="pin-key-0"
              scope="pin-modal"
              variant="dark"
              onPress={() => pushDigit('0')}
              className="py-3 text-base justify-center font-tv-mono"
            >
              0
            </BrutalButton>
            <BrutalButton
              focusId="pin-key-del"
              scope="pin-modal"
              variant="coral"
              onPress={() => setDigits((s) => s.slice(0, -1))}
              className="py-3 text-xs justify-center font-tv-mono"
            >
              Del
            </BrutalButton>
          </div>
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
