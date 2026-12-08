import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppSettings,
  AppView,
  AspectRatioMode,
  Channel,
  ChannelVariant,
  EpgProgram,
  PlayerTrack,
  PlaylistMeta,
  RemoteCastCommand,
  SeriesShow,
  StreamTelemetry,
  SubtitleStyle,
  WatchProgressEntry,
  XtreamCredentials,
} from './types/iptv';
import {
  clearWatchProgressForChannel,
  DEFAULT_SETTINGS,
  deletePlaylistBundle,
  formatPlaybackTime,
  listPlaylists,
  loadFavorites,
  loadPlaylistChannels,
  loadPlaylistEpg,
  loadSettings,
  loadWatchHistory,
  loadWatchProgressList,
  pushWatchHistory,
  saveFavorites,
  savePlaylistBundle,
  savePlaylistEpg,
  saveSettings,
  saveWatchProgressList,
  upsertWatchProgress,
} from './storage/db';
import { generateEpgForChannels } from './utils/epg';
import { deduplicateLiveChannels } from './utils/liveDedupe';
import { buildXtreamXmltvUrl, fetchXmltvEpg } from './services/xmltv';
import { fetchTrendingTitles, TrendingCatalogData } from './services/metadata';
import {
  fetchM3UPlaylist,
  fetchXtreamPlaylist,
  parseM3U,
  parseM3UFile,
  upgradeToHlsOutputIfApplicable,
  upgradeToM3uPlusIfApplicable,
} from './services/parsers';
import {
  buildCleanGroups,
  buildMoviesCatalogAsync,
  buildSearchIndexAsync,
  buildSeriesCatalogAsync,
  countUniqueSeriesShows,
  getCachedSeriesCatalog,
  GroupSummary,
  hasLegacyJunkGroups,
  normalizeText,
  reclassifyCachedChannels,
  SearchIndexEntry,
} from './utils/catalog';
import { getCompanionBaseUrl, getOrCreateTvDeviceCode, setLastSyncedRevision } from './config/companion';
import {
  BackEventContext,
  SpatialNavigationProvider,
  useSpatialNavigation,
} from './navigation/SpatialNavigation';
import {
  AudioSubtitleModal,
  BrutalToast,
  ExitConfirmModal,
  NumericZapHud,
  PinModal,
  RemoteLegendBar,
  TopNavBar,
} from './components/Overlays';
import { MiniPlayer } from './components/MiniPlayer';
import { PersonCreditsModal, TrailerModal } from './components/TmdbDiscoveryModals';
import { VideoPlayerHandle } from './components/VideoPlayer';
import { HomeView } from './views/HomeView';
import { OnboardingView } from './views/OnboardingView';
import { WelcomeOnboarding } from './views/WelcomeOnboarding';
import { LiveTVView } from './views/LiveTVView';
import {
  loadSavedMosaicSlotIds,
  MosaicView,
  saveMosaicSlotIds,
} from './views/MosaicView';
import { MoviesView } from './views/MoviesView';
import { SeriesView } from './views/SeriesView';
import { FullscreenPlayerView, NextEpisodeInfo } from './views/FullscreenPlayerView';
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
  hydrating: boolean;
  bootLoading: boolean;
  hydratingMsg: string;
  activeView: AppView;
  isFullscreen: boolean;
  osdVisible: boolean;
  audioModalOpen: boolean;
  exitModalOpen: boolean;
  showWizard: boolean;
  playlists: PlaylistMeta[];
  activePlaylist: PlaylistMeta | null;
  channels: Channel[];
  liveChannels: Channel[];
  displayLiveChannels: Channel[];
  liveDuplicateCount: number;
  variantsByChannelId: Map<string, ChannelVariant[]>;
  movieChannels: Channel[];
  selectedMovie: Channel | null;
  seriesShowCount: number;
  seriesShows: SeriesShow[];
  seriesGroups: GroupSummary[];
  seriesLoading: boolean;
  selectedSeriesShow: SeriesShow | null;
  searchIndex: SearchIndexEntry[];
  quickSearchTopics: string[];
  epgMap: Record<string, EpgProgram[]>;
  epgLoading: boolean;
  trendingData: TrendingCatalogData | null;
  activeChannel: Channel | null;
  miniPlayerChannel: Channel | null;
  mosaicSlotIds: string[];
  mosaicPickerOpen: boolean;
  hasPreviousChannel: boolean;
  nextEpisodeInfo: NextEpisodeInfo | null;
  activeResumeSec: number;
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  watchProgress: WatchProgressEntry[];
  unlockedGroups: Set<string>;
  pinModal: { open: boolean; mode: 'verify' | 'setup'; title: string; subtitle?: string; error?: string | null };
  trailerModal: { open: boolean; title: string; key: string | null };
  personModalName: string | null;
  pairedTvCode: string | null;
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
  onSelectMovie: (movie: Channel | null) => void;
  onOpenMovieFromSearch: (movie: Channel) => void;
  onSelectSeriesShow: (show: SeriesShow | null) => void;
  onOpenSeriesShowFromSearch: (show: SeriesShow) => void;
  onImportM3UUrl: (url: string, name?: string) => Promise<boolean>;
  onImportM3UText: (text: string, name?: string) => Promise<boolean>;
  onImportM3UFile: (file: File) => Promise<boolean>;
  onImportXtream: (creds: XtreamCredentials) => Promise<boolean>;
  onSelectPlaylist: (id: string) => void;
  onDeletePlaylist: (id: string) => void;
  onOpenWizard: () => void;
  onCompleteWizard: () => void;
  onTuneChannel: (channel: Channel, goFullscreen: boolean) => void;
  onStartOverChannel: (channel: Channel) => void;
  onSaveWatchProgress: (channel: Channel, positionSec: number, durationSec: number) => void;
  onResumedPlayback: (positionSec: number) => void;
  onToggleFavorite: (channel: Channel | null) => void;
  onCycleAspectRatio: () => void;
  onOpenAudioModal: () => void;
  onCloseAudioModal: () => void;
  onSelectAudioTrack: (id: number) => void;
  onSelectSubtitleTrack: (id: number) => void;
  onChangeSubtitleStyle: (style: SubtitleStyle) => void;
  onMinimizeFullscreen: () => void;
  onMinimizeToMiniPlayer: () => void;
  onChangeMosaicSlotIds: (nextIds: string[]) => void;
  onSetMosaicPickerOpen: (open: boolean) => void;
  onAddToMosaic: (channel: Channel) => void;
  onCloseMiniPlayer: () => void;
  onExpandMiniPlayer: () => void;
  onPreviousChannel: () => void;
  onAutoFallbackNeeded: (failedChannel: Channel) => boolean;
  onSleepTriggered: () => void;
  onLoadXmltvEpg: (url: string) => Promise<void>;
  onToggleDedupeLive: () => void;
  onHideGroup: (groupId: string, label: string) => void;
  onUnhideAllGroups: () => void;
  onToggleParentalPin: () => void;
  onRequestUnlockGroup: (groupId: string, label: string, onUnlocked: () => void) => void;
  onSubmitPin: (pin: string) => void;
  onCancelPin: () => void;
  onOpenTrailer: (title: string, youtubeKey: string) => void;
  onCloseTrailer: () => void;
  onSelectPerson: (name: string) => void;
  onClosePerson: () => void;
  onCastToTv?: (channel: Channel) => void;
  onChannelStep: (delta: 1 | -1) => void;
  onColorKey: (color: 'RED' | 'GREEN' | 'YELLOW' | 'BLUE') => void;
  onCancelExit: () => void;
  onConfirmExit: () => void;
  onTelemetryChange: (t: StreamTelemetry) => void;
  onTracksChange: (a: PlayerTrack[], s: PlayerTrack[]) => void;
}

const AppShell: React.FC<AppShellProps> = (props) => {
  const { setFocus } = useSpatialNavigation();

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

  useEffect(() => {
    if (props.pinModal.open) {
      window.setTimeout(() => setFocus('pin-key-5', { scroll: false }), 40);
    }
  }, [props.pinModal.open, setFocus]);

  useEffect(() => {
    if (props.trailerModal.open) {
      window.setTimeout(() => setFocus('trailer-modal-close', { scroll: false }), 40);
    }
  }, [props.trailerModal.open, setFocus]);

  useEffect(() => {
    if (props.personModalName) {
      window.setTimeout(() => setFocus('person-modal-close', { scroll: false }), 40);
    }
  }, [props.personModalName, setFocus]);

  useEffect(() => {
    if (props.activeView === 'onboarding' && !props.isFullscreen) {
      window.setTimeout(() => setFocus('onboard-guide-btn', { scroll: false }), 60);
    }
  }, [props.activeView, props.isFullscreen, setFocus]);

  const numericMatchedChannel = useMemo(() => {
    if (!props.numericDigits) return null;
    const num = parseInt(props.numericDigits, 10);
    return props.liveChannels.find((c) => c.number === num) || props.channels.find((c) => c.number === num) || null;
  }, [props.numericDigits, props.liveChannels, props.channels]);

  if (props.hydrating) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#09090B] text-paper select-none px-6">
        <div className="flex items-center space-x-3">
          <span className="w-3.5 h-3.5 bg-volt inline-block" />
          <span className="font-tv-display text-3xl font-bold tracking-tight">VOLT</span>
        </div>
        <div className="mt-5 w-56 h-[3px] bg-[#1F1F26] overflow-hidden">
          <div className="h-full w-1/2 bg-volt animate-pulse" />
        </div>
        <div className="mt-3.5 font-tv-mono text-xs sm:text-sm text-paper/90 uppercase tracking-widest text-center">
          {props.hydratingMsg}
        </div>
        <div className="mt-1.5 font-tv-mono text-[11px] text-muted text-center">
          Please wait while your channels are prepared
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-[#09090B] text-paper overflow-hidden select-none">
      {!props.isFullscreen && (
        <>
          <TopNavBar
            activeView={props.activeView}
            onSelectView={props.onSelectView}
            activePlaylist={props.activePlaylist}
            channelCount={props.channels.length}
            liveCount={props.liveChannels.length}
            movieCount={props.movieChannels.length}
            seriesShowCount={props.seriesShowCount}
            isLoading={props.bootLoading || props.loadingPlaylist}
          />

          <main className="flex-1 min-h-0 overflow-hidden relative">
            <div key={`view-${props.activeView}`} className="tv-view-enter w-full h-full">
            {props.activeView === 'home' && (
              <HomeView
                liveChannels={props.displayLiveChannels}
                movies={props.movieChannels}
                seriesShows={props.seriesShows}
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                favoritesSet={props.favoritesSet}
                recentChannelIds={props.recentChannelIds}
                watchProgress={props.watchProgress}
                trendingData={props.trendingData}
                onTuneChannel={props.onTuneChannel}
                onOpenMovie={props.onOpenMovieFromSearch}
                onOpenSeriesShow={props.onOpenSeriesShowFromSearch}
                onNavigateView={(v) => props.onSelectView(v)}
                scope="root"
              />
            )}

            {props.activeView === 'onboarding' && (
              <OnboardingView
                playlists={props.playlists}
                activePlaylistId={props.activePlaylist?.id || null}
                loading={props.loadingPlaylist}
                errorMsg={props.playlistError}
                onImportM3UUrl={props.onImportM3UUrl}
                onImportM3UText={props.onImportM3UText}
                onImportM3UFile={props.onImportM3UFile}
                onImportXtream={props.onImportXtream}
                onSelectPlaylist={props.onSelectPlaylist}
                onDeletePlaylist={props.onDeletePlaylist}
                onOpenSetupGuide={props.onOpenWizard}
                epgXmlUrl={props.settings.epgXmlUrl}
                epgLoading={props.epgLoading}
                onLoadXmltvEpg={props.onLoadXmltvEpg}
                parentalPinSet={Boolean(props.settings.parentalPin)}
                onToggleParentalPin={props.onToggleParentalPin}
                dedupeLiveChannels={props.settings.dedupeLiveChannels !== false}
                onToggleDedupeLive={props.onToggleDedupeLive}
                hiddenGroups={props.settings.hiddenGroups || []}
                onUnhideAllGroups={props.onUnhideAllGroups}
              />
            )}

            {props.activeView === 'live' && (
              <LiveTVView
                channels={
                  props.displayLiveChannels.length > 0 ? props.displayLiveChannels : props.channels
                }
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                favoritesSet={props.favoritesSet}
                recentChannelIds={props.recentChannelIds}
                activeChannel={props.activeChannel}
                aspectRatio={props.settings.aspectRatio}
                isLoading={props.bootLoading || props.loadingPlaylist}
                loadingMessage={props.hydratingMsg}
                dedupeEnabled={props.settings.dedupeLiveChannels !== false}
                duplicateCount={props.liveDuplicateCount}
                variantsByChannelId={props.variantsByChannelId}
                hiddenGroups={props.settings.hiddenGroups || []}
                lockedGroups={props.settings.lockedGroups || ['adult']}
                parentalPinSet={Boolean(props.settings.parentalPin)}
                unlockedGroups={props.unlockedGroups}
                onToggleDedupe={props.onToggleDedupeLive}
                onHideGroup={props.onHideGroup}
                onRequestUnlockGroup={props.onRequestUnlockGroup}
                onAutoFallbackNeeded={props.onAutoFallbackNeeded}
                onAddToMosaic={props.onAddToMosaic}
                onCastToTv={props.onCastToTv}
                onTuneChannel={(ch, goFs) => {
                  if (ch.kind === 'movie') {
                    props.onOpenMovieFromSearch(ch);
                  } else {
                    props.onTuneChannel(ch, goFs);
                  }
                }}
                onToggleFavorite={(ch) => props.onToggleFavorite(ch)}
                onOpenEpg={() => props.onSelectView('epg')}
                onTelemetryChange={props.onTelemetryChange}
                onTracksChange={props.onTracksChange}
                scope="root"
              />
            )}

            {props.activeView === 'mosaic' && (
              <MosaicView
                channels={
                  props.displayLiveChannels.length > 0 ? props.displayLiveChannels : props.channels
                }
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                favoritesSet={props.favoritesSet}
                recentChannelIds={props.recentChannelIds}
                aspectRatio={props.settings.aspectRatio}
                slotIds={props.mosaicSlotIds}
                onChangeSlotIds={props.onChangeMosaicSlotIds}
                onWatchFullscreen={(ch) => props.onTuneChannel(ch, true)}
                pickerOpen={props.mosaicPickerOpen}
                onSetPickerOpen={props.onSetMosaicPickerOpen}
                scope="root"
              />
            )}

            {props.activeView === 'movies' && (
              <MoviesView
                movies={props.movieChannels}
                selectedMovie={props.selectedMovie}
                favoritesSet={props.favoritesSet}
                recentChannelIds={props.recentChannelIds}
                watchProgress={props.watchProgress}
                trendingData={props.trendingData}
                onSelectMovie={props.onSelectMovie}
                onPlayMovie={(m) => props.onTuneChannel(m, true)}
                onStartOverMovie={props.onStartOverChannel}
                onToggleFavorite={(m) => props.onToggleFavorite(m)}
                onSelectPerson={props.onSelectPerson}
                onOpenTrailer={props.onOpenTrailer}
                onCastToTv={props.onCastToTv}
                scope="root"
              />
            )}

            {props.activeView === 'series' && (
              <SeriesView
                shows={props.seriesShows}
                groups={props.seriesGroups}
                isLoadingShows={props.seriesLoading}
                selectedShow={props.selectedSeriesShow}
                favoritesSet={props.favoritesSet}
                watchProgress={props.watchProgress}
                trendingData={props.trendingData}
                onSelectShow={props.onSelectSeriesShow}
                onPlayEpisode={(ep) => props.onTuneChannel(ep, true)}
                onStartOverEpisode={props.onStartOverChannel}
                onToggleFavorite={(ch) => props.onToggleFavorite(ch)}
                onSelectPerson={props.onSelectPerson}
                onOpenTrailer={props.onOpenTrailer}
                onCastToTv={props.onCastToTv}
                scope="root"
              />
            )}

            {props.activeView === 'epg' && (
              <EpgGuideView
                channels={
                  props.displayLiveChannels.length > 0 ? props.displayLiveChannels : props.channels
                }
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                activeChannelId={props.activeChannel?.id || null}
                favoritesSet={props.favoritesSet}
                recentChannelIds={props.recentChannelIds}
                aspectRatio={props.settings.aspectRatio}
                hasRealXmltv={Boolean(props.settings.epgXmlUrl)}
                onTuneChannel={(ch, goFs) => {
                  if (ch.kind === 'movie') {
                    props.onOpenMovieFromSearch(ch);
                  } else {
                    props.onTuneChannel(ch, goFs);
                  }
                }}
                onToggleFavorite={(ch) => props.onToggleFavorite(ch)}
                onAddToMosaic={props.onAddToMosaic}
                onOpenEpgSettings={() => props.onSelectView('onboarding')}
                scope="root"
              />
            )}

            {props.activeView === 'search' && (
              <SearchView
                searchIndex={props.searchIndex}
                epgMap={props.epgMap}
                nowMs={props.nowMs}
                favoritesSet={props.favoritesSet}
                quickTopics={props.quickSearchTopics}
                onTuneChannel={(ch, goFs) => {
                  if (ch.kind === 'movie') {
                    props.onOpenMovieFromSearch(ch);
                  } else {
                    props.onTuneChannel(ch, goFs);
                  }
                }}
                onOpenSeriesShow={props.onOpenSeriesShowFromSearch}
                onCastToTv={props.onCastToTv}
                scope="root"
              />
            )}

            {/* Floating Live TV Mini-Player while browsing non-Live/non-Mosaic/non-EPG tabs */}
            </div>
            {props.miniPlayerChannel &&
              props.activeView !== 'live' &&
              props.activeView !== 'mosaic' &&
              props.activeView !== 'epg' && (
              <MiniPlayer
                channel={props.miniPlayerChannel}
                aspectRatio={props.settings.aspectRatio}
                onExpand={props.onExpandMiniPlayer}
                onClose={props.onCloseMiniPlayer}
              />
            )}
          </main>

          <RemoteLegendBar
            onColorPress={props.onColorKey}
            isFavorite={
              props.activeChannel ? props.favoritesSet.has(props.activeChannel.id) : false
            }
            activeView={props.activeView}
            onSelectView={props.onSelectView}
          />
        </>
      )}

      {props.isFullscreen && props.activeChannel && (
        <FullscreenPlayerView
          channel={props.activeChannel}
          epgMap={props.epgMap}
          nowMs={props.nowMs}
          isFavorite={props.favoritesSet.has(props.activeChannel.id)}
          aspectRatio={props.settings.aspectRatio}
          osdVisible={props.osdVisible}
          playerRef={props.fullscreenPlayerRef}
          initialPositionSec={props.activeResumeSec}
          preferredAudioLang={props.settings.preferredAudioLang}
          preferredSubtitleLang={props.settings.preferredSubtitleLang}
          variants={props.variantsByChannelId.get(props.activeChannel.id) || []}
          hasPreviousChannel={props.hasPreviousChannel}
          nextEpisode={props.nextEpisodeInfo}
          onSwitchVariant={(nextCh) => props.onTuneChannel(nextCh, true)}
          onAutoFallbackNeeded={props.onAutoFallbackNeeded}
          onPreviousChannel={props.onPreviousChannel}
          onPlayNextEpisode={(nextEpCh) => props.onTuneChannel(nextEpCh, true)}
          onMinimizeToMiniPlayer={props.onMinimizeToMiniPlayer}
          onOpenMosaicWithChannel={props.onAddToMosaic}
          onProgressSave={props.onSaveWatchProgress}
          onResumed={props.onResumedPlayback}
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
          onSleepTriggered={props.onSleepTriggered}
          scope="fullscreen"
        />
      )}

      <NumericZapHud digits={props.numericDigits} matchedChannel={numericMatchedChannel} />

      <AudioSubtitleModal
        isOpen={props.audioModalOpen}
        audioTracks={props.audioTracks}
        subtitleTracks={props.subtitleTracks}
        subtitleStyle={props.settings.subtitleStyle}
        onSelectAudio={props.onSelectAudioTrack}
        onSelectSubtitle={props.onSelectSubtitleTrack}
        onChangeSubtitleStyle={props.onChangeSubtitleStyle}
        onClose={props.onCloseAudioModal}
      />

      <PinModal
        isOpen={props.pinModal.open}
        mode={props.pinModal.mode}
        title={props.pinModal.title}
        subtitle={props.pinModal.subtitle}
        errorMsg={props.pinModal.error}
        onSubmitPin={props.onSubmitPin}
        onCancel={props.onCancelPin}
      />

      <TrailerModal
        isOpen={props.trailerModal.open}
        title={props.trailerModal.title}
        youtubeKey={props.trailerModal.key}
        onClose={props.onCloseTrailer}
      />

      <PersonCreditsModal
        personName={props.personModalName}
        movies={props.movieChannels}
        seriesShows={props.seriesShows}
        onSelectMovie={props.onOpenMovieFromSearch}
        onSelectSeries={props.onOpenSeriesShowFromSearch}
        onClose={props.onClosePerson}
      />

      <ExitConfirmModal
        isOpen={props.exitModalOpen}
        onCancel={props.onCancelExit}
        onConfirmExit={props.onConfirmExit}
      />

      {props.showWizard && !props.isFullscreen && (
        <WelcomeOnboarding
          loading={props.loadingPlaylist}
          errorMsg={props.playlistError}
          liveCount={props.liveChannels.length}
          movieCount={props.movieChannels.length}
          seriesShowCount={props.seriesShowCount}
          activePlaylistName={props.activePlaylist?.name || null}
          hasExistingPlaylist={props.channels.length > 0}
          onImportM3UUrl={props.onImportM3UUrl}
          onImportM3UText={props.onImportM3UText}
          onImportM3UFile={props.onImportM3UFile}
          onImportXtream={props.onImportXtream}
          onComplete={props.onCompleteWizard}
        />
      )}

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
  const [watchProgress, setWatchProgress] = useState<WatchProgressEntry[]>(() =>
    loadWatchProgressList()
  );
  const [forceStartFromZero, setForceStartFromZero] = useState<boolean>(false);

  const [hydrating, setHydrating] = useState<boolean>(true);
  const [bootLoading, setBootLoading] = useState<boolean>(true);
  const [hydratingMsg, setHydratingMsg] = useState<string>('Loading your channels…');
  const [activeView, setActiveView] = useState<AppView>(() => {
    if (typeof window !== 'undefined') {
      const qView = new URLSearchParams(window.location.search).get('view');
      if (qView === 'search' || qView === 'home' || qView === 'movies' || qView === 'series') {
        return qView;
      }
    }
    return settings.activePlaylistId ? 'live' : 'onboarding';
  });
  const [selectedMovie, setSelectedMovie] = useState<Channel | null>(null);
  const [selectedSeriesShow, setSelectedSeriesShow] = useState<SeriesShow | null>(null);
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [miniPlayerChannel, setMiniPlayerChannel] = useState<Channel | null>(null);
  const [mosaicSlotIds, setMosaicSlotIds] = useState<string[]>(() => loadSavedMosaicSlotIds());
  const [mosaicPickerOpen, setMosaicPickerOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [osdVisible, setOsdVisible] = useState<boolean>(true);
  const [audioModalOpen, setAudioModalOpen] = useState<boolean>(false);
  const [exitModalOpen, setExitModalOpen] = useState<boolean>(false);
  const [showWizard, setShowWizard] = useState<boolean>(false);

  const [epgLoading, setEpgLoading] = useState<boolean>(false);
  const [trendingData, setTrendingData] = useState<TrendingCatalogData | null>(null);
  const [unlockedGroups, setUnlockedGroups] = useState<Set<string>>(() => new Set());
  const [pinModal, setPinModal] = useState<{
    open: boolean;
    mode: 'verify' | 'setup';
    title: string;
    subtitle?: string;
    error?: string | null;
    targetGroupId?: string;
    onSuccess?: () => void;
  }>({ open: false, mode: 'verify', title: 'Enter PIN' });
  const [trailerModal, setTrailerModal] = useState<{
    open: boolean;
    title: string;
    key: string | null;
  }>({ open: false, title: '', key: null });
  const [personModalName, setPersonModalName] = useState<string | null>(null);

  const [previousLiveChannel, setPreviousLiveChannel] = useState<Channel | null>(null);
  const failedVariantsRef = useRef<Set<string>>(new Set());
  const handledCmdIdsRef = useRef<Set<string>>(new Set());
  const cloudSyncTimerRef = useRef<number | null>(null);
  const cloudSyncHydratedRef = useRef<boolean>(false);

  const isWebWatchMode =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/watch');
  const pairedTvCode = useMemo(() => {
    if (!isWebWatchMode) return null;
    try {
      const fromQ = new URLSearchParams(window.location.search)
        .get('code')
        ?.trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '');
      if (fromQ && fromQ.length >= 4) return fromQ;
      const savedRaw = localStorage.getItem('volt_portal_saved_tvs_v1');
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if (Array.isArray(parsed) && parsed[0]?.code) return String(parsed[0].code);
      }
    } catch {
      // ignore
    }
    return null;
  }, [isWebWatchMode]);

  const [loadingPlaylist, setLoadingPlaylist] = useState<boolean>(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [numericDigits, setNumericDigits] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [audioTracks, setAudioTracks] = useState<PlayerTrack[]>([
    { id: 0, label: 'Default Stereo (AAC)', lang: 'en', active: true },
  ]);
  const [subtitleTracks, setSubtitleTracks] = useState<PlayerTrack[]>([
    { id: -1, label: 'Off', active: true },
  ]);

  const fullscreenPlayerRef = useRef<VideoPlayerHandle | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const digitTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);

  // Lightweight single-pass partition on boot (zero eager SeriesEpisode / SearchIndex heap retention)
  const { liveChannels, movieChannels, seriesRaw, seriesShowCount } = useMemo(() => {
    const live: Channel[] = [];
    const movies: Channel[] = [];
    const seriesEps: Channel[] = [];

    for (let i = 0; i < channels.length; i++) {
      const c = channels[i];
      if (c.kind === 'movie') movies.push(c);
      else if (c.kind === 'series') seriesEps.push(c);
      else live.push(c);
    }

    return {
      liveChannels: live,
      movieChannels: movies,
      seriesRaw: seriesEps,
      seriesShowCount: countUniqueSeriesShows(seriesEps),
    };
  }, [channels]);

  // Smart Live TV Channel Deduplication + Variant Quality Map (fast O(N), ~10ms for 10K live channels)
  const { displayLiveChannels, variantsByChannelId, liveDuplicateCount } = useMemo(() => {
    const res = deduplicateLiveChannels(liveChannels);
    return {
      displayLiveChannels:
        settings.dedupeLiveChannels === false ? liveChannels : res.channels,
      variantsByChannelId: res.variantsByChannelId,
      liveDuplicateCount: res.duplicateCount,
    };
  }, [liveChannels, settings.dedupeLiveChannels]);

  // Non-blocking chunked Series catalog builder with per-playlist cache (0ms on repeat visits, zero UI freeze!)
  const seriesCacheRef = useRef<{
    source: Channel[];
    shows: SeriesShow[];
    groups: GroupSummary[];
  } | null>(null);
  const [seriesCatalogState, setSeriesCatalogState] = useState<{
    shows: SeriesShow[];
    groups: GroupSummary[];
    loading: boolean;
  }>({ shows: [], groups: [], loading: false });

  const needsSeriesCatalog =
    activeView === 'series' ||
    activeView === 'search' ||
    activeView === 'home' ||
    Boolean(personModalName) ||
    (isFullscreen && activeChannel?.kind === 'series');

  // Background pre-warm Movies & Series catalogs in gentle 5ms slices 1.2s after Live TV loads
  // so clicking Movies or Series opens INSTANTLY (<10ms) with zero waiting or UI freeze!
  useEffect(() => {
    if (bootLoading || (movieChannels.length === 0 && seriesRaw.length === 0)) return;
    let cancelled = false;
    const startTimer = window.setTimeout(async () => {
      if (cancelled) return;
      if (movieChannels.length > 0) {
        await buildMoviesCatalogAsync(movieChannels, () => cancelled, { background: true });
      }
      if (cancelled) return;
      if (seriesRaw.length > 0) {
        const res = await buildSeriesCatalogAsync(seriesRaw, () => cancelled, { background: true });
        if (!cancelled && res) {
          seriesCacheRef.current = { source: seriesRaw, shows: res.shows, groups: res.groups };
        }
      }
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
    };
  }, [bootLoading, movieChannels, seriesRaw]);

  useEffect(() => {
    if (!needsSeriesCatalog) return;
    if (seriesRaw.length === 0) {
      setSeriesCatalogState({ shows: [], groups: [], loading: false });
      return;
    }
    const weakCached = getCachedSeriesCatalog(seriesRaw);
    if (weakCached) {
      seriesCacheRef.current = { source: seriesRaw, shows: weakCached.shows, groups: weakCached.groups };
      setSeriesCatalogState({
        shows: weakCached.shows,
        groups: weakCached.groups,
        loading: false,
      });
      return;
    }
    if (seriesCacheRef.current && seriesCacheRef.current.source === seriesRaw) {
      setSeriesCatalogState({
        shows: seriesCacheRef.current.shows,
        groups: seriesCacheRef.current.groups,
        loading: false,
      });
      return;
    }
    let cancelled = false;
    setSeriesCatalogState((prev) => ({ ...prev, loading: true }));
    buildSeriesCatalogAsync(seriesRaw, () => cancelled, { background: false }).then((res) => {
      if (cancelled || !res) return;
      seriesCacheRef.current = { source: seriesRaw, shows: res.shows, groups: res.groups };
      setSeriesCatalogState({ shows: res.shows, groups: res.groups, loading: false });
    });
    return () => {
      cancelled = true;
    };
  }, [needsSeriesCatalog, seriesRaw]);

  const seriesShows = seriesCatalogState.shows;
  const seriesGroups = seriesCatalogState.groups;
  const seriesLoading = seriesCatalogState.loading;

  // Non-blocking chunked Search index builder (only while Search is open; GC'd immediately on exit)
  const needsSearchIndex = activeView === 'search';
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[]>([]);

  useEffect(() => {
    if (!needsSearchIndex || channels.length === 0) {
      setSearchIndex([]);
      return;
    }
    if (seriesLoading) return;
    let cancelled = false;
    buildSearchIndexAsync(channels, seriesShows, () => cancelled).then((idx) => {
      if (!cancelled && idx) setSearchIndex(idx);
    });
    return () => {
      cancelled = true;
    };
  }, [needsSearchIndex, channels, seriesShows, seriesLoading]);

  const quickSearchTopics = useMemo(() => {
    if (!needsSearchIndex || channels.length === 0) return [] as string[];
    const { groups: liveGrps } = buildCleanGroups(liveChannels, 'live');
    const topics = liveGrps
      .filter((g) => g.label.toLowerCase() !== 'general' && g.label.toLowerCase() !== 'adult')
      .slice(0, 6)
      .map((g) => g.label);
    if (movieChannels.length > 0) topics.push('4K');
    if (seriesShows.length > 0 && seriesGroups[0]) topics.push(seriesGroups[0].label);
    return Array.from(new Set(topics)).slice(0, 8);
  }, [needsSearchIndex, channels.length, liveChannels, movieChannels.length, seriesShows.length, seriesGroups]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // Minute-aligned EPG progress ticker (60x fewer root re-renders than 1Hz; pauses when tab hidden)
  useEffect(() => {
    let intervalId: number | null = null;
    const tick = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    const msToNextMinute = 60000 - (Date.now() % 60000) + 50;
    const timeoutId = window.setTimeout(() => {
      tick();
      intervalId = window.setInterval(tick, 60000);
    }, msToNextMinute);

    const onVis = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const activatePlaylistData = useCallback(
    async (meta: PlaylistMeta, list: Channel[], epg: Record<string, EpgProgram[]>) => {
      // Render Live TV immediately without blocking on slow TV IndexedDB disk writes for 300K+ rows
      setPlaylists((prev) => [meta, ...prev.filter((p) => p.id !== meta.id)]);
      setChannels(list);
      setEpgMap(epg);
      const firstLive = list.find((c) => c.kind === 'live') || list[0] || null;
      setActiveChannel(firstLive);
      setSelectedMovie(null);
      setSelectedSeriesShow(null);
      setSettings((prev) => ({
        ...prev,
        activePlaylistId: meta.id,
        lastChannelId: firstLive?.id || null,
      }));
      setActiveView('live');
      setIsFullscreen(false);
      setPlaylistError(null);
      showToast(`Loaded ${meta.name} (${list.length.toLocaleString()} items)`);

      // Persist asynchronously in background
      savePlaylistBundle(meta, list, epg)
        .then(() => listPlaylists())
        .then((updatedList) => {
          if (updatedList.length > 0) setPlaylists(updatedList);
        })
        .catch(() => {
          // Keep working in-memory even if TV IndexedDB quota is tight on huge playlists
        });
    },
    [showToast]
  );

  // Hydrate saved playlists from IndexedDB on boot + auto-upgrade v5 (m3u_plus + curated categories)
  useEffect(() => {
    let mounted = true;
    // Show the live shell with an explicit loading state if hydration takes longer than 18s
    const watchdog = window.setTimeout(() => {
      if (mounted) setHydrating(false);
    }, 18000);

    (async () => {
      try {
        const allSaved = await listPlaylists();
      const isValidSource = (s: string) => s === 'm3u_url' || s === 'm3u_text' || s === 'xtream';
      const obsolete = allSaved.filter((p) => !isValidSource(p.sourceType));
      if (obsolete.length > 0) {
        await Promise.all(obsolete.map((p) => deletePlaylistBundle(p.id)));
      }
      const saved = allSaved.filter((p) => isValidSource(p.sourceType));
      if (!mounted) return;
      setPlaylists(saved);

      const targetId =
        settings.activePlaylistId && saved.some((p) => p.id === settings.activePlaylistId)
          ? settings.activePlaylistId
          : saved[0]?.id;

      if (targetId) {
        const activeMeta = saved.find((p) => p.id === targetId) || null;
        if (mounted && activeMeta) {
          setHydratingMsg(`Loading ${activeMeta.name}…`);
        }

        let [chList, epg] = await Promise.all([
          loadPlaylistChannels(targetId),
          loadPlaylistEpg(targetId),
        ]);
        if (!mounted) return;

        // If IndexedDB quota evicted cached channels for a remote/Xtream playlist, re-fetch automatically
        if (chList.length === 0 && activeMeta) {
          if (mounted) setHydratingMsg(`Downloading ${activeMeta.name}…`);
          try {
            if (activeMeta.sourceType === 'm3u_url' && activeMeta.url) {
              chList = await fetchM3UPlaylist(activeMeta.url);
            } else if (
              activeMeta.sourceType === 'xtream' &&
              activeMeta.xtreamServer &&
              activeMeta.xtreamUsername &&
              activeMeta.xtreamPassword
            ) {
              chList = await fetchXtreamPlaylist({
                serverUrl: activeMeta.xtreamServer,
                username: activeMeta.xtreamUsername,
                password: activeMeta.xtreamPassword,
                playlistName: activeMeta.name,
              });
            }
            if (mounted && chList.length > 0) {
              const liveOnly = chList.filter((c) => c.kind === 'live');
              epg = generateEpgForChannels(liveOnly, 200);
              savePlaylistBundle(
                { ...activeMeta, channelCount: chList.length, updatedAt: Date.now() },
                chList,
                epg
              ).catch(() => {});
            }
          } catch {
            // Fall through to cloud sync check if remote server unreachable
          }
        }

        if (!mounted) return;
        if (chList.length > 0) {
          // Instant v5 local re-categorization when legacy junk groups (General/Us1/Il/Tr/Run/Central) exist
          const hadJunkGroups = hasLegacyJunkGroups(chList);
          if (hadJunkGroups) {
            chList = reclassifyCachedChannels(chList);
          }

          setChannels(chList);
          setEpgMap(epg);
          const restored =
            chList.find((c) => c.id === settings.lastChannelId) ||
            chList.find((c) => c.kind === 'live') ||
            chList[0];
          setActiveChannel(restored);
          setActiveView('live');
          setShowWizard(false);
          setHydrating(false);
          setBootLoading(false);

          // Persist reclassified playlist in background — NEVER block UI hydration on IndexedDB write!
          if (hadJunkGroups && activeMeta) {
            savePlaylistBundle(
              { ...activeMeta, channelCount: chList.length, updatedAt: Date.now() },
              chList,
              epg
            ).catch(() => {});
          }

          // Auto-upgrade cached playlist once to v5 (m3u_plus + m3u8 + real provider categories/posters)
          const distinctGroups = new Set(
            chList.map((c) => (c.group || 'General').trim().toLowerCase())
          );
          const needsUpgrade =
            localStorage.getItem('volt_parser_ver') !== 'v5' &&
            (hadJunkGroups ||
              distinctGroups.size <= 3 ||
              (Boolean(activeMeta?.url) &&
                upgradeToHlsOutputIfApplicable(activeMeta!.url!) !== activeMeta!.url!));

          if (needsUpgrade && activeMeta) {
            localStorage.setItem('volt_parser_ver', 'v5');
            (async () => {
              try {
                let reparsed: Channel[] | null = null;
                let effectiveUrl = activeMeta.url;

                if (activeMeta.sourceType === 'm3u_url' && activeMeta.url) {
                  effectiveUrl = upgradeToHlsOutputIfApplicable(activeMeta.url);
                  reparsed = await fetchM3UPlaylist(activeMeta.url);
                } else if (
                  activeMeta.sourceType === 'xtream' &&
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
                        effectiveUrl = upgradeToHlsOutputIfApplicable(newest.url);
                        reparsed = await fetchM3UPlaylist(newest.url);
                      } else if (newest.type === 'm3u_text' && newest.text) {
                        reparsed = parseM3U(newest.text, 'raw');
                      } else if (
                        newest.type === 'xtream' &&
                        newest.serverUrl &&
                        newest.username &&
                        newest.password
                      ) {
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

                if (mounted && reparsed && reparsed.length > 0) {
                  const liveOnly = reparsed.filter((c) => c.kind === 'live');
                  const nextEpg = generateEpgForChannels(liveOnly, 200);
                  const updatedMeta: PlaylistMeta = {
                    ...activeMeta,
                    url: effectiveUrl || activeMeta.url,
                    channelCount: reparsed.length,
                    updatedAt: Date.now(),
                  };
                  try {
                    await savePlaylistBundle(updatedMeta, reparsed, nextEpg);
                  } catch {
                    // non-fatal
                  }
                  if (!mounted) return;
                  setChannels(reparsed);
                  setEpgMap(nextEpg);
                  setActiveChannel(liveOnly[0] || reparsed[0]);
                  const grpCount = new Set(liveOnly.map((c) => c.group)).size;
                  showToast(`Organized ${grpCount} live groups · ${reparsed.length.toLocaleString()} items`);
                }
              } catch {
                // Non-fatal
              }
            })();
          }
          return;
        }
      }
      // No cached local playlist channels yet: check if this TV code or /watch?code=... already has a synced playlist in the cloud
      const isWebWatch =
        typeof window !== 'undefined' && window.location.pathname.startsWith('/watch');
      const shouldCheckCloudSync =
        !isWebWatch || new URLSearchParams(window.location.search).has('code');

      if (shouldCheckCloudSync) {
        try {
          if (mounted) setHydratingMsg('Checking synced playlists…');
          const code = getOrCreateTvDeviceCode();
          const baseUrl = getCompanionBaseUrl();
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const abortTimer = controller ? window.setTimeout(() => controller.abort(), 4500) : null;
          const res = await fetch(
            `${baseUrl}/api/tv?code=${encodeURIComponent(code)}&role=${isWebWatch ? 'web' : 'tv'}`,
            { cache: 'no-store', signal: controller?.signal }
          );
          if (abortTimer !== null) window.clearTimeout(abortTimer);
          if (res.ok) {
            const data = await res.json();
            const newest = data?.device?.playlists?.[0];
            if (mounted && newest) {
              if (mounted) setHydratingMsg(`Syncing ${newest.name || 'playlist'}…`);
              if (data.device?.revision) setLastSyncedRevision(data.device.revision);
              let list: Channel[] = [];
              if (newest.type === 'm3u_url' && newest.url) {
                list = await fetchM3UPlaylist(newest.url);
              } else if (newest.type === 'm3u_text' && newest.text) {
                list = parseM3U(newest.text, 'raw');
              } else if (
                newest.type === 'xtream' &&
                newest.serverUrl &&
                newest.username &&
                newest.password
              ) {
                list = await fetchXtreamPlaylist({
                  serverUrl: newest.serverUrl,
                  username: newest.username,
                  password: newest.password,
                  playlistName: newest.name,
                });
              }
              if (mounted && list.length > 0) {
                const liveOnly = list.filter((c) => c.kind === 'live');
                const nextEpg = generateEpgForChannels(liveOnly, 200);
                const meta: PlaylistMeta = {
                  id: `sync-${Date.now()}`,
                  name: newest.name || `Synced (${code})`,
                  sourceType: newest.type,
                  url: newest.url ? upgradeToHlsOutputIfApplicable(newest.url) : undefined,
                  xtreamServer: newest.serverUrl,
                  xtreamUsername: newest.username,
                  xtreamPassword: newest.password,
                  channelCount: list.length,
                  updatedAt: Date.now(),
                };
                await activatePlaylistData(meta, list, nextEpg);
                if (mounted) {
                  setShowWizard(false);
                  setHydrating(false);
                }
                return;
              }
            }
          }
        } catch {
          // Fall through to Welcome Onboarding
        }
      }

      if (mounted) {
        setActiveView('onboarding');
        setShowWizard(saved.length === 0);
        setHydrating(false);
      }
      } catch {
        if (mounted) {
          setActiveView('onboarding');
          setHydrating(false);
        }
      } finally {
        window.clearTimeout(watchdog);
        if (mounted) {
          setHydrating(false);
          setBootLoading(false);
        }
      }
    })();
    return () => {
      mounted = false;
      window.clearTimeout(watchdog);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const handleImportM3UUrl = useCallback(
    async (url: string, name?: string): Promise<boolean> => {
      setLoadingPlaylist(true);
      setPlaylistError(null);
      try {
        const list = await fetchM3UPlaylist(url);
        const liveOnly = list.filter((c) => c.kind === 'live');
        const epg = generateEpgForChannels(liveOnly, 200);
        const meta: PlaylistMeta = {
          id: `m3u-${Date.now()}`,
          name: (name || 'IPTV Playlist').trim(),
          sourceType: 'm3u_url',
          url: upgradeToHlsOutputIfApplicable(upgradeToM3uPlusIfApplicable(url.trim())),
          channelCount: list.length,
          updatedAt: Date.now(),
        };
        localStorage.setItem('volt_parser_ver', 'v5');
        await activatePlaylistData(meta, list, epg);
        // Auto-derive XMLTV EPG URL if this M3U URL is an Xtream/XUI get.php endpoint
        try {
          const parsedUrl = new URL(url.trim());
          const u = parsedUrl.searchParams.get('username');
          const p = parsedUrl.searchParams.get('password');
          if (u && p && /get\.php/i.test(parsedUrl.pathname)) {
            const autoXmlUrl = buildXtreamXmltvUrl(parsedUrl.origin, u, p);
            fetchXmltvEpg(autoXmlUrl, liveOnly)
              .then(({ epgMap: realEpg, matchedChannels }) => {
                if (matchedChannels > 0) {
                  setEpgMap((prev) => {
                    const merged = { ...prev, ...realEpg };
                    savePlaylistEpg(meta.id, merged).catch(() => {});
                    return merged;
                  });
                  setSettings((prev) => ({ ...prev, epgXmlUrl: autoXmlUrl }));
                }
              })
              .catch(() => {});
          }
        } catch {
          // ignore invalid URL
        }
        return true;
      } catch (err: any) {
        setPlaylistError(err?.message || 'Failed to fetch M3U URL');
        return false;
      } finally {
        setLoadingPlaylist(false);
      }
    },
    [activatePlaylistData]
  );

  const handleImportM3UText = useCallback(
    async (text: string, name?: string): Promise<boolean> => {
      setLoadingPlaylist(true);
      setPlaylistError(null);
      try {
        const list = parseM3U(text, 'raw');
        if (list.length === 0) {
          throw new Error('No valid #EXTINF stream URLs found in pasted M3U text.');
        }
        const liveOnly = list.filter((c) => c.kind === 'live');
        const epg = generateEpgForChannels(liveOnly, 200);
        const meta: PlaylistMeta = {
          id: `raw-${Date.now()}`,
          name: (name || 'Uploaded M3U').trim(),
          sourceType: 'm3u_text',
          channelCount: list.length,
          updatedAt: Date.now(),
        };
        localStorage.setItem('volt_parser_ver', 'v5');
        await activatePlaylistData(meta, list, epg);
        return true;
      } catch (err: any) {
        setPlaylistError(err?.message || 'Failed to parse M3U text');
        return false;
      } finally {
        setLoadingPlaylist(false);
      }
    },
    [activatePlaylistData]
  );

  const handleImportM3UFile = useCallback(
    async (file: File): Promise<boolean> => {
      setLoadingPlaylist(true);
      setPlaylistError(null);
      try {
        const list = await parseM3UFile(file, 'raw');
        if (list.length === 0) {
          throw new Error('No valid #EXTINF stream URLs found in the uploaded M3U file.');
        }
        const liveOnly = list.filter((c) => c.kind === 'live');
        const epg = generateEpgForChannels(liveOnly, 200);
        const label = file.name.replace(/\.(m3u8?|txt)$/i, '').trim() || 'Uploaded M3U';
        const meta: PlaylistMeta = {
          id: `file-${Date.now()}`,
          name: label,
          sourceType: 'm3u_text',
          channelCount: list.length,
          updatedAt: Date.now(),
        };
        localStorage.setItem('volt_parser_ver', 'v5');
        await activatePlaylistData(meta, list, epg);
        return true;
      } catch (err: any) {
        setPlaylistError(err?.message || 'Failed to parse M3U file');
        return false;
      } finally {
        setLoadingPlaylist(false);
      }
    },
    [activatePlaylistData]
  );

  const handleImportXtream = useCallback(
    async (creds: XtreamCredentials): Promise<boolean> => {
      setLoadingPlaylist(true);
      setPlaylistError(null);
      try {
        const list = await fetchXtreamPlaylist(creds);
        const liveOnly = list.filter((c) => c.kind === 'live');
        const epg = generateEpgForChannels(liveOnly, 200);
        const meta: PlaylistMeta = {
          id: `xt-${Date.now()}`,
          name: (creds.playlistName || `Xtream (${creds.username})`).trim(),
          sourceType: 'xtream',
          xtreamServer: creds.serverUrl,
          xtreamUsername: creds.username,
          xtreamPassword: creds.password,
          channelCount: list.length,
          updatedAt: Date.now(),
        };
        localStorage.setItem('volt_parser_ver', 'v5');
        await activatePlaylistData(meta, list, epg);
        // Non-blocking auto-fetch of real Xtream XMLTV EPG in background
        const xtXmlUrl = buildXtreamXmltvUrl(creds.serverUrl, creds.username, creds.password);
        fetchXmltvEpg(xtXmlUrl, liveOnly)
          .then(({ epgMap: realEpg, matchedChannels }) => {
            if (matchedChannels > 0) {
              setEpgMap((prev) => {
                const merged = { ...prev, ...realEpg };
                savePlaylistEpg(meta.id, merged).catch(() => {});
                return merged;
              });
              setSettings((prev) => ({ ...prev, epgXmlUrl: xtXmlUrl }));
            }
          })
          .catch(() => {});
        return true;
      } catch (err: any) {
        setPlaylistError(err?.message || 'Xtream login failed');
        return false;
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
      const first = chList.find((c) => c.kind === 'live') || chList[0] || null;
      setActiveChannel(first);
      setSelectedSeriesShow(null);
      setSettings((prev) => ({
        ...prev,
        activePlaylistId: id,
        lastChannelId: first?.id || null,
      }));
      setActiveView('live');
      setLoadingPlaylist(false);
      showToast(`Switched playlist (${chList.length.toLocaleString()} items)`);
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
        setSelectedSeriesShow(null);
        setSettings((prev) => ({ ...prev, activePlaylistId: null, lastChannelId: null }));
      }
      showToast('Playlist removed');
    },
    [settings.activePlaylistId, showToast]
  );

  // Apply live Subtitle Appearance CSS variables whenever user changes styling
  useEffect(() => {
    const style = settings.subtitleStyle || { size: 'md', bgOpacity: 'half', color: 'white' };
    const root = document.documentElement.style;
    root.setProperty(
      '--sub-font-size',
      style.size === 'sm' ? '1.05rem' : style.size === 'lg' ? '1.75rem' : '1.35rem'
    );
    root.setProperty(
      '--sub-bg',
      style.bgOpacity === 'none'
        ? 'transparent'
        : style.bgOpacity === 'solid'
        ? 'rgba(0, 0, 0, 0.94)'
        : 'rgba(9, 9, 11, 0.72)'
    );
    root.setProperty('--sub-color', style.color === 'yellow' ? '#FDE047' : '#F4F4F0');
  }, [settings.subtitleStyle]);

  // Background fetch TMDB Weekly Trending & Top Rated titles once playlist loads
  useEffect(() => {
    if (channels.length === 0 || trendingData) return;
    let cancelled = false;
    fetchTrendingTitles()
      .then((res) => {
        if (!cancelled && res) setTrendingData(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [channels.length, trendingData]);

  // Compute Next Episode info for Netflix-style Binge Mode Auto-Play in Fullscreen
  const nextEpisodeInfo = useMemo<NextEpisodeInfo | null>(() => {
    if (!isFullscreen || !activeChannel || activeChannel.kind !== 'series') return null;
    const show =
      selectedSeriesShow ||
      seriesShows.find((s) =>
        s.seasons.some((sn) =>
          sn.episodes.some((ep) => ep.channel.id === activeChannel.id || ep.channel.url === activeChannel.url)
        )
      );
    if (!show) return null;

    for (let sIdx = 0; sIdx < show.seasons.length; sIdx++) {
      const season = show.seasons[sIdx];
      const epIdx = season.episodes.findIndex(
        (ep) => ep.channel.id === activeChannel.id || ep.channel.url === activeChannel.url
      );
      if (epIdx >= 0) {
        const nextEp = season.episodes[epIdx + 1] || show.seasons[sIdx + 1]?.episodes[0];
        if (!nextEp) return null;
        return {
          channel: nextEp.channel,
          episodeLabel: nextEp.episodeLabel,
          title: nextEp.channel.name,
          stillUrl: nextEp.channel.logo || show.logo,
          synopsis: nextEp.channel.description,
        };
      }
    }
    return null;
  }, [isFullscreen, activeChannel, selectedSeriesShow, seriesShows]);

  const handleLoadXmltvEpg = useCallback(
    async (xmlUrl: string) => {
      if (!xmlUrl.trim()) return;
      setEpgLoading(true);
      try {
        const { epgMap: parsedMap, matchedChannels } = await fetchXmltvEpg(
          xmlUrl.trim(),
          liveChannels
        );
        if (matchedChannels === 0) {
          showToast('XMLTV loaded, but no channels matched tvg-id/name');
          return;
        }
        setEpgMap((prev) => {
          const merged = { ...prev, ...parsedMap };
          if (settings.activePlaylistId) {
            savePlaylistEpg(settings.activePlaylistId, merged).catch(() => {});
          }
          return merged;
        });
        setSettings((prev) => ({ ...prev, epgXmlUrl: xmlUrl.trim() }));
        showToast(`XMLTV EPG loaded for ${matchedChannels.toLocaleString()} channels`);
      } catch (err: any) {
        showToast(err?.message || 'Failed to load XMLTV EPG');
      } finally {
        setEpgLoading(false);
      }
    },
    [liveChannels, settings.activePlaylistId, showToast]
  );

  const handleTuneChannel = useCallback(
    (ch: Channel, goFullscreen: boolean) => {
      failedVariantsRef.current.clear();
      setForceStartFromZero(false);
      if (activeChannel && activeChannel.kind === 'live' && ch.kind === 'live' && activeChannel.id !== ch.id) {
        setPreviousLiveChannel(activeChannel);
      }
      setActiveChannel(ch);
      setSettings((prev) => ({ ...prev, lastChannelId: ch.id }));
      if (settings.activePlaylistId) {
        const hist = pushWatchHistory(ch.id, settings.activePlaylistId);
        setRecentIds(hist.map((h) => h.channelId));
      }
      if (goFullscreen) {
        setMiniPlayerChannel(null);
        setIsFullscreen(true);
        setOsdVisible(true);
      }
    },
    [activeChannel, settings.activePlaylistId]
  );

  const handlePreviousChannel = useCallback(() => {
    if (!previousLiveChannel) {
      showToast('No previous channel yet');
      return;
    }
    const target = previousLiveChannel;
    if (activeChannel && activeChannel.kind === 'live') {
      setPreviousLiveChannel(activeChannel);
    }
    failedVariantsRef.current.clear();
    setActiveChannel(target);
    setSettings((prev) => ({ ...prev, lastChannelId: target.id }));
    showToast(`⇄ CH ${String(target.number).padStart(3, '0')} · ${target.name}`);
  }, [previousLiveChannel, activeChannel, showToast]);

  const handleAutoFallbackNeeded = useCallback(
    (failedCh: Channel): boolean => {
      const variants = variantsByChannelId.get(failedCh.id);
      if (!variants || variants.length < 2) return false;
      failedVariantsRef.current.add(failedCh.id);
      const nextVar = variants.find((v) => !failedVariantsRef.current.has(v.channel.id));
      if (!nextVar) return false;
      setActiveChannel(nextVar.channel);
      showToast(`Signal dropped — switched to ${nextVar.label} feed`);
      return true;
    },
    [variantsByChannelId, showToast]
  );

  const handleMinimizeToMiniPlayer = useCallback(() => {
    if (activeChannel && activeChannel.kind === 'live') {
      setMiniPlayerChannel(activeChannel);
    }
    setIsFullscreen(false);
    if (activeView === 'live') {
      setActiveView('home');
    }
    showToast('Minimized to corner Mini-Player');
  }, [activeChannel, activeView, showToast]);

  const handleSleepTriggered = useCallback(() => {
    setIsFullscreen(false);
    setMiniPlayerChannel(null);
    showToast('🌙 Sleep Timer finished — playback paused');
  }, [showToast]);

  const handleToggleDedupeLive = useCallback(() => {
    setSettings((prev) => {
      const next = prev.dedupeLiveChannels === false;
      showToast(next ? 'Smart Channel Deduplication enabled' : 'Showing raw ungrouped channel list');
      return { ...prev, dedupeLiveChannels: next };
    });
  }, [showToast]);

  const handleHideGroup = useCallback(
    (groupId: string, label: string) => {
      setSettings((prev) => {
        const cur = prev.hiddenGroups || [];
        if (cur.includes(groupId)) return prev;
        return { ...prev, hiddenGroups: [...cur, groupId] };
      });
      showToast(`Hidden "${label}" (restore anytime in Playlists)`);
    },
    [showToast]
  );

  const handleUnhideAllGroups = useCallback(() => {
    setSettings((prev) => ({ ...prev, hiddenGroups: [] }));
    showToast('All hidden categories restored');
  }, [showToast]);

  const handleToggleParentalPin = useCallback(() => {
    if (settings.parentalPin) {
      setPinModal({
        open: true,
        mode: 'verify',
        title: 'Disable Parental PIN',
        subtitle: 'Enter your current 4-digit PIN to remove lock',
        error: null,
        onSuccess: () => {
          setSettings((prev) => ({ ...prev, parentalPin: null }));
          setUnlockedGroups(new Set());
          showToast('Parental PIN disabled');
        },
      });
    } else {
      setPinModal({
        open: true,
        mode: 'setup',
        title: 'Set 4-Digit Parental PIN',
        subtitle: 'Locks Adult categories behind this PIN',
        error: null,
      });
    }
  }, [settings.parentalPin, showToast]);

  const handleRequestUnlockGroup = useCallback(
    (groupId: string, label: string, onUnlocked: () => void) => {
      setPinModal({
        open: true,
        mode: 'verify',
        title: `Unlock ${label}`,
        subtitle: 'Enter 4-digit Parental PIN to open this category',
        error: null,
        targetGroupId: groupId,
        onSuccess: onUnlocked,
      });
    },
    []
  );

  const handleSubmitPin = useCallback(
    (enteredPin: string) => {
      if (pinModal.mode === 'setup') {
        setSettings((prev) => ({
          ...prev,
          parentalPin: enteredPin,
          lockedGroups:
            prev.lockedGroups && prev.lockedGroups.length > 0 ? prev.lockedGroups : ['adult'],
        }));
        setPinModal((p) => ({ ...p, open: false, error: null }));
        showToast('🔒 Parental PIN enabled (Adult categories locked)');
        return;
      }

      if (enteredPin === settings.parentalPin) {
        const targetGrp = pinModal.targetGroupId;
        const cb = pinModal.onSuccess;
        if (targetGrp) {
          setUnlockedGroups((prev) => {
            const next = new Set(prev);
            next.add(targetGrp);
            return next;
          });
        }
        setPinModal((p) => ({ ...p, open: false, error: null }));
        cb?.();
      } else {
        setPinModal((p) => ({ ...p, error: 'Incorrect PIN — try again' }));
      }
    },
    [pinModal, settings.parentalPin, showToast]
  );

  // Phone -> TV Cast command sender (active on paired Web Player /watch?code=...)
  const handleCastToTv = useMemo(() => {
    if (!pairedTvCode) return undefined;
    return async (ch: Channel) => {
      try {
        const baseUrl = getCompanionBaseUrl();
        const res = await fetch(`${baseUrl}/api/tv`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: pairedTvCode,
            action: 'remote_command',
            command: {
              action: 'play',
              channelId: ch.id,
              url: ch.url,
              name: ch.name,
              kind: ch.kind,
            },
          }),
        });
        if (!res.ok) throw new Error('Cast failed');
        showToast(`📺 Sent "${ch.name}" to TV (${pairedTvCode})`);
      } catch {
        showToast('Could not reach TV sync server');
      }
    };
  }, [pairedTvCode, showToast]);

  // Background TV Remote Command Listener + Cloud Favorites/WatchProgress Sync (Upstash Redis)
  useEffect(() => {
    if (channels.length === 0) return;
    const syncCode = isWebWatchMode ? pairedTvCode : getOrCreateTvDeviceCode();
    if (!syncCode) return;

    const baseUrl = getCompanionBaseUrl();

    const pollTvCommandsAndCloudSync = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(
          `${baseUrl}/api/tv?code=${encodeURIComponent(syncCode)}&role=${isWebWatchMode ? 'web' : 'tv'}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        const dev = data?.device;
        if (!dev) return;

        // 1. Merge cloud Favorites + Continue Watching once on boot
        if (!cloudSyncHydratedRef.current && dev.userSync) {
          cloudSyncHydratedRef.current = true;
          if (Array.isArray(dev.userSync.favorites) && dev.userSync.favorites.length > 0) {
            setFavorites((prev) => {
              const merged = Array.from(new Set([...prev, ...dev.userSync.favorites]));
              saveFavorites(merged);
              return merged;
            });
          }
          if (Array.isArray(dev.userSync.watchProgress) && dev.userSync.watchProgress.length > 0) {
            setWatchProgress((prev) => {
              const byKey = new Map<string, WatchProgressEntry>();
              for (const p of dev.userSync.watchProgress as WatchProgressEntry[]) {
                if (p && p.url) byKey.set(p.url, p);
              }
              for (const p of prev) {
                const ex = byKey.get(p.url);
                if (!ex || p.updatedAt >= ex.updatedAt) byKey.set(p.url, p);
              }
              const merged = Array.from(byKey.values()).sort((a, b) => b.updatedAt - a.updatedAt);
              saveWatchProgressList(merged);
              return merged;
            });
          }
        }

        // 2. On LG TV, execute incoming Phone Remote / "Play on TV" command immediately!
        if (!isWebWatchMode && dev.pendingCommand) {
          const cmd = dev.pendingCommand as RemoteCastCommand;
          const isFresh = Date.now() - (cmd.createdAt || 0) < 90_000;
          if (isFresh && !handledCmdIdsRef.current.has(cmd.id)) {
            handledCmdIdsRef.current.add(cmd.id);

            // Acknowledge immediately so it never fires twice
            fetch(`${baseUrl}/api/tv`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code: syncCode, action: 'ack_command', commandId: cmd.id }),
            }).catch(() => {});

            if (cmd.action === 'play') {
              const matched =
                (cmd.channelId && channels.find((c) => c.id === cmd.channelId)) ||
                (cmd.url && channels.find((c) => c.url === cmd.url)) ||
                (cmd.name &&
                  channels.find((c) => normalizeText(c.name) === normalizeText(cmd.name!)));

              if (matched) {
                handleTuneChannel(matched, true);
                showToast(`📺 Playing from phone: ${matched.name}`);
              } else if (cmd.url) {
                const adhoc: Channel = {
                  id: cmd.channelId || `cast-${Date.now()}`,
                  number: 0,
                  name: cmd.name || 'Cast Stream',
                  url: cmd.url,
                  group: 'Cast',
                  kind: cmd.kind || 'live',
                  format: cmd.url.includes('.m3u8') ? 'hls' : cmd.url.includes('.mp4') ? 'mp4' : 'ts',
                };
                handleTuneChannel(adhoc, true);
                showToast(`📺 Playing from phone: ${adhoc.name}`);
              }
            } else if (cmd.action === 'play_pause') {
              fullscreenPlayerRef.current?.togglePlayPause();
              pokeOsd();
            } else if (cmd.action === 'mute') {
              fullscreenPlayerRef.current?.toggleMute();
              pokeOsd();
            } else if (cmd.action === 'ch_up') {
              handleChannelStep(1);
            } else if (cmd.action === 'ch_down') {
              handleChannelStep(-1);
            }
          }
        }
      } catch {
        // Non-fatal network hiccup
      }
    };

    pollTvCommandsAndCloudSync();
    if (isWebWatchMode) return;
    const id = window.setInterval(pollTvCommandsAndCloudSync, 4000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels.length, isWebWatchMode, pairedTvCode]);

  // Debounced cloud sync of Favorites & Watch Progress to Upstash Redis
  useEffect(() => {
    if (channels.length === 0) return;
    const syncCode = isWebWatchMode ? pairedTvCode : getOrCreateTvDeviceCode();
    if (!syncCode) return;
    if (cloudSyncTimerRef.current !== null) window.clearTimeout(cloudSyncTimerRef.current);
    cloudSyncTimerRef.current = window.setTimeout(() => {
      const baseUrl = getCompanionBaseUrl();
      fetch(`${baseUrl}/api/tv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: syncCode,
          action: 'sync_state',
          favorites: favorites.slice(0, 300),
          watchProgress: watchProgress.slice(0, 80),
        }),
      }).catch(() => {});
    }, 2500);
    return () => {
      if (cloudSyncTimerRef.current !== null) window.clearTimeout(cloudSyncTimerRef.current);
    };
  }, [favorites, watchProgress, channels.length, isWebWatchMode, pairedTvCode]);

  const handleStartOverChannel = useCallback(
    (ch: Channel) => {
      const next = clearWatchProgressForChannel(ch.id, ch.url);
      setWatchProgress(next);
      setForceStartFromZero(true);
      setActiveChannel(ch);
      setSettings((prev) => ({ ...prev, lastChannelId: ch.id }));
      setIsFullscreen(true);
      setOsdVisible(true);
      showToast(`Starting from beginning · ${ch.name}`);
    },
    [showToast]
  );

  const handleSaveWatchProgress = useCallback(
    (ch: Channel, positionSec: number, durationSec: number) => {
      if (ch.kind !== 'movie' && ch.kind !== 'series') return;
      const progressPct =
        durationSec > 0 ? Math.min(100, Math.max(0, (positionSec / durationSec) * 100)) : 5;
      const entry: WatchProgressEntry = {
        channelId: ch.id,
        url: ch.url,
        kind: ch.kind,
        positionSec,
        durationSec,
        progressPct,
        updatedAt: Date.now(),
        seriesKey: ch.seriesName ? normalizeText(ch.seriesName) : undefined,
        season: ch.season,
        episode: ch.episode,
        title: ch.name,
      };
      setWatchProgress(upsertWatchProgress(entry));
    },
    []
  );

  const handleResumedPlayback = useCallback(
    (positionSec: number) => {
      showToast(`Resumed at ${formatPlaybackTime(positionSec)}`);
    },
    [showToast]
  );

  const activeResumeSec = useMemo(() => {
    if (forceStartFromZero || !activeChannel || activeChannel.kind === 'live') return 0;
    const match = watchProgress.find(
      (p) => p.channelId === activeChannel.id || p.url === activeChannel.url
    );
    return match ? match.positionSec : 0;
  }, [forceStartFromZero, activeChannel, watchProgress]);

  const handleChannelStep = useCallback(
    (delta: 1 | -1) => {
      const pool =
        displayLiveChannels.length > 0
          ? displayLiveChannels
          : liveChannels.length > 0
          ? liveChannels
          : channels;
      if (pool.length === 0) return;
      const curIdx = activeChannel ? pool.findIndex((c) => c.id === activeChannel.id) : 0;
      const safeIdx = curIdx >= 0 ? curIdx : 0;
      const nextIdx = (safeIdx + delta + pool.length) % pool.length;
      const nextCh = pool[nextIdx];
      handleTuneChannel(nextCh, isFullscreen);
      if (isFullscreen) pokeOsd();
      showToast(`CH ${String(nextCh.number).padStart(3, '0')} · ${nextCh.name}`);
    },
    [
      displayLiveChannels,
      liveChannels,
      channels,
      activeChannel,
      handleTuneChannel,
      isFullscreen,
      pokeOsd,
      showToast,
    ]
  );

  const handleDigitPress = useCallback(
    (digit: string) => {
      const pool = liveChannels.length > 0 ? liveChannels : channels;
      if (pool.length === 0) return;
      setNumericDigits((prev) => {
        const next = (prev + digit).slice(0, 5);
        if (digitTimerRef.current !== null) window.clearTimeout(digitTimerRef.current);
        digitTimerRef.current = window.setTimeout(() => {
          const num = parseInt(next, 10);
          const match = pool.find((c) => c.number === num) || channels.find((c) => c.number === num);
          setNumericDigits('');
          if (match) {
            handleTuneChannel(match, isFullscreen || activeView === 'live');
            showToast(`Tuned CH ${String(match.number).padStart(3, '0')} · ${match.name}`);
          } else {
            showToast(`Channel ${num} not found`);
          }
        }, 1500);
        return next;
      });
    },
    [liveChannels, channels, handleTuneChannel, isFullscreen, activeView, showToast]
  );

  const handleToggleFavorite = useCallback(
    (ch: Channel | null) => {
      if (!ch) return;
      setFavorites((prev) => {
        const exists = prev.includes(ch.id);
        const next = exists ? prev.filter((id) => id !== ch.id) : [ch.id, ...prev];
        saveFavorites(next);
        showToast(exists ? `Removed favorite: ${ch.name}` : `Saved to favorites: ${ch.name}`);
        return next;
      });
    },
    [showToast]
  );

  const handleCycleAspectRatio = useCallback(() => {
    setSettings((prev) => {
      const idx = ASPECT_MODES.indexOf(prev.aspectRatio);
      const next = ASPECT_MODES[(idx + 1) % ASPECT_MODES.length];
      showToast(`Aspect ratio: ${next}`);
      return { ...prev, aspectRatio: next };
    });
  }, [showToast]);

  const handleChangeMosaicSlotIds = useCallback((nextIds: string[]) => {
    setMosaicSlotIds(nextIds);
    saveMosaicSlotIds(nextIds);
  }, []);

  const handleAddToMosaic = useCallback(
    (ch: Channel) => {
      setMosaicSlotIds((prev) => {
        const cleaned = prev.filter((id) => id && id !== ch.id);
        const next = [ch.id, ...cleaned].slice(0, 4);
        saveMosaicSlotIds(next);
        return next;
      });
      setIsFullscreen(false);
      setMiniPlayerChannel(null);
      setActiveView('mosaic');
      showToast(`⊞ Added "${ch.name}" to Mosaic`);
    },
    [showToast]
  );

  const handleSelectView = useCallback(
    (view: AppView) => {
      setIsFullscreen(false);
      setMosaicPickerOpen(false);
      if (view === 'live' || view === 'mosaic' || view === 'epg') setMiniPlayerChannel(null);
      if (view !== 'series') setSelectedSeriesShow(null);
      if (view !== 'movies') setSelectedMovie(null);
      if (view !== 'onboarding' && channels.length === 0) {
        setActiveView('onboarding');
        showToast('Add a playlist first to start watching');
        return;
      }
      setActiveView(view);
    },
    [channels.length, showToast]
  );

  const handleOpenMovieFromSearch = useCallback((movie: Channel) => {
    setIsFullscreen(false);
    setSelectedMovie(movie);
    setActiveView('movies');
  }, []);

  const handleOpenSeriesShowFromSearch = useCallback((show: SeriesShow) => {
    setIsFullscreen(false);
    setSelectedSeriesShow(show);
    setActiveView('series');
  }, []);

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

  /**
   * Exact Two-Step Living Room BACK Button Flow (keyCode 461):
   * 1. Close open modal (Exit -> Audio/Subs)
   * 2. Exit Fullscreen Player back to current view
   * 3. Exit Series Show Detail back to Series Grid
   * 4. If focus is inside page content (channels, groups, movies, series, search, etc.),
   *    jump focus straight up to the active Top Nav Tab (`nav-${activeView}`)
   * 5. If focus is ALREADY on the Top Nav Bar, open the Exit Confirmation Modal!
   */
  const handleBack = useCallback(
    (ctx: BackEventContext) => {
      if (exitModalOpen) {
        setExitModalOpen(false);
        return;
      }
      if (pinModal.open) {
        setPinModal((p) => ({ ...p, open: false, error: null }));
        return;
      }
      if (trailerModal.open) {
        setTrailerModal({ open: false, title: '', key: null });
        return;
      }
      if (personModalName) {
        setPersonModalName(null);
        return;
      }
      if (mosaicPickerOpen) {
        setMosaicPickerOpen(false);
        return;
      }
      if (showWizard) {
        if (channels.length > 0) {
          setShowWizard(false);
        } else {
          setExitModalOpen(true);
        }
        return;
      }
      if (audioModalOpen) {
        setAudioModalOpen(false);
        return;
      }
      if (isFullscreen) {
        setIsFullscreen(false);
        return;
      }
      if (activeView === 'movies' && selectedMovie) {
        setSelectedMovie(null);
        return;
      }
      if (activeView === 'series' && selectedSeriesShow) {
        setSelectedSeriesShow(null);
        return;
      }
      if (ctx.focusedGroup !== 'top-nav') {
        ctx.setFocus(`nav-${activeView}`, { scroll: false });
        return;
      }
      setExitModalOpen(true);
    },
    [
      exitModalOpen,
      pinModal.open,
      trailerModal.open,
      personModalName,
      mosaicPickerOpen,
      showWizard,
      channels.length,
      audioModalOpen,
      isFullscreen,
      activeView,
      selectedMovie,
      selectedSeriesShow,
    ]
  );

  const handleConfirmExit = useCallback(() => {
    setExitModalOpen(false);
    if (window.webOS && typeof window.webOS.platformBack === 'function') {
      window.webOS.platformBack();
    } else if (typeof window.close === 'function') {
      window.close();
    }
    showToast('Exiting VOLT...');
  }, [showToast]);

  const activeScope = exitModalOpen
    ? 'exit-modal'
    : pinModal.open
    ? 'pin-modal'
    : trailerModal.open
    ? 'trailer-modal'
    : personModalName
    ? 'person-modal'
    : mosaicPickerOpen
    ? 'mosaic-picker'
    : audioModalOpen
    ? 'audio-modal'
    : showWizard
    ? 'onboarding-wizard'
    : isFullscreen
    ? 'fullscreen'
    : 'root';

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === settings.activePlaylistId) || null,
    [playlists, settings.activePlaylistId]
  );

  const handleNoopTelemetry = useCallback(() => {}, []);
  const handleTracksChange = useCallback((aud: PlayerTrack[], sub: PlayerTrack[]) => {
    if (aud.length > 0) setAudioTracks(aud);
    if (sub.length > 0) setSubtitleTracks(sub);
  }, []);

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
          showToast('Playback stopped');
        }
      }}
      onSeekDelta={(seconds) => {
        if (isFullscreen) {
          fullscreenPlayerRef.current?.seekBy(seconds);
          pokeOsd();
          showToast(seconds > 0 ? `Forward +${seconds}s` : `Rewind ${seconds}s`);
        }
      }}
      onPrevChannel={handlePreviousChannel}
      onAnyActivity={pokeOsd}
    >
      <AppShell
        activeScope={activeScope}
        hydrating={hydrating}
        bootLoading={bootLoading}
        hydratingMsg={hydratingMsg}
        activeView={activeView}
        isFullscreen={isFullscreen}
        osdVisible={osdVisible}
        audioModalOpen={audioModalOpen}
        exitModalOpen={exitModalOpen}
        showWizard={showWizard}
        playlists={playlists}
        activePlaylist={activePlaylist}
        channels={channels}
        liveChannels={liveChannels}
        displayLiveChannels={displayLiveChannels}
        liveDuplicateCount={liveDuplicateCount}
        variantsByChannelId={variantsByChannelId}
        movieChannels={movieChannels}
        selectedMovie={selectedMovie}
        seriesShowCount={seriesShows.length > 0 ? seriesShows.length : seriesShowCount}
        seriesShows={seriesShows}
        seriesGroups={seriesGroups}
        seriesLoading={seriesLoading}
        selectedSeriesShow={selectedSeriesShow}
        searchIndex={searchIndex}
        quickSearchTopics={quickSearchTopics}
        epgMap={epgMap}
        epgLoading={epgLoading}
        trendingData={trendingData}
        activeChannel={activeChannel}
        miniPlayerChannel={miniPlayerChannel}
        mosaicSlotIds={mosaicSlotIds}
        mosaicPickerOpen={mosaicPickerOpen}
        hasPreviousChannel={Boolean(previousLiveChannel)}
        nextEpisodeInfo={nextEpisodeInfo}
        activeResumeSec={activeResumeSec}
        favoritesSet={favoritesSet}
        recentChannelIds={recentIds}
        watchProgress={watchProgress}
        unlockedGroups={unlockedGroups}
        pinModal={pinModal}
        trailerModal={trailerModal}
        personModalName={personModalName}
        pairedTvCode={pairedTvCode}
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
        onSelectMovie={setSelectedMovie}
        onOpenMovieFromSearch={handleOpenMovieFromSearch}
        onSelectSeriesShow={setSelectedSeriesShow}
        onOpenSeriesShowFromSearch={handleOpenSeriesShowFromSearch}
        onImportM3UUrl={handleImportM3UUrl}
        onImportM3UText={handleImportM3UText}
        onImportM3UFile={handleImportM3UFile}
        onImportXtream={handleImportXtream}
        onSelectPlaylist={handleSelectPlaylist}
        onDeletePlaylist={handleDeletePlaylist}
        onOpenWizard={() => setShowWizard(true)}
        onCompleteWizard={() => {
          setShowWizard(false);
          if (channels.length > 0) setActiveView('live');
        }}
        onTuneChannel={handleTuneChannel}
        onStartOverChannel={handleStartOverChannel}
        onSaveWatchProgress={handleSaveWatchProgress}
        onResumedPlayback={handleResumedPlayback}
        onToggleFavorite={handleToggleFavorite}
        onCycleAspectRatio={handleCycleAspectRatio}
        onOpenAudioModal={() => setAudioModalOpen(true)}
        onCloseAudioModal={() => setAudioModalOpen(false)}
        onSelectAudioTrack={(id) => {
          fullscreenPlayerRef.current?.setAudioTrack(id);
          const picked = audioTracks.find((t) => t.id === id);
          if (picked?.lang || picked?.label) {
            setSettings((prev) => ({
              ...prev,
              preferredAudioLang: picked.lang || picked.label,
            }));
          }
          setAudioTracks((prev) => prev.map((t) => ({ ...t, active: t.id === id })));
          showToast('Audio track saved');
        }}
        onSelectSubtitleTrack={(id) => {
          fullscreenPlayerRef.current?.setSubtitleTrack(id);
          const picked = subtitleTracks.find((t) => t.id === id);
          setSettings((prev) => ({
            ...prev,
            preferredSubtitleLang: id === -1 ? 'off' : picked?.lang || picked?.label || null,
          }));
          setSubtitleTracks((prev) => prev.map((t) => ({ ...t, active: t.id === id })));
          showToast(id === -1 ? 'Subtitles off (saved)' : 'Subtitle preference saved');
        }}
        onChangeSubtitleStyle={(style) => {
          setSettings((prev) => ({ ...prev, subtitleStyle: style }));
        }}
        onMinimizeFullscreen={() => {
          setIsFullscreen(false);
        }}
        onMinimizeToMiniPlayer={handleMinimizeToMiniPlayer}
        onChangeMosaicSlotIds={handleChangeMosaicSlotIds}
        onSetMosaicPickerOpen={setMosaicPickerOpen}
        onAddToMosaic={handleAddToMosaic}
        onCloseMiniPlayer={() => setMiniPlayerChannel(null)}
        onExpandMiniPlayer={() => {
          if (miniPlayerChannel) {
            setActiveChannel(miniPlayerChannel);
            setMiniPlayerChannel(null);
            setIsFullscreen(true);
            setOsdVisible(true);
          }
        }}
        onPreviousChannel={handlePreviousChannel}
        onAutoFallbackNeeded={handleAutoFallbackNeeded}
        onSleepTriggered={handleSleepTriggered}
        onLoadXmltvEpg={handleLoadXmltvEpg}
        onToggleDedupeLive={handleToggleDedupeLive}
        onHideGroup={handleHideGroup}
        onUnhideAllGroups={handleUnhideAllGroups}
        onToggleParentalPin={handleToggleParentalPin}
        onRequestUnlockGroup={handleRequestUnlockGroup}
        onSubmitPin={handleSubmitPin}
        onCancelPin={() => setPinModal((p) => ({ ...p, open: false, error: null }))}
        onOpenTrailer={(title, key) => setTrailerModal({ open: true, title, key })}
        onCloseTrailer={() => setTrailerModal({ open: false, title: '', key: null })}
        onSelectPerson={(name) => setPersonModalName(name)}
        onClosePerson={() => setPersonModalName(null)}
        onCastToTv={handleCastToTv}
        onChannelStep={handleChannelStep}
        onColorKey={handleColorKey}
        onCancelExit={() => setExitModalOpen(false)}
        onConfirmExit={handleConfirmExit}
        onTelemetryChange={handleNoopTelemetry}
        onTracksChange={handleTracksChange}
      />
    </SpatialNavigationProvider>
  );
};

export default App;
