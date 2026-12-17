import { useEffect, useState } from 'react';

/** Shows when the device goes offline. Actions fail with a clear message instead of a silent loss. */
export function OfflineBanner() {
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="bg-warn-soft px-4 py-2 text-center text-sm font-semibold text-warn">
      You are offline. What you type is kept on this screen; send it again once you are connected.
    </div>
  );
}
