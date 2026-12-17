import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/age';
import { CATEGORY_LABELS, type Post } from '../../lib/types';
import { CategoryBadge, RichText } from '../../components/PostCard';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Revision = {
  id: string;
  saved_at: string;
  edited_by: string | null;
  title: string;
  body: string;
  category: keyof typeof CATEGORY_LABELS;
  attachments: string[];
};

const stateStyle: Record<string, string> = {
  live: 'bg-ok-soft text-ok',
  scheduled: 'bg-brand-soft text-brand',
  expired: 'bg-canvas text-muted',
  removed: 'bg-danger-soft text-danger',
};

function History({ postId }: { postId: string }) {
  const [revs, setRevs] = useState<Revision[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Revision[]>(`/manage/posts/${postId}/revisions`).then(setRevs).catch((e) => setError(errorMessage(e)));
  }, [postId]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!revs) return <Spinner label="Loading history…" />;
  if (!revs.length) return <p className="text-sm text-muted">This post was never edited.</p>;
  return (
    <ol className="space-y-3">
      {revs.map((r) => (
        <li key={r.id} className="rounded-lg bg-canvas p-3 text-sm">
          <p className="font-semibold">Before the edit on {formatDateTime(r.saved_at)}{r.edited_by ? ` by ${r.edited_by}` : ''}</p>
          <p className="mt-1 font-semibold">{r.title}</p>
          <RichText text={r.body} />
          {r.attachments.length > 0 && <p className="mt-1 text-muted">Attachments: {r.attachments.join(', ')}</p>}
        </li>
      ))}
    </ol>
  );
}

export function PostsManagePage() {
  const { hasRole } = useAuth();
  const isSuper = hasRole('super_admin');
  const [feeds, setFeeds] = useState<{ id: string; name: string; can_post: boolean }[]>([]);
  const [feedId, setFeedId] = useState('');
  const [showRemoved, setShowRemoved] = useState(false);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api<{ id: string; name: string; can_post: boolean }[]>('/feeds').then((f) => setFeeds(f.filter((x) => x.can_post))).catch(() => setFeeds([]));
  }, []);

  const load = useCallback(() => {
    setPosts(null);
    const q = new URLSearchParams();
    if (feedId) q.set('feed_id', feedId);
    if (showRemoved) q.set('removed', 'true');
    api<Post[]>(`/manage/posts?${q}`).then(setPosts).catch((e) => setError(errorMessage(e)));
  }, [feedId, showRemoved]);
  useEffect(load, [load]);

  async function restore(p: Post) {
    try {
      await api(`/posts/${p.id}/restore`, { method: 'POST' });
      setNotice(`"${p.title}" is back on its feed.`);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Posts" subtitle="Your feeds' posts, including scheduled and expired ones." actions={<Link to="/admin/posts/new" className="btn-primary">New post</Link>} />
      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="Feed" className="field-input w-auto" value={feedId} onChange={(e) => setFeedId(e.target.value)}>
          <option value="">All my feeds</option>
          {feeds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        {isSuper && (
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} />
            Show removed posts
          </label>
        )}
      </div>
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!posts && !error && <Spinner />}
      {posts?.length === 0 && <p className="text-muted">{showRemoved ? 'No removed posts.' : 'No posts yet.'}</p>}
      <ul className="space-y-3">
        {posts?.map((p) => (
          <li key={p.id} className="card space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <CategoryBadge category={p.category} />
              {p.state && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${stateStyle[p.state]}`}>{p.state}</span>}
              {p.is_pinned && <span className="font-semibold text-brand">📌 Pinned</span>}
              <span className="font-semibold">{p.feed?.name}</span>
              {p.audience_label && <span className="text-muted">👥 {p.audience_label}</span>}
            </div>
            <p className="text-lg font-semibold">
              {p.state === 'removed' ? p.title : <Link to={`/posts/${p.id}`} className="hover:underline">{p.title}</Link>}
            </p>
            <p className="text-sm text-muted">
              {p.state === 'scheduled' ? 'Goes live' : 'Posted'} {formatDateTime(p.publish_at)}
              {p.author_name && ` by ${p.author_name}`}
              {p.edited_at && ` · edited ${formatDateTime(p.edited_at)}`}
              {p.expires_at && ` · leaves feeds ${formatDateTime(p.expires_at)}`}
            </p>
            {p.state === 'removed' && (
              <p className="text-sm text-danger">Removed {formatDateTime(p.deleted_at)}{p.delete_reason ? `: ${p.delete_reason}` : ''}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {p.state !== 'removed' && <Link to={`/admin/posts/${p.id}/edit`} className="btn-secondary">Edit</Link>}
              {p.state === 'removed' && isSuper && <button className="btn-secondary" onClick={() => restore(p)}>Restore</button>}
              <button className="btn-secondary" aria-expanded={openHistory === p.id} onClick={() => setOpenHistory(openHistory === p.id ? null : p.id)}>
                {openHistory === p.id ? 'Hide history' : 'Edit history'}
              </button>
            </div>
            {openHistory === p.id && <History postId={p.id} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
