import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { timeAgo } from '../lib/age';
import { useInterval } from '../lib/useInterval';
import type { ChatSummary } from '../lib/types';
import { Alert, PageHeader, Spinner } from '../components/ui';

export function ChatsPage() {
  const { me } = useAuth();
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [error, setError] = useState('');
  const verified = me?.profile?.status === 'verified';

  const load = useCallback(() => {
    if (!verified) return;
    api<ChatSummary[]>('/chats').then(setChats).catch((e) => setError(errorMessage(e)));
  }, [verified]);
  useEffect(load, [load]);
  useInterval(load, 30_000, verified);

  if (!verified) {
    return (
      <div>
        <PageHeader title="Chats" />
        <Alert tone="warn">Chats open once a Barangay Admin verifies your account.</Alert>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Chats" subtitle="You join chats automatically based on your group, age, and programs." />
      {error && <Alert tone="danger">{error}</Alert>}
      {!chats && !error && <Spinner />}
      {chats?.length === 0 && <p className="text-muted">You are not in any chat yet.</p>}
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {chats?.map((c) => (
          <li key={c.id}>
            <Link to={`/chats/${c.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-brand-soft">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {c.name}
                  {c.role === 'moderator' && <span className="rounded bg-brand-soft px-1.5 text-xs font-semibold text-brand">Moderator</span>}
                  {c.mode === 'admins_only' && <span className="rounded bg-warn-soft px-1.5 text-xs font-semibold text-warn">🔒 Admins only</span>}
                  {c.notifications_muted && <span className="text-xs text-muted" title="Notifications muted">🔕</span>}
                </p>
                <p className="truncate text-sm text-muted">{c.description}</p>
              </div>
              <div className="text-right text-sm">
                {c.last_message_at && <p className="text-muted">{timeAgo(c.last_message_at)}</p>}
                {c.unread > 0 && (
                  <span className="mt-1 inline-block min-w-6 rounded-full bg-brand px-2 text-center font-bold text-on-brand">
                    {c.unread > 99 ? '99+' : c.unread}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">
        Residents don't message each other one-on-one. To reach a specific official, contact their office.
      </p>
    </div>
  );
}
