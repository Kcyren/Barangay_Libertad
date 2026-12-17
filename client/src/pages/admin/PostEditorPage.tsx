import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { fitPhoto } from '../../lib/image';
import { fileSize } from '../../lib/age';
import { CATEGORY_LABELS, type Attachment, type Post, type PostAudience, type PostCategory } from '../../lib/types';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type FeedOption = { id: string; name: string; slug: string; is_barangay_wide: boolean; can_post: boolean };

const AUDIENCES: { value: PostAudience; label: string; hint: string }[] = [
  { value: 'public', label: 'Public', hint: 'Everyone, including people who are not logged in' },
  { value: 'residents', label: 'Residents only', hint: 'Verified residents and officials' },
  { value: 'officials', label: 'Officials only', hint: 'Members of the four groups and admins' },
  { value: 'youth', label: 'Youth', hint: 'Verified residents in the youth age range' },
  { value: 'parents', label: 'Parents and guardians', hint: 'Residents confirmed as parents or guardians' },
  { value: 'seniors', label: 'Senior citizens', hint: 'Verified residents in the senior age range' },
  { value: 'purok', label: 'One purok', hint: 'Verified residents of the purok you choose' },
  { value: 'program', label: 'Program beneficiaries', hint: 'Only tagged beneficiaries, such as 4Ps' },
];

const MAX_FILES = 20;
// Hosting accepts about 4.5 MB per upload, so files go up in batches below this size.
const BATCH_BYTES = 3.5 * 1024 * 1024;
const MAX_PDF = 4 * 1024 * 1024;

/** ISO time to the value a datetime-local input expects, in the device's time zone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : '');

export function PostEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { bootstrap } = useAuth();
  const [feeds, setFeeds] = useState<FeedOption[] | null>(null);
  const [post, setPost] = useState<Post | null>(null);
  const [loadError, setLoadError] = useState('');

  const [feedId, setFeedId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<PostCategory>('announcement');
  const [audience, setAudience] = useState<PostAudience>('public');
  const [purokId, setPurokId] = useState('');
  const [programId, setProgramId] = useState('');
  const [forAll, setForAll] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [comments, setComments] = useState(true);
  const [publishAt, setPublishAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [kept, setKept] = useState<Attachment[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<FeedOption[]>('/feeds')
      .then((all) => {
        const mine = all.filter((f) => f.can_post);
        setFeeds(mine);
        if (!id && mine[0]) setFeedId(mine[0].id);
      })
      .catch((e) => setLoadError(errorMessage(e)));
    if (id) {
      api<{ post: Post }>(`/posts/${id}`)
        .then(({ post: p }) => {
          setPost(p);
          setFeedId(p.feed?.id ?? '');
          setTitle(p.title);
          setBody(p.body);
          setCategory(p.category);
          setAudience(p.audience);
          setPurokId(p.audience_purok_id ?? '');
          setProgramId(p.audience_program_id ?? '');
          setForAll(p.for_all_barangay);
          setPinned(p.is_pinned);
          setComments(p.comments_enabled);
          setPublishAt(new Date(p.publish_at) > new Date() ? toLocalInput(p.publish_at) : '');
          setExpiresAt(toLocalInput(p.expires_at));
          setKept(p.attachments);
        })
        .catch((e) => setLoadError(errorMessage(e)));
    }
  }, [id]);

  if (loadError) return <Alert tone="danger">{loadError}</Alert>;
  if (!feeds || !bootstrap || (id && !post)) return <Spinner />;
  if (feeds.length === 0) return <Alert tone="warn">You cannot post to any feed.</Alert>;

  const feed = feeds.find((f) => f.id === feedId);
  const isScheduledOrNew = !post || new Date(post.publish_at) > new Date();
  const totalFiles = kept.length + files.length;

  function addFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    const bad = incoming.find((f) => !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type));
    if (bad) return setError(`"${bad.name}" is not a JPG, PNG, WebP or PDF file.`);
    const tooBig = incoming.find((f) => f.type === 'application/pdf' && f.size > MAX_PDF);
    if (tooBig) return setError(`"${tooBig.name}" is larger than 4 MB. Make the PDF smaller first.`);
    if (totalFiles + incoming.length > MAX_FILES) return setError(`A post can have at most ${MAX_FILES} attachments.`);
    setError('');
    setFiles((f) => [...f, ...incoming]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('feed_id', feedId);
      form.set('title', title);
      form.set('body', body);
      form.set('category', category);
      form.set('audience', audience);
      if (audience === 'purok') form.set('audience_purok_id', purokId);
      if (audience === 'program') form.set('audience_program_id', programId);
      form.set('for_all_barangay', String(forAll));
      form.set('is_pinned', String(pinned));
      form.set('comments_enabled', String(comments));
      if (isScheduledOrNew && publishAt) form.set('publish_at', fromLocalInput(publishAt));
      if (expiresAt) form.set('expires_at', fromLocalInput(expiresAt));
      if (removed.length) form.set('remove_attachments', removed.join(','));
      // Photos are shrunk on the phone so they upload on slow connections.
      setProgress(files.length ? 'Preparing photos…' : '');
      const ready: { blob: Blob; name: string }[] = [];
      for (const file of files) {
        if (file.type.startsWith('image/')) ready.push({ blob: await fitPhoto(file), name: file.name.replace(/\.[^.]+$/, '.jpg') });
        else ready.push({ blob: file, name: file.name });
      }
      const batches: { blob: Blob; name: string }[][] = [];
      for (const item of ready) {
        const last = batches.at(-1);
        if (last && last.reduce((n, x) => n + x.blob.size, 0) + item.blob.size <= BATCH_BYTES) last.push(item);
        else batches.push([item]);
      }
      for (const item of batches[0] ?? []) form.append('attachments', item.blob, item.name);
      setProgress(batches.length > 1 ? `Uploading 1 of ${batches.length}…` : files.length ? 'Uploading…' : '');
      const saved = await api<Post>(id ? `/posts/${id}` : '/posts', { method: id ? 'PATCH' : 'POST', form });
      for (let i = 1; i < batches.length; i++) {
        setProgress(`Uploading ${i + 1} of ${batches.length}…`);
        const more = new FormData();
        for (const item of batches[i]!) more.append('attachments', item.blob, item.name);
        await api(`/posts/${saved.id}/attachments`, { method: 'POST', form: more });
      }
      navigate(`/posts/${saved.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function remove() {
    const reason = window.prompt('Remove this post? It disappears for everyone, but the Super Admin can still review it.\n\nReason (optional):');
    if (reason === null) return;
    try {
      await api(`/posts/${id}`, { method: 'DELETE', json: { reason } });
      navigate('/admin/posts');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={id ? 'Edit post' : 'New post'} actions={<Link to="/admin/posts" className="btn-secondary">All my posts</Link>} />
      <form onSubmit={submit} className="space-y-5">
        {error && <Alert tone="danger">{error}</Alert>}

        <section className="card space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="feed" className="field-label">Feed</label>
              <select id="feed" className="field-input" value={feedId} onChange={(e) => setFeedId(e.target.value)}>
                {feeds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="category" className="field-label">Category</label>
              <select id="category" className="field-input" value={category} onChange={(e) => setCategory(e.target.value as PostCategory)}>
                {(Object.keys(CATEGORY_LABELS) as PostCategory[]).map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="title" className="field-label">Title</label>
            <input id="title" required minLength={3} maxLength={150} className="field-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label htmlFor="body" className="field-label">Message</label>
            <textarea id="body" required rows={8} maxLength={10000} className="field-input" value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
        </section>

        <section className="card space-y-3">
          <h2 className="text-lg font-semibold">Attachments</h2>
          <p className="text-sm text-muted">Up to {MAX_FILES} photos or PDF files (PDF up to 4 MB). Photos are made smaller automatically.</p>
          {(kept.length > 0 || files.length > 0) && (
            <ul className="space-y-2">
              {kept.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                  <span className="truncate">{a.file_name} <span className="text-sm text-muted">({fileSize(a.size_bytes)})</span></span>
                  <button type="button" className="min-h-11 px-2 text-sm text-danger underline" onClick={() => { setKept((k) => k.filter((x) => x.id !== a.id)); setRemoved((r) => [...r, a.id]); }}>
                    Remove
                  </button>
                </li>
              ))}
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-line px-3 py-2">
                  <span className="truncate">{f.name} <span className="text-sm text-muted">(new, {fileSize(f.size)})</span></span>
                  <button type="button" className="min-h-11 px-2 text-sm text-danger underline" onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          {totalFiles < MAX_FILES && (
            <label className="btn-secondary cursor-pointer">
              Add photos or PDF
              <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            </label>
          )}
        </section>

        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Who can see it</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {AUDIENCES.map((a) => (
              <label key={a.value} className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 ${audience === a.value ? 'border-brand bg-brand-soft' : 'border-line'}`}>
                <input type="radio" name="audience" className="mt-1 h-5 w-5" checked={audience === a.value} onChange={() => setAudience(a.value)} />
                <span>
                  <span className="block font-semibold">{a.label}</span>
                  <span className="block text-sm text-muted">{a.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {audience === 'purok' && (
            <div>
              <label htmlFor="purok" className="field-label">Purok</label>
              <select id="purok" required className="field-input" value={purokId} onChange={(e) => setPurokId(e.target.value)}>
                <option value="">Choose…</option>
                {bootstrap.puroks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          {audience === 'program' && (
            <div>
              <label htmlFor="program" className="field-label">Program</label>
              <select id="program" required className="field-input" value={programId} onChange={(e) => setProgramId(e.target.value)}>
                <option value="">Choose…</option>
                {bootstrap.programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <p className="mt-1 text-sm text-muted">
                Only tagged beneficiaries see this post. Don't list names or beneficiary numbers in the message: each beneficiary sees their own number under Settings.
              </p>
            </div>
          )}
          {feed && !feed.is_barangay_wide && (
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5" checked={forAll} onChange={(e) => setForAll(e.target.checked)} />
              <span>Also show on the All-Barangay home feed</span>
            </label>
          )}
        </section>

        <section className="card space-y-4">
          <h2 className="text-lg font-semibold">Options</h2>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="h-5 w-5" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
            <span>Pin to the top of the feed</span>
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="h-5 w-5" checked={comments} onChange={(e) => setComments(e.target.checked)} />
            <span>Allow comments</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            {isScheduledOrNew && (
              <div>
                <label htmlFor="publish" className="field-label">Post later (optional)</label>
                <input id="publish" type="datetime-local" className="field-input" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} />
                <p className="mt-1 text-xs text-muted">Leave empty to post now.</p>
              </div>
            )}
            <div>
              <label htmlFor="expires" className="field-label">Remove from feeds after (optional)</label>
              <input id="expires" type="datetime-local" className="field-input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
              <p className="mt-1 text-xs text-muted">For example, after the event ends.</p>
            </div>
          </div>
        </section>

        <div className="flex flex-wrap gap-3">
          <button className="btn-primary" disabled={busy}>
            {busy ? progress || 'Saving…' : id ? 'Save changes' : publishAt ? 'Schedule post' : 'Post now'}
          </button>
          {id && <button type="button" className="btn-danger" disabled={busy} onClick={remove}>Remove post</button>}
        </div>
      </form>
    </div>
  );
}
