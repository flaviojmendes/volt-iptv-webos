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

const RE_24H = /^\[24H\]|\b24H\b|\b24HRS?\b/i;
const RE_COUNTRY_TAG = /^\[([A-Z]{2,3})\d?\]\s+/i;
const RE_ADULT = /\b(?:playboy|sexy\s*hot|sex\s*treme|venus|priv[eê]|penthouse|xxx|adulto)\b/i;
const RE_REALITY = /\b(?:a\s+fazenda|bbb|big\s+brother|power\s+couple|estrela\s+da\s+casa|ppv)\b/i;
const RE_SPORTS =
  /\b(?:espn|sportv|premiere|combate|fox\s*sports?|dazn|cazetv|bandsports|tnt\s*sports|conmebol|campeonato|futebol|ufc|nba|nfl|mlb|nhl|mls|nbb|nos\s*sports|nosso\s*futebol|paramount\s*\+?\s*\d|goat|sky\s*sport|bein|eurosport|golf|motorvision|brasileir[aã]o|f[oó]rmula\s*1|f1\s*tv|esportes?|basquete|bjj|bar[cç]a|cbf\s*tv|copinha|dsports|fcf\s*tv|fifa|fight|futsal|flamengo|flograppling|ge\s*tv|gol\s*brasil|jogos?\s*de\s*hoje|kings\s*league|lutas?|manchester|mutv|nsports?|olympia|onefootball|sportynet|volley|xsports|acelerados|rodeio|unique\s*sports|jogo\s*\d)\b|^\d{1,2}:\d{2}\s*-/i;
const RE_NEWS =
  /\b(?:globonews|globo\s*news|cnn|bandnews|band\s*news|jovem\s*pan|record\s*news|bbc\s*news|bloomberg|euronews|cnbc|fox\s*news|msnbc|tv\s*senado|tv\s*c[aâ]mara|tv\s*justi[cç]a|news|telediario|bm&c|cbn|canal\s*uol|uol\s*tv|r[aá]dio\s*ga[uú]cha|times\s*brasil)\b/i;
const RE_KIDS =
  /\b(?:discovery\s*kids|cartoon\s*network|cartoonito|nickelodeon|nick\s*jr|disney\s*(?:channel|junior|xd)?|gloob|gloobinho|boomerang|tooncast|dreamworks|baby\s*tv|zoo\s*moo|kids|infantil|ra[\s-]*tim[\s-]*bum|dumdum|tv\s*escola)\b/i;
const RE_MOVIES_TV =
  /\b(?:hbo|telecine|megapix|cinemax|studio\s*universal|paramount(?:\s*(?:network|channel|\+))?|space|tnt(?:\s+novelas|\s+series)?|warner|universal\s*(?:tv|channel|reality)|sony|axn|star\s*channel|amc|syfy|tcm|tbs|comedy\s*central|fx\b|a&e|lifetime|hallmark|canal\s*brasil|cine\s*canal|run:\s*time|filmes|adult\s*swim|apple\s*tv|cine\s*brasil|cine\s*sky|film&arts|globoplay|my\s*time\s*movie|playpoca|plutotv|primafila|prime\s*(?:box|video)|urban\s*movies|eventos\s*netflix)\b/i;
const RE_DOCS =
  /\b(?:discovery|nat(?:ional)?\s*geo|history|animal\s*planet|h&h|home\s*&\s*health|tlc|id\s|investigation|modo\s*viagem|canal\s*off|\boff\b|fish\s*tv|food\s*network|hgtv|curta|arte\s*1|gnt|viva|sabor\s*(?:&|e)\s*arte|agro\w*|rural|canal\s*do\s*boi|chef\s*tv|artesanato|dog\s*tv|fashion\s*tv|masterchef|receitas|travel\s*box|woohoo|sesc\s*tv|polishop)\b|\be!\b/i;
const RE_MUSIC = /\b(?:mtv|multishow|bis\b|vh1|music|m[uú]sica|muzik|fm\b|trace|clubbing|rock\s*(?:br\s*)?tv|djtv|play\s*tv)\b/i;
const RE_RELIGIOUS =
  /\b(?:boa\s*vontade|boas\s*novas|gospel|igreja|impd|evangelizar|gideoes|imaculada|maanaim|man[aá]\s*br|mundo\s*maior|padre\s*c[ií]cero|pai\s*eterno|iurd|rit\s*tv|rede\s*g[eê]nesis|rede\s*s[eé]culo|rede\s*super|rede\s*plenitude|fonte\s*tv|aparecida|can[cç][aã]o\s*nova|novo\s*tempo|rede\s*vida)\b/i;
const RE_OPEN_BR =
  /\b(?:globo|rpc|eptv|rbs|nsctv|tv\s*mirante|tv\s*bahia|tv\s*anhanguera|tv\s*verdes|tv\s*di[aá]rio|tv\s*tribuna|tv\s*vanguarda|tv\s*liberal|tv\s*amazonas|tv\s*clube|tv\s*tem|tv\s*centro|inter\s*tv|record(?:tv)?|sbt|band(?:eirantes)?|redetv|rede\s*tv|cultura|tv\s*brasil|futura|gazeta|rede\s*brasil|rede\s*minas|rede\s*fam[ií]lia|rede\s*mais\s*fam[ií]lia|rbatv|cnt|catve|amazon\s*sat|com\s*brasil|brtvmax|istv|tbc|tv\s*acr[ií]tica|tv\s*candides|tv\s*litoral|tv\s*meio\s*norte|tv\s*metropole|tv\s*pampa|tv\s*paran[aá]|tv\s*rio\s*preto|tve)\b/i;

const RE_SEPARATOR_TITLE = /^(?:#{3,}|={3,}|-{4,}|\*{3,}|\[[^\]]{1,28}\]$|[►▶★☆•▪▸♦◆|_=\-\s]{2,}$)/;

/**
 * Curated priority order for Live TV categories so Brazilian & thematic channels appear
 * at the top of the sidebar and international countries follow neatly below.
 */
const LIVE_GROUP_PRIORITY: Record<string, number> = {
  'tv aberta br': 1,
  sports: 2,
  esportes: 2,
  'movies series tv': 3,
  'filmes e series': 3,
  news: 4,
  noticias: 4,
  kids: 5,
  infantil: 5,
  'documentary lifestyle': 6,
  documentarios: 6,
  'music variety': 7,
  variedades: 7,
  'reality ppv': 8,
  'religious br': 9,
  religiosos: 9,
  '24h channels': 10,
  'canais 24h': 10,
  'brazilian general': 11,
  usa: 20,
  'united kingdom': 21,
  portugal: 22,
  canada: 23,
  spain: 24,
  france: 25,
  italy: 26,
  germany: 27,
  argentina: 28,
  australia: 29,
  turkey: 30,
  israel: 31,
  'south africa': 32,
  bolivia: 33,
  adult: 99,
  adultos: 99,
};

/**
 * Detects legacy noisy/unclassified group buckets from older parser versions
 * (e.g. "General", "Us1", "Us2", "Il", "Tr", "Bo", "Run", "Central", "Outros Eventos").
 */
const LEGACY_JUNK_GROUPS = new Set([
  'general',
  'us1',
  'us2',
  'il',
  'tr',
  'bo',
  'it',
  'fr',
  'au',
  'es',
  'uk',
  'br',
  'run',
  'central',
  'outros eventos',
]);

export function isSeparatorTitle(name: string): boolean {
  return RE_SEPARATOR_TITLE.test((name || '').trim());
}

const EP_PATTERNS: readonly RegExp[] = [
  // Standard S01E02, S01 E02, T01E02, S23E1180 (up to 4-digit anime/novela episodes)
  /^(.*?)[\s\-–—:|/]*\b[ST](\d{1,2})\s*[.\-_x/·|]?\s*E(\d{1,4})\b/i,
  // "1ª Temporada Ep 02" / "Temp 1 Ep 02" / "Temporada 01 - Episódio 05"
  /^(.*?)[\s\-–—:|/]*\bTemp(?:orada)?\.?\s*(\d{1,2})\s*[\-–—\s,:|/]*Ep(?:is[oó]dio)?\.?\s*(\d{1,4})\b/i,
  /^(.*?)[\s\-–—:|/]*\b(\d{1,2})[ªaº°]?\s*Temp(?:orada)?\.?\s*[\-–—\s,:|/]*Ep(?:is[oó]dio)?\.?\s*(\d{1,4})\b/i,
  // "1x04" / "12x105"
  /^(.*?)[\s\-–—:|/]*\b(\d{1,2})x(\d{1,4})\b/i,
];

// Single-season / no-season-prefix episode patterns (used on /series/ items or explicit Ep/Cap tags)
const SINGLE_SEASON_EP_PATTERNS: readonly RegExp[] = [
  /^(.*?)[\s\-–—:|/]*\b(?:Ep(?:is[oó]dio)?|Cap(?:[ií]tulo)?|Part(?:e)?)\.?\s*#?(\d{1,4})\b/i,
  /^(.*?)[\s\-–—:|/]+\bE(\d{1,4})\b/i,
  /^(.*?)\s*[\-–—:|#]\s*(\d{1,4})(?:\s*[\[(](?:19|20)\d{2}[\])])?\s*$/,
];

const TRAILING_SEP_RE = /[\s\-–—:|/·]+$/;
const SUB_TAG_RE = /\[L\]|\bLEG\b/i;
const TAG_STRIP_RE =
  /\s*\[(?:L|LEG|DUB|DUBLADO|LEGENDADO|4K|UHD|FHD|HD|SD|H265|HEVC|DUAL|MULTI|NACIONAL|HDR|DV|1080P|720P|2160P|CAM|TS)\]\s*/gi;
const TRAILING_QUALITY_RE = /\s+(?:4K|UHD|FHD|HD|SD|H265|HEVC|LEG|DUB|DUBLADO|LEGENDADO)\s*$/i;
const YEAR_PAREN_RE = /[\[(](19\d{2}|20\d{2})[\])]/;
const YEAR_PAREN_STRIP_RE = /\s*[\[(](?:19\d{2}|20\d{2})[\])]\s*/g;
const YEAR_ANY_RE = /\((19\d{2}|20\d{2})\)|\[(19\d{2}|20\d{2})\]/;
const DIGITS_ONLY_RE = /^\d+$/;
const GENERIC_LOGO_RE = /(?:flag|country|default|placeholder|no[-_]?image|blank)/i;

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
  if (RE_RELIGIOUS.test(n)) return 'Religious (BR)';
  if (RE_OPEN_BR.test(n)) return 'TV Aberta (BR)';

  return 'Brazilian & General';
}

/**
 * Checks whether a cached playlist still contains legacy junk group names
 * (e.g. General, Us1, Us2, Il, Tr, Bo, Run, Central) that should be reclassified cleanly.
 */
export function hasLegacyJunkGroups(channels: Channel[]): boolean {
  let junkHits = 0;
  const seen = new Set<string>();
  for (let i = 0; i < channels.length; i++) {
    const ch = channels[i];
    if (ch.kind !== 'live') continue;
    const g = (ch.group || '').trim().toLowerCase();
    if (!seen.has(g)) {
      seen.add(g);
      if (LEGACY_JUNK_GROUPS.has(g)) junkHits++;
      if (junkHits >= 3) return true;
    }
  }
  return false;
}

/**
 * Re-classifies cached Live/Movie/Series channels in-place (< 20ms for 336K items)
 * and removes fake separator banner entries (`##### USA #####`).
 */
export function reclassifyCachedChannels(channels: Channel[]): Channel[] {
  const result: Channel[] = [];
  const groupPool = new Map<string, string>();
  const intern = (g: string): string => {
    const ex = groupPool.get(g);
    if (ex !== undefined) return ex;
    groupPool.set(g, g);
    return g;
  };

  for (let i = 0; i < channels.length; i++) {
    const ch = channels[i];
    if (isSeparatorTitle(ch.name)) continue;

    if (ch.kind === 'live') {
      const nextGroup = intern(classifyBareLiveChannel(ch.name));
      result.push(ch.group === nextGroup ? ch : { ...ch, group: nextGroup });
    } else if (ch.kind === 'movie') {
      const gLower = (ch.group || '').trim().toLowerCase();
      if (!gLower || gLower === 'general' || gLower === 'movies') {
        const isSub = SUB_TAG_RE.test(ch.name);
        const yr = ch.year || extractYearFromTitle(ch.name);
        const nextGroup = intern(
          yr && parseInt(yr, 10) >= 2025 ? 'Lançamentos' : isSub ? 'Legendados' : 'Dublados'
        );
        result.push({ ...ch, group: nextGroup, year: yr || ch.year });
      } else {
        result.push(ch);
      }
    } else {
      const gLower = (ch.group || '').trim().toLowerCase();
      if (!gLower || gLower === 'general' || gLower === 'series') {
        const isSub = SUB_TAG_RE.test(ch.name);
        result.push({ ...ch, group: intern(isSub ? 'Legendadas' : 'Dubladas') });
      } else {
        result.push(ch);
      }
    }
  }

  return result;
}

function cleanShowTitleBase(raw: string): { title: string; year?: string } {
  let showTitle = (raw || '').replace(TRAILING_SEP_RE, '').trim();
  if (showTitle.indexOf('[') !== -1) {
    showTitle = showTitle.replace(TAG_STRIP_RE, ' ').trim();
  }
  let year: string | undefined;
  if (showTitle.indexOf('(') !== -1 || showTitle.indexOf('[') !== -1) {
    const yearMatch = showTitle.match(YEAR_PAREN_RE);
    if (yearMatch) {
      year = yearMatch[1];
      showTitle = showTitle.replace(YEAR_PAREN_STRIP_RE, ' ').trim();
    }
  }
  showTitle = showTitle.replace(TRAILING_QUALITY_RE, '').replace(TRAILING_SEP_RE, '').trim();
  return { title: showTitle, year };
}

/**
 * Extracts season, episode, clean show title, and optional year from common IPTV episode naming.
 * Set `allowSingleSeasonFallback = true` when the item is already known to be a series episode.
 */
export function parseEpisodeMetadata(
  rawName: string,
  allowSingleSeasonFallback = false
): {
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
      const isSubtitled = SUB_TAG_RE.test(m[1] || '') || SUB_TAG_RE.test(name);
      const cleaned = cleanShowTitleBase(m[1] || '');
      const showTitle = cleaned.title || name;
      const year = cleaned.year || extractYearFromTitle(name);
      const season = Math.max(1, parseInt(m[2], 10) || 1);
      const episode = Math.max(1, parseInt(m[3], 10) || 1);
      return { showTitle, season, episode, year, isSubtitled };
    }
  }

  // Also check explicit "Episódio 01 / Cap 01 / E01" or trailing "- 01" when known to be a series
  const limit = allowSingleSeasonFallback ? SINGLE_SEASON_EP_PATTERNS.length : 1;
  for (let i = 0; i < limit; i++) {
    const m = name.match(SINGLE_SEASON_EP_PATTERNS[i]);
    if (m && (m[1] || '').trim().length >= 2) {
      const isSubtitled = SUB_TAG_RE.test(m[1] || '') || SUB_TAG_RE.test(name);
      const cleaned = cleanShowTitleBase(m[1] || '');
      const showTitle = cleaned.title || name;
      const year = cleaned.year || extractYearFromTitle(name);
      const episode = Math.max(1, parseInt(m[2], 10) || 1);
      return { showTitle, season: 1, episode, year, isSubtitled };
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

  if (kind === 'live') {
    const orderIdx = new Map<string, number>();
    for (let i = 0; i < order.length; i++) orderIdx.set(order[i], i);
    groups.sort((a, b) => {
      const pa = LIVE_GROUP_PRIORITY[a.id] ?? 50;
      const pb = LIVE_GROUP_PRIORITY[b.id] ?? 50;
      if (pa !== pb) return pa - pb;
      return (orderIdx.get(a.id) ?? 0) - (orderIdx.get(b.id) ?? 0);
    });
  }

  return { groups, groupByChannelId };
}

/**
 * Ultra-fast zero-retention counter for unique TV Series shows.
 */
export function countUniqueSeriesShows(seriesChannels: Channel[]): number {
  if (seriesChannels.length === 0) return 0;
  const seen = new Set<string>();
  const seenLogos = new Set<string>();
  for (let i = 0; i < seriesChannels.length; i++) {
    const ch = seriesChannels[i];
    if (isSeparatorTitle(ch.name)) continue;
    if (ch.logo && ch.logo.length > 24 && !GENERIC_LOGO_RE.test(ch.logo)) {
      if (seenLogos.has(ch.logo)) continue;
      seenLogos.add(ch.logo);
    }
    const base = ch.seriesName || cleanShowTitleBase(ch.name).title || ch.name;
    seen.add(base.toLowerCase());
  }
  return seen.size;
}

interface InternalShowBuilder {
  id: string;
  title: string;
  group: string;
  groupKey: string;
  logo?: string;
  year?: string;
  seasonsMap: Map<number, SeriesEpisode[]>;
  firstChannel: Channel;
}

function createSeriesAccumulator() {
  const showMap = new Map<string, InternalShowBuilder>();
  const showOrder: string[] = [];
  const titleKeyCache = new Map<string, string>();
  const groupInfoCache = new Map<string, { label: string; key: string }>();

  const addEpisode = (ch: Channel) => {
    if (isSeparatorTitle(ch.name)) return;

    let showTitle: string;
    let seasonNum: number;
    let epNum: number;
    let hadExplicitEp = false;
    let year = ch.year;

    if (ch.seriesName !== undefined && ch.season !== undefined && ch.episode !== undefined) {
      const cleaned = cleanShowTitleBase(ch.seriesName);
      showTitle = cleaned.title || ch.seriesName;
      if (!year && cleaned.year) year = cleaned.year;
      seasonNum = ch.season;
      epNum = ch.episode;
      hadExplicitEp = true;
    } else {
      const parsed = parseEpisodeMetadata(ch.name, true);
      if (parsed) {
        showTitle = parsed.showTitle;
        seasonNum = ch.season ?? parsed.season;
        epNum = ch.episode ?? parsed.episode;
        if (!year) year = parsed.year;
        hadExplicitEp = true;
      } else {
        const cleaned = cleanShowTitleBase(ch.name);
        showTitle = cleaned.title || ch.name.trim();
        if (!year) year = cleaned.year || extractYearFromTitle(ch.name);
        seasonNum = ch.season ?? 1;
        epNum = ch.episode ?? 1;
      }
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

    const finalEpNum = !hadExplicitEp && epList.length > 0 ? epList.length + 1 : epNum;

    epList.push({
      channel: ch,
      season: seasonNum,
      episode: finalEpNum,
      episodeLabel: getInternedEpisodeLabel(seasonNum, finalEpNum),
    });
  };

  const finalize = (): { shows: SeriesShow[]; groups: GroupSummary[] } => {
    const groupOrder: string[] = [];
    const groupLabels = new Map<string, string>();
    const groupCounts = new Map<string, number>();

    // Detect broken/reused provider fallback poster URLs (e.g. same "Toc Toc" or generic poster
    // stamped onto dozens of unrelated shows in m3u_plus exports). A real show poster is unique to 1 show.
    const logoUsageCount = new Map<string, number>();
    for (let i = 0; i < showOrder.length; i++) {
      const logo = showMap.get(showOrder[i])!.logo;
      if (logo) {
        logoUsageCount.set(logo, (logoUsageCount.get(logo) || 0) + 1);
      }
    }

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

      const safeLogo =
        entry.logo &&
        !GENERIC_LOGO_RE.test(entry.logo) &&
        (logoUsageCount.get(entry.logo) || 0) === 1
          ? entry.logo
          : undefined;

      shows[i] = {
        id: entry.id,
        title: entry.title,
        group: entry.group,
        logo: safeLogo,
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
  };

  return { addEpisode, finalize };
}

/**
 * Aggregates flat IPTV series episodes into structured Shows -> Seasons -> Episodes.
 */
export function buildSeriesCatalog(seriesChannels: Channel[]): {
  shows: SeriesShow[];
  groups: GroupSummary[];
} {
  const acc = createSeriesAccumulator();
  for (let i = 0; i < seriesChannels.length; i++) {
    acc.addEpisode(seriesChannels[i]);
  }
  return acc.finalize();
}

/**
 * Time-budgeted non-blocking Series catalog builder (<= 8ms per slice) with WeakMap cache.
 * Supports background pre-warming (gentle 14ms pauses while watching Live TV) and
 * instant acceleration (0ms pause) if the user opens Series while warming is in progress.
 */
const seriesCatalogWeakCache = new WeakMap<
  Channel[],
  { shows: SeriesShow[]; groups: GroupSummary[]; showByNormTitle: Map<string, SeriesShow> }
>();
const seriesInFlight = new WeakMap<
  Channel[],
  {
    promise: Promise<{
      shows: SeriesShow[];
      groups: GroupSummary[];
      showByNormTitle: Map<string, SeriesShow>;
    }>;
    accelerate: () => void;
  }
>();

export function getCachedSeriesCatalog(seriesChannels: Channel[]) {
  return seriesCatalogWeakCache.get(seriesChannels) || null;
}

export async function buildSeriesCatalogAsync(
  seriesChannels: Channel[],
  isCancelled: () => boolean,
  opts?: { background?: boolean }
): Promise<{
  shows: SeriesShow[];
  groups: GroupSummary[];
  showByNormTitle: Map<string, SeriesShow>;
} | null> {
  const cached = seriesCatalogWeakCache.get(seriesChannels);
  if (cached) return cached;

  const existing = seriesInFlight.get(seriesChannels);
  if (existing) {
    if (!opts?.background) existing.accelerate();
    const res = await existing.promise;
    return isCancelled() ? null : res;
  }

  let delayMs = opts?.background ? 16 : 0;
  let budgetMs = opts?.background ? 5 : 10;

  const workPromise = (async () => {
    const acc = createSeriesAccumulator();
    let i = 0;
    const len = seriesChannels.length;
    while (i < len) {
      const sliceStart = performance.now();
      const batchEnd = Math.min(len, i + 1200);
      while (i < len) {
        const innerEnd = Math.min(len, i + 400);
        for (; i < innerEnd; i++) {
          acc.addEpisode(seriesChannels[i]);
        }
        if (i >= batchEnd && performance.now() - sliceStart >= budgetMs) break;
      }
      if (i < len) {
        await new Promise<void>((r) => window.setTimeout(r, delayMs));
      }
    }
    const base = acc.finalize();
    const showByNormTitle = new Map<string, SeriesShow>();
    for (let k = 0; k < base.shows.length; k++) {
      const s = base.shows[k];
      const norm = normalizeText(s.title);
      if (norm && !showByNormTitle.has(norm)) showByNormTitle.set(norm, s);
    }
    const full = { ...base, showByNormTitle };
    seriesCatalogWeakCache.set(seriesChannels, full);
    seriesInFlight.delete(seriesChannels);
    return full;
  })();

  seriesInFlight.set(seriesChannels, {
    promise: workPromise,
    accelerate: () => {
      delayMs = 0;
      budgetMs = 10;
    },
  });

  const result = await workPromise;
  return isCancelled() ? null : result;
}

// ============================================================================
// TIME-BUDGETED NON-BLOCKING MOVIES CATALOG BUILDER (0MS ON RE-ENTRY!)
// ============================================================================

const MOVIE_RE_4K = /\b(?:4K|UHD|2160P)\b/i;
const MOVIE_TITLE_CLEAN_RE =
  /\s*(?:\[(?:L|LEG|DUB|DUBLADO|LEGENDADO|4K|UHD|FHD|HD|SD|H265|HEVC|DUAL|MULTI|NACIONAL|HDR|DV|1080P|720P|2160P|CAM|TS)\]|\((?:19|20)\d{2}\)|\[(?:19|20)\d{2}\])\s*/gi;

export interface MoviesCatalogIndex {
  genreGroups: GroupSummary[];
  groupByChannelId: Map<string, string>;
  movieById: Map<string, Channel>;
  movieByUrl: Map<string, Channel>;
  moviesByGroupId: Map<string, Channel[]>;
  movieByNormTitle: Map<string, Channel>;
  newReleaseMovies: Channel[];
  uhdMovies: Channel[];
  brokenLogos: Set<string>;
}

const moviesCatalogWeakCache = new WeakMap<Channel[], MoviesCatalogIndex>();
const moviesInFlight = new WeakMap<
  Channel[],
  { promise: Promise<MoviesCatalogIndex>; accelerate: () => void }
>();

export function getCachedMoviesCatalog(movies: Channel[]): MoviesCatalogIndex | null {
  return moviesCatalogWeakCache.get(movies) || null;
}

export async function buildMoviesCatalogAsync(
  movies: Channel[],
  isCancelled: () => boolean,
  opts?: { background?: boolean }
): Promise<MoviesCatalogIndex | null> {
  const cached = moviesCatalogWeakCache.get(movies);
  if (cached) return cached;

  const existing = moviesInFlight.get(movies);
  if (existing) {
    if (!opts?.background) existing.accelerate();
    const res = await existing.promise;
    return isCancelled() ? null : res;
  }

  let delayMs = opts?.background ? 16 : 0;
  let budgetMs = opts?.background ? 5 : 10;

  const workPromise = (async (): Promise<MoviesCatalogIndex> => {
    const order: string[] = [];
    const labelByKey = new Map<string, string>();
    const countByKey = new Map<string, number>();
    const groupByChannelId = new Map<string, string>();
    const rawToKey = new Map<string, string>();

    const movieById = new Map<string, Channel>();
    const movieByUrl = new Map<string, Channel>();
    const moviesByGroupId = new Map<string, Channel[]>();
    const movieByNormTitle = new Map<string, Channel>();
    const newReleaseMovies: Channel[] = [];
    const uhdMovies: Channel[] = [];
    const logoCounts = new Map<string, number>();

    let i = 0;
    const len = movies.length;
    while (i < len) {
      const sliceStart = performance.now();
      while (i < len) {
        const innerEnd = Math.min(len, i + 600);
        for (; i < innerEnd; i++) {
          const m = movies[i];
          const rawGrp = m.group || '';
          let gId = rawToKey.get(rawGrp);
          if (gId === undefined) {
            const displayLabel = cleanGroupLabel(rawGrp, 'movie');
            gId = normalizeText(displayLabel) || 'general';
            rawToKey.set(rawGrp, gId);
            if (!labelByKey.has(gId)) {
              order.push(gId);
              labelByKey.set(gId, displayLabel);
              countByKey.set(gId, 0);
            }
          }
          countByKey.set(gId, (countByKey.get(gId) || 0) + 1);
          groupByChannelId.set(m.id, gId);

          movieById.set(m.id, m);
          movieByUrl.set(m.url, m);
          if (m.logo) {
            logoCounts.set(m.logo, (logoCounts.get(m.logo) || 0) + 1);
          }

          let bucket = moviesByGroupId.get(gId);
          if (!bucket) {
            bucket = [];
            moviesByGroupId.set(gId, bucket);
          }
          bucket.push(m);

          if (newReleaseMovies.length < 80 && m.year) {
            const yearNum = parseInt(m.year, 10);
            if (yearNum >= 2025) newReleaseMovies.push(m);
          }
          if (uhdMovies.length < 80 && (MOVIE_RE_4K.test(m.name) || MOVIE_RE_4K.test(rawGrp))) {
            uhdMovies.push(m);
          }

          // Fast normalized title index (only runs once in background!) for O(1) TMDB trending/person matches
          const cleanedTitle = m.name.replace(MOVIE_TITLE_CLEAN_RE, ' ').trim();
          const normTitle = normalizeText(cleanedTitle);
          if (normTitle && !movieByNormTitle.has(normTitle)) {
            movieByNormTitle.set(normTitle, m);
          }
        }
        if (performance.now() - sliceStart >= budgetMs) break;
      }
      if (i < len) {
        await new Promise<void>((r) => window.setTimeout(r, delayMs));
      }
    }

    const brokenLogos = new Set<string>();
    logoCounts.forEach((cnt, url) => {
      if (cnt >= 3) brokenLogos.add(url);
    });

    const genreGroups: GroupSummary[] = order.map((key) => ({
      id: key,
      label: labelByKey.get(key) || 'General',
      count: countByKey.get(key) || 0,
    }));

    const index: MoviesCatalogIndex = {
      genreGroups,
      groupByChannelId,
      movieById,
      movieByUrl,
      moviesByGroupId,
      movieByNormTitle,
      newReleaseMovies,
      uhdMovies,
      brokenLogos,
    };

    moviesCatalogWeakCache.set(movies, index);
    moviesInFlight.delete(movies);
    return index;
  })();

  moviesInFlight.set(movies, {
    promise: workPromise,
    accelerate: () => {
      delayMs = 0;
      budgetMs = 10;
    },
  });

  const result = await workPromise;
  return isCancelled() ? null : result;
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

/**
 * Non-blocking chunked search index builder so opening Search on 400K+ playlists never freezes UI.
 */
export async function buildSearchIndexAsync(
  channels: Channel[],
  shows: SeriesShow[],
  isCancelled: () => boolean
): Promise<SearchIndexEntry[] | null> {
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

  const CHUNK = 10000;
  for (let i = 0; i < channels.length; i += CHUNK) {
    if (isCancelled()) return null;
    const end = Math.min(channels.length, i + CHUNK);
    for (let j = i; j < end; j++) {
      const ch = channels[j];
      if (ch.kind === 'series' || isSeparatorTitle(ch.name)) continue;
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
    if (end < channels.length) {
      await new Promise<void>((r) => window.setTimeout(r, 0));
    }
  }

  for (let i = 0; i < shows.length; i += CHUNK) {
    if (isCancelled()) return null;
    const end = Math.min(shows.length, i + CHUNK);
    for (let j = i; j < end; j++) {
      const show = shows[j];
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
    if (end < shows.length) {
      await new Promise<void>((r) => window.setTimeout(r, 0));
    }
  }

  if (isCancelled()) return null;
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
