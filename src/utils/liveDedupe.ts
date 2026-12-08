import { Channel, ChannelVariant } from '../types/iptv';
import { normalizeText } from './catalog';

const QUALITY_TOKENS_RE =
  /\s*(?:\[(?:4K|UHD|FHD|HD|SD|H265|HEVC|H\.?265|H\.?264|60FPS|30FPS|HDR|RAW|BACKUP|BKP|ALT(?:ERNATIVO)?\s*\d*|OPT\s*\d*|OPCAO\s*\d*|LINK\s*\d*|S\d+|L\d+|BR|PT)\]|\((?:4K|UHD|FHD|HD|SD|H265|HEVC|BACKUP|ALT(?:ERNATIVO)?\s*\d*)\)|\b(?:4K|UHD|2160P|FHD|1080P|HD|720P|SD|480P|H265|HEVC|H\.?265|60FPS|HDR|BACKUP|ALT(?:ERNATIVO)?\s*\d*|OPCAO\s*\d*|LINK\s*\d*)\b)\s*/gi;

const RE_4K = /\b(?:4K|UHD|2160P)\b/i;
const RE_H265 = /\b(?:H\.?265|HEVC)\b/i;
const RE_FHD = /\b(?:FHD|1080P|FULL\s*HD)\b/i;
const RE_HD = /\b(?:HD|720P)\b/i;
const RE_SD = /\b(?:SD|480P|LOW)\b/i;
const RE_ALT = /\b(?:ALT(?:ERNATIVO)?|BACKUP|BKP|OPCAO|OPT|LINK)\s*(\d*)\b/i;

export function getCanonicalLiveName(rawName: string): string {
  const cleaned = (rawName || '')
    .replace(QUALITY_TOKENS_RE, ' ')
    .replace(/[\[\]()\-|/:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned : (rawName || '').trim();
}

export function classifyChannelQuality(ch: Channel): { label: string; rank: number } {
  const text = `${ch.name} ${ch.resolution || ''}`;
  const isH265 = RE_H265.test(text);
  const altMatch = text.match(RE_ALT);
  const altSuffix = altMatch && altMatch[1] ? ` #${altMatch[1]}` : altMatch ? ' Alt' : '';

  if (RE_4K.test(text)) {
    return { label: isH265 ? '4K H265' : '4K', rank: isH265 ? 95 : 100 };
  }
  if (RE_FHD.test(text)) {
    return {
      label: isH265 ? `FHD H265${altSuffix}` : `FHD${altSuffix}`,
      rank: isH265 ? 82 : altSuffix ? 76 : 90,
    };
  }
  if (RE_HD.test(text)) {
    return {
      label: isH265 ? `HD H265${altSuffix}` : `HD${altSuffix}`,
      rank: isH265 ? 68 : altSuffix ? 62 : 75,
    };
  }
  if (RE_SD.test(text)) {
    return { label: `SD${altSuffix}`, rank: altSuffix ? 35 : 40 };
  }
  if (isH265) {
    return { label: `H265${altSuffix}`, rank: 70 };
  }
  if (altSuffix) {
    return { label: altSuffix.trim(), rank: 50 };
  }
  return { label: ch.format === 'hls' ? 'HLS' : 'LIVE', rank: 60 };
}

export interface DeduplicatedLiveResult {
  channels: Channel[];
  variantsByChannelId: Map<string, ChannelVariant[]>;
  duplicateCount: number;
}

/**
 * Groups duplicate quality variants of the same Live TV channel
 * (e.g. "Globo [4K]", "Globo [FHD]", "Globo [FHD][H265]", "Globo [HD]", "Globo [SD]")
 * into a single clean primary channel row while preserving every variant for instant
 * quality switching and automatic fallback if a feed stalls or goes offline.
 */
export function deduplicateLiveChannels(liveChannels: Channel[]): DeduplicatedLiveResult {
  const buckets = new Map<string, ChannelVariant[]>();
  const orderedKeys: string[] = [];

  for (let i = 0; i < liveChannels.length; i++) {
    const ch = liveChannels[i];
    const baseName = getCanonicalLiveName(ch.name);
    const normBase = normalizeText(baseName);
    const normGrp = normalizeText(ch.group || '');
    // Scope deduplication per normalized group + base name (keeps e.g. Globo SP vs Globo RJ separate!)
    const key = normBase.length >= 2 ? `${normGrp}::${normBase}` : `id::${ch.id}`;

    const qual = classifyChannelQuality(ch);
    const variant: ChannelVariant = {
      label: qual.label,
      rank: qual.rank + (ch.logo ? 2 : 0) + (ch.format === 'hls' ? 3 : 0),
      channel: ch,
    };

    let list = buckets.get(key);
    if (!list) {
      list = [variant];
      buckets.set(key, list);
      orderedKeys.push(key);
    } else {
      list.push(variant);
    }
  }

  const deduped: Channel[] = new Array(orderedKeys.length);
  const variantsByChannelId = new Map<string, ChannelVariant[]>();
  let duplicateCount = 0;

  for (let i = 0; i < orderedKeys.length; i++) {
    const list = buckets.get(orderedKeys[i])!;
    if (list.length > 1) {
      list.sort((a, b) => b.rank - a.rank);
      // Disambiguate identical variant labels (e.g. two "FHD" feeds -> "FHD", "FHD 2")
      const labelSeen = new Map<string, number>();
      for (let j = 0; j < list.length; j++) {
        const baseLbl = list[j].label;
        const cnt = (labelSeen.get(baseLbl) || 0) + 1;
        labelSeen.set(baseLbl, cnt);
        if (cnt > 1) list[j].label = `${baseLbl} #${cnt}`;
      }
      duplicateCount += list.length - 1;
    }

    const primary = list[0].channel;
    deduped[i] = primary;

    if (list.length > 1) {
      for (let j = 0; j < list.length; j++) {
        variantsByChannelId.set(list[j].channel.id, list);
      }
    }
  }

  return { channels: deduped, variantsByChannelId, duplicateCount };
}
