import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field } from '../../components/services';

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
  mine?: boolean;
  poster?: { full_name: string; phone: string | null } | null;
};

const CATS: { key: Post['category']; en: string; fil: string; icon: string }[] = [
  { key: 'item', en: 'Item', fil: 'Gamit', icon: '🎒' },
  { key: 'pet', en: 'Pet', fil: 'Alaga', icon: '🐾' },
  { key: 'id_card', en: 'ID card', fil: 'ID', icon: '🪪' },
  { key: 'document', en: 'Document', fil: 'Dokumento', icon: '📄' },
  { key: 'other', en: 'Other', fil: 'Iba pa', icon: '📦' },
];

function PostCard({ p, onResolve, onDelete }: { p: Post; onResolve?: () => void; onDelete?: () => void }) {
  const { t } = useLang();
  const cat = CATS.find((c) => c.key === p.category);
  const lost = p.kind === 'lost';
  return (
    <article className={`card flex h-full flex-col gap-3 ${p.status === 'resolved' ? 'opacity-75' : ''}`}>
      {p.photo_url ? (
        <img src={p.photo_url} alt="" loading="lazy" className="aspect-[4/3] w-full rounded-xl bg-canvas object-cover" />
      ) : (
        <div aria-hidden className="grid aspect-[4/3] w-full place-items-center rounded-xl bg-canvas text-5xl">{cat?.icon}</div>
      )}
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
      {(onResolve || onDelete) && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {onResolve && p.status === 'approved' && <button className="btn-primary text-sm" onClick={onResolve}>{lost ? t('I found it', 'Nahanap ko na') : t('Owner got it back', 'Nakuha na ng may-ari')}</button>}
          {onDelete && <button className="btn-secondary text-sm text-danger" onClick={onDelete}>{t('Delete', 'Burahin')}</button>}
        </div>
      )}
    </article>
  );
}

export function LostFoundPage() {
  const { me } = useAuth();
  const { t } = useLang();
  const [kind, setKind] = useState<'' | 'lost' | 'found'>('');
  const [data, setData] = useState<{ posts: Post[]; mine: Post[]; can_review: boolean } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newKind, setNewKind] = useState<'lost' | 'found'>('lost');
  const verified = me?.profile?.status === 'verified';

  const load = useCallback(() => {
    api<typeof data>(`/lost-found${kind ? `?kind=${kind}` : ''}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [kind]);
  useEffect(load, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    form.set('kind', newKind);
    const file = form.get('photo');
    if (file instanceof File && !file.size) form.delete('photo');
    setBusy(true);
    setError('');
    try {
      await api('/lost-found', { method: 'POST', form });
      formEl.reset();
      setOpen(false);
      setMsg(t('Sent. The barangay checks each post first; you will get a notification when it is up.', 'Naipadala. Sinusuri muna ng barangay ang bawat post; aabisuhan ka kapag nai-post na.'));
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

  const myOpen = (data?.mine ?? []).filter((p) => p.status !== 'resolved');
  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Lost and found', 'Nawawala at napulot')}
        subtitle={t('Lost something, or found something that is not yours? Post it here so neighbors can help.', 'May nawala, o may napulot na hindi sa iyo? I-post dito para makatulong ang mga kapitbahay.')}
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
            <Field id="lf-title" label={t('Short title', 'Maikling pamagat')}>
              <input id="lf-title" name="title" required minLength={3} maxLength={120} className="field-input" placeholder={t('e.g. Black wallet, brown dog named Bantay', 'hal. Itim na pitaka, kayumangging aso na si Bantay')} />
            </Field>
            <div className="sm:col-span-2">
              <Field id="lf-desc" label={t('Details', 'Detalye')} hint={newKind === 'found' ? t('Do not give every detail. Ask the owner to describe it so you know it is really theirs.', 'Huwag ibigay ang lahat ng detalye. Hilingin sa may-ari na ilarawan ito para matiyak na kanya talaga.') : undefined}>
                <textarea id="lf-desc" name="description" rows={3} maxLength={1500} className="field-input" />
              </Field>
            </div>
            <Field id="lf-where" label={t('Where (optional)', 'Saan (hindi kailangan)')}><input id="lf-where" name="location" maxLength={160} className="field-input" placeholder={t('e.g. near the covered court, Purok 3', 'hal. malapit sa covered court, Purok 3')} /></Field>
            <Field id="lf-when" label={t('When (optional)', 'Kailan (hindi kailangan)')}><input id="lf-when" name="happened_on" type="date" max={new Date().toISOString().slice(0, 10)} className="field-input" /></Field>
            <Field id="lf-contact" label={t('How to reach you (optional)', 'Paano ka makokontak (hindi kailangan)')} hint={t('Shown to everyone. You can write "message me at the barangay hall" instead of a number.', 'Makikita ng lahat. Puwedeng isulat ang "hanapin ako sa barangay hall" sa halip na numero.')}>
              <input id="lf-contact" name="contact_note" maxLength={200} className="field-input" />
            </Field>
            <Field id="lf-photo" label={t('Photo (optional)', 'Litrato (hindi kailangan)')} hint={t('For IDs and documents, cover the ID number and address before taking the photo.', 'Para sa ID at dokumento, takpan ang numero at tirahan bago kunan ng litrato.')}>
              <input id="lf-photo" name="photo" type="file" accept="image/*" className="field-input" />
            </Field>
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
                <PostCard p={p} onResolve={() => resolve(p.id)} onDelete={() => remove(p.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {([['', t('All', 'Lahat')], ['lost', t('Lost', 'Nawawala')], ['found', t('Found', 'Napulot')]] as const).map(([k, l]) => (
          <button key={k || 'all'} className={kind === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>
      {!data ? <Spinner /> : data.posts.length === 0 ? <p className="card text-muted">{t('Nothing posted right now.', 'Walang naka-post ngayon.')}</p> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {data.posts.map((p) => <li key={p.id}><PostCard p={p} onResolve={p.mine ? () => resolve(p.id) : undefined} /></li>)}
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
      <PageHeader title={t('Lost and found: new posts', 'Nawawala at napulot: bagong post')} subtitle={t('Check each post before it shows to everyone. Decline posts with private details (full ID numbers, addresses) or that look fake.', 'Suriin ang bawat post bago makita ng lahat. Tanggihan ang may pribadong detalye (buong numero ng ID, tirahan) o mukhang peke.')} actions={<Link to="/community/lost-found" className="btn-secondary">{t('Public board', 'Pampublikong board')}</Link>} />
      {error && <Alert tone="danger">{error}</Alert>}
      {!list ? <Spinner /> : list.length === 0 ? <p className="card text-muted">{t('No new posts to check.', 'Walang bagong post na susuriin.')}</p> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => (
            <li key={p.id} className="space-y-2">
              <PostCard p={p} />
              <p className="text-xs text-muted">{t('Posted by', 'Nai-post ni')} {p.poster?.full_name}{p.poster?.phone ? ` · ${p.poster.phone}` : ''}</p>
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
