import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { ManagePhotos, PhotoPicker, uploadContentPhotos, usePhotos } from '../../components/Photos';
import { downloadFile, Field, peso } from '../../components/services';
import { useFeature, ProjectStatus } from '../community/CommunityPages';
import { Scanner } from './ServiceAdminPages';

const TABS = [
  { key: 'events', label: 'Events', feature: 'events' },
  { key: 'health', label: 'Health center', feature: 'health' },
  { key: 'polls', label: 'Polls', feature: 'polls' },
  { key: 'volunteers', label: 'Volunteers', feature: 'volunteers' },
  { key: 'assemblies', label: 'Assemblies', feature: 'assemblies' },
  { key: 'projects', label: 'Projects', feature: 'projects' },
  { key: 'transparency', label: 'Transparency', feature: 'transparency' },
  { key: 'ordinances', label: 'Ordinances', feature: 'ordinances' },
  { key: 'jobs', label: 'Jobs board', feature: 'jobs' },
];

export function CommunityAdminPage() {
  const on = useFeature();
  const [params, setParams] = useSearchParams();
  const tabs = TABS.filter((t) => on(t.feature));
  const tab = params.get('tab') ?? tabs[0]?.key ?? '';
  return (
    <div className="space-y-4">
      <PageHeader title="Community tools" />
      <div role="tablist" className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'btn-primary whitespace-nowrap' : 'btn-secondary whitespace-nowrap'} onClick={() => setParams({ tab: t.key })}>{t.label}</button>
        ))}
      </div>
      {tab === 'events' && <EventsAdmin />}
      {tab === 'health' && <HealthAdmin />}
      {tab === 'polls' && <PollsAdmin />}
      {tab === 'volunteers' && <VolunteersAdmin />}
      {tab === 'assemblies' && <AssembliesAdmin />}
      {tab === 'projects' && <ProjectsAdmin />}
      {tab === 'transparency' && <TransparencyAdmin />}
      {tab === 'ordinances' && <OrdinancesAdmin />}
      {tab === 'jobs' && <JobsAdmin />}
    </div>
  );
}

function OfficePicker({ value, onChange, filter }: { value: string; onChange: (v: string) => void; filter?: string[] }) {
  const { me } = useAuth();
  const offices = (me?.managedOffices ?? []).filter((o) => !filter || filter.includes(o.slug));
  useEffect(() => {
    if (!value && offices[0]) onChange(offices[0].id);
  }, [value, offices, onChange]);
  if (offices.length <= 1) return null;
  return (
    <Field id="office-pick" label="Office">
      <select id="office-pick" className="field-input" value={value} onChange={(e) => onChange(e.target.value)}>{offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
    </Field>
  );
}

function useRun(onDone?: () => void) {
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const run = useCallback(
    async (fn: () => Promise<unknown>, okText = 'Saved.') => {
      setMsg(null);
      try {
        await fn();
        setMsg({ tone: 'ok', text: okText });
        onDone?.();
        return true;
      } catch (err) {
        setMsg({ tone: 'danger', text: errorMessage(err) });
        return false;
      }
    },
    [onDone],
  );
  const box: ReactNode = msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null;
  return { run, box };
}

function useList<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const load = useCallback(() => {
    api<T>(path).then(setData).catch(() => setData(null));
  }, [path]);
  useEffect(load, [load]);
  return { data, load };
}

// ---------------------------------------------------------------------
type EventRow = { id: string; office_id: string; title: string; description: string; category: string; starts_at: string; ends_at: string | null; venue: string | null; is_facility_booking: boolean; audience: string };

function EventsAdmin() {
  const { data, load } = useList<EventRow[]>('/events');
  const { run, box } = useRun(load);
  const [pics, setPics] = useState<File[]>([]);
  const ph = usePhotos('event', (data ?? []).map((x) => x.id));
  const [f, setF] = useState({ office_id: '', title: '', description: '', category: 'event', starts_at: '', ends_at: '', venue: '', is_facility_booking: false, audience: 'public' });
  const { me } = useAuth();
  const mine = new Set(me?.managedOffices.map((o) => o.id));
  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => { const row = await api<{ id: string }>('/manage/events', { method: 'POST', json: { ...f, starts_at: new Date(f.starts_at).toISOString(), ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null, venue: f.venue || null } }); await uploadContentPhotos('event', row.id, pics); setPics([]); ph.reload(); }).then((ok) => ok && setF({ ...f, title: '', description: '', starts_at: '', ends_at: '' }));
  }
  return (
    <div className="space-y-4">
      {box}
      <form onSubmit={submit} className="card grid gap-3 sm:grid-cols-2">
        <h2 className="text-lg font-semibold sm:col-span-2">Add an event or facility booking</h2>
        <OfficePicker value={f.office_id} onChange={(v) => setF((x) => ({ ...x, office_id: v }))} />
        <Field id="ev-title" label="Title"><input id="ev-title" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field id="ev-cat" label="Kind"><select id="ev-cat" className="field-input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{['assembly', 'meeting', 'sports', 'cleanup', 'health', 'event', 'facility'].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field id="ev-start" label="Starts"><input id="ev-start" type="datetime-local" required className="field-input" value={f.starts_at} onChange={(e) => setF({ ...f, starts_at: e.target.value })} /></Field>
        <Field id="ev-end" label="Ends"><input id="ev-end" type="datetime-local" className="field-input" value={f.ends_at} onChange={(e) => setF({ ...f, ends_at: e.target.value })} /></Field>
        <Field id="ev-venue" label="Venue"><input id="ev-venue" className="field-input" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
        <Field id="ev-aud" label="Who sees it"><select id="ev-aud" className="field-input" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="public">Everyone</option><option value="residents">Verified residents</option></select></Field>
        <div className="sm:col-span-2"><Field id="ev-desc" label="Description"><textarea id="ev-desc" rows={2} className="field-input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={f.is_facility_booking} onChange={(e) => setF({ ...f, is_facility_booking: e.target.checked })} /> Facility booking (court or hall): blocks overlapping bookings at the same venue</label>
        <div className="sm:col-span-2"><PhotoPicker files={pics} onChange={setPics} /></div>
        <button className="btn-primary sm:col-span-2 sm:w-fit">Add</button>
      </form>
      <ul className="space-y-2">
        {data?.map((e) => (
          <li key={e.id} className="card flex flex-wrap items-center justify-between gap-2">
            <span><span className="font-semibold">{e.title}</span><br /><span className="text-sm text-muted">{formatDateTime(e.starts_at)}{e.venue ? ` · ${e.venue}` : ''}{e.is_facility_booking ? ' · booking' : ''}</span></span>
            {mine.has(e.office_id) && <ManagePhotos type="event" id={e.id} photos={ph.photos[e.id]} onChange={ph.reload} />}
            {mine.has(e.office_id) && <button className="btn-secondary text-danger" onClick={() => run(() => api(`/manage/events/${e.id}`, { method: 'DELETE' }), 'Removed.')}>Remove</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------
type Sched = { service: string; weekday: number; start_time: string; end_time: string; notes: string | null };
type SlotRow = { id: string; service: string; start_time: string; end_time: string; capacity: number; appointments: { id: string; status: string; reason: string | null; profiles: { full_name: string; phone: string | null } | null }[] };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function HealthAdmin() {
  const sched = useList<Sched[]>('/health/schedules');
  const [items, setItems] = useState<Sched[] | null>(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const slots = useList<SlotRow[]>(`/manage/health/slots?date=${date}`);
  const [gen, setGen] = useState({ service: 'General check-up', times: '08:00-09:00, 09:00-10:00, 10:00-11:00', capacity: '5' });
  const { run, box } = useRun();
  useEffect(() => {
    if (sched.data && !items) setItems(sched.data.map(({ service, weekday, start_time, end_time, notes }) => ({ service, weekday, start_time, end_time, notes })));
  }, [sched.data, items]);
  return (
    <div className="space-y-4">
      {box}
      <section className="card space-y-2">
        <h2 className="text-lg font-semibold">Weekly schedule</h2>
        {items?.map((s, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_6rem_6rem_6rem_1fr_auto]">
            <input aria-label="Service" className="field-input" value={s.service} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, service: e.target.value } : x)))} />
            <select aria-label="Day" className="field-input" value={s.weekday} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, weekday: Number(e.target.value) } : x)))}>{DAYS.map((d, k) => <option key={d} value={k}>{d}</option>)}</select>
            <input aria-label="From" className="field-input" value={s.start_time} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, start_time: e.target.value } : x)))} />
            <input aria-label="To" className="field-input" value={s.end_time} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, end_time: e.target.value } : x)))} />
            <input aria-label="Notes" placeholder="Notes" className="field-input" value={s.notes ?? ''} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, notes: e.target.value || null } : x)))} />
            <button className="btn-secondary" aria-label="Remove row" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => setItems([...(items ?? []), { service: '', weekday: 1, start_time: '08:00', end_time: '12:00', notes: null }])}>Add row</button>
          <button className="btn-primary" onClick={() => run(() => api('/manage/health/schedules', { method: 'PUT', json: { items: items ?? [] } }))}>Save schedule</button>
        </div>
      </section>
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Appointment slots</h2>
        <div className="flex flex-wrap items-end gap-2">
          <Field id="hs-date" label="Day"><input id="hs-date" type="date" className="field-input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field id="hs-svc" label="Service"><input id="hs-svc" className="field-input" value={gen.service} onChange={(e) => setGen({ ...gen, service: e.target.value })} /></Field>
          <Field id="hs-times" label="Times (from-to, comma separated)"><input id="hs-times" className="field-input w-80" value={gen.times} onChange={(e) => setGen({ ...gen, times: e.target.value })} /></Field>
          <Field id="hs-cap" label="People per slot"><input id="hs-cap" type="number" min={1} className="field-input w-24" value={gen.capacity} onChange={(e) => setGen({ ...gen, capacity: e.target.value })} /></Field>
          <button
            className="btn-primary"
            onClick={() =>
              run(
                () => api('/manage/health/slots', { method: 'POST', json: { service: gen.service, slot_date: date, capacity: Number(gen.capacity), times: gen.times.split(',').map((t) => t.trim()).filter(Boolean).map((t) => { const [a, b] = t.split('-'); return { start_time: (a ?? '').trim(), end_time: (b ?? '').trim() }; }) } }),
                'Slots added.',
              ).then(slots.load)
            }
          >
            Add slots
          </button>
        </div>
        {slots.data?.length === 0 && <p className="text-muted">No slots that day.</p>}
        {slots.data?.map((s) => (
          <div key={s.id} className="rounded border border-line p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{s.start_time}–{s.end_time} · {s.service} · {s.appointments.length}/{s.capacity}</span>
              <button className="text-sm text-danger underline" onClick={() => run(() => api(`/manage/health/slots/${s.id}`, { method: 'DELETE' }), 'Slot removed; booked residents were told.').then(slots.load)}>Remove slot</button>
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {s.appointments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2">
                  {a.profiles?.full_name}{a.reason ? ` · ${a.reason}` : ''} · {a.status}
                  <button className="underline" onClick={() => run(() => api(`/manage/health/appointments/${a.id}`, { method: 'POST', json: { status: 'attended' } })).then(slots.load)}>Attended</button>
                  <button className="underline" onClick={() => run(() => api(`/manage/health/appointments/${a.id}`, { method: 'POST', json: { status: 'no_show' } })).then(slots.load)}>No-show</button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------
type PollRow = { id: string; question: string; options: string[]; counts: number[] | null; total: number | null; closed: boolean; can_manage: boolean };

function PollsAdmin() {
  const { data, load } = useList<PollRow[]>('/polls');
  const { run, box } = useRun(load);
  const [f, setF] = useState({ office_id: '', question: '', options: 'Yes\nNo', audience: 'residents', results_public: true, closes_at: '' });
  function submit(e: FormEvent) {
    e.preventDefault();
    void run(() => api('/manage/polls', { method: 'POST', json: { ...f, options: f.options.split('\n').map((o) => o.trim()).filter(Boolean), closes_at: f.closes_at ? new Date(f.closes_at).toISOString() : null } }), 'Poll posted.');
  }
  return (
    <div className="space-y-4">
      {box}
      <form onSubmit={submit} className="card grid gap-3 sm:grid-cols-2">
        <h2 className="text-lg font-semibold sm:col-span-2">New poll</h2>
        <OfficePicker value={f.office_id} onChange={(v) => setF((x) => ({ ...x, office_id: v }))} />
        <div className="sm:col-span-2"><Field id="pl-q" label="Question"><input id="pl-q" required minLength={5} className="field-input" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} /></Field></div>
        <Field id="pl-o" label="Options (one per line)"><textarea id="pl-o" rows={4} className="field-input" value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} /></Field>
        <div className="space-y-3">
          <Field id="pl-a" label="Who can vote"><select id="pl-a" className="field-input" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="residents">All verified residents</option><option value="youth">Youth</option><option value="seniors">Seniors</option><option value="parents">Parents</option></select></Field>
          <Field id="pl-c" label="Closes (optional)"><input id="pl-c" type="datetime-local" className="field-input" value={f.closes_at} onChange={(e) => setF({ ...f, closes_at: e.target.value })} /></Field>
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.results_public} onChange={(e) => setF({ ...f, results_public: e.target.checked })} /> Voters see results after voting</label>
        </div>
        <button className="btn-primary sm:w-fit">Post poll</button>
      </form>
      {data?.filter((p) => p.can_manage).map((p) => (
        <div key={p.id} className="card space-y-1">
          <p className="font-semibold">{p.question} {p.closed && <span className="text-sm text-muted">(closed)</span>}</p>
          <ul className="text-sm">{p.options.map((o, i) => <li key={i}>{o}: {p.counts?.[i] ?? 0}</li>)}</ul>
          <div className="flex gap-2">
            {!p.closed && <button className="btn-secondary" onClick={() => run(() => api(`/manage/polls/${p.id}/close`, { method: 'POST' }), 'Closed.')}>Close now</button>}
            <button className="btn-secondary text-danger" onClick={() => run(() => api(`/manage/polls/${p.id}`, { method: 'DELETE' }), 'Removed.')}>Remove</button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
type NeedRow = { id: string; title: string; need_date: string; slots: number | null; taken: number; hours: number; can_manage: boolean };
type Signup = { id: string; status: string; hours: number | null; profiles: { full_name: string; phone: string | null } | null };

function VolunteersAdmin() {
  const { data, load } = useList<{ needs: NeedRow[] }>('/volunteers');
  const { run, box } = useRun(load);
  const [open, setOpen] = useState<string | null>(null);
  const [signups, setSignups] = useState<Signup[]>([]);
  const [pics, setPics] = useState<File[]>([]);
  const ph = usePhotos('volunteer', (data?.needs ?? []).map((x) => x.id));
  const [f, setF] = useState({ office_id: '', title: '', description: '', need_date: '', start_time: '', venue: '', slots: '', hours: '2' });
  async function view(id: string) {
    setOpen(id);
    setSignups((await api<{ signups: Signup[] }>(`/manage/volunteers/${id}`)).signups);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => { const row = await api<{ id: string }>('/manage/volunteers', { method: 'POST', json: { ...f, start_time: f.start_time || null, venue: f.venue || null, slots: f.slots ? Number(f.slots) : null, hours: Number(f.hours) } }); await uploadContentPhotos('volunteer', row.id, pics); setPics([]); ph.reload(); }, 'Posted.');
  }
  return (
    <div className="space-y-4">
      {box}
      <form onSubmit={submit} className="card grid gap-3 sm:grid-cols-3">
        <h2 className="text-lg font-semibold sm:col-span-3">Post a volunteer need</h2>
        <OfficePicker value={f.office_id} onChange={(v) => setF((x) => ({ ...x, office_id: v }))} />
        <Field id="vn-t" label="Title"><input id="vn-t" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field id="vn-d" label="Date"><input id="vn-d" type="date" required className="field-input" value={f.need_date} onChange={(e) => setF({ ...f, need_date: e.target.value })} /></Field>
        <Field id="vn-time" label="Time"><input id="vn-time" className="field-input" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></Field>
        <Field id="vn-v" label="Venue"><input id="vn-v" className="field-input" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
        <Field id="vn-s" label="Slots"><input id="vn-s" type="number" min={1} className="field-input" value={f.slots} onChange={(e) => setF({ ...f, slots: e.target.value })} /></Field>
        <Field id="vn-h" label="Hours credited"><input id="vn-h" type="number" min={0.5} step={0.5} className="field-input" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
        <div className="sm:col-span-3"><Field id="vn-desc" label="Details"><textarea id="vn-desc" rows={2} className="field-input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <div className="sm:col-span-3"><PhotoPicker files={pics} onChange={setPics} /></div>
        <button className="btn-primary sm:w-fit">Post</button>
      </form>
      {data?.needs.filter((n) => n.can_manage).map((n) => (
        <div key={n.id} className="card space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span><span className="font-semibold">{n.title}</span> · {formatDate(n.need_date)} · {n.taken}{n.slots ? `/${n.slots}` : ''} signed up</span>
            <div className="flex flex-wrap gap-2"><ManagePhotos type="volunteer" id={n.id} photos={ph.photos[n.id]} onChange={ph.reload} /><button className="btn-secondary" onClick={() => view(n.id)}>Sign-ups</button></div>
          </div>
          {open === n.id && (
            <ul className="space-y-1 text-sm">
              {signups.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2">
                  {s.profiles?.full_name} · {s.status}{s.hours ? ` · ${s.hours} h` : ''}
                  <button className="underline" onClick={() => run(() => api(`/manage/volunteer-signups/${s.id}`, { method: 'POST', json: { status: 'attended' } })).then(() => view(n.id))}>Attended</button>
                  <button className="underline" onClick={() => run(() => api(`/manage/volunteer-signups/${s.id}`, { method: 'POST', json: { status: 'no_show' } })).then(() => view(n.id))}>No-show</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
type AssemblyRow = { id: string; title: string; kind: string; assembly_date: string; venue: string | null; attendees: number };

function AssembliesAdmin() {
  const { data, load } = useList<AssemblyRow[]>('/manage/assemblies');
  const { run, box } = useRun(load);
  const [active, setActive] = useState<AssemblyRow | null>(null);
  const [code, setCode] = useState('');
  const [last, setLast] = useState('');
  const [pics, setPics] = useState<File[]>([]);
  const ph = usePhotos('assembly', (data ?? []).map((x) => x.id));
  const [f, setF] = useState({ office_id: '', title: '', kind: 'barangay', assembly_date: new Date().toISOString().slice(0, 10), venue: '' });
  const scan = useCallback(async (value: string) => {
    if (!active) return;
    try {
      const r = await api<{ name: string; already: boolean }>(`/manage/assemblies/${active.id}/scan`, { method: 'POST', json: { code: value } });
      setLast(r.already ? `${r.name} was already recorded.` : `✓ ${r.name}`);
      setCode('');
    } catch (err) {
      setLast(errorMessage(err));
    }
  }, [active]);
  return (
    <div className="space-y-4">
      {box}
      {active ? (
        <div className="card space-y-3">
          <p className="text-lg font-semibold">Scanning: {active.title}</p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void scan(code.trim()); }}>
            <Field id="as-code" label="Resident code"><input id="as-code" autoFocus className="field-input tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <button className="btn-primary">Record</button>
            <Scanner onCode={(c) => void scan(c)} />
          </form>
          {last && <p role="status" className="text-lg">{last}</p>}
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => downloadFile(`/manage/assemblies/${active.id}/attendance?format=csv`, `attendance-${active.assembly_date}.csv`)}>Export attendance</button>
            <button className="btn-secondary" onClick={() => { setActive(null); load(); }}>Done</button>
          </div>
        </div>
      ) : (
        <>
          <form onSubmit={(e) => { e.preventDefault(); void run(async () => { const row = await api<{ id: string }>('/manage/assemblies', { method: 'POST', json: { ...f, venue: f.venue || null } }); await uploadContentPhotos('assembly', row.id, pics); setPics([]); ph.reload(); }, 'Added.'); }} className="card grid gap-3 sm:grid-cols-4">
            <OfficePicker value={f.office_id} onChange={(v) => setF((x) => ({ ...x, office_id: v }))} />
            <Field id="am-t" label="Title"><input id="am-t" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field id="am-k" label="Kind"><select id="am-k" className="field-input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="barangay">Barangay assembly</option><option value="kk">KK assembly</option><option value="seminar">Seminar</option><option value="other">Other</option></select></Field>
            <Field id="am-d" label="Date"><input id="am-d" type="date" className="field-input" value={f.assembly_date} onChange={(e) => setF({ ...f, assembly_date: e.target.value })} /></Field>
            <Field id="am-v" label="Venue"><input id="am-v" className="field-input" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
            <div className="sm:col-span-4"><PhotoPicker files={pics} onChange={setPics} /></div>
            <button className="btn-primary sm:w-fit">Add assembly</button>
          </form>
          <ul className="space-y-2">
            {data?.map((a) => (
              <li key={a.id} className="card flex flex-wrap items-center justify-between gap-2">
                <span><span className="font-semibold">{a.title}</span> · {formatDate(a.assembly_date)} · {a.attendees} present</span>
                <div className="flex flex-wrap gap-2"><ManagePhotos type="assembly" id={a.id} photos={ph.photos[a.id]} onChange={ph.reload} /><button className="btn-primary" onClick={() => { setActive(a); setLast(''); }}>Take attendance</button></div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
type ProjectRow = { id: string; title: string; description: string; location: string | null; purok_id: string | null; budget: number | null; in_charge: string | null; target_date: string | null; status: string; contractor?: string | null; start_date?: string | null; progress?: number | null; amount_spent?: number | null };

function ProjectsAdmin() {
  const { hasRole, bootstrap } = useAuth();
  const { data, load } = useList<ProjectRow[]>('/projects');
  const { run, box } = useRun(load);
  const empty = { title: '', description: '', location: '', purok_id: '', budget: '', in_charge: '', target_date: '', status: 'planned', contractor: '', start_date: '', progress: '0', amount_spent: '' };
  const [stage, setStage] = useState<'before' | 'during' | 'after'>('during');
  const [upProgress, setUpProgress] = useState('');
  const [f, setF] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [pics, setPics] = useState<File[]>([]);
  const ph = usePhotos('project', (data ?? []).map((x) => x.id));
  if (!hasRole('barangay_admin')) return <Alert tone="info">Only the Barangay Admin manages projects.</Alert>;
  const body = () => ({ ...f, location: f.location || null, purok_id: f.purok_id || null, budget: f.budget ? Number(f.budget) : null, in_charge: f.in_charge || null, target_date: f.target_date || null, contractor: f.contractor || null, start_date: f.start_date || null, progress: Math.max(0, Math.min(100, Number(f.progress) || 0)), amount_spent: f.amount_spent ? Number(f.amount_spent) : null });
  return (
    <div className="space-y-4">
      {box}
      <form onSubmit={(e) => { e.preventDefault(); void run(async () => { let id = editing; if (id) await api(`/manage/projects/${id}`, { method: 'PUT', json: body() }); else id = (await api<{ id: string }>('/manage/projects', { method: 'POST', json: body() })).id; await uploadContentPhotos('project', id, pics); setPics([]); ph.reload(); }).then((ok) => { if (ok) { setF(empty); setEditing(null); } }); }} className="card grid gap-3 sm:grid-cols-3">
        <h2 className="text-lg font-semibold sm:col-span-3">{editing ? 'Edit project' : 'New project'}</h2>
        <Field id="pj-t" label="Title"><input id="pj-t" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field id="pj-l" label="Location"><input id="pj-l" className="field-input" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
        <Field id="pj-p" label="Purok"><select id="pj-p" className="field-input" value={f.purok_id} onChange={(e) => setF({ ...f, purok_id: e.target.value })}><option value="">—</option>{bootstrap?.puroks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field id="pj-b" label="Budget (₱)"><input id="pj-b" type="number" min={0} className="field-input" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} /></Field>
        <Field id="pj-c" label="Contractor (company)"><input id="pj-c" className="field-input" value={f.contractor} onChange={(e) => setF({ ...f, contractor: e.target.value })} /></Field>
        <Field id="pj-sp" label="Amount spent so far (₱)"><input id="pj-sp" type="number" min={0} className="field-input" value={f.amount_spent} onChange={(e) => setF({ ...f, amount_spent: e.target.value })} /></Field>
        <Field id="pj-sd" label="Start date"><input id="pj-sd" type="date" className="field-input" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
        <Field id="pj-pr" label="Work done (%)"><input id="pj-pr" type="number" min={0} max={100} className="field-input" value={f.progress} onChange={(e) => setF({ ...f, progress: e.target.value })} /></Field>
        <Field id="pj-i" label="Office or person in charge"><input id="pj-i" className="field-input" value={f.in_charge} onChange={(e) => setF({ ...f, in_charge: e.target.value })} /></Field>
        <Field id="pj-d" label="Target date"><input id="pj-d" type="date" className="field-input" value={f.target_date} onChange={(e) => setF({ ...f, target_date: e.target.value })} /></Field>
        <Field id="pj-s" label="Status" hint="Marking it done tells residents who reported linked problems."><select id="pj-s" className="field-input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['planned', 'ongoing', 'done', 'delayed'].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <div className="sm:col-span-2"><Field id="pj-desc" label="Description"><textarea id="pj-desc" rows={2} className="field-input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <div className="sm:col-span-3"><PhotoPicker files={pics} onChange={setPics} label={editing ? 'Add more pictures (optional)' : 'Pictures (optional)'} /></div>
        <div className="flex gap-2 sm:col-span-3"><button className="btn-primary">{editing ? 'Save' : 'Add'}</button>{editing && <button type="button" className="btn-secondary" onClick={() => { setEditing(null); setF(empty); }}>Cancel</button>}</div>
      </form>
      <ul className="space-y-2">
        {data?.map((p) => (
          <li key={p.id} className="card space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><span className="font-semibold">{p.title}</span> <ProjectStatus status={p.status} /><br /><span className="text-sm text-muted">{[p.location, p.budget !== null ? peso(p.budget) : null, `${p.status === 'done' ? 100 : p.progress ?? 0}% done`].filter(Boolean).join(' · ')}</span></span>
              <div className="flex gap-2">
                <ManagePhotos type="project"
 id={p.id} photos={ph.photos[p.id]} onChange={ph.reload} />
                <Link className="btn-secondary" to={`/community/projects/${p.id}`}>View</Link>
                <button className="btn-secondary" onClick={() => { setEditing(p.id); setF({ title: p.title, description: p.description, location: p.location ?? '', purok_id: p.purok_id ?? '', budget: p.budget?.toString() ?? '', in_charge: p.in_charge ?? '', target_date: p.target_date ?? '', status: p.status, contractor: p.contractor ?? '', start_date: p.start_date ?? '', progress: String(p.progress ?? 0), amount_spent: p.amount_spent?.toString() ?? '' }); }}>Edit</button>
              </div>
            </div>
            {editing === p.id && (
              <form className="flex flex-wrap items-end gap-2 border-t border-line pt-2" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(); fd.set('note', note); if (photo) fd.set('photo', photo); fd.set('stage', stage); if (upProgress !== '') fd.set('progress', upProgress); void run(() => api(`/manage/projects/${p.id}/updates`, { method: 'POST', form: fd }), 'Update posted.').then(() => { setNote(''); setPhoto(null); if (upProgress !== '') setF((x) => ({ ...x, progress: upProgress })); setUpProgress(''); }); }}>
                <Field id={`pu-${p.id}`} label="Progress update"><input id={`pu-${p.id}`} required className="field-input w-72" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <Field id={`ps-${p.id}`} label="Photo is from"><select id={`ps-${p.id}`} className="field-input" value={stage} onChange={(e) => setStage(e.target.value as typeof stage)}><option value="before">Before the work</option><option value="during">During the work</option><option value="after">After (finished)</option></select></Field>
                <Field id={`pp-${p.id}`} label="New work done % (optional)"><input id={`pp-${p.id}`} type="number" min={0} max={100} className="field-input w-28" value={upProgress} onChange={(e) => setUpProgress(e.target.value)} /></Field>
                <input type="file" accept="image/*" aria-label="Progress photo" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />

                <button className="btn-secondary">Post update</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------
type TDoc = { id: string; office_id: string; title: string; year: number; quarter: number | null; file_url: string };

function TransparencyAdmin() {
  const { me } = useAuth();
  const { data, load } = useList<TDoc[]>('/transparency');
  const { run, box } = useRun(load);
  const [f, setF] = useState({ office_id: '', title: '', category: 'budget', year: String(new Date().getFullYear()), quarter: '' });
  const [file, setFile] = useState<File | null>(null);
  const mine = new Set(me?.managedOffices.map((o) => o.id));
  function submit(e: FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    Object.entries(f).forEach(([k, v]) => fd.set(k, v));
    if (file) fd.set('file', file);
    void run(() => api('/manage/transparency', { method: 'POST', form: fd }), 'Uploaded.');
  }
  return (
    <div className="space-y-4">
      {box}
      <form onSubmit={submit} className="card grid gap-3 sm:grid-cols-3">
        <h2 className="text-lg font-semibold sm:col-span-3">Upload a document</h2>
        <OfficePicker value={f.office_id} onChange={(v) => setF((x) => ({ ...x, office_id: v }))} filter={['barangay', 'sk']} />
        <Field id="tr-t" label="Title"><input id="tr-t" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field id="tr-c" label="Kind"><select id="tr-c" className="field-input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{['budget', 'spending', 'projects', 'report', 'other'].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field id="tr-y" label="Year"><input id="tr-y" type="number" className="field-input" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} /></Field>
        <Field id="tr-q" label="Quarter (optional)"><select id="tr-q" className="field-input" value={f.quarter} onChange={(e) => setF({ ...f, quarter: e.target.value })}><option value="">Whole year</option>{[1, 2, 3, 4].map((q) => <option key={q} value={q}>Q{q}</option>)}</select></Field>
        <Field id="tr-f" label="PDF or image"><input id="tr-f" type="file" required accept="application/pdf,image/*" className="field-input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <button className="btn-primary sm:w-fit">Upload</button>
      </form>
      <ul className="space-y-2">
        {data?.filter((d) => mine.has(d.office_id)).map((d) => (
          <li key={d.id} className="card flex flex-wrap items-center justify-between gap-2">
            <a className="underline" href={d.file_url} target="_blank" rel="noreferrer">{d.title} ({d.year}{d.quarter ? ` Q${d.quarter}` : ''})</a>
            <button className="btn-secondary text-danger" onClick={() => run(() => api(`/manage/transparency/${d.id}`, { method: 'DELETE' }), 'Removed.')}>Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------
type Ord = { id: string; number: string; title: string; kind: string; date_approved: string | null };

function OrdinancesAdmin() {
  const { hasRole } = useAuth();
  const { data, load } = useList<Ord[]>('/ordinances');
  const { run, box } = useRun(load);
  const [f, setF] = useState({ number: '', title: '', kind: 'ordinance', date_approved: '', summary: '' });
  const [file, setFile] = useState<File | null>(null);
  if (!hasRole('barangay_admin')) return <Alert tone="info">The Barangay Secretary (Barangay Admin) uploads ordinances.</Alert>;
  function submit(e: FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    Object.entries(f).forEach(([k, v]) => fd.set(k, v));
    if (file) fd.set('file', file);
    void run(() => api('/manage/ordinances', { method: 'POST', form: fd }), 'Added.').then((ok) => ok && setF({ number: '', title: '', kind: f.kind, date_approved: '', summary: '' }));
  }
  return (
    <div className="space-y-4">
      {box}
      <form onSubmit={submit} className="card grid gap-3 sm:grid-cols-3">
        <h2 className="text-lg font-semibold sm:col-span-3">Add to the library</h2>
        <Field id="or-k" label="Kind"><select id="or-k" className="field-input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="ordinance">Ordinance</option><option value="resolution">Resolution</option><option value="minutes">Session minutes</option></select></Field>
        <Field id="or-n" label="Number"><input id="or-n" required className="field-input" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
        <Field id="or-d" label="Date approved"><input id="or-d" type="date" className="field-input" value={f.date_approved} onChange={(e) => setF({ ...f, date_approved: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field id="or-t" label="Title"><input id="or-t" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
        <Field id="or-f" label="PDF (optional)"><input id="or-f" type="file" accept="application/pdf,image/*" className="field-input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <div className="sm:col-span-3"><Field id="or-s" label="Summary"><textarea id="or-s" rows={2} className="field-input" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field></div>
        <button className="btn-primary sm:w-fit">Add</button>
      </form>
      <ul className="space-y-2">
        {data?.map((o) => (
          <li key={o.id} className="card flex flex-wrap items-center justify-between gap-2">
            <span>{o.kind} No. {o.number}: {o.title}</span>
            <button className="btn-secondary text-danger" onClick={() => run(() => api(`/manage/ordinances/${o.id}`, { method: 'DELETE' }), 'Removed.')}>Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------
type JobRow = { id: string; kind: string; title: string; employer: string; description: string; requirements: string | null; deadline: string | null; status: string; review_note: string | null };

function JobsAdmin() {
  const { data, load } = useList<{ jobs: JobRow[]; can_review: boolean }>('/manage/jobs');
  const { run, box } = useRun(load);
  const [pics, setPics] = useState<File[]>([]);
  const ph = usePhotos('job', (data?.jobs ?? []).map((x) => x.id));
  const [f, setF] = useState({ kind: 'job', title: '', employer: '', description: '', requirements: '', how_to_apply: '', deadline: '' });
  function submit(e: FormEvent) {
    e.preventDefault();
    void run(async () => { const row = await api<{ id: string }>('/manage/jobs', { method: 'POST', json: { ...f, requirements: f.requirements || null, how_to_apply: f.how_to_apply || null, deadline: f.deadline || null } }); await uploadContentPhotos('job', row.id, pics); setPics([]); ph.reload(); }, 'Sent for checking.');
  }
  return (
    <div className="space-y-4">
      {box}
      <form onSubmit={submit} className="card grid gap-3 sm:grid-cols-3">
        <h2 className="text-lg font-semibold sm:col-span-3">Post a job, training or livelihood program</h2>
        <Field id="jb-k" label="Kind"><select id="jb-k" className="field-input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="job">Job</option><option value="training">Training</option><option value="livelihood">Livelihood</option></select></Field>
        <Field id="jb-t" label="Title"><input id="jb-t" required className="field-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field id="jb-e" label="Employer or organizer"><input id="jb-e" required className="field-input" value={f.employer} onChange={(e) => setF({ ...f, employer: e.target.value })} /></Field>
        <div className="sm:col-span-3"><Field id="jb-d" label="Description"><textarea id="jb-d" rows={2} className="field-input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <Field id="jb-r" label="Requirements"><textarea id="jb-r" rows={2} className="field-input" value={f.requirements} onChange={(e) => setF({ ...f, requirements: e.target.value })} /></Field>
        <Field id="jb-h" label="How to apply"><textarea id="jb-h" rows={2} className="field-input" value={f.how_to_apply} onChange={(e) => setF({ ...f, how_to_apply: e.target.value })} /></Field>
        <Field id="jb-dl" label="Deadline"><input id="jb-dl" type="date" className="field-input" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></Field>
        <div className="sm:col-span-3"><PhotoPicker files={pics} onChange={setPics} label="Pictures (optional): poster or flyer" /></div>
        <button className="btn-primary sm:w-fit">Submit</button>
      </form>
      {!data && <Spinner />}
      <ul className="space-y-2">
        {data?.jobs.map((j) => (
          <li key={j.id} className="card space-y-2">
            <p><span className="font-semibold">{j.title}</span> · {j.employer} · <span className="capitalize">{j.status}</span>{j.deadline ? ` · until ${formatDate(j.deadline)}` : ''}</p>
            {j.description && <p className="text-sm">{j.description}</p>}
            <ManagePhotos type="job" id={j.id} photos={ph.photos[j.id]} onChange={ph.reload} />
            {data.can_review && j.status === 'pending' && (
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" onClick={() => run(() => api(`/manage/jobs/${j.id}/review`, { method: 'POST', json: { status: 'approved' } }), 'Approved.')}>Approve</button>
                <button className="btn-secondary" onClick={() => run(() => api(`/manage/jobs/${j.id}/review`, { method: 'POST', json: { status: 'approved', share_youth: true } }), 'Approved and shared.')}>Approve and share to Youth chat</button>
                <button className="btn-secondary text-danger" onClick={() => { const note = window.prompt('Why is it rejected? (e.g. looks like a scam, asks for fees)'); if (note !== null) void run(() => api(`/manage/jobs/${j.id}/review`, { method: 'POST', json: { status: 'rejected', note } }), 'Rejected.'); }}>Reject</button>
              </div>
            )}
            {data.can_review && j.status === 'approved' && <button className="btn-secondary" onClick={() => run(() => api(`/manage/jobs/${j.id}/review`, { method: 'POST', json: { status: 'closed' } }), 'Closed.')}>Close post</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
