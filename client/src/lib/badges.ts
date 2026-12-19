import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { api } from './api';
import { useAuth } from '../context/AuthContext';

/** Waiting items per office tool page, e.g. { '/admin/verifications': 3 }. Refreshed every minute and on each page change. */
export function useBadges(): Record<string, number> {
  const { me } = useAuth();
  const { pathname } = useLocation();
  const staff = (me?.roles.length ?? 0) > 0;
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!staff) return setCounts({});
    let alive = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      api<Record<string, number>>('/admin/badges').then((c) => alive && setCounts(c)).catch(() => undefined);
    };
    load();
    const id = setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', load);
    };
  }, [staff, pathname]);
  return counts;
}

/** Small red number, "99+" when large. */
export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));
