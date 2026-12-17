import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { formatDateTime, timeAgo } from '../lib/age';
import type { Comment, Post } from '../lib/types';
import { Attachments, PostMeta, RichText } from '../components/PostCard';
import { Alert, Spinner } from '../components/ui';
import { ReportButton } from '../components/ReportButton';
import { PostReads } from '../components/LightExtras';

type Detail = { post: Post; comments: Comment[]; can_comment: boolean };

export function PostPage() {
  const { id } = useParams();
  const { session, me } = useAuth();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [commentError, setCommentError] = useState('');

  useEffect(() => {
    setData(null);
    setError('');
    api<Detail>(`/posts/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id, session?.user.id]);

  async function addComment(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setCommentError('');
    try {
      const c = await api<Comment>(`/posts/${id}/comments`, { method: 'POST', json: { body: text } });
      setData((d) => d && { ...d, comments: [...d.comments, c] });
      setText('');
    } catch (err) {
      setCommentError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeComment(c: Comment) {
    if (!window.confirm(c.is_mine ? 'Delete your comment?' : `Remove this comment by ${c.author_name}?`)) return;
    try {
      await api(`/comments/${c.id}`, { method: 'DELETE' });
      setData((d) => d && { ...d, comments: d.comments.filter((x) => x.id !== c.id) });
    } catch (err) {
      setCommentError(errorMessage(err));
    }
  }

  if (error) {
    return (
      <div className="space-y-3">
        <Alert tone="warn" title="Post not available">
          {error} {!session && 'It may be for residents only: log in to see it.'}
        </Alert>
        <Link to="/" className="btn-secondary">Back to announcements</Link>
      </div>
    );
  }
  if (!data) return <Spinner />;
  const { post } = data;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/" className="text-sm font-semibold text-brand underline">← All announcements</Link>
      <article className={`card ${post.category === 'emergency' ? 'border-2 border-danger' : ''}`}>
        <PostMeta post={post} />
        <h1 className="mt-2 text-2xl font-bold">{post.title}</h1>
        <p className="text-sm text-muted">{formatDateTime(post.publish_at)}</p>
        <div className="mt-3"><RichText text={post.body} /></div>
        <Attachments post={post} />
        <PostReads postId={post.id} canManage={post.can_manage} />
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          {post.can_manage && <Link to={`/admin/posts/${post.id}/edit`} className="btn-secondary">Edit post</Link>}
          {!post.can_manage && me?.profile?.status === 'verified' && <ReportButton type="post" id={post.id} className="ml-auto" />}
        </div>
      </article>

      <section id="comments" aria-labelledby="comments-title" className="card space-y-4">
        <h2 id="comments-title" className="text-lg font-semibold">Comments</h2>
        {!post.comments_enabled && <p className="text-muted">Comments are turned off for this post.</p>}
        {!session && post.comments_enabled && (
          <p className="text-muted"><Link to="/login" className="text-brand underline">Log in</Link> to read and write comments.</p>
        )}
        {session && data.comments.length === 0 && post.comments_enabled && <p className="text-muted">No comments yet.</p>}
        <ul className="space-y-3">
          {data.comments.map((c) => (
            <li key={c.id} className="rounded-lg bg-canvas px-4 py-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold">{c.author_name}</span>
                <time className="text-muted" dateTime={c.created_at} title={formatDateTime(c.created_at)}>{timeAgo(c.created_at)}</time>
                <span className="ml-auto flex">
                  {!c.is_mine && <ReportButton type="comment" id={c.id} />}
                  {c.can_delete && (
                    <button className="min-h-11 px-2 text-sm text-danger underline" onClick={() => removeComment(c)}>
                      {c.is_mine ? 'Delete' : 'Remove'}
                    </button>
                  )}
                </span>
              </div>
              <RichText text={c.body} />
            </li>
          ))}
        </ul>
        {commentError && <Alert tone="danger">{commentError}</Alert>}
        {data.can_comment ? (
          <form onSubmit={addComment} className="space-y-2">
            <label htmlFor="new-comment" className="field-label">Write a comment</label>
            <textarea id="new-comment" rows={3} maxLength={2000} className="field-input" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn-primary" disabled={busy || !text.trim()}>{busy ? 'Posting…' : 'Post comment'}</button>
          </form>
        ) : (
          session && post.comments_enabled && me?.profile?.status !== 'verified' && (
            <p className="text-sm text-muted">You can comment once your account is verified.</p>
          )
        )}
      </section>
    </div>
  );
}
