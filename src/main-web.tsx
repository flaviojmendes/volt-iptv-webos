import React from 'react';
import ReactDOM from 'react-dom/client';
import { CompanionPairPage } from './views/CompanionPairPage';
import { PrivacyPolicyPage } from './views/PrivacyPolicyPage';
import './styles/index.css';

// Dedicated web-only entry point for Vercel (exclusively the LG TV Playlist Sync Portal + Privacy Policy).
document.documentElement.style.overflow = 'auto';
document.documentElement.style.height = 'auto';
document.body.style.overflow = 'auto';
document.body.style.height = 'auto';
const rootEl = document.getElementById('root');
if (rootEl) {
  rootEl.style.overflow = 'visible';
  rootEl.style.height = 'auto';
}

const isPrivacyRoute =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/privacy' || window.location.pathname.startsWith('/privacy/'));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isPrivacyRoute ? <PrivacyPolicyPage /> : <CompanionPairPage />}
  </React.StrictMode>
);
