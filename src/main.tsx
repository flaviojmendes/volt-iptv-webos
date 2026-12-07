import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CompanionPairPage } from './views/CompanionPairPage';
import './styles/index.css';

const isCompanionRoute =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/pair' ||
    window.location.pathname.startsWith('/pair/') ||
    new URLSearchParams(window.location.search).get('mode') === 'pair');

if (isCompanionRoute) {
  // Enable natural touch scrolling on phones/laptops when opening the /pair companion web app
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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isCompanionRoute ? <CompanionPairPage /> : <App />}
  </React.StrictMode>
);
