import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useInterval } from '../lib/useInterval';

type Summary = { unread_notifications: number; new_posts: number };

/** Bell with a badge. Updates live through Supabase Realtime, with a slow poll as a fallback. */
export function NotificationBell() {
  const { me } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const userId = me?.profile?.id;

  const load = useCallback(() => {
    if (!userId) return;
    api<Summary>('/me/summary').then(setSummary).catch(() => undefined);
  }, [userId]);

  useEffect(load, [load]);
  useInterval(load, 90_000, !!userId);
  useEffect(() => {
    window.addEventListener('brgy:notifications-changed', load);
    return () => window.removeEventListener('brgy:notifications-changed', load);
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, load)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, load]);

  if (!userId) return null;
  const count = (summary?.unread_notifications ?? 0) + (summary?.new_posts ?? 0);
  return (
    <Link
      to="/notifications"
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#dfeae5] bg-surface text-[#32604b] shadow-sm transition hover:-translate-y-px hover:border-[#c9dad2] hover:shadow"
      aria-label={count ? `Notifications, ${count} new` : 'Notifications'}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {count > 0 && (
        <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-danger px-1 text-center text-xs font-bold leading-5 text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
