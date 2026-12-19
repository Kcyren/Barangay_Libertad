import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { downloadFile, Field } from '../../components/services';

function useList<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api<T>(path).then(setData).catch((e) => setError(errorMessage(e)));
  }, [path]);
  useEffect(load, [load]);
  return { data, error, load, setError };
}

// ---------------------------------------------------------------------
export function FeaturesPage() {
  const { refresh } = useAuth();
  const { data, error, load } = useList<{ module_name: string; label: string; is_enabled: boolean }[]>('/admin/features');
  async function toggle(name: string, on: boolean) {
    await api(`/admin/features/${name}`, { method: 'PUT', json: { is_enabled: on } });
    load();
    void refresh();
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Optional modules" subtitle="Turn modules on or off for this barangay. Data is kept when a module is off." />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      <ul className="grid gap-2 sm:grid-cols-2">
        {data?.map((f) => (
          <li key={f.module_name} className="card">
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5" checked={f.is_enabled} onChange={(e) => toggle(f.module_name, e.target.checked)} />
              {f.label}
            </label>
          </li>
        ))}
      </ul>
      <ServiceSettings />
    </div>
  );
}

type ServiceSettingsData = { report_daily_limit: number; contact_daily_limit: number; hotlines: { name: string; number: string }[]; reverify_months: number | null; pickup_slot_minutes: number; pickup_slot_capacity: number };

function ServiceSettings() {
  const [f, setF] = useState<ServiceSettingsData | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api<ServiceSettingsData>('/admin/settings/services').then(setF).catch((e) => setMsg(errorMessage(e)));
  }, []);
  if (!f) return msg ? <Alert tone="danger">{msg}</Alert> : null;
  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/admin/settings/services', { method: 'PUT', json: { ...f, hotlines: f!.hotlines.filter((h) => h.name.trim() && h.number.trim()) } });
      setMsg('Saved.');
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  const num = (k: keyof ServiceSettingsData) => (e: { target: { value: string } }) => setF({ ...f, [k]: Number(e.target.value) });
  return (
    <form onSubmit={save} className="card space-y-4">
      <h2 className="text-lg font-semibold">Service settings</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="ss-r" label="Reports per resident per day"><input id="ss-r" type="number" min={1} max={50} className="field-input" value={f.report_daily_limit} onChange={num('report_daily_limit')} /></Field>
        <Field id="ss-c" label="New messages to officials per day"><input id="ss-c" type="number" min={1} max={20} className="field-input" value={f.contact_daily_limit} onChange={num('contact_daily_limit')} /></Field>
        <Field id="ss-rv" label="Ask for new proof of address every (months)" hint="Empty = off"><input id="ss-rv" type="number" min={3} max={60} className="field-input" value={f.reverify_months ?? ''} onChange={(e) => setF({ ...f, reverify_months: e.target.value ? Number(e.target.value) : null })} /></Field>
        <Field id="ss-pm" label="Pickup slot length (minutes)"><input id="ss-pm" type="number" min={10} max={240} className="field-input" value={f.pickup_slot_minutes} onChange={num('pickup_slot_minutes')} /></Field>
        <Field id="ss-pc" label="People per pickup slot"><input id="ss-pc" type="number" min={1} max={200} className="field-input" value={f.pickup_slot_capacity} onChange={num('pickup_slot_capacity')} /></Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="font-semibold">Emergency hotlines</legend>
        {f.hotlines.map((h, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <input aria-label="Name" className="field-input flex-1" value={h.name} onChange={(e) => setF({ ...f, hotlines: f.hotlines.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <input aria-label="Number" className="field-input w-40" value={h.number} onChange={(e) => setF({ ...f, hotlines: f.hotlines.map((x, j) => (j === i ? { ...x, number: e.target.value } : x)) })} />
            <button type="button" className="btn-secondary" aria-label="Remove hotline" onClick={() => setF({ ...f, hotlines: f.hotlines.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button type="button" className="btn-secondary" onClick={() => setF({ ...f, hotlines: [...f.hotlines, { name: '', number: '' }] })}>Add hotline</button>
      </fieldset>
      <div className="flex items-center gap-3"><button className="btn-primary">Save</button><span role="status" className="text-sm text-muted">{msg}</span></div>
    </form>
  );
}

// ---------------------------------------------------------------------
type HouseholdRow = { id: string; address: string; head_name: string | null; members: { full_name: string; relationship: string }[] };

export function HouseholdsPage() {
  const { bootstrap } = useAuth();
  const [purok, setPurok] = useState('');
  const { data, error } = useList<HouseholdRow[]>(`/admin/households${purok ? `?purok_id=${purok}` : ''}`);
  return (
    <div className="space-y-4">
      <PageHeader title="Households" actions={<button className="btn-secondary" onClick={() => downloadFile(`/admin/households?format=csv${purok ? `&purok_id=${purok}` : ''}`, 'households.csv')}>Export CSV</button>} />
      <select aria-label="Purok" className="field-input max-w-xs" value={purok} onChange={(e) => setPurok(e.target.value)}>
        <option value="">All puroks</option>
        {bootstrap?.puroks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && <p className="text-sm text-muted">{data.length} household(s), {data.reduce((a, h) => a + h.members.length + 1, 0)} people</p>}
      <ul className="space-y-2">
        {data?.map((h) => (
          <li key={h.id} className="card">
            <p className="font-semibold">{h.head_name} · {h.address}</p>
            {h.members.length > 0 && <p className="text-sm text-muted">{h.members.map((m) => `${m.full_name} (${m.relationship})`).join(', ')}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------
type PetRow = { id: string; kind: string; name: string; color: string | null; last_vaccination_date: string | null; profiles: { full_name: string; address: string } | null };

export function PetsAdminPage() {
  const { data, error, load } = useList<PetRow[]>('/manage/pets');
  const [f, setF] = useState({ title: 'Free anti-rabies vaccination', message: '', kind: 'all' });
  const [msg, setMsg] = useState('');
  async function notifyOwners(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api<{ notified: number }>('/manage/pets/notify', { method: 'POST', json: f });
      setMsg(`Notified ${r.notified} owner(s).`);
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Pets and vaccination drives" actions={<button className="btn-secondary" onClick={() => downloadFile('/manage/pets?format=csv', 'pets.csv')}>Export CSV</button>} />
      <form onSubmit={notifyOwners} className="card grid gap-3 sm:grid-cols-3">
        <h2 className="text-lg font-semibold sm:col-span-3">Announce a drive to registered owners</h2>
        <Field id="pt-t" label="Title"><input id="pt-t" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field id="pt-k" label="Owners of"><select id="pt-k" className="field-input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="all">All pets</option><option value="dog">Dogs</option><option value="cat">Cats</option></select></Field>
        <div className="sm:col-span-3"><Field id="pt-m" label="Message (date, time, place)"><textarea id="pt-m" required rows={2} className="field-input" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field></div>
        <button className="btn-primary sm:w-fit">Notify owners</button>
        {msg && <p role="status" className="sm:col-span-3">{msg}</p>}
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      <ul className="space-y-2">
        {data?.map((p) => (
          <li key={p.id} className="card flex flex-wrap items-center justify-between gap-2">
            <span><span className="font-semibold">{p.name}</span> ({p.kind}{p.color ? `, ${p.color}` : ''}) · {p.profiles?.full_name}<br /><span className="text-sm text-muted">{p.last_vaccination_date ? `Vaccinated ${formatDate(p.last_vaccination_date)}` : 'Not vaccinated yet'}</span></span>
            <button className="btn-secondary" onClick={() => api(`/manage/pets/${p.id}/vaccinated`, { method: 'POST', json: {} }).then(load)}>Vaccinated today</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------
type OfficeRating = { office_id: string; office: string; count: number; average: number | null; last_30_days: { count: number; average: number | null }; stars: number[] };

/** Average stars per office, for the Punong Barangay to see which office needs help. */
function OfficeRatings() {
  const { data } = useList<OfficeRating[]>('/manage/feedback/offices');
  if (!data || data.length === 0) return null;
  return (
    <section aria-labelledby="fo-title" className="space-y-2">
      <h2 id="fo-title" className="text-lg font-semibold">By office</h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {data.map((o) => {
          const max = Math.max(1, ...o.stars);
          const trend = o.last_30_days.average !== null && o.average !== null ? Math.round((o.last_30_days.average - o.average) * 10) / 10 : null;
          return (
            <li key={o.office_id} className="card space-y-2">
              <p className="font-semibold">{o.office}</p>
              <p className="text-2xl font-bold">{o.average ?? '—'} <span className="text-gold" aria-hidden>★</span><span className="sr-only"> out of 5</span></p>
              <p className="text-sm text-muted">
                {o.count} rating(s) · last 30 days: {o.last_30_days.count ? `${o.last_30_days.average}★ (${o.last_30_days.count})` : 'none'}
                {trend !== null && trend !== 0 && o.last_30_days.count > 0 && <span className={trend > 0 ? 'text-ok' : 'text-danger'}> {trend > 0 ? '▲' : '▼'} {Math.abs(trend)}</span>}
              </p>
              <ul className="space-y-0.5" aria-label="Star breakdown">
                {[5, 4, 3, 2, 1].map((n) => (
                  <li key={n} className="flex items-center gap-2 text-xs">
                    <span className="w-6 text-right tabular-nums">{n}★</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-canvas"><span className={`block h-full rounded-full ${n >= 4 ? 'bg-ok' : n === 3 ? 'bg-warn' : 'bg-danger'}`} style={{ width: `${(o.stars[n - 1]! / max) * 100}%` }} /></span>
                    <span className="w-6 tabular-nums text-muted">{o.stars[n - 1]}</span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function FeedbackPage() {

  const { data, error } = useList<{ services: { service: string; count: number; average: number }[]; comments: { service_key: string; rating: number; comment: string; created_at: string }[] }>('/manage/feedback');
  return (
    <div className="space-y-4">
      <PageHeader title="Service feedback" subtitle="Ratings after requests and reports are finished. Comments are anonymous here." />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      <OfficeRatings />
      {data?.services.length === 0 && <p className="text-muted">No feedback yet.</p>}
      {data && data.services.length > 0 && <h2 className="text-lg font-semibold">By service</h2>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {data?.services.map((s) => <li key={s.service} className="card"><p className="font-semibold">{s.service}</p><p className="text-2xl font-bold">{s.average} ★</p><p className="text-sm text-muted">{s.count} rating(s)</p></li>)}
      </ul>
      {data && data.comments.length > 0 && (
        <section className="card">
          <h2 className="mb-2 text-lg font-semibold">Recent comments</h2>
          <ul className="space-y-2">{data.comments.map((c, i) => <li key={i} className="text-sm"><span className="text-muted">{formatDateTime(c.created_at)} · {c.service_key} · {c.rating}★</span><p>{c.comment}</p></li>)}</ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
type SlotRow = { id: string; slot_date: string; start_time: string; end_time: string; capacity: number; booked: number; bookings: { request_id: string; document_requests: { request_number: string; profiles: { full_name: string } | null } | null }[] };

export function PickupSlotsPage() {
  const { data, error, load } = useList<SlotRow[]>('/manage/pickup-slots');
  const [f, setF] = useState({ slot_date: new Date().toISOString().slice(0, 10), start: '08:00', end: '17:00', skip_lunch: true });
  const [msg, setMsg] = useState('');
  async function open(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api<{ created: number }>('/manage/pickup-slots', { method: 'POST', json: f });
      setMsg(`Opened ${r.created} slot(s).`);
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  const days = [...new Set((data ?? []).map((s) => s.slot_date))];
  return (
    <div className="space-y-4">
      <PageHeader title="Pickup slots" subtitle="Residents with documents ready for pickup choose a time window." />
      <form onSubmit={open} className="card flex flex-wrap items-end gap-3">
        <Field id="ps-d" label="Day"><input id="ps-d" type="date" className="field-input" value={f.slot_date} onChange={(e) => setF({ ...f, slot_date: e.target.value })} /></Field>
        <Field id="ps-s" label="From"><input id="ps-s" type="time" className="field-input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field id="ps-e" label="To"><input id="ps-e" type="time" className="field-input" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={f.skip_lunch} onChange={(e) => setF({ ...f, skip_lunch: e.target.checked })} /> Skip 12–1 lunch</label>
        <button className="btn-primary">Open the day</button>
        {msg && <p role="status" className="w-full text-sm">{msg}</p>}
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {days.map((d) => (
        <section key={d} className="card">
          <h2 className="mb-2 font-semibold">{formatDate(d)}</h2>
          <ul className="space-y-1 text-sm">
            {data!.filter((s) => s.slot_date === d).map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{s.start_time}–{s.end_time} · {s.booked}/{s.capacity}{s.bookings.length ? `: ${s.bookings.map((b) => `${b.document_requests?.profiles?.full_name} (${b.document_requests?.request_number})`).join(', ')}` : ''}</span>
                <button className="text-danger underline" onClick={() => api(`/manage/pickup-slots/${s.id}`, { method: 'DELETE' }).then(load)}>Close</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
type LeaderRow = { id: string; purok_id: string; user_id: string; term_start: string | null; term_end: string | null; profiles: { full_name: string } | null };

export function PurokLeadersPage() {
  const { bootstrap } = useAuth();
  const { data, error, load, setError } = useList<LeaderRow[]>('/admin/purok-leaders');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ id: string; full_name: string; address: string }[]>([]);
  const [purok, setPurok] = useState('');
  async function search(e: FormEvent) {
    e.preventDefault();
    setFound(await api(`/manage/desk/residents?q=${encodeURIComponent(q)}`));
  }
  async function assign(userId: string) {
    if (!purok) return setError('Choose the purok first.');
    try {
      await api('/admin/purok-leaders', { method: 'POST', json: { purok_id: purok, user_id: userId } });
      setFound([]);
      setQ('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  const purokName = (id: string) => bootstrap?.puroks.find((p) => p.id === id)?.name ?? '';
  return (
    <div className="space-y-4">
      <PageHeader title="Purok leaders" subtitle="Leaders see who is pending in their purok and can post to their purok. They cannot approve accounts or see ID photos." />
      {error && <Alert tone="danger">{error}</Alert>}
      <form onSubmit={search} className="card flex flex-wrap items-end gap-2">
        <Field id="pl-p" label="Purok"><select id="pl-p" className="field-input" value={purok} onChange={(e) => setPurok(e.target.value)}><option value="">Choose…</option>{bootstrap?.puroks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field id="pl-q" label="Resident name"><input id="pl-q" required minLength={2} className="field-input" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <button className="btn-secondary">Find</button>
      </form>
      {found.map((r) => <div key={r.id} className="card flex items-center justify-between gap-2"><span>{r.full_name} · {r.address}</span><button className="btn-primary" onClick={() => assign(r.id)}>Make leader</button></div>)}
      <ul className="space-y-2">
        {data?.map((l) => (
          <li key={l.id} className="card flex items-center justify-between gap-2">
            <span>{purokName(l.purok_id)}: <span className="font-semibold">{l.profiles?.full_name}</span></span>
            <button className="btn-secondary text-danger" onClick={() => api(`/admin/purok-leaders/${l.id}`, { method: 'DELETE' }).then(load)}>Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The purok leader's own page. */
export function PurokPage() {
  const { bootstrap } = useAuth();
  const { data, error } = useList<{ puroks: string[]; pending: { id: string; full_name: string; address: string; purok_id: string; created_at: string }[] }>('/purok/mine');
  const [f, setF] = useState({ purok_id: '', title: '', body: '' });
  const [msg, setMsg] = useState('');
  const purokName = (id: string) => bootstrap?.puroks.find((p) => p.id === id)?.name ?? '';
  async function post(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/purok/announce', { method: 'POST', json: { ...f, purok_id: f.purok_id || data?.puroks[0] } });
      setMsg('Posted to your purok.');
      setF({ purok_id: f.purok_id, title: '', body: '' });
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  if (!data.puroks.length) return <Alert tone="info">You are not a purok leader.</Alert>;
  return (
    <div className="space-y-4">
      <PageHeader title={`Purok leader: ${data.puroks.map(purokName).join(', ')}`} />
      <section className="card">
        <h2 className="mb-2 text-lg font-semibold">Waiting for verification</h2>
        <p className="mb-2 text-sm text-muted">Tell the Barangay Admin if you know these people live in your purok. You cannot approve accounts.</p>
        {data.pending.length === 0 ? <p className="text-muted">Nobody pending.</p> : (
          <ul className="space-y-1">{data.pending.map((p) => <li key={p.id}>{p.full_name} · {p.address} · signed up {formatDate(p.created_at)}</li>)}</ul>
        )}
      </section>
      <form onSubmit={post} className="card space-y-3">
        <h2 className="text-lg font-semibold">Announcement to my purok</h2>
        {data.puroks.length > 1 && <select aria-label="Purok" className="field-input max-w-xs" value={f.purok_id} onChange={(e) => setF({ ...f, purok_id: e.target.value })}>{data.puroks.map((p) => <option key={p} value={p}>{purokName(p)}</option>)}</select>}
        <Field id="pa-t" label="Title"><input id="pa-t" required minLength={3} className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field id="pa-b" label="Message"><textarea id="pa-b" required rows={4} className="field-input" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <button className="btn-primary">Post</button>
        {msg && <p role="status">{msg}</p>}
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------
export function ReverifyPage() {
  const { data, error, load } = useList<{ cutoff: string | null; overdue: number; submitted: { id: string; full_name: string; address: string; proof_of_address_date: string | null; proof_url: string | null; reverify_submitted_at: string }[] }>('/admin/reverify');
  async function decide(id: string, approve: boolean) {
    const reason = approve ? undefined : window.prompt('What is wrong with the photo?') ?? undefined;
    await api(`/admin/reverify/${id}`, { method: 'POST', json: { approve, reason } });
    load();
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Address re-verification" />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && (data.cutoff ? <p>{data.overdue} verified resident(s) have proof of address older than {formatDate(data.cutoff)}. They are reminded on the 1st of each month.</p> : <Alert tone="info">Re-verification is off. Set the period in Optional modules &gt; Service settings.</Alert>)}
      <ul className="space-y-2">
        {data?.submitted.map((s) => (
          <li key={s.id} className="card flex flex-wrap items-center justify-between gap-3">
            <span><span className="font-semibold">{s.full_name}</span> · {s.address}<br /><span className="text-sm text-muted">Sent {formatDateTime(s.reverify_submitted_at)}</span></span>
            <div className="flex gap-2">
              {s.proof_url && <a className="btn-secondary" href={s.proof_url} target="_blank" rel="noreferrer">View proof</a>}
              <button className="btn-primary" onClick={() => decide(s.id, true)}>Confirm</button>
              <button className="btn-secondary text-danger" onClick={() => decide(s.id, false)}>Ask again</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
