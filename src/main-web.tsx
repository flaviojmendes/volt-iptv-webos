import React from 'react';
import ReactDOM from 'react-dom/client';
import { CompanionPairPage } from './views/CompanionPairPage';
import './styles/index.css';

// Dedicated web-only entry point for Vercel (exclusively the LG TV Playlist Sync Portal).
// Zero TV player UI or hls.js is included in this bundle.
document.documentElement.style.overflow = 'auto';
document.documentElement.style.height = 'auto';
document.body.style.overflow = 'auto';
document.body.style.height = 'auto';
const rootEl = document.getElementById('root');
if (rootEl) {
  rootEl.style.overflow = 'visible';
  rootEl.style.height = 'auto';
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <CompanionPairPage />
  </React.StrictMode>
);
