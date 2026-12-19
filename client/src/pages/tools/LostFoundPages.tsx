import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field } from '../../components/services';

type Photo = { url: string; similar: boolean };
type Post = {
  id: string;
  kind: 'lost' | 'found';
  category: 'item' | 'pet' | 'id_card' | 'document' | 'other';
  title: string;
  description: string;
  location: string | null;
  happened_on: string | null;
  contact_note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'resolved';
  review_note: string | null;
  created_at: string;
  photo_url: string | null;
  photos?: Photo[];
  match_ids?: string[];
  matches?: Post[];
  mine?: boolean;
  poster?: { full_name: string; phone: string | null } | null;
};
type Board = { posts: Post[]; mine: Post[]; match_posts?: Post[]; can_review: boolean };

const CATS: { key: Post['category']; en: string; fil: string; icon: string }[] = [
  { key: 'item', en: 'Item', fil: 'Gamit', icon: '🎒' },
  { key: 'pet', en: 'Pet', fil: 'Alaga', icon: '🐾' },
  { key: 'id_card', en: 'ID card', fil: 'ID', icon: '🪪' },
  { key: 'document', en: 'Document', fil: 'Dokumento', icon: '📄' },
  { key: 'other', en: 'Other', fil: 'Iba pa', icon: '📦' },
];
const MAX_PHOTOS = 4;

/** Big photo with small ones under it; a "similar picture" label so nobody mistakes it for the real item. */
function Gallery({ p }: { p: Post }) {
  const { t } = useLang();
  const photos = p.photos?.length ? p.photos : p.photo_url ? [{ url: p.photo_url, similar: false }] : [];
  const [i, setI] = useState(0);
  const cat = CATS.find((c) => c.key === p.category);
  if (!photos.length) return <div aria-hidden className="grid aspect-[4/3] w-full place-items-center rounded-xl bg-canvas text-5xl">{cat?.icon}</div>;
  const cur = photos[Math.min(i, photos.length - 1)]!;
  return (
    <div className="space-y-1.5">
      <a href={cur.url} target="_blank" rel="noreferrer" className="relative block" aria-label={t('Open the photo full size', 'Buksan ang buong litrato')}>
        <img src={cur.url} alt={p.title} loading="lazy" className="aspect-[4/3] w-full rounded-xl bg-canvas object-cover" />
        <span className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[11px] font-bold shadow ${cur.similar ? 'bg-gold text-white' : 'bg-white/90 text-ink'}`}>
          {cur.similar ? t('Similar picture only', 'Kahawig na larawan lang') : t('Actual item', 'Mismong gamit')}
        </span>
      </a>
      {photos.length > 1 && (
        <div className="flex gap-1.5">
          {photos.map((ph, j) => (
            <button key={ph.url} type="button" onClick={() => setI(j)} aria-label={t(`Photo ${j + 1}`, `Litrato ${j + 1}`)} aria-pressed={j === i} className={`h-12 w-12 overflow-hidden rounded-lg border-2 ${j === i ? 'border-brand' : 'border-transparent'}`}>
              <img src={ph.url} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PostCard({ p, onResolve, onDelete, matches, onShowMatches }: { p: Post; onResolve?: () => void; onDelete?: () => void; matches?: number; onShowMatches?: () => void }) {
  const { t } = useLang();
  const cat = CATS.find((c) => c.key === p.category);
  const lost = p.kind === 'lost';
  return (
    <article id={`lf-${p.id}`} className={`card flex h-full scroll-mt-28 flex-col gap-3 ${p.status === 'resolved' ? 'opacity-75' : ''}`}>
      <Gallery p={p} />
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${lost ? 'bg-danger-soft text-danger' : 'bg-ok-soft text-ok'}`}>{lost ? t('LOST', 'NAWAWALA') : t('FOUND', 'NAPULOT')}</span>
        <span className="rounded-full bg-canvas px-2.5 py-0.5 text-xs font-semibold text-muted">{cat?.icon} {cat ? t(cat.en, cat.fil) : ''}</span>
        {p.status === 'resolved' && <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold text-white">{lost ? t('Found!', 'Nahanap na!') : t('Returned to owner', 'Naibalik na sa may-ari')}</span>}
      </div>
      <div>
        <h3 className="font-semibold text-ink">{p.title}</h3>
        {p.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{p.description}</p>}
      </div>
      <dl className="mt-auto space-y-0.5 text-sm">
        {p.location && <div><dt className="inline font-semibold">{t('Where', 'Saan')}: </dt><dd className="inline">{p.location}</dd></div>}
        {p.happened_on && <div><dt className="inline font-semibold">{t('When', 'Kailan')}: </dt><dd className="inline">{formatDate(p.happened_on)}</dd></div>}
        {p.contact_note && <div><dt className="inline font-semibold">{t('Contact', 'Makipag-ugnayan')}: </dt><dd className="inline">{p.contact_note}</dd></div>}
        <div className="text-xs text-muted">{t('Posted', 'Nai-post')} {formatDateTime(p.created_at)}</div>
      </dl>
      {!!matches && onShowMatches && (
        <button type="button" onClick={onShowMatches} className="rounded-xl border border-gold/50 bg-gold-soft px-3 py-2 text-left text-sm font-semibold text-gold-ink transition hover:border-gold">
          🔎 {matches === 1 ? t('1 possible match', '1 posibleng tugma') : t(`${matches} possible matches`, `${matches} posibleng tugma`)} →
        </button>
      )}
      {(onResolve || onDelete) && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {onResolve && p.status === 'approved' && <button className="btn-primary text-sm" onClick={onResolve}>{lost ? t('I found it', 'Nahanap ko na') : t('Owner got it back', 'Nakuha na ng may-ari')}</button>}
          {onDelete && <button className="btn-secondary text-sm text-danger" onClick={onDelete}>{t('Delete', 'Burahin')}</button>}
        </div>
      )}
    </article>
  );
}

/** Pick up to 4 photos; for each, say if it is the actual item or only looks like it. */
function PhotoChooser({ files, similar, onChange, kind }: { files: File[]; similar: (boolean | null)[]; onChange: (f: File[], s: (boolean | null)[]) => void; kind: 'lost' | 'found' }) {
  const { t } = useLang();
  const [error, setError] = useState('');
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  function add(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    const bad = incoming.find((f) => !/^image\/(jpeg|png|webp)$/.test(f.type));
    if (bad) return setError(t(`"${bad.name}" is not a JPG, PNG or WebP picture.`, `Ang "${bad.name}" ay hindi JPG, PNG o WebP na larawan.`));
    if (files.length + incoming.length > MAX_PHOTOS) return setError(t(`At most ${MAX_PHOTOS} pictures.`, `Hanggang ${MAX_PHOTOS} larawan lang.`));
    setError('');
    // Found items are photographed on the spot; for lost items the person must say which it is.
    onChange([...files, ...incoming], [...similar, ...incoming.map(() => (kind === 'found' ? false : null))]);
  }
  return (
    <div className="space-y-2">
      <p className="field-label">{t('Photos (up to 4, optional but very helpful)', 'Mga litrato (hanggang 4, hindi kailangan pero malaking tulong)')}</p>
      <p className="text-sm text-muted">
        {kind === 'lost'
          ? t('Add a photo of the actual item if you have one (an old photo is fine). No photo? Add a picture of one that looks the same, like the same phone model, bag or breed of dog from the internet, and mark it "Similar only".', 'Maglagay ng litrato ng mismong gamit kung mayroon (puwede ang lumang litrato). Walang litrato? Maglagay ng larawan ng kamukha nito, gaya ng parehong modelo ng cellphone, bag o lahi ng aso mula sa internet, at markahan ng "Kahawig lang".')
          : t('Take a photo of what you found. For IDs and documents, cover the ID number and address first.', 'Kunan ng litrato ang napulot mo. Para sa ID at dokumento, takpan muna ang numero at tirahan.')}
      </p>
      <ul className="flex flex-wrap gap-3">
        {previews.map((u, i) => (
          <li key={u} className="w-36 space-y-1">
            <div className="relative aspect-square overflow-hidden rounded-lg border border-line">
              <img src={u} alt="" className="h-full w-full object-cover" />
              <button type="button" aria-label={t('Remove picture', 'Alisin ang larawan')} className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs font-bold text-white" onClick={() => onChange(files.filter((_, j) => j !== i), similar.filter((_, j) => j !== i))}>×</button>
            </div>
            {similar[i] === null && <p className="text-[11px] font-bold text-danger">{t('Choose one:', 'Pumili ng isa:')}</p>}
            <div role="radiogroup" aria-label={t(`What photo ${i + 1} shows`, `Ano ang nasa litrato ${i + 1}`)} className="grid grid-cols-2 gap-1 text-[11px] font-semibold">
              {[false, true].map((s) => (
                <button key={String(s)} type="button" role="radio" aria-checked={similar[i] === s} onClick={() => onChange(files, similar.map((x, j) => (j === i ? s : x)))} className={`rounded-md border px-1 py-1 leading-tight ${similar[i] === s ? 'border-brand bg-brand text-white' : 'border-line bg-white text-muted'}`}>
                  {s ? t('Similar only', 'Kahawig lang') : t('Actual item', 'Mismong gamit')}
                </button>
              ))}
            </div>
          </li>
        ))}
        {files.length < MAX_PHOTOS && (
          <li className="flex gap-2">
            <label className="flex aspect-square w-28 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line text-center text-xs font-semibold text-muted hover:border-brand hover:text-brand">
              <span className="text-2xl leading-none">🖼️</span>
              {t('Choose pictures', 'Pumili ng larawan')}
              <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
            </label>
            <label className="flex aspect-square w-28 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line text-center text-xs font-semibold text-muted hover:border-brand hover:text-brand sm:hidden">
              <span className="text-2xl leading-none">📷</span>
              {t('Take a photo', 'Kumuha ng litrato')}
              <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
            </label>
          </li>
        )}
      </ul>
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
    </div>
  );
}

export function LostFoundPage() {
  const { me } = useAuth();
  const { t } = useLang();
  const [kind, setKind] = useState<'' | 'lost' | 'found'>('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newKind, setNewKind] = useState<'lost' | 'found'>('lost');
  const [files, setFiles] = useState<File[]>([]);
  const [similar, setSimilar] = useState<(boolean | null)[]>([]);
  const [showFor, setShowFor] = useState<Post | null>(null);
  const verified = me?.profile?.status === 'verified';

  const load = useCallback(() => {
    api<Board>(`/lost-found${kind ? `?kind=${kind}` : ''}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [kind]);
  useEffect(load, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (similar.some((s) => s === null)) return setError(t('For each photo, choose "Actual item" or "Similar only".', 'Sa bawat litrato, piliin ang "Mismong gamit" o "Kahawig lang".'));
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    form.set('kind', newKind);

    files.forEach((f) => form.append('photos', f));
    form.set('similar', similar.map((s) => (s ? '1' : '0')).join(','));
    setBusy(true);
    setError('');
    try {
      await api('/lost-found', { method: 'POST', form });
      formEl.reset();
      setFiles([]);
      setSimilar([]);
      setOpen(false);
      setMsg(t('Sent. The barangay checks each post first; you will get a notification when it is up, and again if it looks like another post.', 'Naipadala. Sinusuri muna ng barangay ang bawat post; aabisuhan ka kapag nai-post na, at kapag may kahawig itong ibang post.'));
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
    setBusy(false);
  }
  async function resolve(id: string) {
    await api(`/lost-found/${id}/resolve`, { method: 'POST' }).catch((x) => setError(errorMessage(x)));
    load();
  }
  async function remove(id: string) {
    if (!window.confirm(t('Delete this post?', 'Burahin ang post na ito?'))) return;
    await api(`/lost-found/${id}`, { method: 'DELETE' }).catch((x) => setError(errorMessage(x)));
    load();
  }

  const byId = useMemo(() => new Map([...(data?.match_posts ?? []), ...(data?.posts ?? [])].map((p) => [p.id, p])), [data]);
  const matchesOf = (p: Post) => (p.match_ids ?? []).map((id) => byId.get(id)).filter((x): x is Post => !!x);
  const myOpen = (data?.mine ?? []).filter((p) => p.status !== 'resolved');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (data?.posts ?? []).filter((p) => !words.length || words.every((w) => `${p.title} ${p.description} ${p.location ?? ''}`.toLowerCase().includes(w)));

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Lost and found', 'Nawawala at napulot')}
        subtitle={t('Lost something, or found something that is not yours? Post it here so neighbors can help. We also look for posts that may match yours.', 'May nawala, o may napulot na hindi sa iyo? I-post dito para makatulong ang mga kapitbahay. Hinahanap din namin ang mga post na posibleng tugma sa iyo.')}
        actions={
          <div className="flex flex-wrap gap-2">
            {data?.can_review && <Link to="/admin/lost-found" className="btn-secondary">{t('Check new posts', 'Suriin ang bagong post')}</Link>}
            {verified && <button className="btn-primary" onClick={() => setOpen((x) => !x)}>{open ? t('Close', 'Isara') : t('Post lost or found', 'Mag-post')}</button>}
          </div>
        }
      />
      {msg && <Alert tone="ok">{msg}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!me && <Alert tone="info">{t('Sign in with a verified account to post.', 'Mag-sign in gamit ang verified na account para makapag-post.')}</Alert>}

      {open && (
        <form onSubmit={submit} className="card space-y-4">
          <div className="flex gap-2">
            <button type="button" className={newKind === 'lost' ? 'btn-primary' : 'btn-secondary'} onClick={() => setNewKind('lost')}>{t('I lost something', 'May nawala sa akin')}</button>
            <button type="button" className={newKind === 'found' ? 'btn-primary' : 'btn-secondary'} onClick={() => setNewKind('found')}>{t('I found something', 'May napulot ako')}</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="lf-cat" label={t('What kind', 'Anong uri')}>
              <select id="lf-cat" name="category" className="field-input">{CATS.map((c) => <option key={c.key} value={c.key}>{c.icon} {t(c.en, c.fil)}</option>)}</select>
            </Field>
            <Field id="lf-title" label={t('Short title', 'Maikling pamagat')} hint={t('Name the color, brand and kind, e.g. "Black Samsung phone". This helps us find a match.', 'Sabihin ang kulay, tatak at uri, hal. "Itim na Samsung na cellphone". Makakatulong ito sa paghahanap ng tugma.')}>
              <input id="lf-title" name="title" required minLength={3} maxLength={120} className="field-input" placeholder={t('e.g. Black wallet, brown dog named Bantay', 'hal. Itim na pitaka, kayumangging aso na si Bantay')} />
            </Field>
            <div className="sm:col-span-2">
              <Field id="lf-desc" label={t('Details', 'Detalye')} hint={newKind === 'found' ? t('Do not give every detail. Ask the owner to describe it so you know it is really theirs.', 'Huwag ibigay ang lahat ng detalye. Hilingin sa may-ari na ilarawan ito para matiyak na kanya talaga.') : t('Size, marks, stickers, what was inside, collar color…', 'Laki, marka, sticker, ano ang laman, kulay ng kwelyo…')}>
                <textarea id="lf-desc" name="description" rows={3} maxLength={1500} className="field-input" />
              </Field>
            </div>
            <Field id="lf-where" label={t('Where (optional)', 'Saan (hindi kailangan)')}><input id="lf-where" name="location" maxLength={160} className="field-input" placeholder={t('e.g. near the covered court, Purok 3', 'hal. malapit sa covered court, Purok 3')} /></Field>
            <Field id="lf-when" label={t('When (optional)', 'Kailan (hindi kailangan)')}><input id="lf-when" name="happened_on" type="date" max={new Date().toISOString().slice(0, 10)} className="field-input" /></Field>
            <div className="sm:col-span-2">
              <Field id="lf-contact" label={t('How to reach you (optional)', 'Paano ka makokontak (hindi kailangan)')} hint={t('Shown to everyone. You can write "message me at the barangay hall" instead of a number.', 'Makikita ng lahat. Puwedeng isulat ang "hanapin ako sa barangay hall" sa halip na numero.')}>
                <input id="lf-contact" name="contact_note" maxLength={200} className="field-input" />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <PhotoChooser files={files} similar={similar} kind={newKind} onChange={(f, s) => { setFiles(f); setSimilar(s); }} />
            </div>
          </div>
          <button className="btn-primary" disabled={busy}>{busy ? t('Sending…', 'Ipinapadala…') : t('Send for checking', 'Ipadala para masuri')}</button>
        </form>
      )}

      {myOpen.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">{t('My posts', 'Aking mga post')}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {myOpen.map((p) => (
              <li key={p.id} className="space-y-1">
                {p.status === 'pending' && <p className="text-xs font-bold text-warn">{t('Waiting for the barangay to check', 'Hinihintay ang pagsusuri ng barangay')}</p>}
                {p.status === 'rejected' && <p className="text-xs font-bold text-danger">{t('Not posted', 'Hindi nai-post')}: {p.review_note}</p>}
                <PostCard p={p} onResolve={() => resolve(p.id)} onDelete={() => remove(p.id)} matches={matchesOf(p).length} onShowMatches={() => setShowFor(p)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {showFor && (
        <section className="card space-y-3 border-gold/50" aria-labelledby="lf-match-title">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="lf-match-title" className="text-lg font-semibold">🔎 {t('Possible matches for', 'Posibleng tugma para sa')} “{showFor.title}”</h2>
              <p className="text-sm text-muted">{t('Picked by kind, words, place and date. Look at the photos and details; if one looks right, contact the poster or go to the barangay hall. Always ask the other person to describe the item before handing it over.', 'Pinili ayon sa uri, salita, lugar at petsa. Tingnan ang litrato at detalye; kung mukhang tama, kontakin ang nag-post o pumunta sa barangay hall. Laging ipalarawan muna ang gamit bago ibigay.')}</p>
            </div>
            <button type="button" className="btn-secondary" onClick={() => setShowFor(null)}>{t('Close', 'Isara')}</button>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {matchesOf(showFor).map((m) => <li key={m.id}><PostCard p={m} /></li>)}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {([['', t('All', 'Lahat')], ['lost', t('Lost', 'Nawawala')], ['found', t('Found', 'Napulot')]] as const).map(([k, l]) => (
          <button key={k || 'all'} className={kind === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind(k)}>{l}</button>
        ))}
        <label htmlFor="lf-q" className="sr-only">{t('Search the board', 'Maghanap sa board')}</label>
        <input id="lf-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} className="field-input ml-auto w-full sm:w-72" placeholder={t('Search: wallet, black, Purok 3…', 'Maghanap: pitaka, itim, Purok 3…')} />
      </div>
      {!data ? <Spinner /> : shown.length === 0 ? <p className="card text-muted">{q ? t('Nothing matches your search.', 'Walang tugma sa hinanap mo.') : t('Nothing posted right now.', 'Walang naka-post ngayon.')}</p> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((p) => (
            <li key={p.id}>
              <PostCard p={p} onResolve={p.mine ? () => resolve(p.id) : undefined} matches={matchesOf(p).length} onShowMatches={() => { setShowFor(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LostFoundAdminPage() {
  const { t } = useLang();
  const [list, setList] = useState<Post[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api<Post[]>('/manage/lost-found').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function review(id: string, approve: boolean) {
    const note = approve ? undefined : window.prompt(t('Why is it not posted? The resident will see this.', 'Bakit hindi nai-post? Makikita ito ng residente.')) ?? '';
    if (!approve && !note) return;
    try {
      await api(`/manage/lost-found/${id}/review`, { method: 'POST', json: { approve, note } });
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader title={t('Lost and found: new posts', 'Nawawala at napulot: bagong post')} subtitle={t('Check each post before it shows to everyone. Decline posts with private details (full ID numbers, addresses) or that look fake. When you approve, the poster and anyone with a matching post are told.', 'Suriin ang bawat post bago makita ng lahat. Tanggihan ang may pribadong detalye (buong numero ng ID, tirahan) o mukhang peke. Kapag inaprubahan, aabisuhan ang nag-post at ang may katugmang post.')} actions={<Link to="/community/lost-found" className="btn-secondary">{t('Public board', 'Pampublikong board')}</Link>} />
      {error && <Alert tone="danger">{error}</Alert>}
      {!list ? <Spinner /> : list.length === 0 ? <p className="card text-muted">{t('No new posts to check.', 'Walang bagong post na susuriin.')}</p> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => (
            <li key={p.id} className="space-y-2">
              <PostCard p={p} />
              <p className="text-xs text-muted">{t('Posted by', 'Nai-post ni')} {p.poster?.full_name}{p.poster?.phone ? ` · ${p.poster.phone}` : ''}</p>
              {!!p.matches?.length && (
                <div className="rounded-xl border border-gold/50 bg-gold-soft p-2 text-sm">
                  <p className="font-semibold text-gold-ink">🔎 {t('May match a post already on the board:', 'Posibleng tugma sa post na nasa board na:')}</p>
                  <ul className="mt-1 space-y-1">
                    {p.matches.map((m) => (
                      <li key={m.id} className="flex items-center gap-2">
                        {m.photo_url && <img src={m.photo_url} alt="" className="h-9 w-9 rounded object-cover" />}
                        <span><b>{m.kind === 'lost' ? t('Lost', 'Nawawala') : t('Found', 'Napulot')}:</b> {m.title}{m.location ? ` · ${m.location}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex gap-2">
                <button className="btn-primary" onClick={() => review(p.id, true)}>{t('Approve', 'Aprubahan')}</button>
                <button className="btn-secondary text-danger" onClick={() => review(p.id, false)}>{t('Decline', 'Tanggihan')}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
