# VOLT // IPTV — Neo-Brutalist Smart TV Player for LG webOS

Production-ready 10-foot IPTV Player engineered for **LG Smart TVs running webOS 4.0+ (Chromium 53+ baseline forward-compatible through webOS 26)** with a high-contrast OLED-safe Neo-Brutalist design system.

## Architecture Highlights
- **Legacy & Modern webOS Bundling:** Vite + `@vitejs/plugin-legacy` (`chrome >= 53`) + `postcss-preset-env` + relative `base: './'` for `file://` IPK loading.
- **webOS Packaging (`public/appinfo.json`):** Ready for `ares-package dist` with `80x80` (`icon.png`) and `130x130` (`largeIcon.png`) icons, `disableBackHistoryAPI: true`, and webOS ACG (`requiredPermissions`) compliance.
- **Dual Input Engine (`src/navigation/SpatialNavigation.tsx`):** Deterministic 2D geometric spatial navigation for TV D-Pads synchronized cleanly with LG Magic Remote pointer hover/click.
- **Resilient Video Engine (`src/components/VideoPlayer.tsx`):** `hls.js` + native HTML5 `<video>` fallback supporting `.m3u8`, `.ts`, and `.mp4` streams with automatic 3-step recovery (`SIGNAL LOST — RETRYING (1/3)`), stall watchdog, stream telemetry, audio/subtitle track switching, and aspect ratio modes.
- **60fps Virtualized Lists (`src/components/VirtualizedChannelList.tsx`):** Strict DOM windowing capable of smooth scrolling across **10,000+ channels** (includes a 1-click **12,000 CH Stress Test** in Playlist Manager).
- **IndexedDB + localStorage (`src/storage/db.ts`):** Persists massive playlists and EPG bundles in IndexedDB while storing favorites, watch history, and settings in `localStorage`.

## LG TV Remote & Desktop Keymap

| Action | LG webOS KeyCode | Desktop Testing Key |
|---|---|---|
| Navigate (D-Pad) | `37 / 38 / 39 / 40` | `Arrow Keys` |
| Select / Expand | `13` (`OK`) | `Enter` / Mouse Click |
| Back / Minimize / Exit | `461` (`WEBOS_BACK`) | `Escape` / `Backspace` |
| Channel Up / Down | `427 / 428` | `PageUp / PageDown` or `] / [` |
| Direct Channel Entry | `0–9` | `0–9` (1.5s auto-tune) |
| Red (Favorite) | `403` | `F1` or `R` |
| Green (EPG Guide) | `404` | `F2` or `G` |
| Yellow (Audio / Subs) | `405` | `F3` or `Y` |
| Blue (Search) | `406` | `F4` or `B` |
| Info / Play-Pause | `457` / `415, 19` | `I` / `Space` |

## Build & Package for LG webOS (`.ipk`)

```bash
# Development preview
npm run dev

# Production build (generates dist/ with appinfo.json, icons, legacy & modern chunks)
npm run build

# Package into an installable webOS .ipk (requires @webos-tools/cli / ares-package)
npm run package:webos
# Or manually:
ares-package dist -o build
ares-install --device tv build/com.volt.iptv.player_1.0.0_all.ipk
ares-launch --device tv com.volt.iptv.player
```
