import { Channel, ContentKind, SeriesEpisode, SeriesSeason, SeriesShow } from '../types/iptv';

/**
 * Strips diacritics (Ação -> acao, Séries -> series), lowercases, and collapses whitespace
 * for fast accent-insensitive search & group deduplication.
 */
export function normalizeText(raw: string): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cleans verbose IPTV provider group labels so categories are crisp, scannable,
 * and free of decorative symbols or redundant top-level prefixes like:
 * - "CANAIS | ESPORTES" -> "Esportes"
 * - "FILMES | AÇÃO E AVENTURA" -> "Ação e Aventura"
 * - "SÉRIES | NETFLIX" -> "Netflix"
 * - "► BR | NOTÍCIAS" -> "Notícias"
 */
export function cleanGroupLabel(rawGroup: string, kind: ContentKind): string {
  let s = (rawGroup || '').replace(/^[\s►▶★☆•▪▸♦◆\-_=|/\\]+/, '').replace(/[\s►▶★☆•▪▸♦◆\-_=|/\\]+$/, '').trim();
  if (!s) {
    return kind === 'movie' ? 'Movies' : kind === 'series' ? 'Series' : 'General';
  }

  // Strip redundant leading kind/country prefixes (e.g. "CANAIS | ", "FILMES - ", "SÉRIES: ", "VOD | ", "BR | ")
  const prefixPatterns: RegExp[] = [
    /^(?:canais?|tv(?:\s+ao\s+vivo)?|live(?:\s+tv)?|ao\s+vivo)\s*[|:\-–—/»>]\s*/i,
    /^(?:filmes?|movies?|vod|cinema)\s*[|:\-–—/»>]\s*/i,
    /^(?:s[eé]ries?|shows?|tv\s+shows?)\s*[|:\-–—/»>]\s*/i,
    /^(?:br|pt|brasil|brazil|lat|usa|us|uk|es|fr|it|de)\s*[|:\-–—/»>]\s*/i,
  ];

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < prefixPatterns.length; i++) {
      const stripped = s.replace(prefixPatterns[i], '').trim();
      if (stripped.length >= 2) {
        s = stripped;
      }
    }
  }

  // Collapse internal separators nicely
  s = s.replace(/\s*[|]\s*/g, ' · ').replace(/\s+/g, ' ').trim();
  if (!s) {
    return kind === 'movie' ? 'Movies' : kind === 'series' ? 'Series' : 'General';
  }

  // If the entire label is shouting ALL CAPS, convert to clean Title Case (preserving common acronyms)
  const isAllCaps = s === s.toUpperCase() && /[A-ZÀ-Ý]/.test(s);
  if (isAllCaps) {
    const ACRONYMS = new Set([
      '4K', 'UHD', 'FHD', 'HD', 'SD', 'TV', 'HBO', 'ESPN', 'NBA', 'NFL', 'UFC', 'F1',
      'PPV', 'VOD', 'BR', 'USA', 'UK', 'CNN', 'BBC', 'SBT', 'TNT', 'FX', 'AXN', 'AMC',
      'MTV', 'VH1', 'GLOOB', 'GNT', 'VIP', 'DC', 'MCU', 'NBA', 'MLB', 'NHL', 'WWE',
      '24H', '24/7', 'A&E', 'ID', 'H&H', 'TLC', 'SYFY', 'SCI-FI',
    ]);
    const LOWER_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'por', 'para', 'com', 'of', 'and', 'the', 'in', 'to']);

    s = s
      .split(' ')
      .map((word, idx) => {
        if (!word) return word;
        const cleanCheck = word.replace(/[^A-Z0-9&/-]/g, '');
        if (ACRONYMS.has(cleanCheck)) return word;
        const lower = word.toLowerCase();
        if (idx > 0 && LOWER_WORDS.has(lower)) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ');
  }

  return s;
}

/**
 * Smart Live TV category classifier used ONLY when a playlist omits group-title
 * (e.g., bare `type=m3u` files like XUI.ONE exports).
 * Recognizes country tags ([USA], [UK], [PT], [FR], [DE], ...), [24H] channels,
 * and Brazilian / international broadcast networks (Open TV, Sports, Movies/Series TV,
 * News, Kids, Documentary, Music, Reality/PPV).
 */
export function classifyBareLiveChannel(name: string): string {
  const n = (name || '').trim();
  if (!n) return 'Live TV';

  // 1. [24H] continuous marathon channels
  if (/^\[24H\]/i.test(n) || /\b24H\b/i.test(n)) return '24H Channels';

  // 2. Explicit country prefix tags: [USA], [UK], [PT], [FR], [DE], [ES], [IT], [ARG], [TR], [CA], [IL], [ZA]
  const countryMatch = n.match(/^\[([A-Z]{2,4})\]\s+/i);
  if (countryMatch) {
    const code = countryMatch[1].toUpperCase();
    const BR_STATES = new Set([
      'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'GO', 'MA', 'MT', 'MS', 'MG',
      'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
    ]);
    if (BR_STATES.has(code)) return 'TV Aberta (BR)';

    const COUNTRY_MAP: Record<string, string> = {
      USA: 'USA',
      US: 'USA',
      UK: 'United Kingdom',
      PT: 'Portugal',
      FR: 'France',
      DE: 'Germany',
      ES: 'Spain',
      IT: 'Italy',
      ARG: 'Argentina',
      AR: 'Argentina',
      TR: 'Turkey',
      CA: 'Canada',
      AU: 'Australia',
      BO: 'Bolivia',
      IL: 'Israel',
      ZA: 'South Africa',
      MX: 'Mexico',
      CO: 'Colombia',
      CL: 'Chile',
      BR: 'TV Aberta (BR)',
      LAT: 'Latin America',
    };
    return COUNTRY_MAP[code] || `International (${code})`;
  }

  // 3. Adult filter
  if (/\b(?:playboy|sexy\s*hot|sex\s*treme|venus|priv[eê]|penthouse|xxx|adulto)\b/i.test(n)) {
    return 'Adult';
  }

  // 4. Reality & PPV Events
  if (/\b(?:a\s+fazenda|bbb|big\s+brother|power\s+couple|estrela\s+da\s+casa|ppv)\b/i.test(n)) {
    return 'Reality & PPV';
  }

  // 5. Sports
  if (
    /\b(?:espn|sportv|premiere|combate|fox\s*sports?|dazn|cazetv|bandsports|tnt\s*sports|conmebol|campeonato|futebol|ufc|nba|nfl|mlb|nhl|nos\s*sports|nosso\s*futebol|paramount\s*\+?\s*\d|goat|sky\s*sport|bein|eurosport|golf|motorvision)\b/i.test(
      n
    )
  ) {
    return 'Sports';
  }

  // 6. News
  if (
    /\b(?:globonews|globo\s*news|cnn|bandnews|band\s*news|jovem\s*pan|record\s*news|bbc\s*news|bloomberg|euronews|cnbc|fox\s*news|msnbc|tv\s*senado|tv\s*c[aâ]mara|tv\s*justi[cç]a|news|telediario)\b/i.test(
      n
    )
  ) {
    return 'News';
  }

  // 7. Kids
  if (
    /\b(?:discovery\s*kids|cartoon\s*network|cartoonito|nickelodeon|nick\s*jr|disney\s*(?:channel|junior|xd)?|gloob|gloobinho|boomerang|tooncast|dreamworks|baby\s*tv|zoo\s*moo|kids|infantil)\b/i.test(
      n
    )
  ) {
    return 'Kids';
  }

  // 8. Movies & Series Live Channels
  if (
    /\b(?:hbo|telecine|megapix|cinemax|studio\s*universal|paramount\s*network|space|tnt(?:\s+novelas|\s+series)?|warner|universal\s*tv|sony|axn|star\s*channel|amc|syfy|tcm|tbs|comedy\s*central|fx\b|a&e|lifetime|hallmark|canal\s*brasil|cine\s*canal|run:\s*time|filmes)\b/i.test(
      n
    )
  ) {
    return 'Movies & Series TV';
  }

  // 9. Documentary & Lifestyle
  if (
    /\b(?:discovery|nat(?:ional)?\s*geo|history|animal\s*planet|h&h|home\s*&\s*health|tlc|id\s|investigation|modo\s*viagem|canal\s*off|fish\s*tv|food\s*network|hgtv|curta|arte\s*1|gnt|viva|sabor\s*&\s*arte|agro|rural)\b/i.test(
      n
    )
  ) {
    return 'Documentary & Lifestyle';
  }

  // 10. Music & Variety
  if (/\b(?:mtv|multishow|bis\b|vh1|music|m[uú]sica|muzik|fm\b|trace|clubbing)\b/i.test(n)) {
    return 'Music & Variety';
  }

  // 11. Brazilian Open / Regional TV
  if (
    /\b(?:globo|rpc|eptv|rbs|nsctv|tv\s*mirante|tv\s*bahia|tv\s*anhanguera|tv\s*verdes|tv\s*di[aá]rio|tv\s*tribuna|tv\s*vanguarda|tv\s*liberal|tv\s*amazonas|tv\s*clube|tv\s*tem|tv\s*centro|inter\s*tv|record|sbt|band(?:eirantes)?|redetv|rede\s*tv|cultura|tv\s*brasil|futura|gazeta|rede\s*vida|aparecida|can[cç][aã]o\s*nova|novo\s*tempo)\b/i.test(
      n
    )
  ) {
    return 'TV Aberta (BR)';
  }

  return 'Brazilian & General';
}

/**
 * Extracts season, episode, clean show title, and optional year from common IPTV episode naming:
 * - "Crystal Lake (2026) [L] S01E06"
 * - "Breaking Bad S01 E02" / "Breaking Bad - S01E02"
 * - "Round 6 (2021) T01 E05" / "La Casa de Papel T02E03"
 * - "Friends 1x04" / "Lost Temp 1 Ep 02"
 */
export function parseEpisodeMetadata(rawName: string): {
  showTitle: string;
  season: number;
  episode: number;
  year?: string;
  isSubtitled?: boolean;
} | null {
  const name = (rawName || '').trim();
  if (!name) return null;

  const patterns: RegExp[] = [
    /^(.*?)[\s\-–—:|]*\b[ST](\d{1,2})\s*[.\-_x]?\s*E(\d{1,3})\b/i,
    /^(.*?)[\s\-–—:|]*\bTemp(?:orada)?\.?\s*(\d{1,2})\s*[\-–—\s]*Ep(?:is[oó]dio)?\.?\s*(\d{1,3})\b/i,
    /^(.*?)[\s\-–—:|]*\b(\d{1,2})x(\d{1,3})\b/i,
  ];

  for (let i = 0; i < patterns.length; i++) {
    const m = name.match(patterns[i]);
    if (m) {
      let showTitle = (m[1] || '').replace(/[\s\-–—:|/]+$/, '').trim();
      const isSubtitled = /\[L\]|\bLEG\b/i.test(showTitle) || /\[L\]|\bLEG\b/i.test(name);
      showTitle = showTitle.replace(/\s*\[(?:L|LEG|DUB|DUBLADO|LEGENDADO)\]\s*/gi, ' ').trim();
      const yearMatch = showTitle.match(/\((\d{4})\)/);
      const year = yearMatch ? yearMatch[1] : undefined;
      if (yearMatch) {
        showTitle = showTitle.replace(/\s*\(\d{4}\)\s*/g, ' ').trim();
      }
      if (!showTitle) showTitle = name;
      const season = Math.max(1, parseInt(m[2], 10) || 1);
      const episode = Math.max(1, parseInt(m[3], 10) || 1);
      return { showTitle, season, episode, year, isSubtitled };
    }
  }

  return null;
}

export function extractYearFromTitle(name: string): string | undefined {
  const m = name.match(/\((19\d{2}|20\d{2})\)|\[(19\d{2}|20\d{2})\]/);
  return m ? m[1] || m[2] : undefined;
}

export interface GroupSummary {
  id: string;
  label: string;
  count: number;
}

/**
 * Builds clean, deduplicated group summaries preserving provider natural order.
 */
export function buildCleanGroups(items: Channel[], kind: ContentKind): {
  groups: GroupSummary[];
  groupByChannelId: Map<string, string>;
} {
  const order: string[] = [];
  const labelByKey = new Map<string, string>();
  const countByKey = new Map<string, number>();
  const groupByChannelId = new Map<string, string>();

  for (let i = 0; i < items.length; i++) {
    const ch = items[i];
    const displayLabel = cleanGroupLabel(ch.group, kind);
    const key = normalizeText(displayLabel) || 'general';
    if (!labelByKey.has(key)) {
      order.push(key);
      labelByKey.set(key, displayLabel);
      countByKey.set(key, 1);
    } else {
      countByKey.set(key, (countByKey.get(key) || 0) + 1);
    }
    groupByChannelId.set(ch.id, key);
  }

  const groups: GroupSummary[] = order.map((key) => ({
    id: key,
    label: labelByKey.get(key) || 'General',
    count: countByKey.get(key) || 0,
  }));

  return { groups, groupByChannelId };
}

/**
 * Aggregates flat IPTV series episodes into structured Shows -> Seasons -> Episodes.
 */
export function buildSeriesCatalog(seriesChannels: Channel[]): {
  shows: SeriesShow[];
  groups: GroupSummary[];
} {
  const showMap = new Map<
    string,
    {
      id: string;
      title: string;
      group: string;
      groupKey: string;
      logo?: string;
      year?: string;
      seasonsMap: Map<number, SeriesEpisode[]>;
      firstChannel: Channel;
    }
  >();
  const showOrder: string[] = [];

  for (let i = 0; i < seriesChannels.length; i++) {
    const ch = seriesChannels[i];
    const parsed = parseEpisodeMetadata(ch.name);
    const showTitle = (ch.seriesName || parsed?.showTitle || ch.name).trim();
    const seasonNum = ch.season ?? parsed?.season ?? 1;
    const epNum = ch.episode ?? parsed?.episode ?? 1;
    const year = ch.year || parsed?.year || extractYearFromTitle(ch.name);
    const cleanGroup = cleanGroupLabel(ch.group, 'series');
    const groupKey = normalizeText(cleanGroup) || 'series';
    const showKey = normalizeText(showTitle) || `show-${ch.id}`;

    let entry = showMap.get(showKey);
    if (!entry) {
      entry = {
        id: `show-${showOrder.length + 1}-${showKey.slice(0, 24).replace(/\s+/g, '-')}`,
        title: showTitle,
        group: cleanGroup,
        groupKey,
        logo: ch.logo,
        year,
        seasonsMap: new Map(),
        firstChannel: ch,
      };
      showMap.set(showKey, entry);
      showOrder.push(showKey);
    } else {
      if (!entry.logo && ch.logo) entry.logo = ch.logo;
      if (!entry.year && year) entry.year = year;
    }

    let epList = entry.seasonsMap.get(seasonNum);
    if (!epList) {
      epList = [];
      entry.seasonsMap.set(seasonNum, epList);
    }
    epList.push({
      channel: ch,
      season: seasonNum,
      episode: epNum,
      episodeLabel: `S${String(seasonNum).padStart(2, '0')} · E${String(epNum).padStart(2, '0')}`,
    });
  }

  const groupOrder: string[] = [];
  const groupLabels = new Map<string, string>();
  const groupCounts = new Map<string, number>();

  const shows: SeriesShow[] = showOrder.map((key) => {
    const entry = showMap.get(key)!;
    const seasons: SeriesSeason[] = Array.from(entry.seasonsMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([seasonNumber, eps]) => ({
        seasonNumber,
        episodes: eps.sort((a, b) => a.episode - b.episode),
      }));

    const totalEpisodes = seasons.reduce((acc, s) => acc + s.episodes.length, 0);

    if (!groupLabels.has(entry.groupKey)) {
      groupOrder.push(entry.groupKey);
      groupLabels.set(entry.groupKey, entry.group);
      groupCounts.set(entry.groupKey, 1);
    } else {
      groupCounts.set(entry.groupKey, (groupCounts.get(entry.groupKey) || 0) + 1);
    }

    return {
      id: entry.id,
      title: entry.title,
      group: entry.group,
      logo: entry.logo,
      year: entry.year,
      seasons,
      totalEpisodes,
      firstChannel: seasons[0]?.episodes[0]?.channel || entry.firstChannel,
    };
  });

  const groups: GroupSummary[] = groupOrder.map((k) => ({
    id: k,
    label: groupLabels.get(k) || 'Series',
    count: groupCounts.get(k) || 0,
  }));

  return { shows, groups };
}

// ============================================================================
// HIGH-SPEED ACCENT-INSENSITIVE RANKED SEARCH INDEX (100,000+ ITEMS IN <15MS)
// ============================================================================

export type SearchResultItem =
  | {
      kind: 'live' | 'movie';
      id: string;
      title: string;
      group: string;
      channel: Channel;
      score: number;
    }
  | {
      kind: 'series';
      id: string;
      title: string;
      group: string;
      show: SeriesShow;
      score: number;
    };

export interface SearchIndexEntry {
  kind: ContentKind;
  id: string;
  title: string;
  group: string;
  numberStr: string;
  normTitle: string;
  normGroup: string;
  channel?: Channel;
  show?: SeriesShow;
}

export function buildSearchIndex(channels: Channel[], shows: SeriesShow[]): SearchIndexEntry[] {
  const entries: SearchIndexEntry[] = [];

  // Index Live TV & Movies directly
  for (let i = 0; i < channels.length; i++) {
    const ch = channels[i];
    if (ch.kind === 'series') continue; // Series are indexed deduplicated by Show below
    const cleanGrp = cleanGroupLabel(ch.group, ch.kind);
    entries.push({
      kind: ch.kind,
      id: ch.id,
      title: ch.name,
      group: cleanGrp,
      numberStr: String(ch.number),
      normTitle: normalizeText(ch.name),
      normGroup: normalizeText(cleanGrp),
      channel: ch,
    });
  }

  // Index deduplicated Series Shows
  for (let i = 0; i < shows.length; i++) {
    const show = shows[i];
    entries.push({
      kind: 'series',
      id: show.id,
      title: show.title,
      group: show.group,
      numberStr: '',
      normTitle: normalizeText(show.title),
      normGroup: normalizeText(show.group),
      show,
    });
  }

  return entries;
}

export function runRankedSearch(
  index: SearchIndexEntry[],
  rawQuery: string,
  filter: 'ALL' | 'LIVE' | 'MOVIES' | 'SERIES',
  limit = 60
): {
  items: SearchResultItem[];
  counts: { all: number; live: number; movies: number; series: number };
} {
  const normQ = normalizeText(rawQuery);
  const tokens = normQ ? normQ.split(' ').filter(Boolean) : [];

  const counts = { all: 0, live: 0, movies: 0, series: 0 };
  const scored: SearchResultItem[] = [];

  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    let score = 0;

    if (tokens.length === 0) {
      score = 1;
    } else if (tokens.length === 1 && /^\d+$/.test(tokens[0]) && entry.numberStr === tokens[0]) {
      score = 1000;
    } else {
      // Every query token must match either title, group, or channel number
      let allMatch = true;
      for (let t = 0; t < tokens.length; t++) {
        const tok = tokens[t];
        const inTitle = entry.normTitle.indexOf(tok);
        if (inTitle === 0) {
          score += 120;
        } else if (inTitle > 0 && entry.normTitle[inTitle - 1] === ' ') {
          score += 80;
        } else if (inTitle > 0) {
          score += 45;
        } else if (entry.normGroup.indexOf(tok) !== -1) {
          score += 25;
        } else if (entry.numberStr && entry.numberStr.includes(tok)) {
          score += 35;
        } else {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;
      if (entry.normTitle === normQ) score += 200;
      else if (entry.normTitle.startsWith(normQ)) score += 90;
    }

    counts.all++;
    if (entry.kind === 'live') counts.live++;
    else if (entry.kind === 'movie') counts.movies++;
    else if (entry.kind === 'series') counts.series++;

    if (filter === 'LIVE' && entry.kind !== 'live') continue;
    if (filter === 'MOVIES' && entry.kind !== 'movie') continue;
    if (filter === 'SERIES' && entry.kind !== 'series') continue;

    if (tokens.length === 0 && scored.length >= limit) {
      continue;
    }

    if (entry.kind === 'series' && entry.show) {
      scored.push({
        kind: 'series',
        id: entry.id,
        title: entry.title,
        group: entry.group,
        show: entry.show,
        score,
      });
    } else if (entry.channel) {
      scored.push({
        kind: entry.kind === 'movie' ? 'movie' : 'live',
        id: entry.id,
        title: entry.title,
        group: entry.group,
        channel: entry.channel,
        score,
      });
    }
  }

  if (tokens.length > 0 && scored.length > 1) {
    scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  }

  return {
    items: scored.slice(0, limit),
    counts,
  };
}
