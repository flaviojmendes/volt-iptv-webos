import { Channel, ContentKind, StreamFormat, XtreamCredentials } from '../types/iptv';
import { classifyBareLiveChannel, extractYearFromTitle, parseEpisodeMetadata } from '../utils/catalog';

export function detectStreamFormat(url: string): StreamFormat {
  const lower = url.split('?')[0].toLowerCase();
  if (lower.endsWith('.m3u8') || lower.includes('/hls/') || lower.includes('m3u8')) {
    return 'hls';
  }
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v') || lower.endsWith('.webm') || lower.endsWith('.mkv')) {
    return 'mp4';
  }
  return 'ts';
}

function detectContentKind(group: string, url: string, name: string): ContentKind {
  const g = group.toLowerCase();
  const u = url.split('?')[0].toLowerCase();
  const hasEpisodeTag = Boolean(parseEpisodeMetadata(name));

  // 1. Authoritative Xtream / IPTV URL paths
  if (u.includes('/series/')) return 'series';
  if (u.includes('/movie/')) return 'movie';

  // 2. Explicit Live TV channel groups (e.g. "CANAIS | FILMES E SÉRIES", "TV | HBO") MUST stay Live TV!
  const isExplicitLiveGroup =
    /^(?:[►▶★•\s]*)(?:canais?|tv(?:\s+ao\s+vivo)?|live(?:\s+tv)?|ao\s+vivo)\b/i.test(group) ||
    u.includes('/live/');
  if (isExplicitLiveGroup && !hasEpisodeTag) {
    return 'live';
  }

  // 3. Episode naming in title (e.g. "Breaking Bad S01 E02", "Round 6 T01E01")
  if (hasEpisodeTag) return 'series';

  // 4. Direct VOD file extensions (.mp4, .mkv, .avi, .m4v)
  const isVodFile = /\.(?:mp4|mkv|m4v|avi|webm)$/.test(u);
  if (isVodFile) {
    if (/(?:s[eé]ries?|novela|dorama|anime|temporada|episode)/i.test(g)) {
      return 'series';
    }
    return 'movie';
  }

  // 5. Fallback group heuristics for playlists without /live/, /movie/, /series/ paths
  if (/(?:^|[\s|:\-/])(?:s[eé]ries?|novelas?|doramas?|animes?|shows?)(?:$|[\s|:\-/])/i.test(g)) {
    return 'series';
  }
  if (/(?:^|[\s|:\-/])(?:filmes?|movies?|vod|lan[cç]amentos?)(?:$|[\s|:\-/])/i.test(g)) {
    return 'movie';
  }

  return 'live';
}

/**
 * Splits an #EXTINF line into [metaBeforeTitle, channelTitle] while respecting quotes.
 * Uses the FIRST unquoted comma after #EXTINF:<duration> per M3U spec, with fallback
 * to lastIndexOf(',') if quotes are unbalanced in malformed provider lines.
 */
function splitExtinf(line: string): [string, string] {
  let inDouble = false;
  let inSingle = false;
  let firstUnquotedComma = -1;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === ',' && !inDouble && !inSingle) {
      firstUnquotedComma = i;
      break;
    }
  }

  if (firstUnquotedComma !== -1) {
    return [line.slice(0, firstUnquotedComma), line.slice(firstUnquotedComma + 1).trim()];
  }

  const fallbackComma = line.lastIndexOf(',');
  if (fallbackComma !== -1) {
    return [line.slice(0, fallbackComma), line.slice(fallbackComma + 1).trim()];
  }

  return [line, ''];
}

/**
 * Ultra-tolerant, case-insensitive M3U attribute extractor.
 * Handles:
 * - double quotes (`group-title="Sports"`)
 * - single quotes (`group-title='Sports'`)
 * - missing spaces between attributes (`tvg-logo="x"group-title="Sports"`)
 * - spaces around `=` (`group-title = "Sports"`)
 * - unquoted values (`group-title=Sports`)
 * - underscore variants (`group_title`, `tvg_group`)
 */
function extractAttr(line: string, attrNames: string[]): string | undefined {
  const [metaPortion] = splitExtinf(line);
  const sources = [metaPortion, line];

  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    for (let i = 0; i < attrNames.length; i++) {
      const escaped = attrNames[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(
        `(?:^|[\\s,"';])${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s,"']+))`,
        'i'
      );
      const match = src.match(re);
      if (match) {
        const val = (match[1] ?? match[2] ?? match[3] ?? '').trim();
        if (val) return val;
      }
    }
  }
  return undefined;
}

function normalizeGroupName(raw: string | undefined): string {
  if (!raw) return 'General';
  const cleaned = raw
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'General';
  if (cleaned.includes(';')) {
    const primary = cleaned.split(';').map((s) => s.trim()).filter(Boolean)[0];
    if (primary) return primary;
  }
  return cleaned;
}

/**
 * Xtream Codes / IPTV servers omit `group-title` categories when `type=m3u` is passed,
 * and return full Extended M3U Plus categories when `type=m3u_plus` is requested.
 */
export function upgradeToM3uPlusIfApplicable(url: string): string {
  return url.replace(/([?&]type=)m3u(?=(&|$))/i, '$1m3u_plus');
}

/**
 * On LG webOS Smart TVs, HLS (`output=m3u8`) streams play natively via Starfish
 * far more reliably than raw MPEG-TS (`output=ts`) while keeping VOD `.mp4`/`.mkv` intact.
 */
export function upgradeToHlsOutputIfApplicable(url: string): string {
  return upgradeToM3uPlusIfApplicable(url).replace(/([?&]output=)ts(?=(&|$))/i, '$1m3u8');
}

function inferFallbackGroupFromUrl(url: string): string | undefined {
  const lower = url.toLowerCase();
  if (lower.includes('/movie/')) return 'Movies';
  if (lower.includes('/series/')) return 'Series';
  if (lower.includes('/live/')) return 'Live TV';
  return undefined;
}

function stripInlinePipeHeaders(rawUrl: string): string {
  const pipeIdx = rawUrl.indexOf('|');
  return pipeIdx >= 0 ? rawUrl.slice(0, pipeIdx).trim() : rawUrl;
}

/**
 * Fallback group inference ONLY when an M3U entry has no group-title and no #EXTGRP.
 * Recognizes common IPTV title prefixes such as:
 * - `[BR] Globo HD` -> `BR`
 * - `ESPORTES | ESPN HD` -> `ESPORTES`
 * - `BR: Band HD` -> `BR`
 */
function inferGroupFromName(name: string): string | undefined {
  const bracketMatch = name.match(/^\[([^\]]{2,28})\]\s+\S/);
  if (bracketMatch) return bracketMatch[1].trim();

  const pipeMatch = name.match(/^([^|]{2,28})\s*\|\s+\S/);
  if (pipeMatch) return pipeMatch[1].trim();

  const colonMatch = name.match(/^([A-Za-zÀ-ÿ0-9 &/-]{2,20}):\s+\S/);
  if (colonMatch) return colonMatch[1].trim();

  return undefined;
}

/**
 * High-speed single-pass M3U / M3U8 parser.
 * Supports:
 * - #EXTINF attributes: group-title, group_title, tvg-group, tvg_group, group, group-name, category
 * - Standalone #EXTGRP:<Group Name> lines BEFORE or AFTER #EXTINF
 * - Missing spaces between attributes, single/double/unquoted values, UTF-8 BOM
 * - Prefix-based fallback grouping when playlist omits group metadata entirely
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
  const groupPool = new Map<string, string>();
  const internGroup = (g: string): string => {
    const existing = groupPool.get(g);
    if (existing !== undefined) return existing;
    groupPool.set(g, g);
    return g;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (/^#EXTINF:/i.test(line)) {
      const [, rawTitle] = splitExtinf(line);
      const tvgId = extractAttr(line, ['tvg-id', 'tvg_id', 'channel-id']);
      const tvgName = extractAttr(line, ['tvg-name', 'tvg_name']);
      const logo = extractAttr(line, ['tvg-logo', 'tvg_logo', 'logo']);
      const rawGroup = extractAttr(line, [
        'group-title',
        'group_title',
        'tvg-group',
        'tvg_group',
        'group-name',
        'group',
        'category',
      ]);

      // Keep any #EXTGRP that appeared right BEFORE #EXTINF if this line lacks its own group attribute
      pendingMeta = {
        name: rawTitle || tvgName || `Channel ${seq}`,
        logo: logo || undefined,
        group: rawGroup ? normalizeGroupName(rawGroup) : pendingExtGrp,
        tvgId: tvgId || undefined,
        tvgName: tvgName || undefined,
      };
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
      const cleanStreamUrl = stripInlinePipeHeaders(line);
      const meta = pendingMeta || {
        name: `Stream ${seq}`,
      };
      const rawGroupHint = meta.group || pendingExtGrp;
      const prelimGroup = rawGroupHint || inferFallbackGroupFromUrl(cleanStreamUrl) || '';
      const format = detectStreamFormat(cleanStreamUrl);
      const kind = detectContentKind(prelimGroup, cleanStreamUrl, meta.name);

      let resolvedGroup: string;
      if (rawGroupHint) {
        resolvedGroup = internGroup(normalizeGroupName(rawGroupHint));
      } else if (kind === 'live') {
        resolvedGroup = internGroup(classifyBareLiveChannel(meta.name));
      } else if (kind === 'movie') {
        const isSub = /\[L\]|\bLEG\b/i.test(meta.name);
        const yr = extractYearFromTitle(meta.name);
        if (yr && parseInt(yr, 10) >= 2025) {
          resolvedGroup = internGroup('Lançamentos');
        } else {
          resolvedGroup = internGroup(isSub ? 'Legendados' : 'Dublados');
        }
      } else {
        const isSub = /\[L\]|\bLEG\b/i.test(meta.name);
        resolvedGroup = internGroup(isSub ? 'Legendadas' : 'Dubladas');
      }

      const epMeta = kind === 'series' ? parseEpisodeMetadata(meta.name) : null;
      const year = epMeta?.year || extractYearFromTitle(meta.name);
      const id = `${playlistPrefix}-${seq}`;

      const ch: Channel = {
        id,
        number: seq,
        name: meta.name,
        url: cleanStreamUrl,
        group: resolvedGroup,
        kind,
        format,
      };
      if (meta.logo) ch.logo = meta.logo;
      if (meta.tvgId) ch.tvgId = meta.tvgId;
      if (year) ch.year = year;
      if (epMeta) {
        ch.seriesName = epMeta.showTitle;
        ch.season = epMeta.season;
        ch.episode = epMeta.episode;
      }

      channels.push(ch);

      seq++;
      pendingMeta = null;
      pendingExtGrp = undefined;
    }
  }

  return channels;
}

async function smartFetch(targetUrl: string): Promise<Response> {
  // On HTTPS web player, browsers block direct http:// fetches (Mixed Content / CORS).
  // Automatically fall back to our same-origin `/api/proxy` endpoint when running on web.
  const isHttpsWeb =
    typeof window !== 'undefined' &&
    window.location?.protocol === 'https:' &&
    !(window as unknown as { webOS?: { platform?: { tv?: boolean } } }).webOS?.platform?.tv;

  const isMixedHttp = isHttpsWeb && targetUrl.toLowerCase().startsWith('http://');

  if (!isMixedHttp) {
    try {
      const direct = await fetch(targetUrl);
      if (direct.ok) return direct;
      if (!isHttpsWeb) return direct;
    } catch {
      if (!isHttpsWeb) {
        throw new Error(
          'Network/CORS error fetching playlist URL. Ensure the server is reachable or upload the .m3u file via the Sync Portal.'
        );
      }
    }
  }

  return fetch(`/api/proxy?url=${encodeURIComponent(targetUrl)}`);
}

async function fetchSingleM3UUrl(targetUrl: string): Promise<Channel[]> {
  let response: Response;
  try {
    response = await smartFetch(targetUrl);
  } catch {
    throw new Error(
      'Network/CORS error fetching M3U URL. Ensure the server allows CORS or upload the .m3u file via the Sync Portal.'
    );
  }

  if (!response.ok) {
    if (response.status === 403) {
      throw new Error(
        'HTTP 403: Your IPTV provider blocks cloud/datacenter IPs on the web proxy. Use "Upload .M3U File" to load your file directly from your device, or open this URL on your LG TV.'
      );
    }
    throw new Error(`Server returned HTTP ${response.status} (${response.statusText})`);
  }

  const text = await response.text();
  return parseM3U(text, 'remote');
}

export async function fetchM3UPlaylist(url: string): Promise<Channel[]> {
  const cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Playlist URL must start with http:// or https://');
  }

  // Try m3u_plus + m3u8 first (full categories + webOS native HLS live streams),
  // then m3u_plus with original output, then original URL.
  const candidates: string[] = [];
  const hlsPlusUrl = upgradeToHlsOutputIfApplicable(cleanUrl);
  const plusUrl = upgradeToM3uPlusIfApplicable(cleanUrl);

  if (hlsPlusUrl !== cleanUrl) candidates.push(hlsPlusUrl);
  if (plusUrl !== cleanUrl && plusUrl !== hlsPlusUrl) candidates.push(plusUrl);
  candidates.push(cleanUrl);

  let lastError: unknown = null;
  for (let i = 0; i < candidates.length; i++) {
    try {
      const list = await fetchSingleM3UUrl(candidates[i]);
      if (list.length > 0) return list;
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new Error('No valid #EXTINF stream URLs found in the M3U playlist.');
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
    const group = liveCatMap.get(catKey) || inferGroupFromName(item.name || '') || 'Live TV';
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
