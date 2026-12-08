import { Channel, EpgProgram } from '../types/iptv';
import { normalizeText } from '../utils/catalog';
import { getCanonicalLiveName } from '../utils/liveDedupe';
import { getCompanionBaseUrl } from '../config/companion';

/**
 * Parses XMLTV timestamp format: YYYYMMDDHHMMSS [±HHMM]
 * Example: "20261208143000 -0300" -> Unix ms
 */
export function parseXmltvDate(raw: string): number {
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2})(\d{2}))?/);
  if (!m) return 0;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1;
  const day = parseInt(m[3], 10);
  const hour = parseInt(m[4], 10);
  const min = parseInt(m[5], 10);
  const sec = parseInt(m[6], 10);

  if (m[7]) {
    const sign = m[7] === '-' ? -1 : 1;
    const tzHours = parseInt(m[8], 10);
    const tzMins = parseInt(m[9], 10);
    const offsetMs = sign * (tzHours * 60 + tzMins) * 60_000;
    return Date.UTC(year, month, day, hour, min, sec) - offsetMs;
  }

  return new Date(year, month, day, hour, min, sec).getTime();
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(parseInt(n, 10)))
    .trim();
}

export function buildXtreamXmltvUrl(serverUrl: string, username: string, password: string): string {
  const clean = serverUrl.trim().replace(/\/+$/, '');
  return `${clean}/xmltv.php?username=${encodeURIComponent(username.trim())}&password=${encodeURIComponent(
    password.trim()
  )}`;
}

async function fetchXmlText(url: string): Promise<string> {
  const cleanUrl = url.trim();
  const isBrowserHttp =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:');

  const tryFetch = async (target: string, timeoutMs = 18000): Promise<string> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(target, { signal: controller?.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  };

  if (!isBrowserHttp) {
    // LG webOS TV (file://) has no browser CORS restrictions — fetch directly first
    try {
      return await tryFetch(cleanUrl);
    } catch {
      const proxy = `${getCompanionBaseUrl()}/api/proxy?url=${encodeURIComponent(cleanUrl)}`;
      return await tryFetch(proxy);
    }
  }

  try {
    return await tryFetch(cleanUrl, 12000);
  } catch {
    const proxy = `${getCompanionBaseUrl()}/api/proxy?url=${encodeURIComponent(cleanUrl)}`;
    return await tryFetch(proxy, 20000);
  }
}

export interface XmltvParseResult {
  epgMap: Record<string, EpgProgram[]>;
  matchedChannels: number;
  totalPrograms: number;
}

/**
 * Fast, memory-safe regex-streaming XMLTV parser that maps real Now & Next EPG
 * data directly onto the user's Live TV channels without constructing a huge DOM tree.
 */
export async function fetchXmltvEpg(
  xmlUrl: string,
  liveChannels: Channel[]
): Promise<XmltvParseResult> {
  const xml = await fetchXmlText(xmlUrl);
  if (!xml || !xml.includes('<programme')) {
    throw new Error('No <programme> entries found in XMLTV feed.');
  }

  // Build fast lookup maps from xmltv channel id / normalized display name -> Channel[]
  const byTvgId = new Map<string, Channel[]>();
  const byNormName = new Map<string, Channel[]>();

  const pushMap = (map: Map<string, Channel[]>, key: string, ch: Channel) => {
    if (!key) return;
    let arr = map.get(key);
    if (!arr) {
      arr = [ch];
      map.set(key, arr);
    } else if (arr.length < 8) {
      arr.push(ch);
    }
  };

  for (let i = 0; i < liveChannels.length; i++) {
    const ch = liveChannels[i];
    if (ch.tvgId) pushMap(byTvgId, ch.tvgId.trim().toLowerCase(), ch);
    if (ch.tvgName) pushMap(byNormName, normalizeText(getCanonicalLiveName(ch.tvgName)), ch);
    pushMap(byNormName, normalizeText(getCanonicalLiveName(ch.name)), ch);
  }

  // Optional pass over <channel id="..."> <display-name> to link XMLTV channel IDs to names
  const xmlChannelIdToNormName = new Map<string, string>();
  const chBlockRe = /<channel\s+[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/channel>/gi;
  let chMatch: RegExpExecArray | null;
  while ((chMatch = chBlockRe.exec(xml)) !== null) {
    const xmlId = chMatch[1].trim().toLowerCase();
    const dnMatch = chMatch[2].match(/<display-name[^>]*>([\s\S]*?)<\/display-name>/i);
    if (dnMatch && dnMatch[1]) {
      xmlChannelIdToNormName.set(xmlId, normalizeText(getCanonicalLiveName(decodeXmlEntities(dnMatch[1]))));
    }
  }

  const now = Date.now();
  const minTime = now - 2 * 3600_000;
  const maxTime = now + 18 * 3600_000;

  const epgMap: Record<string, EpgProgram[]> = {};
  let totalPrograms = 0;
  const progRe = /<programme\s+([^>]+)>([\s\S]*?)<\/programme>/gi;
  let match: RegExpExecArray | null;

  while ((match = progRe.exec(xml)) !== null) {
    const attrs = match[1];
    const body = match[2];

    const startAttr = attrs.match(/start=["']([^"']+)["']/i)?.[1];
    const stopAttr = attrs.match(/stop=["']([^"']+)["']/i)?.[1];
    const chanAttr = attrs.match(/channel=["']([^"']+)["']/i)?.[1];
    if (!startAttr || !stopAttr || !chanAttr) continue;

    const start = parseXmltvDate(startAttr);
    const end = parseXmltvDate(stopAttr);
    if (!start || !end || end < minTime || start > maxTime) continue;

    const chanKey = chanAttr.trim().toLowerCase();
    let targets = byTvgId.get(chanKey);
    if (!targets) {
      const mappedNorm = xmlChannelIdToNormName.get(chanKey) || normalizeText(getCanonicalLiveName(chanAttr));
      targets = byNormName.get(mappedNorm);
    }
    if (!targets || targets.length === 0) continue;

    const titleRaw = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    if (!titleRaw) continue;
    const title = decodeXmlEntities(titleRaw);
    const descRaw = body.match(/<desc[^>]*>([\s\S]*?)<\/desc>/i)?.[1];
    const catRaw = body.match(/<category[^>]*>([\s\S]*?)<\/category>/i)?.[1];

    const description = descRaw ? decodeXmlEntities(descRaw) : 'Live television broadcast.';
    const category = catRaw ? decodeXmlEntities(catRaw) : targets[0].group;

    for (let t = 0; t < targets.length; t++) {
      const ch = targets[t];
      let list = epgMap[ch.id];
      if (!list) {
        list = [];
        epgMap[ch.id] = list;
      }
      if (list.length >= 24) continue;
      list.push({
        id: `${ch.id}-xml-${start}`,
        channelId: ch.id,
        title,
        description,
        category,
        start,
        end,
      });
      totalPrograms++;
    }
  }

  // Sort each channel's programs chronologically
  const matchedIds = Object.keys(epgMap);
  for (let i = 0; i < matchedIds.length; i++) {
    epgMap[matchedIds[i]].sort((a, b) => a.start - b.start);
  }

  return {
    epgMap,
    matchedChannels: matchedIds.length,
    totalPrograms,
  };
}
