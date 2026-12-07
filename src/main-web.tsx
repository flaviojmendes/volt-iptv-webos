import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { CompanionPairPage } from './views/CompanionPairPage';
import { PrivacyPolicyPage } from './views/PrivacyPolicyPage';
import './styles/index.css';

// Lazy-load the full IPTV Web Player only on `/watch` so the main Sync Portal stays lightweight & instant.
const LazyWebPlayerApp = React.lazy(() => import('./App'));

const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
const isWatchRoute = pathname === '/watch' || pathname.startsWith('/watch/');
const isPrivacyRoute = pathname === '/privacy' || pathname.startsWith('/privacy/');

if (isWatchRoute) {
  // Carry ?code=VOLT-XXXX into the web player's device pairing code so synced TV playlists load automatically
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('code') || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (code.length >= 4) {
      localStorage.setItem('volt_tv_device_code_v1', code);
      // Force cloud check on load so synced playlists pull straight in
      localStorage.setItem('volt_last_synced_rev_v1', '0');
    }
  } catch {
    // ignore storage errors
  }
} else {
  // Sync Portal & Privacy Policy are vertically scrollable web pages
  document.documentElement.style.overflow = 'auto';
  document.documentElement.style.height = 'auto';
  document.body.style.overflow = 'auto';
  document.body.style.height = 'auto';
  const rootEl = document.getElementById('root');
  if (rootEl) {
    rootEl.style.overflow = 'visible';
    rootEl.style.height = 'auto';
  }
}

const LoadingFallback: React.FC = () => (
  <div className="w-screen h-screen bg-[#09090B] text-paper flex flex-col items-center justify-center">
    <div className="flex items-center space-x-2.5">
      <span className="w-2.5 h-2.5 bg-volt inline-block" />
      <span className="font-tv-display text-xl font-bold tracking-tight">VOLT</span>
    </div>
    <div className="font-tv-mono text-xs text-muted mt-3">Loading Web Player...</div>
  </div>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isWatchRoute ? (
      <Suspense fallback={<LoadingFallback />}>
        <LazyWebPlayerApp />
      </Suspense>
    ) : isPrivacyRoute ? (
      <PrivacyPolicyPage />
    ) : (
      <CompanionPairPage />
    )}
  </React.StrictMode>
);
