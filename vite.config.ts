import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';

/**
 * LG webOS TV `file://` Boot & CORS Safety Plugin
 * 1. Strips `crossorigin` from local `./assets/` tags (Chromium on webOS rejects CORS on file://).
 * 2. Injects a classic non-module bootstrapper for `file://` so webOS 5–26 (Chromium 68–120+)
 *    never stalls on ES module `file://` CORS and boots the SystemJS legacy bundle reliably.
 */
function webosFileProtocolPlugin(): Plugin {
  return {
    name: 'webos-file-protocol-fix',
    enforce: 'post',
    transformIndexHtml(html) {
      // Remove crossorigin from local asset scripts & stylesheets (keep external font preconnects intact)
      let out = html
        .replace(/(<(?:script|link)[^>]*?)\s+crossorigin(?:="[^"]*")?([^>]*?(?:src|href)="\.\/assets\/)/g, '$1$2')
        .replace(/(<(?:script|link)[^>]*?(?:src|href)="\.\/assets\/[^>]*?)\s+crossorigin(?:="[^"]*")?/g, '$1');

      // Inject classic file:// fallback loader right before </body>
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
 * Local Dev Middleware for `/api/pair` so phone companion pairing works during `npm run dev`
 * identically to the deployed Vercel Function (`api/pair.ts`).
 */
function localPairApiDevPlugin(): Plugin {
  const devStore = new Map<string, { payload: any; expiresAt: number }>();

  return {
    name: 'local-pair-api-dev',
    configureServer(server) {
      server.middlewares.use('/api/pair', (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        if (req.method === 'GET') {
          const url = new URL(req.url || '', 'http://localhost');
          const code = (url.searchParams.get('code') || '').trim().toUpperCase();
          const entry = devStore.get(code);
          if (entry && entry.expiresAt > Date.now()) {
            devStore.delete(code);
            res.end(JSON.stringify({ status: 'ready', code, payload: entry.payload }));
          } else {
            res.end(JSON.stringify({ status: 'waiting', code }));
          }
          return;
        }

        if (req.method === 'POST') {
          let raw = '';
          req.on('data', (chunk) => {
            raw += chunk;
          });
          req.on('end', () => {
            try {
              const body = JSON.parse(raw);
              const code = String(body.code || '').trim().toUpperCase();
              if (!code || code.length < 4) {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: 'Invalid pairing code' }));
                return;
              }
              devStore.set(code, {
                payload: { ...body, createdAt: Date.now() },
                expiresAt: Date.now() + 600_000,
              });
              res.end(JSON.stringify({ status: 'queued', code, expiresInSeconds: 600 }));
            } catch {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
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

// Configured for LG webOS 4.0+ (Chromium 53 baseline) forward-compatible through webOS 26.
// Uses relative asset paths (base: './') so packaged IPK bundles load cleanly via file://.
export default defineConfig({
  base: './',
  plugins: [
    localPairApiDevPlugin(),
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
    cssTarget: 'chrome53',
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: false,
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
