import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/install'; // catch the browser's install event as early as possible
import { App } from './App';
import { configError } from './lib/supabase';
import { watchForUpdates } from './lib/freshImport';

watchForUpdates();
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {configError ? (
      <main className="mx-auto max-w-xl p-6">
        <h1 className="text-xl font-bold">Setup needed</h1>
        <p className="mt-2">{configError}</p>
      </main>
    ) : (
      <App />
    )}
  </StrictMode>,
);

// Installable app (PWA). Only in production builds so development reloads stay simple.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
