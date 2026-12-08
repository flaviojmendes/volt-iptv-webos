import { getCache, metric } from '@vercel/functions';
import { Redis } from '@upstash/redis';

export interface SyncedPlaylistEntry {
  id: string;
  type: 'm3u_url' | 'm3u_text' | 'xtream';
  name: string;
  url?: string;
  text?: string;
  serverUrl?: string;
  username?: string;
  password?: string;
  createdAt: number;
}

export interface RemoteCastCommand {
  id: string;
  action: 'play' | 'play_pause' | 'ch_up' | 'ch_down' | 'mute' | 'navigate';
  channelId?: string;
  url?: string;
  name?: string;
  kind?: 'live' | 'movie' | 'series';
  view?: string;
  createdAt: number;
}

export interface CloudUserSync {
  favorites: string[];
  watchProgress: any[];
  updatedAt: number;
}

export interface TvDeviceRecord {
  code: string;
  label: string;
  revision: number;
  tvLastSeenAt: number | null;
  updatedAt: number;
  playlists: SyncedPlaylistEntry[];
  pendingCommand?: RemoteCastCommand | null;
  userSync?: CloudUserSync | null;
}

const CACHE_TTL_SECONDS = 86_400; // 24h fallback TTL when Upstash Redis is not yet connected
const MAX_BODY_BYTES = 3_600_000; // 3.6 MB cap
const MAX_PLAYLISTS_PER_TV = 15;

const fallbackMemoryStore = new Map<string, TvDeviceRecord>();

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store, max-age=0',
  'Content-Type': 'application/json; charset=utf-8',
};

let _redis: Redis | null | undefined;
function getRedisClient(): Redis | null {
  if (_redis !== undefined) return _redis;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    _redis = new Redis({ url, token });
  } else {
    _redis = null;
  }
  return _redis;
}

function getStorageMode(): 'redis' | 'runtime-cache' {
  return getRedisClient() ? 'redis' : 'runtime-cache';
}

function sanitizeCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (cleaned.length < 4 || cleaned.length > 20) return null;
  return cleaned;
}

function safeMetric(name: string, value: number, tags: Record<string, string>) {
  try {
    if (typeof metric === 'function') {
      metric(name, value, tags);
    }
  } catch {
    // No-op outside supported Vercel Observability environments
  }
}

function defaultRecord(code: string): TvDeviceRecord {
  return {
    code,
    label: `LG TV (${code})`,
    revision: 0,
    tvLastSeenAt: null,
    updatedAt: Date.now(),
    playlists: [],
  };
}

async function readDevice(code: string): Promise<TvDeviceRecord | null> {
  const key = `volt:tv:${code}`;
  const redis = getRedisClient();

  if (redis) {
    const val = await redis.get<TvDeviceRecord>(key);
    if (val && typeof val === 'object') return val;
    return null;
  }

  try {
    const cache = getCache({ namespace: 'volt-iptv-tvs' });
    const val = (await cache.get(key)) as TvDeviceRecord | null | undefined;
    if (val && typeof val === 'object') return val;
  } catch {
    // Fallback to memory store in local dev
  }

  return fallbackMemoryStore.get(key) || null;
}

async function writeDevice(record: TvDeviceRecord): Promise<void> {
  const key = `volt:tv:${record.code}`;
  const redis = getRedisClient();

  if (redis) {
    await redis.set(key, record);
    return;
  }

  try {
    const cache = getCache({ namespace: 'volt-iptv-tvs' });
    await cache.set(key, record, { ttl: CACHE_TTL_SECONDS, name: 'tv-device-record' });
  } catch {
    // Fallback to memory store in local dev
  }
  fallbackMemoryStore.set(key, record);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const url = new URL(request.url);
  const code = sanitizeCode(url.searchParams.get('code'));
  const role = url.searchParams.get('role') || 'web';

  if (!code) {
    return jsonResponse({ error: 'Valid TV Device Code (e.g. VOLT-8K2P) is required' }, 400);
  }

  try {
    let record = await readDevice(code);

    if (role === 'tv') {
      const now = Date.now();
      if (!record) {
        record = { ...defaultRecord(code), tvLastSeenAt: now, updatedAt: now };
        await writeDevice(record);
      } else if (!record.tvLastSeenAt || now - record.tvLastSeenAt > 15_000) {
        // Throttle heartbeat writes to once every 15s to minimize DB writes
        record = { ...record, tvLastSeenAt: now };
        await writeDevice(record);
      }
    }

    const storageMode = getStorageMode();
    safeMetric('volt.tv.sync_read', 1, { role, storage: storageMode });
    safeMetric('volt.tv.sync_read_ms', Math.round(performance.now() - startedAt), { role });

    return jsonResponse({
      storageMode,
      found: Boolean(record),
      device: record || defaultRecord(code),
    });
  } catch (err: any) {
    console.error('[api/tv] GET failed:', err);
    safeMetric('volt.tv.sync_read', 1, { role, outcome: 'error' });
    return jsonResponse({ error: err?.message || 'Failed to read TV state' }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = performance.now();

  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return jsonResponse({ error: 'Playlist payload exceeds 3.5 MB limit' }, 413);
    }

    const body = JSON.parse(raw) as {
      code?: string;
      action?: 'add_playlist' | 'rename' | 'remote_command' | 'ack_command' | 'sync_state';
      label?: string;
      type?: 'm3u_url' | 'm3u_text' | 'xtream';
      name?: string;
      url?: string;
      text?: string;
      serverUrl?: string;
      username?: string;
      password?: string;
      command?: Omit<RemoteCastCommand, 'id' | 'createdAt'>;
      commandId?: string;
      favorites?: string[];
      watchProgress?: any[];
    };

    const code = sanitizeCode(body.code);
    if (!code) {
      return jsonResponse({ error: 'Valid TV Device Code (e.g. VOLT-8K2P) is required' }, 400);
    }

    const existing = (await readDevice(code)) || defaultRecord(code);
    const now = Date.now();

    if (body.action === 'remote_command') {
      const cmd = body.command;
      if (!cmd || !cmd.action) {
        return jsonResponse({ error: 'Missing remote command action' }, 400);
      }
      const nextCmd: RemoteCastCommand = {
        id: `cmd-${now}-${Math.random().toString(36).slice(2, 6)}`,
        action: cmd.action,
        channelId: cmd.channelId?.slice(0, 120),
        url: cmd.url?.slice(0, 1024),
        name: cmd.name?.slice(0, 160),
        kind: cmd.kind,
        view: cmd.view?.slice(0, 32),
        createdAt: now,
      };
      const updated: TvDeviceRecord = {
        ...existing,
        pendingCommand: nextCmd,
        updatedAt: now,
      };
      await writeDevice(updated);
      safeMetric('volt.tv.remote_command', 1, { action: nextCmd.action });
      return jsonResponse({ storageMode: getStorageMode(), device: updated, command: nextCmd });
    }

    if (body.action === 'ack_command') {
      const clear =
        !body.commandId || !existing.pendingCommand || existing.pendingCommand.id === body.commandId;
      if (clear && existing.pendingCommand) {
        const updated: TvDeviceRecord = {
          ...existing,
          pendingCommand: null,
          tvLastSeenAt: now,
        };
        await writeDevice(updated);
        return jsonResponse({ storageMode: getStorageMode(), device: updated });
      }
      return jsonResponse({ storageMode: getStorageMode(), device: existing });
    }

    if (body.action === 'sync_state') {
      const favs = Array.isArray(body.favorites)
        ? body.favorites.filter((x) => typeof x === 'string').slice(0, 300)
        : existing.userSync?.favorites || [];
      const prog = Array.isArray(body.watchProgress)
        ? body.watchProgress.slice(0, 80)
        : existing.userSync?.watchProgress || [];
      const updated: TvDeviceRecord = {
        ...existing,
        userSync: {
          favorites: favs,
          watchProgress: prog,
          updatedAt: now,
        },
        updatedAt: now,
      };
      await writeDevice(updated);
      safeMetric('volt.tv.sync_state', 1, { storage: getStorageMode() });
      return jsonResponse({ storageMode: getStorageMode(), device: updated });
    }

    if (body.action === 'rename') {
      const nextLabel = (body.label || '').trim().slice(0, 48);
      if (!nextLabel) {
        return jsonResponse({ error: 'TV label cannot be empty' }, 400);
      }
      const updated: TvDeviceRecord = {
        ...existing,
        label: nextLabel,
        updatedAt: now,
      };
      await writeDevice(updated);
      return jsonResponse({ storageMode: getStorageMode(), device: updated });
    }

    const type = body.type;
    if (type !== 'm3u_url' && type !== 'm3u_text' && type !== 'xtream') {
      return jsonResponse({ error: 'Invalid playlist type' }, 400);
    }

    if (type === 'm3u_url') {
      if (!body.url || !/^https?:\/\//i.test(body.url.trim())) {
        return jsonResponse({ error: 'M3U URL must start with http:// or https://' }, 400);
      }
    } else if (type === 'm3u_text') {
      if (!body.text || body.text.trim().length < 10) {
        return jsonResponse({ error: 'M3U file/text content is empty or invalid' }, 400);
      }
    } else if (type === 'xtream') {
      if (!body.serverUrl || !/^https?:\/\//i.test(body.serverUrl.trim())) {
        return jsonResponse({ error: 'Xtream Server URL must start with http:// or https://' }, 400);
      }
      if (!body.username?.trim() || !body.password?.trim()) {
        return jsonResponse({ error: 'Xtream username and password are required' }, 400);
      }
    }

    const entry: SyncedPlaylistEntry = {
      id: `sync-${now}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      name:
        (body.name || '').trim().slice(0, 64) ||
        (type === 'xtream' ? `XTREAM (${body.username?.trim()})` : 'SYNCED PLAYLIST'),
      url: body.url?.trim(),
      text: body.text,
      serverUrl: body.serverUrl?.trim(),
      username: body.username?.trim(),
      password: body.password?.trim(),
      createdAt: now,
    };

    const nextRecord: TvDeviceRecord = {
      ...existing,
      label: body.label?.trim().slice(0, 48) || existing.label,
      revision: existing.revision + 1,
      updatedAt: now,
      playlists: [entry, ...existing.playlists].slice(0, MAX_PLAYLISTS_PER_TV),
    };

    await writeDevice(nextRecord);

    const storageMode = getStorageMode();
    safeMetric('volt.tv.playlist_add', 1, { type, storage: storageMode });
    safeMetric('volt.tv.playlist_add_ms', Math.round(performance.now() - startedAt), { type });

    return jsonResponse({ storageMode, device: nextRecord, added: entry }, 200);
  } catch (err: any) {
    console.error('[api/tv] POST failed:', err);
    safeMetric('volt.tv.playlist_add', 1, { outcome: 'error' });
    return jsonResponse({ error: err?.message || 'Failed to save playlist to TV' }, 400);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const code = sanitizeCode(url.searchParams.get('code'));
  const playlistId = url.searchParams.get('playlistId');

  if (!code) {
    return jsonResponse({ error: 'Valid TV Device Code is required' }, 400);
  }

  try {
    const existing = await readDevice(code);
    if (!existing) {
      return jsonResponse({ storageMode: getStorageMode(), device: defaultRecord(code) });
    }

    const nextPlaylists =
      playlistId && playlistId !== 'all'
        ? existing.playlists.filter((p) => p.id !== playlistId)
        : [];

    const nextRecord: TvDeviceRecord = {
      ...existing,
      revision: existing.revision + 1,
      updatedAt: Date.now(),
      playlists: nextPlaylists,
    };

    await writeDevice(nextRecord);
    safeMetric('volt.tv.playlist_delete', 1, { storage: getStorageMode() });

    return jsonResponse({ storageMode: getStorageMode(), device: nextRecord });
  } catch (err: any) {
    console.error('[api/tv] DELETE failed:', err);
    return jsonResponse({ error: err?.message || 'Failed to delete playlist' }, 500);
  }
}
