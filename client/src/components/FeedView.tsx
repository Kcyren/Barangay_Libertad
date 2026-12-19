import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { CATEGORY_LABELS, type Post, type PostCategory } from '../lib/types';
import { PostCard } from './PostCard';
import { Alert, Spinner } from './ui';

type Page = { pinned: Post[]; posts: Post[]; next_before: string | null };

/** All-Barangay home feed with filter tabs for each office feed and each category. */
export function FeedView({ hideTitle = false }: { hideTitle?: boolean } = {}) {
  const { bootstrap, session, me } = useAuth();
  const [params, setParams] = useSearchParams();
  const scope = params.get('feed') ?? 'home';
  const category = (params.get('category') as PostCategory | null) ?? null;

  const [pinned, setPinned] = useState<Post[]>([]);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const query = useCallback(
    (before?: string) => {
      const q = new URLSearchParams({ scope });
      if (category) q.set('category', category);
      if (before) q.set('before', before);
      return api<Page>(`/posts?${q}`);
    },
    [scope, category],
  );

  useEffect(() => {
    let live = true;
    setPosts(null);
    setError('');
    query()
      .then((page) => {
        if (!live) return;
        setPinned(page.pinned);
        setPosts(page.posts);
        setNextBefore(page.next_before);
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
    // Reload when the login state changes, since audiences differ.
  }, [query, session?.user.id]);

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    try {
      const page = await query(nextBefore);
      setPosts((list) => [...(list ?? []), ...page.posts]);
      setNextBefore(page.next_before);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }

  const setFilter = (key: 'feed' | 'category', value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const officeFeeds = bootstrap?.feeds.filter((f) => !f.is_barangay_wide) ?? [];
  const pending = me?.profile && me.profile.status !== 'verified';

  return (
    <section aria-labelledby="feed-title" className="space-y-4">
      <h2 id="feed-title" className={hideTitle ? 'sr-only' : 'text-xl font-bold'}>Announcements</h2>

      <div role="tablist" aria-label="Feeds" className="flex gap-1 overflow-x-auto border-b border-line">
        <button role="tab" aria-selected={scope === 'home'} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition ${scope === 'home' ? 'border-[#b99a64] text-ink' : 'border-transparent text-muted hover:text-ink'}`} onClick={() => setFilter('feed', null)}>
          All
        </button>
        {officeFeeds.map((f) => (
          <button key={f.slug} role="tab" aria-selected={scope === f.slug} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition ${scope === f.slug ? 'border-[#b99a64] text-ink' : 'border-transparent text-muted hover:text-ink'}`} onClick={() => setFilter('feed', f.slug)}>
            {f.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Filter by category">
        {(Object.keys(CATEGORY_LABELS) as PostCategory[]).map((c) => (
          <button
            key={c}
            aria-pressed={category === c}
            className={`min-h-9 rounded-full border px-3 text-xs font-semibold transition ${category === c ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface text-[#3b6451] hover:border-[#c3d6cd] hover:bg-brand-soft'}`}
            onClick={() => setFilter('category', category === c ? null : c)}
          >
            {CATEGORY_LABELS[c]}
          </button>
        ))}
      </div>

      {!session && (
        <p className="text-sm text-muted">
          You are seeing public posts. <Link to="/login" className="text-brand underline">Log in</Link> to see posts for residents.
        </p>
      )}
      {pending && <p className="text-sm text-muted">You are seeing public posts until your account is verified.</p>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!posts && !error && <Spinner />}
      {posts && pinned.length === 0 && posts.length === 0 && <p className="card text-muted">No announcements here yet.</p>}

      <div className="space-y-4">
        {pinned.map((p) => <PostCard key={p.id} post={p} />)}
        {posts?.map((p) => <PostCard key={p.id} post={p} />)}
      </div>
      {nextBefore && (
        <div className="text-center">
          <button className="btn-secondary" disabled={loadingMore} onClick={loadMore}>
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </section>
  );
}
