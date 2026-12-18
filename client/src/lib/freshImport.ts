const FLAG = 'brgy-reloaded-for-update';

/**
 * After a new version goes live, a page opened earlier still asks for the old
 * files, which no longer exist. Reload once so the page picks up the new
 * version instead of showing an error.
 */
export async function freshImport<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    const stale = /dynamically imported module|Importing a module script failed|error loading dynamically imported|Unable to preload/i.test(String((err as Error)?.message ?? err));
    if (stale && !sessionStorage.getItem(FLAG)) {
      sessionStorage.setItem(FLAG, '1');
      window.location.reload();
      await new Promise(() => undefined); // wait for the reload
    }
    throw err;
  }
}

/** Call once at start-up: clears the guard after the new version has loaded fine. */
export function watchForUpdates() {
  window.addEventListener('vite:preloadError', (e) => {
    if (sessionStorage.getItem(FLAG)) return;
    e.preventDefault();
    sessionStorage.setItem(FLAG, '1');
    window.location.reload();
  });
  setTimeout(() => sessionStorage.removeItem(FLAG), 10000);
}
