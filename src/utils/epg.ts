import { Channel, EpgProgram } from '../types/iptv';

const SCHEDULE_TEMPLATES: Record<string, Array<{ title: string; desc: string; mins: number }>> = {
  NEWS: [
    { title: 'LIVE NEWS DESK', desc: 'Breaking headlines, live reports, and scheduled newsroom coverage.', mins: 60 },
    { title: 'WORLD REPORT', desc: 'International coverage, market updates, and current affairs.', mins: 60 },
    { title: 'EVENING EDITION', desc: 'Daily news summary and live correspondent briefings.', mins: 60 },
  ],
  SPORTS: [
    { title: 'LIVE SPORTS COVERAGE', desc: 'Scheduled live broadcast and match commentary.', mins: 90 },
    { title: 'POST-MATCH ANALYSIS', desc: 'Highlights, scores, and studio commentary.', mins: 60 },
    { title: 'SPORTS CENTER', desc: 'Daily sports news, standings, and upcoming fixtures.', mins: 60 },
  ],
  MOVIES: [
    { title: 'FEATURE PRESENTATION', desc: 'Scheduled cinema broadcast.', mins: 120 },
    { title: 'CINEMA SHOWCASE', desc: 'Curated film programming.', mins: 90 },
  ],
  KIDS: [
    { title: 'FAMILY & ANIMATION', desc: 'Scheduled kids and family programming.', mins: 60 },
    { title: 'CARTOON BLOCK', desc: 'Animated series and family shows.', mins: 60 },
  ],
  GENERAL: [
    { title: 'LIVE BROADCAST', desc: 'Continuous live television programming.', mins: 60 },
    { title: 'SCHEDULED PROGRAM', desc: 'Live channel broadcast aligned to local time.', mins: 60 },
  ],
};

function resolveTemplatePool(group: string) {
  const upper = (group || '').toUpperCase();
  if (upper.includes('NEWS') || upper.includes('NOT')) return SCHEDULE_TEMPLATES.NEWS;
  if (upper.includes('SPORT') || upper.includes('ESPORT')) return SCHEDULE_TEMPLATES.SPORTS;
  if (upper.includes('MOVIE') || upper.includes('FILM') || upper.includes('CINE')) return SCHEDULE_TEMPLATES.MOVIES;
  if (upper.includes('KID') || upper.includes('INFANT')) return SCHEDULE_TEMPLATES.KIDS;
  return SCHEDULE_TEMPLATES.GENERAL;
}

/**
 * Generates deterministic EPG schedule entries aligned to wall-clock time
 * covering -2 hours to +8 hours when a playlist does not supply XMLTV guide data.
 */
export function generateEpgForChannels(
  channels: Channel[],
  maxChannels = 200
): Record<string, EpgProgram[]> {
  const map: Record<string, EpgProgram[]> = {};
  const now = Date.now();
  const baseDate = new Date(now - 2 * 3600 * 1000);
  baseDate.setMinutes(0, 0, 0);
  const windowStart = baseDate.getTime();
  const windowEnd = windowStart + 10 * 3600 * 1000;

  const limit = Math.min(channels.length, maxChannels);
  for (let i = 0; i < limit; i++) {
    const ch = channels[i];
    const pool = resolveTemplatePool(ch.group);
    const programs: EpgProgram[] = [];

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
      });
      cursor = end;
      pIdx++;
    }
    map[ch.id] = programs;
  }

  return map;
}

/**
 * Computes current + next program on-the-fly for any channel without allocating EPG maps
 * for hundreds of thousands of entries in low-RAM TVs.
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

  const pool = resolveTemplatePool(channel.group);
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
    },
    next: {
      id: `${channel.id}-dyn-next`,
      channelId: channel.id,
      title: tplB.title,
      description: tplB.desc,
      category: channel.group,
      start: end,
      end: end + 60 * 60 * 1000,
    },
    progressPct,
  };
}
