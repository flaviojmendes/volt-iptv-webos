import {
  AppSettings,
  Channel,
  EpgProgram,
  PlaylistMeta,
  WatchHistoryEntry,
  WatchProgressEntry,
} from '../types/iptv';

const DB_NAME = 'volt_iptv_webos_db';
const DB_VERSION = 1;

const STORE_PLAYLISTS = 'playlists';
const STORE_CHANNELS = 'channels'; // key = playlistId, value = Channel[]
const STORE_EPG = 'epg';           // key = playlistId, value = Record<string, EpgProgram[]>

const LS_SETTINGS = 'volt_iptv_settings_v1';
const LS_FAVORITES = 'volt_iptv_favorites_v1';
const LS_HISTORY = 'volt_iptv_history_v1';
const LS_PLAYLISTS_META = 'volt_iptv_playlists_meta_v1';
const LS_PROGRESS = 'volt_iptv_progress_v1';

function loadCachedPlaylistMetas(): PlaylistMeta[] {
  try {
    const raw = localStorage.getItem(LS_PLAYLISTS_META);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCachedPlaylistMeta(meta: PlaylistMeta): void {
  try {
    const existing = loadCachedPlaylistMetas().filter((p) => p.id !== meta.id);
    localStorage.setItem(LS_PLAYLISTS_META, JSON.stringify([meta, ...existing].slice(0, 12)));
  } catch {
    // Ignore quota errors
  }
}

function removeCachedPlaylistMeta(playlistId: string): void {
  try {
    const remaining = loadCachedPlaylistMetas().filter((p) => p.id !== playlistId);
    localStorage.setItem(LS_PLAYLISTS_META, JSON.stringify(remaining));
  } catch {
    // Ignore quota errors
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  autoPlayPreview: true,
  previewDelayMs: 400,
  osdTimeoutMs: 4000,
  aspectRatio: '16:9',
  activePlaylistId: null,
  lastChannelId: null,
  preferredAudioLang: null,
  preferredSubtitleLang: null,
  subtitleStyle: {
    size: 'md',
    bgOpacity: 'half',
    color: 'white',
  },
  dedupeLiveChannels: true,
  hiddenGroups: [],
  parentalPin: null,
  lockedGroups: ['adult'],
  epgXmlUrl: null,
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    let settled = false;
    const done = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(db);
    };
    const timer = window.setTimeout(() => done(null), 5000);
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PLAYLISTS)) {
          db.createObjectStore(STORE_PLAYLISTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_CHANNELS)) {
          db.createObjectStore(STORE_CHANNELS);
        }
        if (!db.objectStoreNames.contains(STORE_EPG)) {
          db.createObjectStore(STORE_EPG);
        }
      };
      request.onsuccess = () => done(request.result);
      request.onerror = () => done(null);
      request.onblocked = () => done(null);
    } catch {
      done(null);
    }
  });

  return dbPromise;
}

// Single-entry fallback ONLY when IndexedDB is unavailable or quota-exceeded
// (never retains multiple 300K-item playlists in RAM at the same time)
const memPlaylists = new Map<string, PlaylistMeta>();
let fallbackChannelPlaylistId: string | null = null;
let fallbackChannels: Channel[] | null = null;
let fallbackEpgPlaylistId: string | null = null;
let fallbackEpg: Record<string, EpgProgram[]> | null = null;

function setFallbackData(
  playlistId: string,
  channels: Channel[],
  epgMap: Record<string, EpgProgram[]>
) {
  fallbackChannelPlaylistId = playlistId;
  fallbackChannels = channels;
  fallbackEpgPlaylistId = playlistId;
  fallbackEpg = epgMap;
}

function clearFallbackData(playlistId?: string) {
  if (!playlistId || fallbackChannelPlaylistId === playlistId) {
    fallbackChannelPlaylistId = null;
    fallbackChannels = null;
  }
  if (!playlistId || fallbackEpgPlaylistId === playlistId) {
    fallbackEpgPlaylistId = null;
    fallbackEpg = null;
  }
}

export async function savePlaylistBundle(
  meta: PlaylistMeta,
  channels: Channel[],
  epgMap: Record<string, EpgProgram[]>
): Promise<void> {
  memPlaylists.set(meta.id, meta);
  saveCachedPlaylistMeta(meta);

  const db = await openDB();
  if (!db) {
    setFallbackData(meta.id, channels, epgMap);
    return;
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishOk = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      clearFallbackData();
      resolve();
    };
    const finishErr = (err: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      setFallbackData(meta.id, channels, epgMap);
      reject(err);
    };
    const timer = window.setTimeout(() => finishErr(new Error('IndexedDB write timeout')), 12000);
    try {
      const tx = db.transaction([STORE_PLAYLISTS, STORE_CHANNELS, STORE_EPG], 'readwrite');
      tx.objectStore(STORE_PLAYLISTS).put(meta);
      tx.objectStore(STORE_CHANNELS).put(channels, meta.id);
      tx.objectStore(STORE_EPG).put(epgMap, meta.id);
      tx.oncomplete = finishOk;
      tx.onerror = () => finishErr(tx.error);
      tx.onabort = () => finishErr(tx.error || new Error('IndexedDB transaction aborted'));
    } catch (err) {
      finishErr(err);
    }
  });
}

function mergePlaylistMetas(primary: PlaylistMeta[], secondary: PlaylistMeta[]): PlaylistMeta[] {
  const byId = new Map<string, PlaylistMeta>();
  for (const p of secondary) byId.set(p.id, p);
  for (const p of primary) byId.set(p.id, p);
  return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listPlaylists(): Promise<PlaylistMeta[]> {
  const cachedLs = loadCachedPlaylistMetas();
  const memList = Array.from(memPlaylists.values());
  const db = await openDB();
  if (!db) {
    return mergePlaylistMetas(memList, cachedLs);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PLAYLISTS, 'readonly');
      const req = tx.objectStore(STORE_PLAYLISTS).getAll();
      req.onsuccess = () => {
        const items = (req.result as PlaylistMeta[]) || [];
        resolve(mergePlaylistMetas(items, cachedLs));
      };
      req.onerror = () => resolve(mergePlaylistMetas(memList, cachedLs));
    } catch {
      resolve(mergePlaylistMetas(memList, cachedLs));
    }
  });
}

export async function loadPlaylistChannels(playlistId: string): Promise<Channel[]> {
  if (fallbackChannelPlaylistId === playlistId && fallbackChannels) {
    return fallbackChannels;
  }
  const db = await openDB();
  if (!db) return [];

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: Channel[]) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => done([]), 25000);
    try {
      const tx = db.transaction(STORE_CHANNELS, 'readonly');
      const req = tx.objectStore(STORE_CHANNELS).get(playlistId);
      req.onsuccess = () => done((req.result as Channel[]) || []);
      req.onerror = () => done([]);
      tx.onabort = () => done([]);
    } catch {
      done([]);
    }
  });
}

export async function savePlaylistEpg(
  playlistId: string,
  epgMap: Record<string, EpgProgram[]>
): Promise<void> {
  if (fallbackEpgPlaylistId === playlistId) {
    fallbackEpg = epgMap;
  }
  const db = await openDB();
  if (!db) {
    fallbackEpgPlaylistId = playlistId;
    fallbackEpg = epgMap;
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_EPG, 'readwrite');
      tx.objectStore(STORE_EPG).put(epgMap, playlistId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadPlaylistEpg(
  playlistId: string
): Promise<Record<string, EpgProgram[]>> {
  if (fallbackEpgPlaylistId === playlistId && fallbackEpg) {
    return fallbackEpg;
  }
  const db = await openDB();
  if (!db) return {};

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: Record<string, EpgProgram[]>) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => done({}), 5000);
    try {
      const tx = db.transaction(STORE_EPG, 'readonly');
      const req = tx.objectStore(STORE_EPG).get(playlistId);
      req.onsuccess = () => done((req.result as Record<string, EpgProgram[]>) || {});
      req.onerror = () => done({});
      tx.onabort = () => done({});
    } catch {
      done({});
    }
  });
}

export async function deletePlaylistBundle(playlistId: string): Promise<void> {
  memPlaylists.delete(playlistId);
  removeCachedPlaylistMeta(playlistId);
  clearFallbackData(playlistId);

  const db = await openDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_PLAYLISTS, STORE_CHANNELS, STORE_EPG], 'readwrite');
      tx.objectStore(STORE_PLAYLISTS).delete(playlistId);
      tx.objectStore(STORE_CHANNELS).delete(playlistId);
      tx.objectStore(STORE_EPG).delete(playlistId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ============================================================================
// Lightweight localStorage helpers (Settings, Favorites, Watch History)
// ============================================================================

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors on constrained TVs
  }
}

export function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(LS_FAVORITES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveFavorites(ids: string[]): void {
  try {
    localStorage.setItem(LS_FAVORITES, JSON.stringify(ids));
  } catch {
    // Ignore quota errors
  }
}

export function loadWatchHistory(): WatchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(LS_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function pushWatchHistory(channelId: string, playlistId: string): WatchHistoryEntry[] {
  const existing = loadWatchHistory().filter((e) => e.channelId !== channelId);
  const next: WatchHistoryEntry[] = [
    { channelId, playlistId, lastWatchedAt: Date.now() },
    ...existing,
  ].slice(0, 40);
  try {
    localStorage.setItem(LS_HISTORY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

// ============================================================================
// VOD Playback Resume / Continue Watching Progress (Movies & TV Shows)
// ============================================================================

export function loadWatchProgressList(): WatchProgressEntry[] {
  try {
    const raw = localStorage.getItem(LS_PROGRESS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as WatchProgressEntry[]).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function upsertWatchProgress(entry: WatchProgressEntry): WatchProgressEntry[] {
  const existing = loadWatchProgressList();
  // Deduplicate by exact channelId or stream url
  const filtered = existing.filter(
    (e) => e.channelId !== entry.channelId && e.url !== entry.url
  );
  // If completed (>= 95%), remove from in-progress Continue Watching list
  const isFinished = entry.durationSec > 60 && entry.progressPct >= 95;
  const next = isFinished ? filtered : [entry, ...filtered].slice(0, 100);
  try {
    localStorage.setItem(LS_PROGRESS, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function saveWatchProgressList(list: WatchProgressEntry[]): void {
  try {
    const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 100);
    localStorage.setItem(LS_PROGRESS, JSON.stringify(sorted));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearWatchProgressForChannel(channelId: string, url?: string): WatchProgressEntry[] {
  const next = loadWatchProgressList().filter(
    (e) => e.channelId !== channelId && (!url || e.url !== url)
  );
  try {
    localStorage.setItem(LS_PROGRESS, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function formatPlaybackTime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeLeft(positionSec: number, durationSec: number): string {
  if (!isFinite(durationSec) || durationSec <= 0) {
    return `Paused at ${formatPlaybackTime(positionSec)}`;
  }
  const leftSec = Math.max(0, Math.floor(durationSec - positionSec));
  const leftMin = Math.max(1, Math.round(leftSec / 60));
  if (leftMin >= 60) {
    const h = Math.floor(leftMin / 60);
    const m = leftMin % 60;
    return m > 0 ? `${h}h ${m}m left` : `${h}h left`;
  }
  return `${leftMin}m left`;
}
