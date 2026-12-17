import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, errorMessage } from '../lib/api';
import { formatDate } from '../lib/age';
import { Alert, Avatar, PageHeader, Spinner, StatusBadge } from '../components/ui';
import { CategoryBadge } from '../components/PostCard';
import type { PostCategory } from '../lib/types';

type Results = {
  posts: { id: string; title: string; excerpt: string; category: PostCategory; feed: string | null; publish_at: string }[];
  officials: { id: string; name: string; position: string; committee: string | null; office: string | null; photo_url: string | null }[];
  residents: { id: string; name: string; status: string; purok: string | null }[] | null;
};

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (q.trim().length < 2) return setResults(null);
    setLoading(true);
    setError('');
    api<Results>(`/search?q=${encodeURIComponent(q.trim())}`)
      .then(setResults)
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false));
  }, [q]);

  const empty = results && !results.posts.length && !results.officials.length && !results.residents?.length;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Search" />
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setParams(input.trim() ? { q: input.trim() } : {});
        }}
      >
        <label htmlFor="q" className="sr-only">Search announcements and officials</label>
        <input id="q" type="search" autoFocus className="field-input" placeholder="Search announcements and officials" value={input} onChange={(e) => setInput(e.target.value)} />
        <button className="btn-primary">Search</button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {loading && <Spinner label="Searching…" />}
      {empty && <p className="text-muted">Nothing found for "{q}".</p>}
      {results && results.posts.length > 0 && (
        <section aria-labelledby="r-posts">
          <h2 id="r-posts" className="mb-2 text-lg font-semibold">Announcements</h2>
          <ul className="space-y-2">
            {results.posts.map((p) => (
              <li key={p.id}>
                <Link to={`/posts/${p.id}`} className="card block hover:bg-brand-soft">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                    <CategoryBadge category={p.category} /> {p.feed} · {formatDate(p.publish_at)}
                  </div>
                  <p className="mt-1 font-semibold">{p.title}</p>
                  <p className="text-sm text-muted">{p.excerpt}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {results && results.officials.length > 0 && (
        <section aria-labelledby="r-officials">
          <h2 id="r-officials" className="mb-2 text-lg font-semibold">Officials</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {results.officials.map((o) => (
              <li key={o.id} className="card flex items-center gap-3">
                <Avatar src={o.photo_url} alt="" size={48} />
                <div>
                  <p className="font-semibold">{o.name}</p>
                  <p className="text-sm">{o.position}{o.committee ? ` · ${o.committee}` : ''}</p>
                  <p className="text-xs text-muted">{o.office}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {results?.residents && results.residents.length > 0 && (
        <section aria-labelledby="r-residents">
          <h2 id="r-residents" className="mb-2 text-lg font-semibold">Residents <span className="text-sm font-normal text-muted">(admins only)</span></h2>
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {results.residents.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 px-4 py-2">
                <span>{r.name} <span className="text-sm text-muted">{r.purok}</span></span>
                <StatusBadge status={r.status} />
              </li>
            ))}
          </ul>
          <Link to="/admin/users" className="mt-2 inline-block text-sm text-brand underline">Open Accounts to manage</Link>
        </section>
      )}
    </div>
  );
}
