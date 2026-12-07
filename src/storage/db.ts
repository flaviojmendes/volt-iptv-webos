import { AppSettings, Channel, EpgProgram, PlaylistMeta, WatchHistoryEntry } from '../types/iptv';

const DB_NAME = 'volt_iptv_webos_db';
const DB_VERSION = 1;

const STORE_PLAYLISTS = 'playlists';
const STORE_CHANNELS = 'channels'; // key = playlistId, value = Channel[]
const STORE_EPG = 'epg';           // key = playlistId, value = Record<string, EpgProgram[]>

const LS_SETTINGS = 'volt_iptv_settings_v1';
const LS_FAVORITES = 'volt_iptv_favorites_v1';
const LS_HISTORY = 'volt_iptv_history_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  autoPlayPreview: true,
  previewDelayMs: 400,
  osdTimeoutMs: 4000,
  aspectRatio: '16:9',
  activePlaylistId: null,
  lastChannelId: null,
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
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
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

// In-memory fallback if IndexedDB is restricted (e.g., private webview)
const memPlaylists = new Map<string, PlaylistMeta>();
const memChannels = new Map<string, Channel[]>();
const memEpg = new Map<string, Record<string, EpgProgram[]>>();

export async function savePlaylistBundle(
  meta: PlaylistMeta,
  channels: Channel[],
  epgMap: Record<string, EpgProgram[]>
): Promise<void> {
  memPlaylists.set(meta.id, meta);
  memChannels.set(meta.id, channels);
  memEpg.set(meta.id, epgMap);

  const db = await openDB();
  if (!db) return;

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_PLAYLISTS, STORE_CHANNELS, STORE_EPG], 'readwrite');
      tx.objectStore(STORE_PLAYLISTS).put(meta);
      tx.objectStore(STORE_CHANNELS).put(channels, meta.id);
      tx.objectStore(STORE_EPG).put(epgMap, meta.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    } catch (err) {
      reject(err);
    }
  });
}

export async function listPlaylists(): Promise<PlaylistMeta[]> {
  const db = await openDB();
  if (!db) {
    return Array.from(memPlaylists.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PLAYLISTS, 'readonly');
      const req = tx.objectStore(STORE_PLAYLISTS).getAll();
      req.onsuccess = () => {
        const items = (req.result as PlaylistMeta[]) || [];
        items.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(items);
      };
      req.onerror = () => resolve(Array.from(memPlaylists.values()));
    } catch {
      resolve(Array.from(memPlaylists.values()));
    }
  });
}

export async function loadPlaylistChannels(playlistId: string): Promise<Channel[]> {
  if (memChannels.has(playlistId)) {
    return memChannels.get(playlistId) || [];
  }
  const db = await openDB();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHANNELS, 'readonly');
      const req = tx.objectStore(STORE_CHANNELS).get(playlistId);
      req.onsuccess = () => {
        const list = (req.result as Channel[]) || [];
        memChannels.set(playlistId, list);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function loadPlaylistEpg(
  playlistId: string
): Promise<Record<string, EpgProgram[]>> {
  if (memEpg.has(playlistId)) {
    return memEpg.get(playlistId) || {};
  }
  const db = await openDB();
  if (!db) return {};

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_EPG, 'readonly');
      const req = tx.objectStore(STORE_EPG).get(playlistId);
      req.onsuccess = () => {
        const map = (req.result as Record<string, EpgProgram[]>) || {};
        memEpg.set(playlistId, map);
        resolve(map);
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

export async function deletePlaylistBundle(playlistId: string): Promise<void> {
  memPlaylists.delete(playlistId);
  memChannels.delete(playlistId);
  memEpg.delete(playlistId);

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
