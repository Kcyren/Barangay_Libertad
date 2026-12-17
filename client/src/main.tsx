import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { configError } from './lib/supabase';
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
