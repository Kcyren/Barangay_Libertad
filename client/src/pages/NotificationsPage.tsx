import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../lib/api';
import { timeAgo } from '../lib/age';
import type { NotificationItem } from '../lib/types';
import { Alert, PageHeader, Spinner } from '../components/ui';

function linkFor(n: NotificationItem): string | null {
  if (!n.reference_id) return null;
  if (n.type === 'mention') return `/chats/${n.reference_id}`;
  if (n.type === 'emergency') return `/posts/${n.reference_id}`;
  if (n.type === 'resident_id') return '/services/resident-id';
  if (n.type === 'request') return `/requests/${n.reference_id}`;
  if (n.type === 'program') return `/programs/${n.reference_id}`;
  if (n.type === 'report') return `/reports/${n.reference_id}`;
  if (n.type === 'verification') return '/';
  if (n.type === 'stock') return '/admin/medicines';
  if (n.type === 'medicine') return '/health/medicines';
  if (n.type === 'appointment') return '/appointments';
  if (n.type === 'lost_found') return '/community/lost-found';
  if (n.type === 'project') return `/community/projects/${n.reference_id}`;
  if (n.type === 'equipment') return '/admin/equipment';
  return null;
}

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [summary, setSummary] = useState<{ new_posts: number } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api<NotificationItem[]>('/me/notifications'), api<{ new_posts: number }>('/me/summary')])
      .then(async ([list, sum]) => {
        setItems(list);
        setSummary(sum);
        if (list.some((n) => !n.is_read)) {
          await api('/me/notifications/read', { method: 'POST' });
          window.dispatchEvent(new Event('brgy:notifications-changed'));
        }
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Notifications" />
      {summary && summary.new_posts > 0 && (
        <Link to="/" className="card block font-semibold text-brand hover:bg-brand-soft">
          📢 {summary.new_posts} new announcement{summary.new_posts === 1 ? '' : 's'} on the home feed
        </Link>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <p className="text-muted">No notifications yet.</p>}
      <ul className="space-y-2">
        {items?.map((n) => {
          const to = linkFor(n);
          const body = (
            <>
              <p className="font-semibold">{n.title}</p>
              {n.body && <p className="text-sm">{n.body}</p>}
              <p className="mt-1 text-xs text-muted">{timeAgo(n.created_at)}</p>
            </>
          );
          const cls = `card block ${n.is_read ? '' : 'border-brand bg-brand-soft'} ${n.type === 'emergency' ? 'border-2 border-danger' : ''}`;
          return <li key={n.id}>{to ? <Link to={to} className={`${cls} hover:bg-brand-soft`}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
        })}
      </ul>
    </div>
  );
}
