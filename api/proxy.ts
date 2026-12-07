import { metric } from '@vercel/functions';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store, max-age=0',
};

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  ) {
    return true;
  }
  return false;
}

function safeMetric(name: string, value: number, tags: Record<string, string>) {
  try {
    if (typeof metric === 'function') metric(name, value, tags);
  } catch {
    // No-op outside Vercel Observability
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * Lightweight M3U / Xtream playlist fetch proxy for the HTTPS Web Player (`/watch`),
 * allowing browsers to load `http://` or non-CORS IPTV playlists safely.
 */
export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const reqUrl = new URL(request.url);
  const target = reqUrl.searchParams.get('url')?.trim();

  if (!target) {
    return new Response(JSON.stringify({ error: 'Missing ?url= parameter' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid target URL' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return new Response(JSON.stringify({ error: 'Only http:// and https:// URLs are allowed' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (isBlockedHost(parsed.hostname)) {
    return new Response(JSON.stringify({ error: 'Private/local network targets are not allowed' }), {
      status: 403,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60_000);
    const upstream = await fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
        Accept: '*/*',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!upstream.ok) {
      safeMetric('volt.proxy.fetch', 1, { outcome: 'upstream_error' });
      return new Response(
        JSON.stringify({ error: `Upstream server returned HTTP ${upstream.status}` }),
        {
          status: upstream.status,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
        }
      );
    }

    const contentType = upstream.headers.get('content-type') || 'text/plain; charset=utf-8';
    safeMetric('volt.proxy.fetch', 1, { outcome: 'success' });
    safeMetric('volt.proxy.fetch_ms', Math.round(performance.now() - startedAt), { outcome: 'success' });

    return new Response(upstream.body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': contentType,
      },
    });
  } catch (err: any) {
    console.error('[api/proxy] fetch failed:', err);
    safeMetric('volt.proxy.fetch', 1, { outcome: 'error' });
    return new Response(
      JSON.stringify({ error: err?.message || 'Failed to fetch playlist URL' }),
      {
        status: 502,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      }
    );
  }
}
