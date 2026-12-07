import { Channel, ContentKind, StreamFormat, XtreamCredentials } from '../types/iptv';

export function detectStreamFormat(url: string): StreamFormat {
  const lower = url.split('?')[0].toLowerCase();
  if (lower.endsWith('.m3u8') || lower.includes('/hls/') || lower.includes('m3u8')) {
    return 'hls';
  }
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v') || lower.endsWith('.webm') || lower.endsWith('.mkv')) {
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
  if (
    g.includes('series') ||
    g.includes('séries') ||
    g.includes('serie') ||
    g.includes('novela') ||
    g.includes('episode') ||
    u.includes('/series/') ||
    /s\d{1,2}\s*e\d{1,2}/i.test(n)
  ) {
    return 'series';
  }
  if (
    g.includes('movie') ||
    g.includes('filme') ||
    g.includes('vod') ||
    g.includes('film') ||
    g.includes('cinema') ||
    u.includes('/movie/')
  ) {
    return 'movie';
  }
  return 'live';
}

/**
 * Flexible, case-insensitive M3U attribute extractor.
 * Supports double-quoted (`group-title="Sports"`), single-quoted (`group-title='Sports'`),
 * optional whitespace around `=`, and unquoted values (`group-title=Sports`).
 */
function extractAttr(line: string, attrNames: string[]): string | undefined {
  // Only inspect the metadata portion before the trailing channel title comma (outside quotes)
  const metaPortion = getExtinfMetaPortion(line);

  for (let i = 0; i < attrNames.length; i++) {
    const escaped = attrNames[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match attr="value" or attr='value' or attr=value
    const re = new RegExp(`(?:^|[\\s,])${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s,]+))`, 'i');
    const match = metaPortion.match(re);
    if (match) {
      const val = (match[1] ?? match[2] ?? match[3] ?? '').trim();
      if (val) return val;
    }
  }
  return undefined;
}

/**
 * Splits an #EXTINF line into [metaBeforeTitle, channelTitle] while respecting quotes
 * so commas inside group-title="News, Live" never truncate attributes or break titles.
 */
function splitExtinf(line: string): [string, string] {
  let inDouble = false;
  let inSingle = false;
  let splitIdx = -1;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === ',' && !inDouble && !inSingle) {
      splitIdx = i;
    }
  }

  if (splitIdx === -1) {
    return [line, ''];
  }
  return [line.slice(0, splitIdx), line.slice(splitIdx + 1).trim()];
}

function getExtinfMetaPortion(line: string): string {
  return splitExtinf(line)[0];
}

function normalizeGroupName(raw: string | undefined): string {
  if (!raw) return 'General';
  // Collapse whitespace, strip wrapping quotes, preserve readable casing
  const cleaned = raw
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'General';
  // If provider uses semicolon-separated sub-groups (e.g. "Sports;Football"), take primary clean label
  if (cleaned.includes(';')) {
    const primary = cleaned.split(';').map((s) => s.trim()).filter(Boolean)[0];
    if (primary) return primary;
  }
  return cleaned;
}

/**
 * High-speed single-pass M3U / M3U8 parser.
 * Supports:
 * - #EXTINF attributes: group-title, tvg-group, group, category (case-insensitive, single/double/unquoted)
 * - Standalone #EXTGRP:<Group Name> directives between #EXTINF and stream URL
 * - Quotes containing commas inside #EXTINF metadata
 * - UTF-8 BOM stripping
 * Optimized for low-RAM LG webOS TVs: handles 15,000+ entries smoothly.
 */
export function parseM3U(rawText: string, playlistPrefix = 'm3u'): Channel[] {
  const cleanText = rawText.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/);
  const channels: Channel[] = [];

  let pendingMeta: {
    name: string;
    logo?: string;
    group?: string;
    tvgId?: string;
    tvgName?: string;
  } | null = null;

  let pendingExtGrp: string | undefined;
  let seq = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (/^#EXTINF:/i.test(line)) {
      const [, rawTitle] = splitExtinf(line);
      const tvgId = extractAttr(line, ['tvg-id', 'channel-id']);
      const tvgName = extractAttr(line, ['tvg-name']);
      const logo = extractAttr(line, ['tvg-logo', 'logo']);
      const rawGroup = extractAttr(line, ['group-title', 'tvg-group', 'group', 'category']);

      pendingMeta = {
        name: rawTitle || tvgName || `Channel ${seq}`,
        logo: logo || undefined,
        group: rawGroup ? normalizeGroupName(rawGroup) : undefined,
        tvgId: tvgId || undefined,
        tvgName: tvgName || undefined,
      };
      pendingExtGrp = undefined;
      continue;
    }

    if (/^#EXTGRP:/i.test(line)) {
      const grp = line.slice(8).trim();
      if (grp) {
        pendingExtGrp = normalizeGroupName(grp);
        if (pendingMeta && !pendingMeta.group) {
          pendingMeta.group = pendingExtGrp;
        }
      }
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (/^(?:https?|rtmp|rtsp):\/\//i.test(line) || line.startsWith('/')) {
      const resolvedGroup = normalizeGroupName(pendingMeta?.group || pendingExtGrp);
      const meta = pendingMeta || {
        name: `Stream ${seq}`,
      };
      const format = detectStreamFormat(line);
      const kind = detectContentKind(resolvedGroup, line, meta.name);
      const id = `${playlistPrefix}-${seq}-${(meta.tvgId || meta.name).replace(/[^a-z0-9]/gi, '').slice(0, 16)}`;

      channels.push({
        id,
        number: seq,
        name: meta.name,
        url: line,
        logo: meta.logo,
        group: resolvedGroup,
        tvgId: meta.tvgId,
        tvgName: meta.tvgName,
        kind,
        format,
      });

      seq++;
      pendingMeta = null;
      pendingExtGrp = undefined;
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
  } catch {
    throw new Error(
      'Network/CORS error fetching M3U URL. Ensure the server allows CORS or upload the .m3u file via the Sync Portal.'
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

function resolveCategoryId(item: { category_id?: string | number | null; category_ids?: Array<string | number> }): string {
  if (item.category_id !== undefined && item.category_id !== null && String(item.category_id).trim() !== '') {
    return String(item.category_id).trim();
  }
  if (Array.isArray(item.category_ids) && item.category_ids.length > 0) {
    return String(item.category_ids[0]).trim();
  }
  return '';
}

/**
 * Xtream Codes API Client
 * Fetches live categories + streams AND VOD categories + streams via standard player_api.php endpoints.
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

  const liveCatMap = new Map<string, string>();
  if (liveCatsRes.ok) {
    try {
      const cats = (await liveCatsRes.json()) as Array<{ category_id: string | number; category_name: string }>;
      if (Array.isArray(cats)) {
        for (const c of cats) {
          liveCatMap.set(String(c.category_id).trim(), normalizeGroupName(c.category_name || 'Live TV'));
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
    category_id?: string | number;
    category_ids?: Array<string | number>;
    epg_channel_id?: string;
  }>;

  if (!Array.isArray(liveRaw)) {
    throw new Error('Invalid Xtream response. Verify username, password, and server URL.');
  }

  const channels: Channel[] = [];
  let seq = 1;

  for (const item of liveRaw) {
    const catKey = resolveCategoryId(item);
    const group = liveCatMap.get(catKey) || 'Live TV';
    const streamUrl = `${base}/live/${encodeURIComponent(creds.username.trim())}/${encodeURIComponent(
      creds.password.trim()
    )}/${item.stream_id}.m3u8`;

    channels.push({
      id: `xt-live-${item.stream_id}`,
      number: seq++,
      name: item.name || `Channel ${item.stream_id}`,
      url: streamUrl,
      logo: item.stream_icon || undefined,
      group,
      tvgId: item.epg_channel_id || undefined,
      kind: 'live',
      format: 'hls',
    });
  }

  // Optionally fetch VOD categories + streams
  try {
    const [vodCatsRes, vodRes] = await Promise.all([
      fetch(`${apiBase}&action=get_vod_categories`),
      fetch(`${apiBase}&action=get_vod_streams`),
    ]);

    const vodCatMap = new Map<string, string>();
    if (vodCatsRes.ok) {
      try {
        const vcats = (await vodCatsRes.json()) as Array<{ category_id: string | number; category_name: string }>;
        if (Array.isArray(vcats)) {
          for (const c of vcats) {
            vodCatMap.set(String(c.category_id).trim(), normalizeGroupName(c.category_name || 'Movies'));
          }
        }
      } catch {
        // Non-fatal
      }
    }

    if (vodRes.ok) {
      const vodRaw = (await vodRes.json()) as Array<{
        stream_id: number;
        name: string;
        stream_icon?: string;
        category_id?: string | number;
        category_ids?: Array<string | number>;
        container_extension?: string;
      }>;
      if (Array.isArray(vodRaw)) {
        for (const v of vodRaw.slice(0, 3000)) {
          const ext = v.container_extension || 'mp4';
          const vodGroup = vodCatMap.get(resolveCategoryId(v)) || 'Movies';
          channels.push({
            id: `xt-vod-${v.stream_id}`,
            number: seq++,
            name: v.name || `Movie ${v.stream_id}`,
            url: `${base}/movie/${encodeURIComponent(creds.username.trim())}/${encodeURIComponent(
              creds.password.trim()
            )}/${v.stream_id}.${ext}`,
            logo: v.stream_icon || undefined,
            group: vodGroup,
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
