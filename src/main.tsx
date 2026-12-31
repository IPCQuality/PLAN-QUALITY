import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/auth.css';
import './styles/map.css';
import './styles/config.css';

import './hooks/usePWAInstall';
import { registerSW } from 'virtual:pwa-register';

if (import.meta.env.PROD) {
  registerSW({
    immediate: true,
    onRegisterError(err) {
      console.error('[PWA] Service worker registration failed:', err);
    },
  });
} else if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  // Remove any leftover service workers/caches in dev so Vite preview always loads fresh assets
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    })
    .catch(() => {});
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => {
        keys.forEach((k) => {
          void caches.delete(k);
        });
      })
      .catch(() => {});
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
