import { Channel, EpgProgram } from '../types/iptv';

/**
 * Reliable, legal, CORS-friendly public HLS & MP4 streams for immediate 10-foot TV testing.
 * Includes a dedicated broken-stream test channel to verify SIGNAL LOST — RETRYING (1/3) recovery.
 */
export const DEMO_CHANNELS: Channel[] = [
  {
    id: 'demo-001',
    number: 1,
    name: 'MUX LIVE 4K TESTBED',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    group: 'MOVIES',
    kind: 'live',
    format: 'hls',
    resolution: '1080P 60FPS',
    country: 'INT',
    language: 'EN',
    description: 'Reference adaptive HLS master stream (Big Buck Bunny multi-bitrate AVC/AAC).',
  },
  {
    id: 'demo-002',
    number: 2,
    name: 'VOLT CINEMA — SINTEL UHD',
    url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    group: 'MOVIES',
    kind: 'movie',
    format: 'hls',
    resolution: '1080P HDR',
    country: 'NL',
    language: 'EN',
    year: '2010',
    description: 'Blender Foundation open cinema feature with multi-audio and subtitle tracks.',
  },
  {
    id: 'demo-003',
    number: 3,
    name: 'TEARS OF STEEL SCI-FI',
    url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
    group: 'MOVIES',
    kind: 'movie',
    format: 'hls',
    resolution: '1080P 24FPS',
    country: 'NL',
    language: 'EN',
    year: '2012',
    description: 'Cyberpunk live-action & VFX sci-fi short streamed via Unified Streaming HLS.',
  },
  {
    id: 'demo-004',
    number: 4,
    name: 'GLOBAL NEWS 24 // WIRE',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
    group: 'NEWS',
    kind: 'live',
    format: 'hls',
    resolution: '1080P 60FPS',
    country: 'US',
    language: 'EN',
    description: 'Continuous fMP4 HLS newsroom broadcast reference feed with closed captions.',
  },
  {
    id: 'demo-005',
    number: 5,
    name: 'EUROPA HEADLINE DESK',
    url: 'https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8',
    group: 'NEWS',
    kind: 'live',
    format: 'hls',
    resolution: '1080P 50FPS',
    country: 'EU',
    language: 'EN',
    description: 'Live Akamai low-latency broadcast feed for European financial and geopolitical updates.',
  },
  {
    id: 'demo-006',
    number: 6,
    name: 'APEX MOTORSPORT LIVE',
    url: 'https://test-streams.mux.dev/dai-discontinuity-deltatre/manifest.m3u8',
    group: 'SPORTS',
    kind: 'live',
    format: 'hls',
    resolution: '1080P 60FPS',
    country: 'IT',
    language: 'EN',
    description: 'High-motion 60fps sports broadcast stream with dynamic HLS discontinuity markers.',
  },
  {
    id: 'demo-007',
    number: 7,
    name: 'STADIUM ARENA HD',
    url: 'https://bitdash-a.akamaihd.net/content/MI201109210084_1/m3u8s/f08e80da-bf1d-4e3d-8899-f0f6155f6efa.m3u8',
    group: 'SPORTS',
    kind: 'live',
    format: 'hls',
    resolution: '1080P 60FPS',
    country: 'DE',
    language: 'EN',
    description: 'Extreme downhill, freestyle athletics, and live telemetry replay studio.',
  },
  {
    id: 'demo-008',
    number: 8,
    name: 'ORBITAL SCIENCE TV',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8',
    group: 'SCIENCE',
    kind: 'live',
    format: 'hls',
    resolution: '1080P 30FPS',
    country: 'US',
    language: 'EN',
    description: 'Deep-space telemetry, orbital mechanics, and engineering documentaries.',
  },
  {
    id: 'demo-009',
    number: 9,
    name: 'SYNTHWAVE FM VISUAL',
    url: 'https://test-streams.mux.dev/test_001/stream.m3u8',
    group: 'MUSIC',
    kind: 'live',
    format: 'hls',
    resolution: '720P 60FPS',
    country: 'UK',
    language: 'EN',
    description: '24/7 underground electronic, modular synth sets, and brutalist visualizers.',
  },
  {
    id: 'demo-010',
    number: 10,
    name: 'NIGHT SHIFT SERIES // S01',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    group: 'SERIES',
    kind: 'series',
    format: 'mp4',
    resolution: '720P MP4',
    country: 'US',
    language: 'EN',
    year: '2025',
    description: 'Direct progressive MP4 playback test verifying native HTML5 fallback engine.',
  },
  {
    id: 'demo-011',
    number: 11,
    name: 'KINETIC DOCS — VOLCANO',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
    group: 'SCIENCE',
    kind: 'movie',
    format: 'mp4',
    resolution: '1080P MP4',
    country: 'NL',
    language: 'EN',
    description: 'Surreal open-cinema animation exploring mechanical architecture (Direct MP4).',
  },
  {
    id: 'demo-012',
    number: 12,
    name: 'CHRONICLE SERIES // PILOT',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/SubaruOutbackOnStreetAndDirt.mp4',
    group: 'SERIES',
    kind: 'series',
    format: 'mp4',
    resolution: '720P MP4',
    country: 'JP',
    language: 'EN',
    description: 'Serialized automotive documentary testing rapid seek and aspect-ratio modes.',
  },
  {
    id: 'demo-013',
    number: 13,
    name: 'DEAD SIGNAL DIAGNOSTIC',
    url: 'https://invalid-stream.volt-iptv.local/offline/stream.m3u8',
    group: 'NEWS',
    kind: 'live',
    format: 'hls',
    resolution: 'OFFLINE TEST',
    country: 'SYS',
    language: 'EN',
    description: 'Intentional dead endpoint to demonstrate SIGNAL LOST — RETRYING (1/3) recovery.',
  },
];

const SHOW_TEMPLATES: Record<string, Array<{ title: string; desc: string; mins: number }>> = {
  NEWS: [
    { title: 'WORLD DISPATCH LIVE', desc: 'Breaking international headlines, live market tickers, and field correspondents.', mins: 60 },
    { title: 'MACRO SIGNAL BRIEFING', desc: 'Global semiconductor supply chains, energy policy, and central bank analysis.', mins: 45 },
    { title: 'THE LATE GRID REPORT', desc: 'Unfiltered investigative journalism and raw archival footage from Europe and Asia.', mins: 60 },
    { title: 'TECH & HARDWARE WIRE', desc: 'Consumer display standards, AI silicon benchmarks, and open-source broadcasting.', mins: 30 },
    { title: 'CONTINENTAL MORNING', desc: 'Overnight political briefings and live satellite weather loops.', mins: 90 },
  ],
  SPORTS: [
    { title: 'GRAND PRIX TELEMETRY LIVE', desc: 'Trackside pit-wall cameras, tire wear overlays, and lap-by-lap split telemetry.', mins: 90 },
    { title: 'CHAMPIONS NIGHT REPLAY', desc: 'Full 60fps tactical match breakdown with high-frame-rate replay angles.', mins: 60 },
    { title: 'ALPINE DOWNHILL FINALS', desc: 'Sub-zero downhill speed trials from Innsbruck with helmet gyroscopic feeds.', mins: 45 },
    { title: 'COMBAT ARENA PRELIM', desc: 'Live weigh-ins, training camp profiles, and main event tactical analysis.', mins: 60 },
    { title: 'ENDURANCE 24H HIGHLIGHTS', desc: 'Night-stint cockpit footage and mechanical pit-lane strategy review.', mins: 60 },
  ],
  MOVIES: [
    { title: 'SINTEL: DIRECTOR CUT', desc: 'A lone wanderer searches a frozen wasteland for a dragon she once raised.', mins: 90 },
    { title: 'TEARS OF STEEL (REMASTER)', desc: 'In a futuristic Amsterdam, warriors and scientists attempt to rewrite a catastrophic past.', mins: 75 },
    { title: 'BIG BUCK BUNNY 60FPS', desc: 'High-bitrate open cinema visual benchmark mastered for OLED contrast tests.', mins: 45 },
    { title: 'BRUTALIST CONCRETE CINEMA', desc: 'Curated late-night sci-fi anthology focusing on stark architectural futures.', mins: 105 },
    { title: 'MIDNIGHT NOIR DOUBLE BILL', desc: 'Restored monochrome thrillers presented in crisp uncropped 16:9.', mins: 90 },
  ],
  SCIENCE: [
    { title: 'LOW EARTH ORBIT LIVE', desc: 'Real-time ISS exterior cameras, telemetry readouts, and mission control audio.', mins: 60 },
    { title: 'FUSION REACTOR DIARIES', desc: 'Inside experimental tokamak chambers pushing plasma containment thresholds.', mins: 60 },
    { title: 'DEEP TRENCH ROBOTICS', desc: 'Autonomous bathyspheres mapping hydrothermal vents 9,000 meters down.', mins: 45 },
    { title: 'QUANTUM NOISE & OPTICS', desc: 'Laser interferometry and cryogenic computing explained with zero fluff.', mins: 60 },
  ],
  MUSIC: [
    { title: 'BERLIN MODULAR SESSIONS', desc: 'Live analog Eurorack hardware performance recorded direct to 24-bit PCM.', mins: 60 },
    { title: 'TOKYO NIGHT DRIVE FM', desc: 'Ambient jungle, dub techno, and sharp geometric audio-reactive visuals.', mins: 90 },
    { title: 'CONCRETE ACOUSTICS LIVE', desc: 'Experimental percussionists performing inside decommissioned brutalist silos.', mins: 60 },
  ],
  SERIES: [
    { title: 'NIGHT SHIFT // EP.01 BLACKOUT', desc: 'When a municipal grid collapses, two broadcast engineers uncover an unauthorized signal.', mins: 60 },
    { title: 'NIGHT SHIFT // EP.02 CARRIER', desc: 'Tracing an unencrypted MPEG-TS stream back to an abandoned coastal relay station.', mins: 60 },
    { title: 'CHRONICLE // EP.04 GRAVEL', desc: 'Night-stage rally logistics and chassis engineering across northern Hokkaido.', mins: 45 },
    { title: 'SYSTEM ZERO // FINALE', desc: 'The final broadcast goes live across every terrestrial transmitter simultaneously.', mins: 75 },
  ],
  GENERAL: [
    { title: 'LIVE STUDIO FEED', desc: 'Continuous 24/7 digital broadcast with adaptive bitrate delivery.', mins: 60 },
    { title: 'PRIME TIME FEATURE', desc: 'Scheduled broadcast programming aligned to local smart TV clock.', mins: 60 },
    { title: 'AFTER HOURS STREAM', desc: 'Curated late-night showcase and archival replays.', mins: 90 },
  ],
};

/**
 * Generates deterministic EPG schedule entries aligned to the current wall-clock time
 * covering -2 hours to +8 hours so NOW/NEXT progress bars and EPG grid are always active.
 */
export function generateEpgForChannels(channels: Channel[], maxChannels = 250): Record<string, EpgProgram[]> {
  const map: Record<string, EpgProgram[]> = {};
  const now = Date.now();
  // Anchor to the start of the hour 2 hours ago
  const baseDate = new Date(now - 2 * 3600 * 1000);
  baseDate.setMinutes(0, 0, 0);
  const windowStart = baseDate.getTime();
  const windowEnd = windowStart + 10 * 3600 * 1000;

  const limit = Math.min(channels.length, maxChannels);
  for (let i = 0; i < limit; i++) {
    const ch = channels[i];
    const pool = SHOW_TEMPLATES[ch.group] || SHOW_TEMPLATES.GENERAL;
    const programs: EpgProgram[] = [];

    // Offset start slightly per channel so EPG grid has authentic staggered time blocks
    let cursor = windowStart - ((i * 15) % 45) * 60 * 1000;
    let pIdx = i;

    while (cursor < windowEnd) {
      const tpl = pool[pIdx % pool.length];
      const durMs = tpl.mins * 60 * 1000;
      const start = cursor;
      const end = cursor + durMs;
      programs.push({
        id: `${ch.id}-epg-${pIdx}`,
        channelId: ch.id,
        title: tpl.title,
        description: tpl.desc,
        category: ch.group,
        start,
        end,
        rating: ch.group === 'MOVIES' ? 'TV-14' : 'TV-G',
      });
      cursor = end;
      pIdx++;
    }
    map[ch.id] = programs;
  }

  return map;
}

/**
 * Computes current + next program on-the-fly for any channel (including 10,000+ stress-test channels)
 * so we never allocate millions of EPG objects in low-RAM TVs.
 */
export function getChannelNowNext(
  channel: Channel,
  epgMap: Record<string, EpgProgram[]>,
  nowMs: number
): { current: EpgProgram; next: EpgProgram; progressPct: number } {
  const list = epgMap[channel.id];
  if (list && list.length > 0) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (nowMs >= p.start && nowMs < p.end) {
        const next = list[i + 1] || list[0];
        const pct = Math.max(0, Math.min(100, ((nowMs - p.start) / (p.end - p.start)) * 100));
        return { current: p, next, progressPct: pct };
      }
    }
  }

  // Deterministic lightweight fallback for channels beyond cached EPG map
  const pool = SHOW_TEMPLATES[channel.group] || SHOW_TEMPLATES.GENERAL;
  const hourBlock = Math.floor(nowMs / (60 * 60 * 1000));
  const offsetMin = (channel.number * 7) % 30;
  const start = hourBlock * 3600 * 1000 - offsetMin * 60 * 1000;
  const end = start + 60 * 60 * 1000;
  const tplA = pool[(channel.number + hourBlock) % pool.length];
  const tplB = pool[(channel.number + hourBlock + 1) % pool.length];
  const progressPct = Math.max(0, Math.min(100, ((nowMs - start) / (end - start)) * 100));

  return {
    current: {
      id: `${channel.id}-dyn-now`,
      channelId: channel.id,
      title: tplA.title,
      description: tplA.desc,
      category: channel.group,
      start,
      end,
      rating: 'TV-PG',
    },
    next: {
      id: `${channel.id}-dyn-next`,
      channelId: channel.id,
      title: tplB.title,
      description: tplB.desc,
      category: channel.group,
      start: end,
      end: end + 60 * 60 * 1000,
      rating: 'TV-PG',
    },
    progressPct,
  };
}

/**
 * Generates a 12,000-channel stress-test playlist using real playable demo HLS streams
 * so engineers and reviewers can verify locked 60fps virtualized scrolling on 10,000+ entries.
 */
export function generateStressTestChannels(count = 12000): Channel[] {
  const playableUrls = DEMO_CHANNELS.filter((c) => c.id !== 'demo-013').map((c) => ({
    url: c.url,
    format: c.format,
    resolution: c.resolution || '1080P 60FPS',
  }));
  const groups = ['NEWS', 'SPORTS', 'MOVIES', 'SCIENCE', 'MUSIC', 'SERIES', 'DOCUMENTARY', 'KIDS', 'WORLD', '4K UHD'];
  const regions = ['US', 'UK', 'DE', 'JP', 'BR', 'FR', 'KR', 'ES', 'IT', 'CA'];
  const prefixes = ['VOLT', 'APEX', 'GRID', 'NOVA', 'KINETIC', 'ORBIT', 'PULSE', 'NEXUS', 'VECTOR', 'HYPER'];
  const suffixes = ['HD', '4K', 'LIVE', 'PRIME', 'PLUS', '24', 'MAX', 'DIRECT', 'ONE', 'PRO'];

  const list: Channel[] = new Array(count);

  // Keep the 13 curated demo channels at the top
  for (let i = 0; i < DEMO_CHANNELS.length && i < count; i++) {
    list[i] = { ...DEMO_CHANNELS[i], id: `stress-${i + 1}`, number: i + 1 };
  }

  for (let i = DEMO_CHANNELS.length; i < count; i++) {
    const num = i + 1;
    const group = groups[i % groups.length];
    const region = regions[(i * 3) % regions.length];
    const prefix = prefixes[(i * 7) % prefixes.length];
    const suffix = suffixes[(i * 11) % suffixes.length];
    const stream = playableUrls[i % playableUrls.length];

    list[i] = {
      id: `stress-${num}`,
      number: num,
      name: `${region} // ${prefix} ${group} ${suffix} ${String(num).padStart(4, '0')}`,
      url: stream.url,
      group,
      kind: group === 'MOVIES' ? 'movie' : group === 'SERIES' ? 'series' : 'live',
      format: stream.format,
      resolution: stream.resolution,
      country: region,
      language: 'EN',
      description: `Virtualized 10K+ playlist channel #${num} in ${group} (${region}).`,
    };
  }

  return list;
}

export const SAMPLE_M3U_TEXT = `#EXTM3U
#EXTINF:-1 tvg-id="mux.live" group-title="MOVIES",MUX LIVE 4K TESTBED
https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8
#EXTINF:-1 tvg-id="sintel.uhd" group-title="MOVIES",VOLT CINEMA — SINTEL UHD
https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8
#EXTINF:-1 tvg-id="news.wire" group-title="NEWS",GLOBAL NEWS 24 // WIRE
https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8
#EXTINF:-1 tvg-id="apex.sport" group-title="SPORTS",APEX MOTORSPORT LIVE
https://test-streams.mux.dev/dai-discontinuity-deltatre/manifest.m3u8
`;
