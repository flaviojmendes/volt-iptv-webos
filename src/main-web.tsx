import React from 'react';
import ReactDOM from 'react-dom/client';
import { CompanionPairPage } from './views/CompanionPairPage';
import { PrivacyPolicyPage } from './views/PrivacyPolicyPage';
import './styles/index.css';

const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
const isPrivacyRoute = pathname === '/privacy' || pathname.startsWith('/privacy/');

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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isPrivacyRoute ? <PrivacyPolicyPage /> : <CompanionPairPage />}
  </React.StrictMode>
);
