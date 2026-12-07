import { getCache, metric } from '@vercel/functions';

export interface PairPayload {
  type: 'm3u_url' | 'm3u_text' | 'xtream';
  name?: string;
  url?: string;
  text?: string;
  serverUrl?: string;
  username?: string;
  password?: string;
  createdAt: number;
}

const TTL_SECONDS = 600; // 10 minutes ephemeral retention
const MAX_BODY_BYTES = 3_500_000; // 3.5 MB cap for raw M3U file uploads

// In-memory fallback for local development when Vercel Runtime Cache is unavailable
const fallbackMemoryStore = new Map<string, { payload: PairPayload; expiresAt: number }>();

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store, max-age=0',
  'Content-Type': 'application/json; charset=utf-8',
};

function sanitizeCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (cleaned.length < 4 || cleaned.length > 16) return null;
  return cleaned;
}

function safeMetric(name: string, value: number, tags: Record<string, string>) {
  try {
    if (typeof metric === 'function') {
      metric(name, value, tags);
    }
  } catch {
    // No-op outside supported Vercel Observability environments
  }
}

async function storeSet(code: string, payload: PairPayload): Promise<void> {
  const key = `pair:${code}`;
  try {
    const cache = getCache({ namespace: 'volt-iptv-pair' });
    await cache.set(key, payload, { ttl: TTL_SECONDS, name: 'pair-payload' });
  } catch {
    // Fallback when running locally outside Vercel runtime
  }
  fallbackMemoryStore.set(key, {
    payload,
    expiresAt: Date.now() + TTL_SECONDS * 1000,
  });
}

async function storeTake(code: string): Promise<PairPayload | null> {
  const key = `pair:${code}`;
  try {
    const cache = getCache({ namespace: 'volt-iptv-pair' });
    const found = (await cache.get(key)) as PairPayload | null | undefined;
    if (found && typeof found === 'object' && 'type' in found) {
      await cache.delete(key).catch(() => {});
      fallbackMemoryStore.delete(key);
      return found;
    }
  } catch {
    // Fall through to local memory fallback
  }

  const mem = fallbackMemoryStore.get(key);
  if (mem) {
    fallbackMemoryStore.delete(key);
    if (mem.expiresAt > Date.now()) {
      return mem.payload;
    }
  }
  return null;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const url = new URL(request.url);
  const code = sanitizeCode(url.searchParams.get('code'));

  if (!code) {
    return jsonResponse({ error: 'Invalid or missing pairing code' }, 400);
  }

  try {
    const payload = await storeTake(code);
    if (!payload) {
      return jsonResponse({ status: 'waiting', code }, 200);
    }

    safeMetric('volt.pair.pickup', 1, { outcome: 'delivered', type: payload.type });
    safeMetric('volt.pair.pickup_ms', Math.round(performance.now() - startedAt), {
      outcome: 'delivered',
    });

    return jsonResponse({ status: 'ready', code, payload }, 200);
  } catch (err: any) {
    safeMetric('volt.pair.pickup', 1, { outcome: 'error' });
    return jsonResponse({ error: err?.message || 'Pairing lookup failed' }, 500);
  }
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = performance.now();

  try {
    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return jsonResponse({ error: 'Playlist payload exceeds 3.5 MB limit' }, 413);
    }

    const body = JSON.parse(rawText) as {
      code?: string;
      type?: 'm3u_url' | 'm3u_text' | 'xtream';
      name?: string;
      url?: string;
      text?: string;
      serverUrl?: string;
      username?: string;
      password?: string;
    };

    const code = sanitizeCode(body.code);
    if (!code) {
      return jsonResponse({ error: 'Valid pairing code (e.g. TV-8492) is required' }, 400);
    }

    const type = body.type;
    if (type !== 'm3u_url' && type !== 'm3u_text' && type !== 'xtream') {
      return jsonResponse({ error: 'Invalid payload type' }, 400);
    }

    if (type === 'm3u_url') {
      if (!body.url || !/^https?:\/\//i.test(body.url.trim())) {
        return jsonResponse({ error: 'M3U URL must start with http:// or https://' }, 400);
      }
    } else if (type === 'm3u_text') {
      if (!body.text || body.text.trim().length < 10) {
        return jsonResponse({ error: 'M3U content is empty or invalid' }, 400);
      }
    } else if (type === 'xtream') {
      if (!body.serverUrl || !/^https?:\/\//i.test(body.serverUrl.trim())) {
        return jsonResponse({ error: 'Xtream Server URL must start with http:// or https://' }, 400);
      }
      if (!body.username?.trim() || !body.password?.trim()) {
        return jsonResponse({ error: 'Xtream username and password are required' }, 400);
      }
    }

    const payload: PairPayload = {
      type,
      name: body.name?.trim().slice(0, 64) || undefined,
      url: body.url?.trim(),
      text: body.text,
      serverUrl: body.serverUrl?.trim(),
      username: body.username?.trim(),
      password: body.password?.trim(),
      createdAt: Date.now(),
    };

    await storeSet(code, payload);

    safeMetric('volt.pair.push', 1, { outcome: 'success', type });
    safeMetric('volt.pair.push_ms', Math.round(performance.now() - startedAt), {
      outcome: 'success',
    });

    return jsonResponse(
      {
        status: 'queued',
        code,
        expiresInSeconds: TTL_SECONDS,
      },
      200
    );
  } catch (err: any) {
    safeMetric('volt.pair.push', 1, { outcome: 'error' });
    return jsonResponse({ error: err?.message || 'Invalid JSON request body' }, 400);
  }
}
