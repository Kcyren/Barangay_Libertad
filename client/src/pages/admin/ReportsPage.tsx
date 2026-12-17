import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Report = {
  id: string;
  target_type: 'post' | 'comment' | 'message';
  reason: string;
  status: string;
  created_at: string;
  resolution: string | null;
  handled_at: string | null;
  reporter_name: string | null;
  author_name: string | null;
  preview: string;
  already_removed: boolean;
  chat_id: string | null;
  post_id: string | null;
  where: string | null;
};

const TYPE_LABEL = { post: 'Post', comment: 'Comment', message: 'Chat message' };

export function ReportsPage() {
  const [status, setStatus] = useState<'open' | 'resolved' | 'dismissed'>('open');
  const [items, setItems] = useState<Report[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setItems(null);
    api<Report[]>(`/manage/reports?status=${status}`).then(setItems).catch((e) => setError(errorMessage(e)));
  }, [status]);
  useEffect(load, [load]);

  async function handle(r: Report, action: 'remove' | 'dismiss') {
    const note = window.prompt(action === 'remove' ? 'Remove this content. Note (optional):' : 'Leave the content up. Note (optional):');
    if (note === null) return;
    try {
      await api(`/manage/reports/${r.id}`, { method: 'POST', json: { action, note } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Reports" subtitle="Content residents reported in the chats and feeds you moderate." />
      <div className="flex gap-2">
        {(['open', 'resolved', 'dismissed'] as const).map((s) => (
          <button key={s} className={status === s ? 'btn-primary capitalize' : 'btn-secondary capitalize'} onClick={() => setStatus(s)}>{s}</button>
        ))}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <p className="text-muted">No {status} reports.</p>}
      <ul className="space-y-3">
        {items?.map((r) => (
          <li key={r.id} className="card space-y-2">
            <p className="text-sm text-muted">
              <span className="font-semibold text-ink">{TYPE_LABEL[r.target_type]}</span>
              {r.where && ` in ${r.where}`} · reported {formatDateTime(r.created_at)}{r.reporter_name && ` by ${r.reporter_name}`}
            </p>
            <blockquote className="rounded-lg bg-canvas px-3 py-2">
              {r.author_name && <p className="text-xs font-bold">{r.author_name}</p>}
              <p className="whitespace-pre-line break-words">{r.preview}</p>
            </blockquote>
            <p><span className="font-semibold">Reason:</span> {r.reason}</p>
            {r.resolution && <p className="text-sm text-muted">Note: {r.resolution}</p>}
            <div className="flex flex-wrap gap-2">
              {r.chat_id && <Link to={`/chats/${r.chat_id}`} className="btn-secondary">Open chat</Link>}
              {r.post_id && !r.already_removed && <Link to={`/posts/${r.post_id}`} className="btn-secondary">Open post</Link>}
              {status === 'open' && (
                <>
                  {!r.already_removed && <button className="btn-danger" onClick={() => handle(r, 'remove')}>Remove content</button>}
                  <button className="btn-secondary" onClick={() => handle(r, 'dismiss')}>{r.already_removed ? 'Close' : 'Leave it up'}</button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
