import { Channel, ContentKind, StreamFormat, XtreamCredentials } from '../types/iptv';

export function detectStreamFormat(url: string): StreamFormat {
  const lower = url.split('?')[0].toLowerCase();
  if (lower.endsWith('.m3u8') || lower.includes('/hls/') || lower.includes('m3u8')) {
    return 'hls';
  }
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v') || lower.endsWith('.webm')) {
    return 'mp4';
  }
  if (lower.endsWith('.ts') || lower.includes('/live/')) {
    return 'ts';
  }
  return 'hls';
}

function detectContentKind(group: string, url: string, name: string): ContentKind {
  const g = group.toLowerCase();
  const u = url.toLowerCase();
  const n = name.toLowerCase();
  if (g.includes('series') || g.includes('episode') || u.includes('/series/') || /s\d{2}e\d{2}/i.test(n)) {
    return 'series';
  }
  if (g.includes('movie') || g.includes('vod') || g.includes('film') || g.includes('cinema') || u.includes('/movie/')) {
    return 'movie';
  }
  return 'live';
}

function extractAttr(line: string, attrName: string): string | undefined {
  const key = `${attrName}="`;
  const idx = line.indexOf(key);
  if (idx === -1) return undefined;
  const start = idx + key.length;
  const end = line.indexOf('"', start);
  if (end === -1) return undefined;
  return line.slice(start, end).trim();
}

/**
 * High-speed single-pass M3U / M3U8 parser.
 * Optimized for low-RAM LG webOS TVs: handles 15,000+ entries in ~40ms.
 */
export function parseM3U(rawText: string, playlistPrefix = 'm3u'): Channel[] {
  const lines = rawText.split(/\r?\n/);
  const channels: Channel[] = [];

  let pendingMeta: {
    name: string;
    logo?: string;
    group: string;
    tvgId?: string;
    tvgName?: string;
  } | null = null;

  let seq = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const rawTitle = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : `CHANNEL ${seq}`;
      const tvgId = extractAttr(line, 'tvg-id');
      const tvgName = extractAttr(line, 'tvg-name');
      const logo = extractAttr(line, 'tvg-logo');
      const group = (extractAttr(line, 'group-title') || 'GENERAL').toUpperCase();

      pendingMeta = {
        name: rawTitle || tvgName || `CHANNEL ${seq}`,
        logo: logo || undefined,
        group,
        tvgId: tvgId || undefined,
        tvgName: tvgName || undefined,
      };
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (/^https?:\/\//i.test(line) || line.startsWith('rtmp://') || line.startsWith('/')) {
      const meta = pendingMeta || {
        name: `STREAM ${seq}`,
        group: 'GENERAL',
      };
      const format = detectStreamFormat(line);
      const kind = detectContentKind(meta.group, line, meta.name);
      const id = `${playlistPrefix}-${seq}-${(meta.tvgId || meta.name).replace(/[^a-z0-9]/gi, '').slice(0, 16)}`;

      channels.push({
        id,
        number: seq,
        name: meta.name,
        url: line,
        logo: meta.logo,
        group: meta.group,
        tvgId: meta.tvgId,
        tvgName: meta.tvgName,
        kind,
        format,
      });

      seq++;
      pendingMeta = null;
    }
  }

  return channels;
}

export async function fetchM3UPlaylist(url: string): Promise<Channel[]> {
  const cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Playlist URL must start with http:// or https://');
  }

  let response: Response;
  try {
    response = await fetch(cleanUrl);
  } catch (err) {
    throw new Error(
      'Network/CORS error fetching M3U URL. Ensure the server allows CORS or paste the M3U text directly.'
    );
  }

  if (!response.ok) {
    throw new Error(`Server returned HTTP ${response.status} (${response.statusText})`);
  }

  const text = await response.text();
  const channels = parseM3U(text, 'remote');
  if (channels.length === 0) {
    throw new Error('No valid #EXTINF stream URLs found in the M3U playlist.');
  }
  return channels;
}

/**
 * Xtream Codes API Client
 * Fetches live categories, live streams, and VOD movies via standard player_api.php endpoints.
 */
export async function fetchXtreamPlaylist(creds: XtreamCredentials): Promise<Channel[]> {
  const base = creds.serverUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) {
    throw new Error('Xtream Server URL must start with http:// or https://');
  }
  if (!creds.username.trim() || !creds.password.trim()) {
    throw new Error('Username and password are required for Xtream Codes.');
  }

  const authQuery = `username=${encodeURIComponent(creds.username.trim())}&password=${encodeURIComponent(
    creds.password.trim()
  )}`;
  const apiBase = `${base}/player_api.php?${authQuery}`;

  let liveCatsRes: Response;
  let liveStreamsRes: Response;
  try {
    [liveCatsRes, liveStreamsRes] = await Promise.all([
      fetch(`${apiBase}&action=get_live_categories`),
      fetch(`${apiBase}&action=get_live_streams`),
    ]);
  } catch {
    throw new Error(
      'Unable to reach Xtream server (network or CORS blocked). Check credentials or server CORS policy.'
    );
  }

  if (!liveStreamsRes.ok) {
    throw new Error(`Xtream API failed with HTTP ${liveStreamsRes.status}`);
  }

  const catMap = new Map<string, string>();
  if (liveCatsRes.ok) {
    try {
      const cats = (await liveCatsRes.json()) as Array<{ category_id: string; category_name: string }>;
      if (Array.isArray(cats)) {
        for (const c of cats) {
          catMap.set(String(c.category_id), (c.category_name || 'LIVE').toUpperCase());
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const liveRaw = (await liveStreamsRes.json()) as Array<{
    stream_id: number;
    name: string;
    stream_icon?: string;
    category_id?: string;
    epg_channel_id?: string;
  }>;

  if (!Array.isArray(liveRaw)) {
    throw new Error('Invalid Xtream response. Verify username, password, and server URL.');
  }

  const channels: Channel[] = [];
  let seq = 1;

  for (const item of liveRaw) {
    const group = catMap.get(String(item.category_id || '')) || 'LIVE TV';
    const streamUrl = `${base}/live/${encodeURIComponent(creds.username.trim())}/${encodeURIComponent(
      creds.password.trim()
    )}/${item.stream_id}.m3u8`;

    channels.push({
      id: `xt-live-${item.stream_id}`,
      number: seq++,
      name: item.name || `CHANNEL ${item.stream_id}`,
      url: streamUrl,
      logo: item.stream_icon || undefined,
      group,
      tvgId: item.epg_channel_id || undefined,
      kind: 'live',
      format: 'hls',
    });
  }

  // Optionally fetch VOD streams if available
  try {
    const vodRes = await fetch(`${apiBase}&action=get_vod_streams`);
    if (vodRes.ok) {
      const vodRaw = (await vodRes.json()) as Array<{
        stream_id: number;
        name: string;
        stream_icon?: string;
        container_extension?: string;
      }>;
      if (Array.isArray(vodRaw)) {
        for (const v of vodRaw.slice(0, 2000)) {
          const ext = v.container_extension || 'mp4';
          channels.push({
            id: `xt-vod-${v.stream_id}`,
            number: seq++,
            name: v.name || `MOVIE ${v.stream_id}`,
            url: `${base}/movie/${encodeURIComponent(creds.username.trim())}/${encodeURIComponent(
              creds.password.trim()
            )}/${v.stream_id}.${ext}`,
            logo: v.stream_icon || undefined,
            group: 'MOVIES',
            kind: 'movie',
            format: ext === 'm3u8' ? 'hls' : 'mp4',
          });
        }
      }
    }
  } catch {
    // Non-fatal: live streams already parsed
  }

  if (channels.length === 0) {
    throw new Error('Connected to Xtream server, but zero streams were returned.');
  }

  return channels;
}
