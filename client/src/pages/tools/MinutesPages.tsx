import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field } from '../../components/services';

type Resolution = { number: string; title: string };
type Minutes = {
  id: string;
  title: string;
  kind: 'barangay' | 'kk' | 'seminar' | 'session' | 'other';
  assembly_date: string;
  venue: string | null;
  agenda: string | null;
  minutes: string | null;
  officials_present: string[];
  officials_absent: string[];
  resolutions: Resolution[];
  minutes_status?: 'draft' | 'approved';
  approved_at: string | null;
  published?: boolean;
  attendees?: number;
  offices?: { name: string } | null;
};

const KINDS: { key: Minutes['kind']; en: string; fil: string }[] = [
  { key: 'session', en: 'Council session', fil: 'Sesyon ng Sanggunian' },
  { key: 'barangay', en: 'Barangay assembly', fil: 'Barangay assembly' },
  { key: 'kk', en: 'Katipunan ng Kabataan', fil: 'Katipunan ng Kabataan' },
  { key: 'seminar', en: 'Seminar or meeting', fil: 'Seminar o pulong' },
  { key: 'other', en: 'Other', fil: 'Iba pa' },
];

function kindLabel(k: string, t: (en: string, fil: string) => string) {
  const x = KINDS.find((y) => y.key === k);
  return x ? t(x.en, x.fil) : k;
}

function MinutesBody({ m }: { m: Minutes }) {
  const { t } = useLang();
  return (
    <div className="space-y-3 text-sm">
      {(m.officials_present.length > 0 || m.officials_absent.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {m.officials_present.length > 0 && <div><p className="font-semibold">{t('Present', 'Dumalo')}</p><ul className="ml-5 list-disc">{m.officials_present.map((n) => <li key={n}>{n}</li>)}</ul></div>}
          {m.officials_absent.length > 0 && <div><p className="font-semibold">{t('Absent', 'Hindi dumalo')}</p><ul className="ml-5 list-disc">{m.officials_absent.map((n) => <li key={n}>{n}</li>)}</ul></div>}
        </div>
      )}
      {m.agenda && <div><p className="font-semibold">{t('Agenda', 'Adyenda')}</p><p className="whitespace-pre-wrap">{m.agenda}</p></div>}
      {m.minutes && <div><p className="font-semibold">{t('Minutes', 'Katitikan')}</p><p className="whitespace-pre-wrap">{m.minutes}</p></div>}
      {m.resolutions.length > 0 && (
        <div>
          <p className="font-semibold">{t('Resolutions passed', 'Mga resolusyong naipasa')}</p>
          <ul className="mt-1 space-y-1">{m.resolutions.map((r) => <li key={r.number} className="rounded-lg bg-brand-soft px-3 py-1.5"><b>{t('Resolution No.', 'Resolusyon Blg.')} {r.number}</b>: {r.title}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

/** Public: approved minutes the Punong Barangay chose to post. */
export function MinutesPage() {
  const { t } = useLang();
  const [list, setList] = useState<Minutes[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api<Minutes[]>('/minutes').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  return (
    <div className="space-y-4">
      <PageHeader title={t('Session and assembly minutes', 'Katitikan ng sesyon at assembly')} subtitle={t('What the council and the barangay assembly discussed and decided. Posted after the Punong Barangay approves them.', 'Ang pinag-usapan at pinagpasyahan ng Sanggunian at ng barangay assembly. Nai-post matapos aprubahan ng Punong Barangay.')} />
      {error && <Alert tone="danger">{error}</Alert>}
      {!list ? <Spinner /> : list.length === 0 ? <p className="card text-muted">{t('No minutes posted yet.', 'Wala pang nai-post na katitikan.')}</p> : (
        <ul className="space-y-3">
          {list.map((m) => (
            <li key={m.id} className="card">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                <span>
                  <span className="block font-semibold text-ink">{m.title}</span>
                  <span className="text-sm text-muted">{kindLabel(m.kind, t)} · {formatDate(m.assembly_date)}{m.venue ? ` · ${m.venue}` : ''}{m.resolutions.length ? ` · ${t(`${m.resolutions.length} resolution(s)`, `${m.resolutions.length} resolusyon`)}` : ''}</span>
                </span>
                <span className="text-sm font-semibold text-brand">{open === m.id ? t('Hide', 'Itago') : t('Read', 'Basahin')}</span>
              </button>
              {open === m.id && <div className="mt-3 border-t border-line pt-3"><MinutesBody m={m} /></div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const empty = { title: '', kind: 'session' as Minutes['kind'], assembly_date: new Date().toISOString().slice(0, 10), venue: '', agenda: '', minutes: '', present: '', absent: '', resolutions: [] as Resolution[] };

/** Office: the Secretary writes minutes; the Punong Barangay approves and posts them. */
export function MinutesAdminPage() {
  const { hasRole } = useAuth();
  const { t } = useLang();
  const isPB = hasRole('barangay_admin');
  const [list, setList] = useState<Minutes[] | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState(empty);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Minutes[]>('/manage/minutes').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  function edit(m: Minutes | null) {
    setMsg('');
    setEditing(m ? m.id : 'new');
    setForm(m ? { title: m.title, kind: m.kind, assembly_date: m.assembly_date, venue: m.venue ?? '', agenda: m.agenda ?? '', minutes: m.minutes ?? '', present: m.officials_present.join('\n'), absent: m.officials_absent.join('\n'), resolutions: m.resolutions } : empty);
  }
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter((x) => x.length >= 2);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    const json = { title: form.title, kind: form.kind, assembly_date: form.assembly_date, venue: form.venue, agenda: form.agenda, minutes: form.minutes, officials_present: lines(form.present), officials_absent: lines(form.absent), resolutions: form.resolutions.filter((r) => r.number.trim() && r.title.trim()) };
    try {
      if (editing === 'new') await api('/manage/minutes', { method: 'POST', json });
      else await api(`/manage/minutes/${editing}`, { method: 'PUT', json });
      setEditing(null);
      setMsg(isPB ? t('Saved.', 'Na-save.') : t('Saved. The Punong Barangay will approve it before it is posted.', 'Na-save. Aaprubahan ito ng Punong Barangay bago i-post.'));
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
  }
  async function approve(id: string, publish: boolean) {
    try {
      await api(`/manage/minutes/${id}/approve`, { method: 'POST', json: { publish } });
      load();
    } catch (x) {
      setError(errorMessage(x));
    }
  }
  async function publish(id: string, published: boolean) {
    await api(`/manage/minutes/${id}/publish`, { method: 'POST', json: { published } }).catch((x) => setError(errorMessage(x)));
    load();
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Minutes and resolutions', 'Katitikan at resolusyon')}
        subtitle={t('Write who attended, the agenda, what was discussed and the resolutions passed. Approved minutes can be posted on the Transparency board.', 'Isulat kung sino ang dumalo, ang adyenda, ang pinag-usapan at ang mga resolusyong naipasa. Ang aprubadong katitikan ay puwedeng i-post sa Transparency board.')}
        actions={<div className="flex gap-2"><Link to="/community/minutes" className="btn-secondary">{t('Public page', 'Pampublikong pahina')}</Link><button className="btn-primary" onClick={() => edit(null)}>{t('New minutes', 'Bagong katitikan')}</button></div>}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {msg && <Alert tone="ok">{msg}</Alert>}

      {editing && (
        <form onSubmit={save} className="card space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2"><Field id="mn-title" label={t('Title', 'Pamagat')}><input id="mn-title" required minLength={3} maxLength={150} className="field-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('e.g. 5th Regular Session', 'hal. Ika-5 Regular na Sesyon')} /></Field></div>
            <Field id="mn-kind" label={t('Kind', 'Uri')}><select id="mn-kind" className="field-input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Minutes['kind'] })}>{KINDS.map((k) => <option key={k.key} value={k.key}>{t(k.en, k.fil)}</option>)}</select></Field>
            <Field id="mn-date" label={t('Date', 'Petsa')}><input id="mn-date" type="date" required className="field-input" value={form.assembly_date} onChange={(e) => setForm({ ...form, assembly_date: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field id="mn-venue" label={t('Venue (optional)', 'Lugar (hindi kailangan)')}><input id="mn-venue" maxLength={200} className="field-input" value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} /></Field></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="mn-present" label={t('Officials present (one per line)', 'Mga opisyal na dumalo (isa bawat linya)')}><textarea id="mn-present" rows={4} className="field-input" value={form.present} onChange={(e) => setForm({ ...form, present: e.target.value })} /></Field>
            <Field id="mn-absent" label={t('Officials absent (one per line)', 'Mga opisyal na hindi dumalo (isa bawat linya)')}><textarea id="mn-absent" rows={4} className="field-input" value={form.absent} onChange={(e) => setForm({ ...form, absent: e.target.value })} /></Field>
          </div>
          <Field id="mn-agenda" label={t('Agenda', 'Adyenda')}><textarea id="mn-agenda" rows={4} maxLength={5000} className="field-input" value={form.agenda} onChange={(e) => setForm({ ...form, agenda: e.target.value })} /></Field>
          <Field id="mn-minutes" label={t('Minutes: what was discussed and decided', 'Katitikan: ang pinag-usapan at pinagpasyahan')}><textarea id="mn-minutes" rows={10} maxLength={20000} className="field-input" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /></Field>
          <fieldset className="space-y-2 rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-semibold">{t('Resolutions passed', 'Mga resolusyong naipasa')}</legend>
            {form.resolutions.map((r, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <Field id={`mn-rn-${i}`} label={t('No.', 'Blg.')}><input id={`mn-rn-${i}`} maxLength={40} className="field-input w-28" value={r.number} onChange={(e) => setForm({ ...form, resolutions: form.resolutions.map((x, j) => (j === i ? { ...x, number: e.target.value } : x)) })} /></Field>
                <div className="min-w-56 flex-1"><Field id={`mn-rt-${i}`} label={t('Title', 'Pamagat')}><input id={`mn-rt-${i}`} maxLength={300} className="field-input" value={r.title} onChange={(e) => setForm({ ...form, resolutions: form.resolutions.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} /></Field></div>
                <button type="button" className="btn-secondary text-danger" onClick={() => setForm({ ...form, resolutions: form.resolutions.filter((_, j) => j !== i) })}>{t('Remove', 'Alisin')}</button>
              </div>
            ))}
            <button type="button" className="btn-secondary text-sm" onClick={() => setForm({ ...form, resolutions: [...form.resolutions, { number: '', title: '' }] })}>{t('Add a resolution', 'Magdagdag ng resolusyon')}</button>
          </fieldset>
          {editing !== 'new' && <p className="text-xs text-warn">{t('Saving changes sends approved minutes back to draft, so they are approved again.', 'Ang pag-save ng pagbabago ay ibabalik sa draft ang aprubadong katitikan, para maaprubahan muli.')}</p>}
          <div className="flex gap-2">
            <button className="btn-primary">{t('Save', 'I-save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>{t('Cancel', 'Kanselahin')}</button>
          </div>
        </form>
      )}

      {!list ? <Spinner /> : list.length === 0 ? <p className="card text-muted">{t('No minutes yet.', 'Wala pang katitikan.')}</p> : (
        <ul className="space-y-3">
          {list.map((m) => (
            <li key={m.id} className="card space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{m.title}</p>
                  <p className="text-sm text-muted">{kindLabel(m.kind, t)} · {formatDate(m.assembly_date)}{m.attendees ? ` · ${t(`${m.attendees} scanned in`, `${m.attendees} na-scan`)}` : ''}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${m.minutes_status === 'approved' ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn'}`}>{m.minutes_status === 'approved' ? t('Approved', 'Aprubado') : t('Draft', 'Draft')}</span>
                  {m.published && <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold text-white">{t('Posted publicly', 'Nai-post sa publiko')}</span>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn-secondary text-sm" onClick={() => setOpen(open === m.id ? null : m.id)}>{open === m.id ? t('Hide', 'Itago') : t('Read', 'Basahin')}</button>
                <button className="btn-secondary text-sm" onClick={() => edit(m)}>{t('Edit', 'I-edit')}</button>
                {isPB && m.minutes_status !== 'approved' && <button className="btn-primary text-sm" disabled={!m.minutes} onClick={() => approve(m.id, true)}>{t('Approve and post', 'Aprubahan at i-post')}</button>}
                {isPB && m.minutes_status !== 'approved' && <button className="btn-secondary text-sm" disabled={!m.minutes} onClick={() => approve(m.id, false)}>{t('Approve only', 'Aprubahan lang')}</button>}
                {isPB && m.minutes_status === 'approved' && <button className="btn-secondary text-sm" onClick={() => publish(m.id, !m.published)}>{m.published ? t('Take down', 'Alisin sa publiko') : t('Post publicly', 'I-post sa publiko')}</button>}
              </div>
              {open === m.id && <div className="border-t border-line pt-3"><MinutesBody m={m} /></div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
