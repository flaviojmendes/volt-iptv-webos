export type StreamFormat = 'hls' | 'ts' | 'mp4' | 'unknown';
export type ContentKind = 'live' | 'movie' | 'series';
export type AspectRatioMode = '16:9' | 'fill' | '4:3' | 'original';
export type AppView = 'home' | 'onboarding' | 'live' | 'mosaic' | 'movies' | 'series' | 'epg' | 'search';

export interface SubtitleStyle {
  size: 'sm' | 'md' | 'lg';
  bgOpacity: 'none' | 'half' | 'solid';
  color: 'white' | 'yellow';
}

export interface ChannelVariant {
  label: string;
  rank: number;
  channel: Channel;
}

export interface RemoteCastCommand {
  id: string;
  action: 'play' | 'play_pause' | 'ch_up' | 'ch_down' | 'mute' | 'navigate';
  channelId?: string;
  url?: string;
  name?: string;
  kind?: ContentKind;
  view?: AppView;
  createdAt: number;
}

export interface CloudUserSync {
  favorites: string[];
  watchProgress: WatchProgressEntry[];
  updatedAt: number;
}

export interface Channel {
  id: string;
  number: number;
  name: string;
  url: string;
  logo?: string;
  group: string;
  rawGroup?: string;
  tvgId?: string;
  tvgName?: string;
  kind: ContentKind;
  format: StreamFormat;
  resolution?: string;
  country?: string;
  language?: string;
  year?: string;
  description?: string;
  seriesName?: string;
  season?: number;
  episode?: number;
}

export interface SeriesEpisode {
  channel: Channel;
  season: number;
  episode: number;
  episodeLabel: string;
}

export interface SeriesSeason {
  seasonNumber: number;
  episodes: SeriesEpisode[];
}

export interface SeriesShow {
  id: string;
  title: string;
  group: string;
  logo?: string;
  year?: string;
  seasons: SeriesSeason[];
  totalEpisodes: number;
  firstChannel: Channel;
}

export interface EpgProgram {
  id: string;
  channelId: string;
  title: string;
  description: string;
  category: string;
  start: number; // Unix ms
  end: number;   // Unix ms
  rating?: string;
}

export type PlaylistSourceType = 'm3u_url' | 'm3u_text' | 'xtream';

export interface PlaylistMeta {
  id: string;
  name: string;
  sourceType: PlaylistSourceType;
  url?: string;
  xtreamServer?: string;
  xtreamUsername?: string;
  xtreamPassword?: string;
  channelCount: number;
  updatedAt: number;
}

export interface WatchHistoryEntry {
  channelId: string;
  playlistId: string;
  lastWatchedAt: number;
}

export interface WatchProgressEntry {
  channelId: string;
  url: string;
  kind: 'movie' | 'series';
  positionSec: number;
  durationSec: number;
  progressPct: number;
  updatedAt: number;
  seriesKey?: string;
  season?: number;
  episode?: number;
  title?: string;
}

export interface PlayerTrack {
  id: number;
  label: string;
  lang?: string;
  active: boolean;
}

export interface StreamTelemetry {
  protocol: 'HLS' | 'MPEG-TS' | 'MP4' | 'NATIVE';
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  audioCodec: string;
  videoCodec: string;
}

export interface AppSettings {
  autoPlayPreview: boolean;
  previewDelayMs: number;
  osdTimeoutMs: number;
  aspectRatio: AspectRatioMode;
  activePlaylistId: string | null;
  lastChannelId: string | null;
  preferredAudioLang?: string | null;
  preferredSubtitleLang?: string | null;
  subtitleStyle?: SubtitleStyle;
  dedupeLiveChannels?: boolean;
  hiddenGroups?: string[];
  parentalPin?: string | null;
  lockedGroups?: string[];
  epgXmlUrl?: string | null;
}

export interface XtreamCredentials {
  serverUrl: string;
  username: string;
  password: string;
  playlistName?: string;
}
