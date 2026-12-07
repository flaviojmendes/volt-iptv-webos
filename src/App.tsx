import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppSettings,
  AppView,
  AspectRatioMode,
  Channel,
  EpgProgram,
  PlayerTrack,
  PlaylistMeta,
  StreamTelemetry,
  XtreamCredentials,
} from './types/iptv';
import {
  DEFAULT_SETTINGS,
  deletePlaylistBundle,
  listPlaylists,
  loadFavorites,
  loadPlaylistChannels,
  loadPlaylistEpg,
  loadSettings,
  loadWatchHistory,
  pushWatchHistory,
  saveFavorites,
  savePlaylistBundle,
  saveSettings,
} from './storage/db';
import {
  DEMO_CHANNELS,
  generateEpgForChannels,
  generateStressTestChannels,
} from './data/demoStreams';
import {
  fetchM3UPlaylist,
  fetchXtreamPlaylist,
  parseM3U,
  upgradeToM3uPlusIfApplicable,
} from './services/parsers';
import { getCompanionBaseUrl, getOrCreateTvDeviceCode, setLastSyncedRevision } from './config/companion';
import { SpatialNavigationProvider, useSpatialNavigation } from './navigation/SpatialNavigation';
import {
  AudioSubtitleModal,
  BrutalToast,
  ExitConfirmModal,
  NumericZapHud,
  RemoteLegendBar,
  TopNavBar,
} from './components/Overlays';
import { VideoPlayerHandle } from './components/VideoPlayer';
import { OnboardingView } from './views/OnboardingView';
import { LiveTVView } from './views/LiveTVView';
import { FullscreenPlayerView } from './views/FullscreenPlayerView';
import { EpgGuideView } from './views/EpgGuideView';
import { SearchView } from './views/SearchView';

declare global {
  interface Window {
    webOS?: {
      platform?: { tv?: boolean };
      platformBack?: () => void;
    };
  }
}

const ASPECT_MODES: AspectRatioMode[] = ['16:9', 'fill', '4:3', 'original'];

interface AppShellProps {
  activeScope: string;
  activeView: AppView;
  isFullscreen: boolean;
  osdVisible: boolean;
  audioModalOpen: boolean;
  exitModalOpen: boolean;
  playlists: PlaylistMeta[];
  activePlaylist: PlaylistMeta | null;
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  activeChannel: Channel | null;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  settings: AppSettings;
  nowMs: number;
  loadingPlaylist: boolean;
  playlistError: string | null;
  numericDigits: string;
  audioTracks: PlayerTrack[];
  subtitleTracks: PlayerTrack[];
  toastMsg: string | null;
  fullscreenPlayerRef: React.RefObject<VideoPlayerHandle>;
  onSelectView: (view: AppView) => void;
  onLoadDemo: () => void;
  onLoadStressTest: () => void;
  onImportM3UUrl: (url: string, name?: string) => void;
  onImportM3UText: (text: string, name?: string) => void;
  onImportXtream: (creds: XtreamCredentials) => void;
  onSelectPlaylist: (id: string) => void;
  onDeletePlaylist: (id: string) => void;
  onTuneChannel: (channel: Channel, goFullscreen: boolean) => void;
  onToggleFavorite: (channel: Channel | null) => void;
  onCycleAspectRatio: () => void;
  onOpenAudioModal: () => void;
  onCloseAudioModal: () => void;
  onSelectAudioTrack: (id: number) => void;
  onSelectSubtitleTrack: (id: number) => void;
  onMinimizeFullscreen: () => void;
  onChannelStep: (delta: 1 | -1) => void;
  onColorKey: (color: 'RED' | 'GREEN' | 'YELLOW' | 'BLUE') => void;
  onCancelExit: () => void;
  onConfirmExit: () => void;
  onTelemetryChange: (t: StreamTelemetry) => void;
  onTracksChange: (a: PlayerTrack[], s: PlayerTrack[]) => void;
}

const AppShell: React.FC<AppShellProps> = (props) => {
  const { setFocus } = useSpatialNavigation();

  // Focus initial modal CTA when modals open
  useEffect(() => {
    if (props.audioModalOpen) {
      window.setTimeout(() => setFocus('modal-audio-close', { scroll: false }), 40);
    }
  }, [props.audioModalOpen, setFocus]);

  useEffect(() => {
    if (props.exitModalOpen) {
      window.setTimeout(() => setFocus('exit-cancel', { scroll: false }), 40);
    }
  }, [props.exitModalOpen, setFocus]);

  // Focus Demo CTA on onboarding view
  useEffect(() => {
    if (props.activeView === 'onboarding' && !props.isFullscreen) {
      window.setTimeout(() => setFocus('onboard-demo-btn', { scroll: false }), 60);
    }
  }, [props.activeView, props.isFullscreen, setFocus]);

  const numericMatchedChannel = useMemo(() => {
    if (!props.numericDigits) return null;
    const num = parseInt(props.numericDigits, 10);
    return props.channels.find((c) => c.number === num) || null;
  }, [props.numericDigits, props.channels]);

  return (
    <div className="w-screen h-screen flex flex-col bg-obsidian text-paper overflow-hidden select-none">
      {/* Main Chrome (Hidden while Fullscreen Player covers viewport) */}
      {!props.isFullscreen && (
        <>
          <TopNavBar
            activeView={props.activeView}
            onSelectView={props.onSelectView}
            nowMs={props.nowMs}
            activePlaylist={props.activePlaylist}
            channelCount={props.channels.length}
          />

          <main className="flex-1 min-h-0 overflow-hidden relative">
            {props.activeView === 'onboarding' && (
              <OnboardingView
                playlists={props.playlists}
                activePlaylistId={props.activePlaylist?.id || null}
                loading={props.loadingPlaylist}
                errorMsg={props.playlistError}
                onLoadDemo={props.onLoadDemo}
                onLoadStressTest={props.onLoadStressTest}
                onImportM3UUrl={props.onImportM3UUrl}
                onImportM3UText={props.onImportM3UText}
                onImportXtream={props.onImportXtream}
                onSelectPlaylist={props.onSelectPlaylist}
                onDeletePlaylist={props.onDeletePlaylist}
              />
            )}

            {props.activeView === 'live' && (
              <LiveTVView
                channels={props.channels}
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                favoritesSet={props.favoritesSet}
                recentChannelIds={props.recentChannelIds}
                activeChannel={props.activeChannel}
                aspectRatio={props.settings.aspectRatio}
                onTuneChannel={props.onTuneChannel}
                onToggleFavorite={(ch) => props.onToggleFavorite(ch)}
                onOpenEpg={() => props.onSelectView('epg')}
                onTelemetryChange={props.onTelemetryChange}
                onTracksChange={props.onTracksChange}
                scope="root"
              />
            )}

            {props.activeView === 'epg' && (
              <EpgGuideView
                channels={props.channels}
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                activeChannelId={props.activeChannel?.id || null}
                onTuneChannel={props.onTuneChannel}
                scope="root"
              />
            )}

            {props.activeView === 'search' && (
              <SearchView
                channels={props.channels}
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                favoritesSet={props.favoritesSet}
                onTuneChannel={props.onTuneChannel}
                scope="root"
              />
            )}
          </main>

          <RemoteLegendBar
            onColorPress={props.onColorKey}
            isFavorite={
              props.activeChannel ? props.favoritesSet.has(props.activeChannel.id) : false
            }
          />
        </>
      )}

      {/* Fullscreen Player + Auto-Hiding OSD */}
      {props.isFullscreen && props.activeChannel && (
        <FullscreenPlayerView
          channel={props.activeChannel}
          epgMap={props.epgMap}
          nowMs={props.nowMs}
          isFavorite={props.favoritesSet.has(props.activeChannel.id)}
          aspectRatio={props.settings.aspectRatio}
          osdVisible={props.osdVisible}
          playerRef={props.fullscreenPlayerRef}
          onToggleFavorite={() => props.onToggleFavorite(props.activeChannel)}
          onOpenEpg={() => {
            props.onMinimizeFullscreen();
            props.onSelectView('epg');
          }}
          onCycleAspectRatio={props.onCycleAspectRatio}
          onOpenAudioModal={props.onOpenAudioModal}
          onMinimizeToGuide={props.onMinimizeFullscreen}
          onChannelStep={props.onChannelStep}
          onTelemetryChange={props.onTelemetryChange}
          onTracksChange={props.onTracksChange}
          scope="fullscreen"
        />
      )}

      {/* Global Overlays */}
      <NumericZapHud digits={props.numericDigits} matchedChannel={numericMatchedChannel} />

      <AudioSubtitleModal
        isOpen={props.audioModalOpen}
        audioTracks={props.audioTracks}
        subtitleTracks={props.subtitleTracks}
        onSelectAudio={props.onSelectAudioTrack}
        onSelectSubtitle={props.onSelectSubtitleTrack}
        onClose={props.onCloseAudioModal}
      />

      <ExitConfirmModal
        isOpen={props.exitModalOpen}
        onCancel={props.onCancelExit}
        onConfirmExit={props.onConfirmExit}
      />

      <BrutalToast message={props.toastMsg} />
    </div>
  );
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [playlists, setPlaylists] = useState<PlaylistMeta[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [epgMap, setEpgMap] = useState<Record<string, EpgProgram[]>>({});
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    loadWatchHistory().map((h) => h.channelId)
  );

  const [activeView, setActiveView] = useState<AppView>('onboarding');
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [osdVisible, setOsdVisible] = useState<boolean>(true);
  const [audioModalOpen, setAudioModalOpen] = useState<boolean>(false);
  const [exitModalOpen, setExitModalOpen] = useState<boolean>(false);

  const [loadingPlaylist, setLoadingPlaylist] = useState<boolean>(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [numericDigits, setNumericDigits] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [audioTracks, setAudioTracks] = useState<PlayerTrack[]>([
    { id: 0, label: 'DEFAULT STEREO (AAC)', lang: 'en', active: true },
  ]);
  const [subtitleTracks, setSubtitleTracks] = useState<PlayerTrack[]>([
    { id: -1, label: 'OFF (DISABLED)', active: true },
  ]);

  const fullscreenPlayerRef = useRef<VideoPlayerHandle | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const digitTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // Live 1-second TV wall-clock ticker
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Persist settings whenever updated
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Helper to commit a playlist to IndexedDB + activate Live TV
  const activatePlaylistData = useCallback(
    async (meta: PlaylistMeta, list: Channel[], epg: Record<string, EpgProgram[]>) => {
      await savePlaylistBundle(meta, list, epg);
      const updatedList = await listPlaylists();
      setPlaylists(updatedList);
      setChannels(list);
      setEpgMap(epg);
      const first = list[0] || null;
      setActiveChannel(first);
      setSettings((prev) => ({
        ...prev,
        activePlaylistId: meta.id,
        lastChannelId: first?.id || null,
      }));
      setActiveView('live');
      setIsFullscreen(false);
      setPlaylistError(null);
      showToast(`LOADED ${meta.name} (${list.length.toLocaleString()} CH)`);
    },
    [showToast]
  );

  // Hydrate saved playlists from IndexedDB on boot
  useEffect(() => {
    let mounted = true;
    (async () => {
      const saved = await listPlaylists();
      if (!mounted) return;
      setPlaylists(saved);

      const targetId =
        settings.activePlaylistId && saved.some((p) => p.id === settings.activePlaylistId)
          ? settings.activePlaylistId
          : saved[0]?.id;

      if (targetId) {
        const [chList, epg] = await Promise.all([
          loadPlaylistChannels(targetId),
          loadPlaylistEpg(targetId),
        ]);
        if (!mounted) return;
        if (chList.length > 0) {
          setChannels(chList);
          setEpgMap(epg);
          const restored =
            chList.find((c) => c.id === settings.lastChannelId) || chList[0];
          setActiveChannel(restored);
          setActiveView('live');

          // One-time automatic re-parse & m3u_plus upgrade if cached playlist lacks categories
          const activeMeta = saved.find((p) => p.id === targetId);
          const distinctExistingGroups = new Set(
            chList.map((c) => (c.group || 'General').trim().toLowerCase())
          );
          const needsM3uPlusUpgrade =
            Boolean(activeMeta?.url) &&
            upgradeToM3uPlusIfApplicable(activeMeta!.url!) !== activeMeta!.url!;
          const lacksRealGroups =
            chList.length > 0 &&
            (distinctExistingGroups.size <= 1 ||
              Array.from(distinctExistingGroups).every((g) =>
                ['general', 'live tv', 'movies', 'series'].includes(g)
              ));
          const parserVer = localStorage.getItem('volt_parser_ver');

          if ((needsM3uPlusUpgrade || lacksRealGroups) && parserVer !== 'v3') {
            localStorage.setItem('volt_parser_ver', 'v3');
            (async () => {
              try {
                let reparsed: Channel[] | null = null;
                let effectiveUrl = activeMeta?.url;

                if (activeMeta?.sourceType === 'm3u_url' && activeMeta.url) {
                  effectiveUrl = upgradeToM3uPlusIfApplicable(activeMeta.url);
                  reparsed = await fetchM3UPlaylist(activeMeta.url);
                } else if (
                  activeMeta?.sourceType === 'xtream' &&
                  activeMeta.xtreamServer &&
                  activeMeta.xtreamUsername &&
                  activeMeta.xtreamPassword
                ) {
                  reparsed = await fetchXtreamPlaylist({
                    serverUrl: activeMeta.xtreamServer,
                    username: activeMeta.xtreamUsername,
                    password: activeMeta.xtreamPassword,
                    playlistName: activeMeta.name,
                  });
                } else {
                  const code = getOrCreateTvDeviceCode();
                  const baseUrl = getCompanionBaseUrl();
                  const res = await fetch(`${baseUrl}/api/tv?code=${encodeURIComponent(code)}&role=tv`, {
                    cache: 'no-store',
                  });
                  if (res.ok) {
                    const data = await res.json();
                    const newest = data?.device?.playlists?.[0];
                    if (newest) {
                      if (data.device?.revision) setLastSyncedRevision(data.device.revision);
                      if (newest.type === 'm3u_url' && newest.url) {
                        effectiveUrl = upgradeToM3uPlusIfApplicable(newest.url);
                        reparsed = await fetchM3UPlaylist(newest.url);
                      } else if (newest.type === 'm3u_text' && newest.text) {
                        reparsed = parseM3U(newest.text, 'raw');
                      } else if (newest.type === 'xtream' && newest.serverUrl && newest.username && newest.password) {
                        reparsed = await fetchXtreamPlaylist({
                          serverUrl: newest.serverUrl,
                          username: newest.username,
                          password: newest.password,
                          playlistName: newest.name,
                        });
                      }
                    }
                  }
                }

                if (mounted && reparsed && reparsed.length > 0 && activeMeta) {
                  const nextEpg = generateEpgForChannels(reparsed, 200);
                  const updatedMeta: PlaylistMeta = {
                    ...activeMeta,
                    url: effectiveUrl || activeMeta.url,
                    channelCount: reparsed.length,
                    updatedAt: Date.now(),
                  };
                  await savePlaylistBundle(updatedMeta, reparsed, nextEpg);
                  if (!mounted) return;
                  setChannels(reparsed);
                  setEpgMap(nextEpg);
                  setActiveChannel(reparsed[0]);
                  const distinctGroups = new Set(reparsed.map((c) => c.group)).size;
                  showToast(`Loaded ${distinctGroups} groups (${reparsed.length.toLocaleString()} ch)`);
                }
              } catch {
                // Non-fatal; user can also reload manually in Playlists
              }
            })();
          }
          return;
        }
      }
      // First boot with no saved playlist: stay on Onboarding with one-click Demo button
      setActiveView('onboarding');
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // OSD 4-second auto-hide watchdog in Fullscreen mode
  const pokeOsd = useCallback(() => {
    if (!isFullscreen) return;
    setOsdVisible(true);
    if (osdTimerRef.current !== null) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => {
      setOsdVisible(false);
    }, settings.osdTimeoutMs || DEFAULT_SETTINGS.osdTimeoutMs);
  }, [isFullscreen, settings.osdTimeoutMs]);

  useEffect(() => {
    if (isFullscreen) {
      pokeOsd();
    } else if (osdTimerRef.current !== null) {
      window.clearTimeout(osdTimerRef.current);
    }
    return () => {
      if (osdTimerRef.current !== null) window.clearTimeout(osdTimerRef.current);
    };
  }, [isFullscreen, pokeOsd]);

  // Playlist Import Actions
  const handleLoadDemo = useCallback(async () => {
    setLoadingPlaylist(true);
    setPlaylistError(null);
    try {
      const epg = generateEpgForChannels(DEMO_CHANNELS);
      const meta: PlaylistMeta = {
        id: 'demo-fta-v1',
        name: 'FREE-TO-AIR DEMO STREAMS',
        sourceType: 'demo',
        channelCount: DEMO_CHANNELS.length,
        updatedAt: Date.now(),
      };
      await activatePlaylistData(meta, DEMO_CHANNELS, epg);
    } catch (err: any) {
      setPlaylistError(err?.message || 'Failed to load demo streams');
    } finally {
      setLoadingPlaylist(false);
    }
  }, [activatePlaylistData]);

  const handleLoadStressTest = useCallback(async () => {
    setLoadingPlaylist(true);
    setPlaylistError(null);
    try {
      const stressChannels = generateStressTestChannels(12000);
      const epg = generateEpgForChannels(stressChannels, 120);
      const meta: PlaylistMeta = {
        id: 'stress-12k-v1',
        name: '12,000 CH STRESS TEST',
        sourceType: 'stress_test',
        channelCount: stressChannels.length,
        updatedAt: Date.now(),
      };
      await activatePlaylistData(meta, stressChannels, epg);
    } catch (err: any) {
      setPlaylistError(err?.message || 'Failed to generate stress test playlist');
    } finally {
      setLoadingPlaylist(false);
    }
  }, [activatePlaylistData]);

  const handleImportM3UUrl = useCallback(
    async (url: string, name?: string) => {
      setLoadingPlaylist(true);
      setPlaylistError(null);
      try {
        const list = await fetchM3UPlaylist(url);
        const epg = generateEpgForChannels(list, 200);
        const meta: PlaylistMeta = {
          id: `m3u-${Date.now()}`,
          name: (name || 'M3U PLAYLIST').toUpperCase(),
          sourceType: 'm3u_url',
          url: upgradeToM3uPlusIfApplicable(url.trim()),
          channelCount: list.length,
          updatedAt: Date.now(),
        };
        await activatePlaylistData(meta, list, epg);
      } catch (err: any) {
        setPlaylistError(err?.message || 'Failed to fetch M3U URL');
      } finally {
        setLoadingPlaylist(false);
      }
    },
    [activatePlaylistData]
  );

  const handleImportM3UText = useCallback(
    async (text: string, name?: string) => {
      setLoadingPlaylist(true);
      setPlaylistError(null);
      try {
        const list = parseM3U(text, 'raw');
        if (list.length === 0) {
          throw new Error('No valid #EXTINF stream URLs found in pasted M3U text.');
        }
        const epg = generateEpgForChannels(list, 200);
        const meta: PlaylistMeta = {
          id: `raw-${Date.now()}`,
          name: (name || 'PASTED M3U').toUpperCase(),
          sourceType: 'm3u_text',
          channelCount: list.length,
          updatedAt: Date.now(),
        };
        await activatePlaylistData(meta, list, epg);
      } catch (err: any) {
        setPlaylistError(err?.message || 'Failed to parse M3U text');
      } finally {
        setLoadingPlaylist(false);
      }
    },
    [activatePlaylistData]
  );

  const handleImportXtream = useCallback(
    async (creds: XtreamCredentials) => {
      setLoadingPlaylist(true);
      setPlaylistError(null);
      try {
        const list = await fetchXtreamPlaylist(creds);
        const epg = generateEpgForChannels(list, 200);
        const meta: PlaylistMeta = {
          id: `xt-${Date.now()}`,
          name: (creds.playlistName || `XTREAM (${creds.username})`).toUpperCase(),
          sourceType: 'xtream',
          xtreamServer: creds.serverUrl,
          xtreamUsername: creds.username,
          xtreamPassword: creds.password,
          channelCount: list.length,
          updatedAt: Date.now(),
        };
        await activatePlaylistData(meta, list, epg);
      } catch (err: any) {
        setPlaylistError(err?.message || 'Xtream login failed');
      } finally {
        setLoadingPlaylist(false);
      }
    },
    [activatePlaylistData]
  );

  const handleSelectPlaylist = useCallback(
    async (id: string) => {
      setLoadingPlaylist(true);
      const [chList, epg] = await Promise.all([loadPlaylistChannels(id), loadPlaylistEpg(id)]);
      setChannels(chList);
      setEpgMap(epg);
      const first = chList[0] || null;
      setActiveChannel(first);
      setSettings((prev) => ({
        ...prev,
        activePlaylistId: id,
        lastChannelId: first?.id || null,
      }));
      setActiveView('live');
      setLoadingPlaylist(false);
      showToast(`SWITCHED PLAYLIST (${chList.length.toLocaleString()} CH)`);
    },
    [showToast]
  );

  const handleDeletePlaylist = useCallback(
    async (id: string) => {
      await deletePlaylistBundle(id);
      const remaining = await listPlaylists();
      setPlaylists(remaining);
      if (settings.activePlaylistId === id) {
        setChannels([]);
        setEpgMap({});
        setActiveChannel(null);
        setSettings((prev) => ({ ...prev, activePlaylistId: null, lastChannelId: null }));
      }
      showToast('PLAYLIST REMOVED');
    },
    [settings.activePlaylistId, showToast]
  );

  // Tune to a channel (optionally opening fullscreen)
  const handleTuneChannel = useCallback(
    (ch: Channel, goFullscreen: boolean) => {
      setActiveChannel(ch);
      setSettings((prev) => ({ ...prev, lastChannelId: ch.id }));
      if (settings.activePlaylistId) {
        const hist = pushWatchHistory(ch.id, settings.activePlaylistId);
        setRecentIds(hist.map((h) => h.channelId));
      }
      if (goFullscreen) {
        setIsFullscreen(true);
        setOsdVisible(true);
      }
    },
    [settings.activePlaylistId]
  );

  // Channel Up / Down Zapping (works in Fullscreen AND Live TV)
  const handleChannelStep = useCallback(
    (delta: 1 | -1) => {
      if (channels.length === 0) return;
      const curIdx = activeChannel
        ? channels.findIndex((c) => c.id === activeChannel.id)
        : 0;
      const nextIdx = (curIdx + delta + channels.length) % channels.length;
      const nextCh = channels[nextIdx];
      handleTuneChannel(nextCh, isFullscreen);
      if (isFullscreen) pokeOsd();
      showToast(`CH ${String(nextCh.number).padStart(3, '0')} // ${nextCh.name}`);
    },
    [channels, activeChannel, handleTuneChannel, isFullscreen, pokeOsd, showToast]
  );

  // Numeric Direct Channel Entry (0-9, auto-tunes after 1.5s)
  const handleDigitPress = useCallback(
    (digit: string) => {
      if (channels.length === 0) return;
      setNumericDigits((prev) => {
        const next = (prev + digit).slice(0, 5);
        if (digitTimerRef.current !== null) window.clearTimeout(digitTimerRef.current);
        digitTimerRef.current = window.setTimeout(() => {
          const num = parseInt(next, 10);
          const match = channels.find((c) => c.number === num);
          setNumericDigits('');
          if (match) {
            handleTuneChannel(match, isFullscreen || activeView === 'live');
            showToast(`TUNED CH ${String(match.number).padStart(3, '0')} // ${match.name}`);
          } else {
            showToast(`CHANNEL ${num} NOT FOUND`);
          }
        }, 1500);
        return next;
      });
    },
    [channels, handleTuneChannel, isFullscreen, activeView, showToast]
  );

  // Favorite Toggle
  const handleToggleFavorite = useCallback(
    (ch: Channel | null) => {
      if (!ch) return;
      setFavorites((prev) => {
        const exists = prev.includes(ch.id);
        const next = exists ? prev.filter((id) => id !== ch.id) : [ch.id, ...prev];
        saveFavorites(next);
        showToast(exists ? `REMOVED FROM FAVORITES: ${ch.name}` : `ADDED TO FAVORITES: ${ch.name}`);
        return next;
      });
    },
    [showToast]
  );

  // Aspect Ratio Cycle
  const handleCycleAspectRatio = useCallback(() => {
    setSettings((prev) => {
      const idx = ASPECT_MODES.indexOf(prev.aspectRatio);
      const next = ASPECT_MODES[(idx + 1) % ASPECT_MODES.length];
      showToast(`ASPECT RATIO: ${next.toUpperCase()}`);
      return { ...prev, aspectRatio: next };
    });
  }, [showToast]);

  // Select Top View (auto-loads Demo streams if entering Live/EPG/Search with 0 channels)
  const handleSelectView = useCallback(
    (view: AppView) => {
      setIsFullscreen(false);
      if (view !== 'onboarding' && channels.length === 0) {
        handleLoadDemo().then(() => setActiveView(view));
        return;
      }
      setActiveView(view);
    },
    [channels.length, handleLoadDemo]
  );

  // LG Color Buttons (Red=Fav, Green=EPG, Yellow=Audio/Subs, Blue=Search)
  const handleColorKey = useCallback(
    (color: 'RED' | 'GREEN' | 'YELLOW' | 'BLUE') => {
      if (color === 'RED') {
        handleToggleFavorite(activeChannel);
      } else if (color === 'GREEN') {
        if (isFullscreen) setIsFullscreen(false);
        handleSelectView(activeView === 'epg' ? 'live' : 'epg');
      } else if (color === 'YELLOW') {
        setAudioModalOpen((v) => !v);
      } else if (color === 'BLUE') {
        if (isFullscreen) setIsFullscreen(false);
        handleSelectView(activeView === 'search' ? 'live' : 'search');
      }
    },
    [activeChannel, activeView, handleSelectView, handleToggleFavorite, isFullscreen]
  );

  // Back Key (461 on webOS): Cleanly unwind overlays -> minimize fullscreen -> return to Live -> exit modal
  const handleBack = useCallback(() => {
    if (exitModalOpen) {
      setExitModalOpen(false);
      return;
    }
    if (audioModalOpen) {
      setAudioModalOpen(false);
      return;
    }
    if (isFullscreen) {
      setIsFullscreen(false);
      setActiveView('live');
      return;
    }
    if (activeView !== 'live' && channels.length > 0) {
      setActiveView('live');
      return;
    }
    setExitModalOpen(true);
  }, [exitModalOpen, audioModalOpen, isFullscreen, activeView, channels.length]);

  const handleConfirmExit = useCallback(() => {
    setExitModalOpen(false);
    if (window.webOS && typeof window.webOS.platformBack === 'function') {
      window.webOS.platformBack();
    }
    showToast('webOS EXIT SIGNAL SENT');
  }, [showToast]);

  const activeScope = exitModalOpen
    ? 'exit-modal'
    : audioModalOpen
    ? 'audio-modal'
    : isFullscreen
    ? 'fullscreen'
    : 'root';

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === settings.activePlaylistId) || null,
    [playlists, settings.activePlaylistId]
  );

  return (
    <SpatialNavigationProvider
      activeScope={activeScope}
      onBack={handleBack}
      onChannelStep={handleChannelStep}
      onColorKey={handleColorKey}
      onDigit={handleDigitPress}
      onInfo={() => {
        if (isFullscreen) setOsdVisible((v) => !v);
      }}
      onPlayPause={() => {
        if (isFullscreen) {
          fullscreenPlayerRef.current?.togglePlayPause();
          pokeOsd();
        }
      }}
      onStop={() => {
        if (isFullscreen) {
          setIsFullscreen(false);
          setActiveView('live');
          showToast('PLAYBACK STOPPED');
        }
      }}
      onSeekDelta={(seconds) => {
        if (isFullscreen) {
          fullscreenPlayerRef.current?.seekBy(seconds);
          pokeOsd();
          showToast(seconds > 0 ? `FORWARD +${seconds}S` : `REWIND ${seconds}S`);
        }
      }}
      onAnyActivity={pokeOsd}
    >
      <AppShell
        activeScope={activeScope}
        activeView={activeView}
        isFullscreen={isFullscreen}
        osdVisible={osdVisible}
        audioModalOpen={audioModalOpen}
        exitModalOpen={exitModalOpen}
        playlists={playlists}
        activePlaylist={activePlaylist}
        channels={channels}
        epgMap={epgMap}
        activeChannel={activeChannel}
        favoritesSet={favoritesSet}
        recentChannelIds={recentIds}
        settings={settings}
        nowMs={nowMs}
        loadingPlaylist={loadingPlaylist}
        playlistError={playlistError}
        numericDigits={numericDigits}
        audioTracks={audioTracks}
        subtitleTracks={subtitleTracks}
        toastMsg={toastMsg}
        fullscreenPlayerRef={fullscreenPlayerRef}
        onSelectView={handleSelectView}
        onLoadDemo={handleLoadDemo}
        onLoadStressTest={handleLoadStressTest}
        onImportM3UUrl={handleImportM3UUrl}
        onImportM3UText={handleImportM3UText}
        onImportXtream={handleImportXtream}
        onSelectPlaylist={handleSelectPlaylist}
        onDeletePlaylist={handleDeletePlaylist}
        onTuneChannel={handleTuneChannel}
        onToggleFavorite={handleToggleFavorite}
        onCycleAspectRatio={handleCycleAspectRatio}
        onOpenAudioModal={() => setAudioModalOpen(true)}
        onCloseAudioModal={() => setAudioModalOpen(false)}
        onSelectAudioTrack={(id) => {
          fullscreenPlayerRef.current?.setAudioTrack(id);
          setAudioTracks((prev) => prev.map((t) => ({ ...t, active: t.id === id })));
          showToast('AUDIO TRACK UPDATED');
        }}
        onSelectSubtitleTrack={(id) => {
          fullscreenPlayerRef.current?.setSubtitleTrack(id);
          setSubtitleTracks((prev) => prev.map((t) => ({ ...t, active: t.id === id })));
          showToast(id === -1 ? 'SUBTITLES OFF' : 'SUBTITLES UPDATED');
        }}
        onMinimizeFullscreen={() => {
          setIsFullscreen(false);
          setActiveView('live');
        }}
        onChannelStep={handleChannelStep}
        onColorKey={handleColorKey}
        onCancelExit={() => setExitModalOpen(false)}
        onConfirmExit={handleConfirmExit}
        onTelemetryChange={() => {}}
        onTracksChange={(aud, sub) => {
          setAudioTracks(aud);
          setSubtitleTracks(sub);
        }}
      />
    </SpatialNavigationProvider>
  );
};

export default App;
