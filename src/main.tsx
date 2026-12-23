import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/auth.css';
import './styles/map.css';
import './styles/config.css';

import './hooks/usePWAInstall';
import { registerSW } from 'virtual:pwa-register';

registerSW({
  immediate: true,
  onRegisterError(err) {
    console.error('[PWA] Service worker registration failed:', err);
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
