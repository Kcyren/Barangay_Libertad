import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { useInterval } from '../lib/useInterval';
import type { ActiveAlerts } from '../lib/types';

/** Red banner on every page while an emergency alert is active. */
export function EmergencyBanner() {
  const { session } = useAuth();
  const [data, setData] = useState<ActiveAlerts | null>(null);

  const load = useCallback(() => {
    api<ActiveAlerts>('/alerts/active')
      .then((d) => {
        setData(d);
        window.dispatchEvent(new CustomEvent('brgy:alerts', { detail: d }));
      })
      .catch(() => undefined);
  }, []);
  useEffect(load, [load, session?.user.id]);
  useInterval(load, 60_000);
  useEffect(() => {
    window.addEventListener('brgy:alerts-refresh', load);
    return () => window.removeEventListener('brgy:alerts-refresh', load);
  }, [load]);

  if (!data || (data.alerts.length === 0 && !data.calamity)) return null;
  return (
    <div role="alert" className="bg-danger text-white">
      <div className="mx-auto max-w-5xl space-y-1 px-4 py-3">
        {data.alerts.map((a) => (
          <p key={a.id} className="font-semibold">
            <span aria-hidden>⚠️ </span>
            <Link to={`/posts/${a.id}`} className="underline">{a.title}</Link>
          </p>
        ))}
        {data.calamity && (
          <p className="text-sm">
            Calamity check-in is open.{' '}
            {session ? (
              <Link to="/checkin" className="font-semibold underline">
                {data.calamity.my_checkin ? 'Update your check-in' : 'Tell us you are safe or need help'}
              </Link>
            ) : (
              <Link to="/login" className="font-semibold underline">Log in to check in</Link>
            )}
            {data.calamity.can_view_board && (
              <>
                {' · '}
                <Link to={`/calamity/${data.calamity.id}`} className="font-semibold underline">Open the check-in board</Link>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
