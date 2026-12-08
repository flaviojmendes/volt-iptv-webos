import { Channel, ContentKind, StreamFormat, XtreamCredentials } from '../types/iptv';
import {
  classifyBareLiveChannel,
  extractYearFromTitle,
  isSeparatorTitle,
  parseEpisodeMetadata,
} from '../utils/catalog';

// ============================================================================
// PRE-COMPILED MODULE-LEVEL REGEXPS (ZERO PER-LINE REGEXP COMPILATION)
// ============================================================================

const EXPLICIT_LIVE_GROUP_RE =
  /^(?:[►▶★•\s]*)(?:canais?|tv(?:\s+ao\s+vivo)?|live(?:\s+tv)?|ao\s+vivo)\b/i;
const VOD_EXT_RE = /\.(?:mp4|mkv|m4v|avi|webm)$/;
const SERIES_VOD_GROUP_RE = /(?:s[eé]ries?|novela|dorama|anime|temporada|episode)/i;
const SERIES_FALLBACK_GROUP_RE =
  /(?:^|[\s|:\-/])(?:s[eé]ries?|novelas?|doramas?|animes?|shows?)(?:$|[\s|:\-/])/i;
const MOVIE_FALLBACK_GROUP_RE =
  /(?:^|[\s|:\-/])(?:filmes?|movies?|vod|lan[cç]amentos?)(?:$|[\s|:\-/])/i;

const ATTR_PAIR_RE = /([a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,"']+))/gi;
const QUOTE_EDGE_RE = /^["']+|["']+$/g;
const MULTI_SPACE_RE = /\s+/g;

const SUB_TAG_RE = /\[L\]|\bLEG\b/i;
const M3U_TYPE_RE = /([?&]type=)m3u(?=(&|$))/i;
const OUTPUT_TS_RE = /([?&]output=)ts(?=(&|$))/i;
const HTTP_PROTO_RE = /^https?:\/\//i;
const STREAM_PROTO_RE = /^(?:https?|rtmp|rtsp):\/\//i;

const BRACKET_GROUP_RE = /^\[([^\]]{2,28})\]\s+\S/;
const PIPE_GROUP_RE = /^([^|]{2,28})\s*\|\s+\S/;
const COLON_GROUP_RE = /^([A-Za-zÀ-ÿ0-9 &/-]{2,20}):\s+\S/;

function stripQueryLower(url: string): string {
  const qIdx = url.indexOf('?');
  return (qIdx >= 0 ? url.slice(0, qIdx) : url).toLowerCase();
}

export function detectStreamFormat(url: string): StreamFormat {
  const lower = stripQueryLower(url);
  if (lower.endsWith('.m3u8') || lower.indexOf('/hls/') !== -1 || lower.indexOf('m3u8') !== -1) {
    return 'hls';
  }
  if (
    lower.endsWith('.mp4') ||
    lower.endsWith('.m4v') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.mkv')
  ) {
    return 'mp4';
  }
  return 'ts';
}

function detectContentKindWithEp(
  group: string,
  urlLowerNoQuery: string,
  name: string
): { kind: ContentKind; epMeta: ReturnType<typeof parseEpisodeMetadata> } {
  // 1. Authoritative Xtream / IPTV URL paths (fastest check — skips regexes for 99% of XUI/Xtream items!)
  if (urlLowerNoQuery.indexOf('/series/') !== -1) {
    return { kind: 'series', epMeta: parseEpisodeMetadata(name, true) };
  }
  if (urlLowerNoQuery.indexOf('/movie/') !== -1) {
    return { kind: 'movie', epMeta: null };
  }

  const epMeta = parseEpisodeMetadata(name);

  // 2. Explicit Live TV channel groups (e.g. "CANAIS | FILMES E SÉRIES", "TV | HBO") MUST stay Live TV!
  const isExplicitLiveGroup =
    urlLowerNoQuery.indexOf('/live/') !== -1 ||
    (group.length > 0 && EXPLICIT_LIVE_GROUP_RE.test(group));
  if (isExplicitLiveGroup && !epMeta) {
    return { kind: 'live', epMeta: null };
  }

  // 3. Episode naming in title (e.g. "Breaking Bad S01 E02", "Round 6 T01E01")
  if (epMeta) {
    return { kind: 'series', epMeta };
  }

  const g = group ? group.toLowerCase() : '';

  // 4. Direct VOD file extensions (.mp4, .mkv, .avi, .m4v)
  if (VOD_EXT_RE.test(urlLowerNoQuery)) {
    if (g && SERIES_VOD_GROUP_RE.test(g)) {
      return { kind: 'series', epMeta: null };
    }
    return { kind: 'movie', epMeta: null };
  }

  // 5. Fallback group heuristics for playlists without /live/, /movie/, /series/ paths
  if (g) {
    if (SERIES_FALLBACK_GROUP_RE.test(g)) {
      return { kind: 'series', epMeta: null };
    }
    if (MOVIE_FALLBACK_GROUP_RE.test(g)) {
      return { kind: 'movie', epMeta: null };
    }
  }

  return { kind: 'live', epMeta: null };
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

  for (let i = 8; i < line.length; i++) {
    const ch = line.charCodeAt(i);
    if (ch === 34 /* '"' */ && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === 39 /* "'" */ && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === 44 /* ',' */ && !inDouble && !inSingle) {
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

interface ParsedExtinfAttrs {
  tvgId?: string;
  tvgName?: string;
  logo?: string;
  rawGroup?: string;
}

/**
 * Single-pass zero-compilation attribute extractor for #EXTINF metadata.
 * Fast-paths immediately when no `=` is present (bare `#EXTINF:-1,Title` lines).
 */
function parseExtinfAttrs(metaPortion: string): ParsedExtinfAttrs {
  const result: ParsedExtinfAttrs = {};
  if (metaPortion.indexOf('=') === -1) return result;

  ATTR_PAIR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_PAIR_RE.exec(metaPortion)) !== null) {
    const key = m[1].toLowerCase();
    const val = (m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (!val) continue;

    if (
      key === 'group-title' ||
      key === 'group_title' ||
      key === 'tvg-group' ||
      key === 'tvg_group' ||
      key === 'group-name' ||
      key === 'group' ||
      key === 'category'
    ) {
      if (!result.rawGroup) result.rawGroup = val;
    } else if (key === 'tvg-logo' || key === 'tvg_logo' || key === 'logo') {
      if (!result.logo) result.logo = val;
    } else if (key === 'tvg-id' || key === 'tvg_id' || key === 'channel-id') {
      if (!result.tvgId) result.tvgId = val;
    } else if (key === 'tvg-name' || key === 'tvg_name') {
      if (!result.tvgName) result.tvgName = val;
    }
  }

  return result;
}

function normalizeGroupName(raw: string | undefined): string {
  if (!raw) return 'General';
  const cleaned = raw.replace(QUOTE_EDGE_RE, '').replace(MULTI_SPACE_RE, ' ').trim();
  if (!cleaned) return 'General';
  const semiIdx = cleaned.indexOf(';');
  if (semiIdx !== -1) {
    const primary = cleaned.slice(0, semiIdx).trim();
    if (primary) return primary;
  }
  return cleaned;
}

/**
 * Xtream Codes / IPTV servers omit `group-title` categories when `type=m3u` is passed,
 * and return full Extended M3U Plus categories when `type=m3u_plus` is requested.
 */
export function upgradeToM3uPlusIfApplicable(url: string): string {
  return url.replace(M3U_TYPE_RE, '$1m3u_plus');
}

/**
 * On LG webOS Smart TVs, HLS (`output=m3u8`) streams play natively via Starfish
 * far more reliably than raw MPEG-TS (`output=ts`) while keeping VOD `.mp4`/`.mkv` intact.
 */
export function upgradeToHlsOutputIfApplicable(url: string): string {
  return upgradeToM3uPlusIfApplicable(url).replace(OUTPUT_TS_RE, '$1m3u8');
}

function inferFallbackGroupFromUrl(urlLower: string): string | undefined {
  if (urlLower.indexOf('/movie/') !== -1) return 'Movies';
  if (urlLower.indexOf('/series/') !== -1) return 'Series';
  if (urlLower.indexOf('/live/') !== -1) return 'Live TV';
  return undefined;
}

function stripInlinePipeHeaders(rawUrl: string): string {
  const pipeIdx = rawUrl.indexOf('|');
  return pipeIdx >= 0 ? rawUrl.slice(0, pipeIdx).trim() : rawUrl;
}

function inferGroupFromName(name: string): string | undefined {
  const bracketMatch = name.match(BRACKET_GROUP_RE);
  if (bracketMatch) return bracketMatch[1].trim();

  const pipeMatch = name.match(PIPE_GROUP_RE);
  if (pipeMatch) return pipeMatch[1].trim();

  const colonMatch = name.match(COLON_GROUP_RE);
  if (colonMatch) return colonMatch[1].trim();

  return undefined;
}

/**
 * Streaming, zero-intermediate-array M3U / M3U8 parser.
 * Feeds one line at a time, interns repeated group/logo/seriesName strings,
 * and compiles zero RegExps inside the hot loop.
 */
export function createM3UStreamParser(playlistPrefix = 'm3u') {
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

  // String interning pools prevent duplicating 300K identical group / logo / show title strings
  const groupPool = new Map<string, string>();
  const logoPool = new Map<string, string>();
  const seriesNamePool = new Map<string, string>();

  const intern = (pool: Map<string, string>, val: string): string => {
    const existing = pool.get(val);
    if (existing !== undefined) return existing;
    if (pool.size < 32768) pool.set(val, val);
    return val;
  };

  const feedLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;

    const firstChar = line.charCodeAt(0);
    if (firstChar === 35 /* '#' */) {
      if (line.length >= 8) {
        const prefix8 = line.slice(0, 8).toUpperCase();
        if (prefix8 === '#EXTINF:') {
          const [metaPortion, rawTitle] = splitExtinf(line);
          const attrs = parseExtinfAttrs(metaPortion);

          pendingMeta = {
            name: rawTitle || attrs.tvgName || `Channel ${seq}`,
            logo: attrs.logo ? intern(logoPool, attrs.logo) : undefined,
            group: attrs.rawGroup ? normalizeGroupName(attrs.rawGroup) : pendingExtGrp,
            tvgId: attrs.tvgId || undefined,
            tvgName: attrs.tvgName || undefined,
          };
          return;
        }
        if (prefix8 === '#EXTGRP:') {
          const grp = line.slice(8).trim();
          if (grp) {
            pendingExtGrp = normalizeGroupName(grp);
            if (pendingMeta && !pendingMeta.group) {
              pendingMeta.group = pendingExtGrp;
            }
          }
          return;
        }
      }
      return;
    }

    if (firstChar === 47 /* '/' */ || STREAM_PROTO_RE.test(line)) {
      const cleanStreamUrl = stripInlinePipeHeaders(line);
      const urlLowerNoQuery = stripQueryLower(cleanStreamUrl);
      const meta = pendingMeta || { name: `Stream ${seq}` };
      if (isSeparatorTitle(meta.name)) {
        pendingMeta = null;
        pendingExtGrp = undefined;
        return;
      }
      const rawGroupHint = meta.group || pendingExtGrp;
      const prelimGroup = rawGroupHint || inferFallbackGroupFromUrl(urlLowerNoQuery) || '';

      const format: StreamFormat =
        urlLowerNoQuery.endsWith('.m3u8') ||
        urlLowerNoQuery.indexOf('/hls/') !== -1 ||
        urlLowerNoQuery.indexOf('m3u8') !== -1
          ? 'hls'
          : urlLowerNoQuery.endsWith('.mp4') ||
            urlLowerNoQuery.endsWith('.m4v') ||
            urlLowerNoQuery.endsWith('.webm') ||
            urlLowerNoQuery.endsWith('.mkv')
          ? 'mp4'
          : 'ts';

      const { kind, epMeta } = detectContentKindWithEp(prelimGroup, urlLowerNoQuery, meta.name);

      let resolvedGroup: string;
      let extractedYear: string | undefined = epMeta?.year;

      if (rawGroupHint) {
        resolvedGroup = intern(groupPool, normalizeGroupName(rawGroupHint));
      } else if (kind === 'live') {
        resolvedGroup = intern(groupPool, classifyBareLiveChannel(meta.name));
      } else if (kind === 'movie') {
        const isSub = SUB_TAG_RE.test(meta.name);
        extractedYear = extractYearFromTitle(meta.name);
        if (extractedYear && parseInt(extractedYear, 10) >= 2025) {
          resolvedGroup = intern(groupPool, 'Lançamentos');
        } else {
          resolvedGroup = intern(groupPool, isSub ? 'Legendados' : 'Dublados');
        }
      } else {
        const isSub = epMeta ? Boolean(epMeta.isSubtitled) : SUB_TAG_RE.test(meta.name);
        resolvedGroup = intern(groupPool, isSub ? 'Legendadas' : 'Dubladas');
      }

      if (!extractedYear && kind !== 'live') {
        extractedYear = extractYearFromTitle(meta.name);
      }

      const ch: Channel = {
        id: `${playlistPrefix}-${seq}`,
        number: seq,
        name: meta.name,
        url: cleanStreamUrl,
        group: resolvedGroup,
        kind,
        format,
      };
      if (meta.logo) ch.logo = meta.logo;
      if (meta.tvgId) ch.tvgId = meta.tvgId;
      if (extractedYear) ch.year = extractedYear;
      if (epMeta) {
        ch.seriesName = intern(seriesNamePool, epMeta.showTitle);
        ch.season = epMeta.season;
        ch.episode = epMeta.episode;
      }

      channels.push(ch);

      seq++;
      pendingMeta = null;
      pendingExtGrp = undefined;
    }
  };

  let carry = '';
  let seenFirstChunk = false;

  const feedChunk = (chunk: string) => {
    let text = chunk;
    if (!seenFirstChunk) {
      seenFirstChunk = true;
      if (text.charCodeAt(0) === 0xfeff) {
        text = text.slice(1);
      }
    }

    let start = 0;
    const len = text.length;
    while (start < len) {
      const nl = text.indexOf('\n', start);
      if (nl === -1) {
        carry += text.slice(start);
        break;
      }
      const end = nl > start && text.charCodeAt(nl - 1) === 13 /* '\r' */ ? nl - 1 : nl;
      if (carry) {
        feedLine(carry + text.slice(start, end));
        carry = '';
      } else {
        feedLine(text.slice(start, end));
      }
      start = nl + 1;
    }
  };

  const finish = (): Channel[] => {
    if (carry) {
      feedLine(carry);
      carry = '';
    }
    groupPool.clear();
    logoPool.clear();
    seriesNamePool.clear();
    return channels;
  };

  return { feedChunk, finish };
}

/**
 * True zero-spike streaming parser for `Response.body` or `File.stream()`.
 * Processes 64 KB chunks via TextDecoder so even a 50 MB / 336,000-line M3U file
 * never allocates a giant 50 MB raw string or 673,000-element split array in RAM.
 */
export async function parseM3UStream(
  stream: ReadableStream<Uint8Array>,
  playlistPrefix = 'm3u'
): Promise<Channel[]> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  const parser = createM3UStreamParser(playlistPrefix);

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        parser.feedChunk(decoder.decode(value, { stream: true }));
      }
    }
    const tail = decoder.decode();
    if (tail) parser.feedChunk(tail);
  } finally {
    reader.releaseLock();
  }

  return parser.finish();
}

/**
 * High-speed, low-memory single-pass M3U / M3U8 parser for in-memory strings.
 * Avoids `rawText.split(/\r?\n/)` (no 673K intermediate string array) and detaches
 * chunks on large inputs (>256 KB) so V8 SlicedStrings never pin the full source text in RAM.
 */
export function parseM3U(rawText: string, playlistPrefix = 'm3u'): Channel[] {
  const parser = createM3UStreamParser(playlistPrefix);
  const len = rawText.length;

  // For large playlists (>256 KB), decode 64 KB chunks through TextEncoder/TextDecoder
  // so V8 SlicedStrings inside Channel.name / Channel.url never retain the monolithic source string.
  if (len > 262144 && typeof TextEncoder !== 'undefined' && typeof TextDecoder !== 'undefined') {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const CHUNK_SIZE = 65536;
    for (let pos = 0; pos < len; pos += CHUNK_SIZE) {
      const detached = decoder.decode(encoder.encode(rawText.slice(pos, pos + CHUNK_SIZE)));
      parser.feedChunk(detached);
    }
  } else {
    parser.feedChunk(rawText);
  }

  return parser.finish();
}

/**
 * Streams a local File directly without loading the entire file into a giant string in RAM.
 */
export async function parseM3UFile(file: File, playlistPrefix = 'raw'): Promise<Channel[]> {
  if (typeof file.stream === 'function') {
    return parseM3UStream(file.stream(), playlistPrefix);
  }
  const text = await file.text();
  return parseM3U(text, playlistPrefix);
}

async function smartFetch(targetUrl: string): Promise<Response> {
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

  // Stream response body directly to avoid holding the raw 40MB string in RAM
  if (response.body && typeof response.body.getReader === 'function') {
    return parseM3UStream(response.body, 'remote');
  }

  const text = await response.text();
  return parseM3U(text, 'remote');
}

export async function fetchM3UPlaylist(url: string): Promise<Channel[]> {
  const cleanUrl = url.trim();
  if (!HTTP_PROTO_RE.test(cleanUrl)) {
    throw new Error('Playlist URL must start with http:// or https://');
  }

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

function resolveCategoryId(item: {
  category_id?: string | number | null;
  category_ids?: Array<string | number>;
}): string {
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
 */
export async function fetchXtreamPlaylist(creds: XtreamCredentials): Promise<Channel[]> {
  const base = creds.serverUrl.trim().replace(/\/+$/, '');
  if (!HTTP_PROTO_RE.test(base)) {
    throw new Error('Xtream Server URL must start with http:// or https://');
  }
  if (!creds.username.trim() || !creds.password.trim()) {
    throw new Error('Username and password are required for Xtream Codes.');
  }

  const encUser = encodeURIComponent(creds.username.trim());
  const encPass = encodeURIComponent(creds.password.trim());
  const apiBase = `${base}/player_api.php?username=${encUser}&password=${encPass}`;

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
    const streamUrl = `${base}/live/${encUser}/${encPass}/${item.stream_id}.m3u8`;

    const ch: Channel = {
      id: `xt-live-${item.stream_id}`,
      number: seq++,
      name: item.name || `Channel ${item.stream_id}`,
      url: streamUrl,
      group,
      kind: 'live',
      format: 'hls',
    };
    if (item.stream_icon) ch.logo = item.stream_icon;
    if (item.epg_channel_id) ch.tvgId = item.epg_channel_id;
    channels.push(ch);
  }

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
        const maxVod = Math.min(vodRaw.length, 3000);
        for (let i = 0; i < maxVod; i++) {
          const v = vodRaw[i];
          const ext = v.container_extension || 'mp4';
          const vodGroup = vodCatMap.get(resolveCategoryId(v)) || 'Movies';
          const ch: Channel = {
            id: `xt-vod-${v.stream_id}`,
            number: seq++,
            name: v.name || `Movie ${v.stream_id}`,
            url: `${base}/movie/${encUser}/${encPass}/${v.stream_id}.${ext}`,
            group: vodGroup,
            kind: 'movie',
            format: ext === 'm3u8' ? 'hls' : 'mp4',
          };
          if (v.stream_icon) ch.logo = v.stream_icon;
          channels.push(ch);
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
