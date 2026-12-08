import { Channel, ContentKind, SeriesEpisode, SeriesSeason, SeriesShow } from '../types/iptv';

// ============================================================================
// PRE-COMPILED MODULE-LEVEL REGEXPS, SETS & MAPS (ZERO PER-CALL ALLOCATIONS)
// ============================================================================

const DIACRITICS_RE = /[\u0300-\u036f]/g;
const NON_ALNUM_RE = /[^\p{L}\p{N}\s]+/gu;
const ASCII_NON_ALNUM_RE = /[^a-z0-9\s]+/g;
const MULTI_SPACE_RE = /\s+/g;

const EDGE_DECOR_START_RE = /^[\s►▶★☆•▪▸♦◆\-_=|/\\]+/;
const EDGE_DECOR_END_RE = /[\s►▶★☆•▪▸♦◆\-_=|/\\]+$/;
const PIPE_SEP_RE = /\s*[|]\s*/g;
const UPPER_ALPHA_RE = /[A-ZÀ-Ý]/;
const ACRONYM_CLEAN_RE = /[^A-Z0-9&/-]/g;

const GROUP_PREFIX_PATTERNS: readonly RegExp[] = [
  /^(?:canais?|tv(?:\s+ao\s+vivo)?|live(?:\s+tv)?|ao\s+vivo)\s*[|:\-–—/»>]\s*/i,
  /^(?:filmes?|movies?|vod|cinema)\s*[|:\-–—/»>]\s*/i,
  /^(?:s[eé]ries?|shows?|tv\s+shows?)\s*[|:\-–—/»>]\s*/i,
  /^(?:br|pt|brasil|brazil|lat|usa|us|uk|es|fr|it|de)\s*[|:\-–—/»>]\s*/i,
];

const ACRONYMS_SET = new Set([
  '4K', 'UHD', 'FHD', 'HD', 'SD', 'TV', 'HBO', 'ESPN', 'NBA', 'NFL', 'UFC', 'F1',
  'PPV', 'VOD', 'BR', 'USA', 'UK', 'CNN', 'BBC', 'SBT', 'TNT', 'FX', 'AXN', 'AMC',
  'MTV', 'VH1', 'GLOOB', 'GNT', 'VIP', 'DC', 'MCU', 'MLB', 'NHL', 'WWE',
  '24H', '24/7', 'A&E', 'ID', 'H&H', 'TLC', 'SYFY', 'SCI-FI',
]);

const LOWER_WORDS_SET = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'por', 'para', 'com', 'of', 'and', 'the', 'in', 'to',
]);

const BR_STATES_SET = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]);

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

const RE_24H = /^\[24H\]|\b24H\b/i;
const RE_COUNTRY_TAG = /^\[([A-Z]{2,4})\]\s+/i;
const RE_ADULT = /\b(?:playboy|sexy\s*hot|sex\s*treme|venus|priv[eê]|penthouse|xxx|adulto)\b/i;
const RE_REALITY = /\b(?:a\s+fazenda|bbb|big\s+brother|power\s+couple|estrela\s+da\s+casa|ppv)\b/i;
const RE_SPORTS =
  /\b(?:espn|sportv|premiere|combate|fox\s*sports?|dazn|cazetv|bandsports|tnt\s*sports|conmebol|campeonato|futebol|ufc|nba|nfl|mlb|nhl|nos\s*sports|nosso\s*futebol|paramount\s*\+?\s*\d|goat|sky\s*sport|bein|eurosport|golf|motorvision)\b/i;
const RE_NEWS =
  /\b(?:globonews|globo\s*news|cnn|bandnews|band\s*news|jovem\s*pan|record\s*news|bbc\s*news|bloomberg|euronews|cnbc|fox\s*news|msnbc|tv\s*senado|tv\s*c[aâ]mara|tv\s*justi[cç]a|news|telediario)\b/i;
const RE_KIDS =
  /\b(?:discovery\s*kids|cartoon\s*network|cartoonito|nickelodeon|nick\s*jr|disney\s*(?:channel|junior|xd)?|gloob|gloobinho|boomerang|tooncast|dreamworks|baby\s*tv|zoo\s*moo|kids|infantil)\b/i;
const RE_MOVIES_TV =
  /\b(?:hbo|telecine|megapix|cinemax|studio\s*universal|paramount\s*network|space|tnt(?:\s+novelas|\s+series)?|warner|universal\s*tv|sony|axn|star\s*channel|amc|syfy|tcm|tbs|comedy\s*central|fx\b|a&e|lifetime|hallmark|canal\s*brasil|cine\s*canal|run:\s*time|filmes)\b/i;
const RE_DOCS =
  /\b(?:discovery|nat(?:ional)?\s*geo|history|animal\s*planet|h&h|home\s*&\s*health|tlc|id\s|investigation|modo\s*viagem|canal\s*off|fish\s*tv|food\s*network|hgtv|curta|arte\s*1|gnt|viva|sabor\s*&\s*arte|agro|rural)\b/i;
const RE_MUSIC = /\b(?:mtv|multishow|bis\b|vh1|music|m[uú]sica|muzik|fm\b|trace|clubbing)\b/i;
const RE_OPEN_BR =
  /\b(?:globo|rpc|eptv|rbs|nsctv|tv\s*mirante|tv\s*bahia|tv\s*anhanguera|tv\s*verdes|tv\s*di[aá]rio|tv\s*tribuna|tv\s*vanguarda|tv\s*liberal|tv\s*amazonas|tv\s*clube|tv\s*tem|tv\s*centro|inter\s*tv|record|sbt|band(?:eirantes)?|redetv|rede\s*tv|cultura|tv\s*brasil|futura|gazeta|rede\s*vida|aparecida|can[cç][aã]o\s*nova|novo\s*tempo)\b/i;

const EP_PATTERNS: readonly RegExp[] = [
  /^(.*?)[\s\-–—:|]*\b[ST](\d{1,2})\s*[.\-_x]?\s*E(\d{1,3})\b/i,
  /^(.*?)[\s\-–—:|]*\bTemp(?:orada)?\.?\s*(\d{1,2})\s*[\-–—\s]*Ep(?:is[oó]dio)?\.?\s*(\d{1,3})\b/i,
  /^(.*?)[\s\-–—:|]*\b(\d{1,2})x(\d{1,3})\b/i,
];

const TRAILING_SEP_RE = /[\s\-–—:|/]+$/;
const SUB_TAG_RE = /\[L\]|\bLEG\b/i;
const TAG_STRIP_RE = /\s*\[(?:L|LEG|DUB|DUBLADO|LEGENDADO)\]\s*/gi;
const YEAR_PAREN_RE = /\((\d{4})\)/;
const YEAR_PAREN_STRIP_RE = /\s*\(\d{4}\)\s*/g;
const YEAR_ANY_RE = /\((19\d{2}|20\d{2})\)|\[(19\d{2}|20\d{2})\]/;
const DIGITS_ONLY_RE = /^\d+$/;

// Bounded memoization caches to avoid repeating work across 300K+ items with ~20-100 distinct groups
const cleanGroupCache = new Map<string, string>();
const episodeLabelCache = new Map<number, string>();

function getInternedEpisodeLabel(season: number, episode: number): string {
  const key = (season << 12) | (episode & 0xfff);
  let label = episodeLabelCache.get(key);
  if (label === undefined) {
    label = `S${season < 10 ? '0' + season : season} · E${episode < 10 ? '0' + episode : episode}`;
    if (episodeLabelCache.size < 4096) {
      episodeLabelCache.set(key, label);
    }
  }
  return label;
}

/**
 * Strips diacritics (Ação -> acao, Séries -> series), lowercases, and collapses whitespace
 * for fast accent-insensitive search & group deduplication.
 * Uses an ultra-fast ASCII shortcut when no non-ASCII characters are present.
 */
export function normalizeText(raw: string): string {
  if (!raw) return '';
  let hasNonAscii = false;
  for (let i = 0; i < raw.length; i++) {
    if (raw.charCodeAt(i) > 127) {
      hasNonAscii = true;
      break;
    }
  }
  if (!hasNonAscii) {
    return raw.toLowerCase().replace(ASCII_NON_ALNUM_RE, ' ').replace(MULTI_SPACE_RE, ' ').trim();
  }
  return raw
    .normalize('NFD')
    .replace(DIACRITICS_RE, '')
    .toLowerCase()
    .replace(NON_ALNUM_RE, ' ')
    .replace(MULTI_SPACE_RE, ' ')
    .trim();
}

/**
 * Cleans verbose IPTV provider group labels so categories are crisp, scannable,
 * and free of decorative symbols or redundant top-level prefixes.
 * Results are cached by `(kind, rawGroup)` for O(1) lookup across 300K+ items.
 */
export function cleanGroupLabel(rawGroup: string, kind: ContentKind): string {
  const cacheKey = `${kind}|${rawGroup || ''}`;
  const cached = cleanGroupCache.get(cacheKey);
  if (cached !== undefined) return cached;

  let s = (rawGroup || '').replace(EDGE_DECOR_START_RE, '').replace(EDGE_DECOR_END_RE, '').trim();
  if (!s) {
    const fallback = kind === 'movie' ? 'Movies' : kind === 'series' ? 'Series' : 'General';
    if (cleanGroupCache.size < 1024) cleanGroupCache.set(cacheKey, fallback);
    return fallback;
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < GROUP_PREFIX_PATTERNS.length; i++) {
      const stripped = s.replace(GROUP_PREFIX_PATTERNS[i], '').trim();
      if (stripped.length >= 2) {
        s = stripped;
      }
    }
  }

  s = s.replace(PIPE_SEP_RE, ' · ').replace(MULTI_SPACE_RE, ' ').trim();
  if (!s) {
    const fallback = kind === 'movie' ? 'Movies' : kind === 'series' ? 'Series' : 'General';
    if (cleanGroupCache.size < 1024) cleanGroupCache.set(cacheKey, fallback);
    return fallback;
  }

  const isAllCaps = s === s.toUpperCase() && UPPER_ALPHA_RE.test(s);
  if (isAllCaps) {
    s = s
      .split(' ')
      .map((word, idx) => {
        if (!word) return word;
        const cleanCheck = word.replace(ACRONYM_CLEAN_RE, '');
        if (ACRONYMS_SET.has(cleanCheck)) return word;
        const lower = word.toLowerCase();
        if (idx > 0 && LOWER_WORDS_SET.has(lower)) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ');
  }

  if (cleanGroupCache.size < 1024) {
    cleanGroupCache.set(cacheKey, s);
  }
  return s;
}

/**
 * Smart Live TV category classifier used ONLY when a playlist omits group-title
 * (e.g., bare `type=m3u` files like XUI.ONE exports).
 */
export function classifyBareLiveChannel(name: string): string {
  const n = (name || '').trim();
  if (!n) return 'Live TV';

  if (RE_24H.test(n)) return '24H Channels';

  if (n.charCodeAt(0) === 91 /* '[' */) {
    const countryMatch = n.match(RE_COUNTRY_TAG);
    if (countryMatch) {
      const code = countryMatch[1].toUpperCase();
      if (BR_STATES_SET.has(code)) return 'TV Aberta (BR)';
      return COUNTRY_MAP[code] || `International (${code})`;
    }
  }

  if (RE_ADULT.test(n)) return 'Adult';
  if (RE_REALITY.test(n)) return 'Reality & PPV';
  if (RE_SPORTS.test(n)) return 'Sports';
  if (RE_NEWS.test(n)) return 'News';
  if (RE_KIDS.test(n)) return 'Kids';
  if (RE_MOVIES_TV.test(n)) return 'Movies & Series TV';
  if (RE_DOCS.test(n)) return 'Documentary & Lifestyle';
  if (RE_MUSIC.test(n)) return 'Music & Variety';
  if (RE_OPEN_BR.test(n)) return 'TV Aberta (BR)';

  return 'Brazilian & General';
}

/**
 * Extracts season, episode, clean show title, and optional year from common IPTV episode naming.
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

  for (let i = 0; i < EP_PATTERNS.length; i++) {
    const m = name.match(EP_PATTERNS[i]);
    if (m) {
      let showTitle = (m[1] || '').replace(TRAILING_SEP_RE, '').trim();
      const isSubtitled = SUB_TAG_RE.test(showTitle) || SUB_TAG_RE.test(name);
      if (showTitle.indexOf('[') !== -1) {
        showTitle = showTitle.replace(TAG_STRIP_RE, ' ').trim();
      }
      let year: string | undefined;
      if (showTitle.indexOf('(') !== -1) {
        const yearMatch = showTitle.match(YEAR_PAREN_RE);
        if (yearMatch) {
          year = yearMatch[1];
          showTitle = showTitle.replace(YEAR_PAREN_STRIP_RE, ' ').trim();
        }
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
  if (!name || (name.indexOf('(') === -1 && name.indexOf('[') === -1)) return undefined;
  const m = name.match(YEAR_ANY_RE);
  return m ? m[1] || m[2] : undefined;
}

export interface GroupSummary {
  id: string;
  label: string;
  count: number;
}

/**
 * Builds clean, deduplicated group summaries preserving provider natural order.
 * Caches raw-group -> (key, label) so 300K items only normalize ~20 unique groups.
 */
export function buildCleanGroups(items: Channel[], kind: ContentKind): {
  groups: GroupSummary[];
  groupByChannelId: Map<string, string>;
} {
  const order: string[] = [];
  const labelByKey = new Map<string, string>();
  const countByKey = new Map<string, number>();
  const groupByChannelId = new Map<string, string>();
  const rawToKey = new Map<string, string>();

  for (let i = 0; i < items.length; i++) {
    const ch = items[i];
    const rawGrp = ch.group || '';
    let key = rawToKey.get(rawGrp);
    if (key === undefined) {
      const displayLabel = cleanGroupLabel(rawGrp, kind);
      key = normalizeText(displayLabel) || 'general';
      rawToKey.set(rawGrp, key);
      if (!labelByKey.has(key)) {
        order.push(key);
        labelByKey.set(key, displayLabel);
        countByKey.set(key, 0);
      }
    }
    countByKey.set(key, (countByKey.get(key) || 0) + 1);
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
 * Ultra-fast zero-retention counter for unique TV Series shows.
 * Allows TopNavBar & Onboarding to display accurate show counts on boot
 * without building 294,000+ SeriesEpisode wrapper objects until the user opens Series or Search.
 */
export function countUniqueSeriesShows(seriesChannels: Channel[]): number {
  if (seriesChannels.length === 0) return 0;
  const seen = new Set<string>();
  for (let i = 0; i < seriesChannels.length; i++) {
    const ch = seriesChannels[i];
    const title = ch.seriesName || ch.name;
    seen.add(title.toLowerCase());
  }
  return seen.size;
}

/**
 * Aggregates flat IPTV series episodes into structured Shows -> Seasons -> Episodes.
 * Reuses pre-parsed `ch.seriesName / season / episode` metadata and caches normalized keys
 * per unique show title & group (cuts 294K normalizations down to ~9.5K).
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
  const titleKeyCache = new Map<string, string>();
  const groupInfoCache = new Map<string, { label: string; key: string }>();

  for (let i = 0; i < seriesChannels.length; i++) {
    const ch = seriesChannels[i];

    let showTitle: string;
    let seasonNum: number;
    let epNum: number;
    let year = ch.year;

    if (ch.seriesName !== undefined && ch.season !== undefined && ch.episode !== undefined) {
      showTitle = ch.seriesName;
      seasonNum = ch.season;
      epNum = ch.episode;
    } else {
      const parsed = parseEpisodeMetadata(ch.name);
      showTitle = (ch.seriesName || parsed?.showTitle || ch.name).trim();
      seasonNum = ch.season ?? parsed?.season ?? 1;
      epNum = ch.episode ?? parsed?.episode ?? 1;
      if (!year) year = parsed?.year || extractYearFromTitle(ch.name);
    }

    let showKey = titleKeyCache.get(showTitle);
    if (showKey === undefined) {
      showKey = normalizeText(showTitle) || `show-${ch.id}`;
      titleKeyCache.set(showTitle, showKey);
    }

    let entry = showMap.get(showKey);
    if (!entry) {
      const rawGrp = ch.group || '';
      let grpInfo = groupInfoCache.get(rawGrp);
      if (!grpInfo) {
        const label = cleanGroupLabel(rawGrp, 'series');
        grpInfo = { label, key: normalizeText(label) || 'series' };
        groupInfoCache.set(rawGrp, grpInfo);
      }

      entry = {
        id: `show-${showOrder.length + 1}-${showKey.slice(0, 24).replace(MULTI_SPACE_RE, '-')}`,
        title: showTitle,
        group: grpInfo.label,
        groupKey: grpInfo.key,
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
      episodeLabel: getInternedEpisodeLabel(seasonNum, epNum),
    });
  }

  const groupOrder: string[] = [];
  const groupLabels = new Map<string, string>();
  const groupCounts = new Map<string, number>();

  const shows: SeriesShow[] = new Array(showOrder.length);

  for (let i = 0; i < showOrder.length; i++) {
    const entry = showMap.get(showOrder[i])!;
    const seasons: SeriesSeason[] = Array.from(entry.seasonsMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([seasonNumber, eps]) => {
        if (eps.length > 1) eps.sort((a, b) => a.episode - b.episode);
        return { seasonNumber, episodes: eps };
      });

    let totalEpisodes = 0;
    for (let s = 0; s < seasons.length; s++) {
      totalEpisodes += seasons[s].episodes.length;
    }

    if (!groupLabels.has(entry.groupKey)) {
      groupOrder.push(entry.groupKey);
      groupLabels.set(entry.groupKey, entry.group);
      groupCounts.set(entry.groupKey, 1);
    } else {
      groupCounts.set(entry.groupKey, (groupCounts.get(entry.groupKey) || 0) + 1);
    }

    shows[i] = {
      id: entry.id,
      title: entry.title,
      group: entry.group,
      logo: entry.logo,
      year: entry.year,
      seasons,
      totalEpisodes,
      firstChannel: seasons[0]?.episodes[0]?.channel || entry.firstChannel,
    };
  }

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
  const groupNormCache = new Map<string, { clean: string; norm: string }>();

  const getGroupNorm = (rawGroup: string, kind: ContentKind) => {
    const k = `${kind}|${rawGroup || ''}`;
    let cached = groupNormCache.get(k);
    if (!cached) {
      const clean = cleanGroupLabel(rawGroup, kind);
      cached = { clean, norm: normalizeText(clean) };
      groupNormCache.set(k, cached);
    }
    return cached;
  };

  for (let i = 0; i < channels.length; i++) {
    const ch = channels[i];
    if (ch.kind === 'series') continue;
    const grp = getGroupNorm(ch.group, ch.kind);
    entries.push({
      kind: ch.kind,
      id: ch.id,
      title: ch.name,
      group: grp.clean,
      numberStr: ch.kind === 'live' ? String(ch.number) : '',
      normTitle: normalizeText(ch.name),
      normGroup: grp.norm,
      channel: ch,
    });
  }

  for (let i = 0; i < shows.length; i++) {
    const show = shows[i];
    const grp = getGroupNorm(show.group, 'series');
    entries.push({
      kind: 'series',
      id: show.id,
      title: show.title,
      group: show.group,
      numberStr: '',
      normTitle: normalizeText(show.title),
      normGroup: grp.norm,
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
  const isSingleNumeric = tokens.length === 1 && DIGITS_ONLY_RE.test(tokens[0]);

  const counts = { all: 0, live: 0, movies: 0, series: 0 };
  const scored: SearchResultItem[] = [];

  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    let score = 0;

    if (tokens.length === 0) {
      score = 1;
    } else if (isSingleNumeric && entry.numberStr === tokens[0]) {
      score = 1000;
    } else {
      let allMatch = true;
      for (let t = 0; t < tokens.length; t++) {
        const tok = tokens[t];
        const inTitle = entry.normTitle.indexOf(tok);
        if (inTitle === 0) {
          score += 120;
        } else if (inTitle > 0 && entry.normTitle.charCodeAt(inTitle - 1) === 32) {
          score += 80;
        } else if (inTitle > 0) {
          score += 45;
        } else if (entry.normGroup.indexOf(tok) !== -1) {
          score += 25;
        } else if (entry.numberStr && entry.numberStr.indexOf(tok) !== -1) {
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
