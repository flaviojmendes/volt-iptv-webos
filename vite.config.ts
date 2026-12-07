import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';

const IS_WEB_SYNC_BUILD = process.env.VITE_APP_MODE === 'web';

/**
 * LG webOS TV `file://` Boot & CORS Safety Plugin (TV `.ipk` builds only)
 */
function webosFileProtocolPlugin(): Plugin {
  return {
    name: 'webos-file-protocol-fix',
    enforce: 'post',
    transformIndexHtml(html) {
      let out = html
        .replace(
          /(<(?:script|link)[^>]*?)\s+crossorigin(?:="[^"]*")?([^>]*?(?:src|href)="\.\/assets\/)/g,
          '$1$2'
        )
        .replace(
          /(<(?:script|link)[^>]*?(?:src|href)="\.\/assets\/[^>]*?)\s+crossorigin(?:="[^"]*")?/g,
          '$1'
        );

      const fileBootScript = `
    <script>
      (function () {
        if (window.location && window.location.protocol === 'file:' && !window.__volt_file_booted) {
          window.__volt_file_booted = true;
          var poly = document.getElementById('vite-legacy-polyfill');
          var entry = document.getElementById('vite-legacy-entry');
          if (poly && entry && !window.System) {
            var s = document.createElement('script');
            s.src = poly.getAttribute('src');
            s.onload = function () {
              if (window.System && entry.getAttribute('data-src')) {
                window.System.import(entry.getAttribute('data-src'));
              }
            };
            document.head.appendChild(s);
          }
        }
      })();
    </script>`;

      return out.replace('</body>', `${fileBootScript}\n  </body>`);
    },
  };
}

/**
 * Swap entry script in index.html to `/src/main-web.tsx` when building the
 * dedicated Vercel Sync Portal (`VITE_APP_MODE=web`).
 */
function webSyncEntryPlugin(): Plugin {
  return {
    name: 'web-sync-entry-swap',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html
          .replace(/<title>.*?<\/title>/, '<title>VOLT // LG TV PLAYLIST SYNC</title>')
          .replace('<script src="./webOSTV-shim.js"></script>', '')
          .replace('/src/main.tsx', '/src/main-web.tsx');
      },
    },
  };
}

/**
 * Local Dev Middleware for `/api/tv` so local TV + Phone Sync testing works without Vercel CLI.
 */
function localSyncApiDevPlugin(): Plugin {
  const devDevices = new Map<string, any>();

  return {
    name: 'local-sync-api-dev',
    configureServer(server) {
      server.middlewares.use('/api/tv', (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        const url = new URL(req.url || '', 'http://localhost');
        const queryCode = (url.searchParams.get('code') || '').trim().toUpperCase();

        if (req.method === 'GET') {
          const role = url.searchParams.get('role') || 'web';
          let record = devDevices.get(queryCode);
          if (role === 'tv' && queryCode) {
            if (!record) {
              record = {
                code: queryCode,
                label: `LG TV (${queryCode})`,
                revision: 0,
                tvLastSeenAt: Date.now(),
                updatedAt: Date.now(),
                playlists: [],
              };
            } else {
              record.tvLastSeenAt = Date.now();
            }
            devDevices.set(queryCode, record);
          }
          res.end(
            JSON.stringify({
              storageMode: 'runtime-cache',
              found: Boolean(record),
              device: record || {
                code: queryCode,
                label: `LG TV (${queryCode})`,
                revision: 0,
                tvLastSeenAt: null,
                updatedAt: Date.now(),
                playlists: [],
              },
            })
          );
          return;
        }

        if (req.method === 'DELETE') {
          const playlistId = url.searchParams.get('playlistId');
          const record = devDevices.get(queryCode);
          if (record) {
            record.playlists =
              playlistId && playlistId !== 'all'
                ? record.playlists.filter((p: any) => p.id !== playlistId)
                : [];
            record.revision += 1;
            record.updatedAt = Date.now();
            devDevices.set(queryCode, record);
          }
          res.end(JSON.stringify({ storageMode: 'runtime-cache', device: record }));
          return;
        }

        if (req.method === 'POST') {
          let raw = '';
          req.on('data', (c) => (raw += c));
          req.on('end', () => {
            try {
              const body = JSON.parse(raw);
              const code = String(body.code || '').trim().toUpperCase();
              const existing = devDevices.get(code) || {
                code,
                label: `LG TV (${code})`,
                revision: 0,
                tvLastSeenAt: null,
                updatedAt: Date.now(),
                playlists: [],
              };
              if (body.action === 'rename') {
                existing.label = String(body.label || existing.label);
                devDevices.set(code, existing);
                res.end(JSON.stringify({ storageMode: 'runtime-cache', device: existing }));
                return;
              }
              const added = {
                id: `sync-${Date.now()}`,
                type: body.type,
                name: body.name || 'SYNCED PLAYLIST',
                url: body.url,
                text: body.text,
                serverUrl: body.serverUrl,
                username: body.username,
                password: body.password,
                createdAt: Date.now(),
              };
              existing.playlists = [added, ...existing.playlists].slice(0, 15);
              existing.revision += 1;
              existing.updatedAt = Date.now();
              devDevices.set(code, existing);
              res.end(JSON.stringify({ storageMode: 'runtime-cache', device: existing, added }));
            } catch {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid JSON body' }));
            }
          });
          return;
        }

        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      });
    },
  };
}

export default defineConfig({
  base: IS_WEB_SYNC_BUILD ? '/' : './',
  publicDir: IS_WEB_SYNC_BUILD ? false : 'public',
  plugins: IS_WEB_SYNC_BUILD
    ? [react(), webSyncEntryPlugin()]
    : [
        localSyncApiDevPlugin(),
        react(),
        legacy({
          targets: ['chrome >= 53'],
          additionalLegacyPolyfills: ['regenerator-runtime/runtime'],
          renderLegacyChunks: true,
          modernPolyfills: true,
        }),
        webosFileProtocolPlugin(),
      ],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    cssTarget: IS_WEB_SYNC_BUILD ? 'es2020' : 'chrome53',
    minify: 'terser',
  },
  server: {
    port: 5173,
    host: true,
  },
});
