import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { PhotoGallery, usePhotos } from '../../components/Photos';
import { peso } from '../../components/services';
import { SaverImage } from '../../components/SaverImage';

export { useFeature } from '../../lib/useFeature';
import { useFeature } from '../../lib/useFeature';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    if (!path) return;
    api<T>(path).then(setData).catch((e) => setError(errorMessage(e)));
  }, [path]);
  useEffect(load, [load]);
  return { data, error, load, setError };
}

const TILES = [
  { key: 'events', to: '/community/events', title: 'Events calendar', text: 'Assemblies, leagues, clean-up drives, vaccination days.' },
  { key: 'health', to: '/community/health', title: 'Health center', text: 'Weekly schedule and check-up appointments.' },
  { key: 'health', to: '/health/medicines', title: 'Medicines available', text: 'Which medicines the health center has, who they are for, and how they are used.' },
  { key: 'polls', to: '/community/polls', title: 'Polls', text: 'Have your say in SK consultations and community polls.' },
  { key: 'volunteers', to: '/community/volunteer', title: 'Volunteer', text: 'Clean-ups, relief packing, SK events.' },
  { key: 'jobs', to: '/community/jobs', title: 'Jobs and livelihood', text: 'Openings and trainings checked by the barangay.' },
  { key: 'projects', to: '/community/projects', title: 'Projects', text: 'Roads, drainage and buildings: status and photos.' },
  { key: 'transparency', to: '/community/transparency', title: 'Transparency board', text: 'Budgets, spending reports and project lists.' },
  { key: 'funds', to: '/transparency', title: 'Barangay funds', text: 'Money in and out, fees, receipts. View and download.' },
  { key: 'ordinances', to: '/community/ordinances', title: 'Ordinances', text: 'Ordinances, resolutions and session minutes.' },
];

export function CommunityPage() {
  const on = useFeature();
  const tiles = TILES.filter((t) => on(t.key));
  return (
    <div>
      <PageHeader title="Community" subtitle="What is happening in the barangay." />
      {tiles.length === 0 && <p className="text-muted">No community modules are turned on.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {tiles.map((t) => (
          <li key={t.to}>
            <Link to={t.to} className="card block h-full hover:bg-brand-soft">
              <p className="text-lg font-semibold">{t.title}</p>
              <p className="mt-1 text-sm text-muted">{t.text}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type EventItem = { id: string; title: string; description: string; category: string; starts_at: string; ends_at: string | null; venue: string | null; is_facility_booking: boolean };

export function EventsPage() {
  const { data, error } = useLoad<EventItem[]>('/events');
  const ph = usePhotos('event', (data ?? []).map((x) => x.id));
  const byMonth = new Map<string, EventItem[]>();
  for (const e of data ?? []) {
    const key = new Date(e.starts_at).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
    byMonth.set(key, [...(byMonth.get(key) ?? []), e]);
  }
  return (
    <div className="space-y-5">
      <PageHeader title="Events calendar" />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data?.length === 0 && <p className="text-muted">No upcoming events.</p>}
      {[...byMonth.entries()].map(([month, list]) => (
        <section key={month}>
          <h2 className="mb-2 text-lg font-semibold">{month}</h2>
          <ul className="space-y-2">
            {list.map((e) => (
              <li key={e.id} className="card space-y-3"><div className="flex gap-4">
                <div className="w-14 shrink-0 text-center">
                  <p className="text-2xl font-bold">{new Date(e.starts_at).getDate()}</p>
                  <p className="text-xs uppercase text-muted">{new Date(e.starts_at).toLocaleDateString('en-PH', { weekday: 'short' })}</p>
                </div>
                <div>
                  <p className="font-semibold">{e.title}{e.is_facility_booking ? ' (facility booked)' : ''}</p>
                  <p className="text-sm text-muted">{new Date(e.starts_at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}{e.ends_at ? ` – ${new Date(e.ends_at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}` : ''}{e.venue ? ` · ${e.venue}` : ''}</p>
                  {e.description && <p className="mt-1 whitespace-pre-wrap text-sm">{e.description}</p>}
                </div></div>
                <PhotoGallery photos={ph.photos[e.id]} alt={e.title} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type Schedule = { id: string; service: string; weekday: number; start_time: string; end_time: string; notes: string | null };
type HealthSlot = { id: string; service: string; slot_date: string; start_time: string; end_time: string; capacity: number; taken: number; mine: boolean };
type MyAppt = { id: string; status: string; reason: string | null; appointment_slots: { service: string; slot_date: string; start_time: string; end_time: string } | null };

export function HealthPage() {
  const { me } = useAuth();
  const sched = useLoad<Schedule[]>('/health/schedules');
  const slots = useLoad<{ slots: HealthSlot[]; my_appointments: MyAppt[] }>(me?.profile ? '/health/slots' : null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');

  async function book(id: string) {
    setMsg('');
    try {
      await api(`/health/slots/${id}/book`, { method: 'POST', json: { reason: reason || undefined } });
      setMsg('Booked. See you at the Health Center.');
      slots.load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  async function cancel(id: string) {
    await api(`/health/appointments/${id}/cancel`, { method: 'POST' }).catch(() => undefined);
    slots.load();
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Health center" actions={<Link to="/health/medicines" className="btn-secondary">Medicines available</Link>} />
      <section className="card">
        <h2 className="mb-2 text-lg font-semibold">Weekly schedule</h2>
        {!sched.data ? <Spinner /> : sched.data.length === 0 ? <p className="text-muted">No schedule posted yet.</p> : (
          <ul className="space-y-1">
            {sched.data.map((s) => <li key={s.id}><span className="font-semibold">{WEEKDAYS[s.weekday]}</span> · {s.start_time}–{s.end_time} · {s.service}{s.notes ? ` (${s.notes})` : ''}</li>)}
          </ul>
        )}
      </section>
      {me?.profile && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Book a check-up</h2>
          {msg && <Alert tone="info">{msg}</Alert>}
          {slots.data?.my_appointments.filter((a) => a.status === 'booked').map((a) => (
            <div key={a.id} className="card flex flex-wrap items-center justify-between gap-2 border-ok/40">
              <span>Booked: {a.appointment_slots?.service}, {formatDate(a.appointment_slots?.slot_date)} {a.appointment_slots?.start_time}–{a.appointment_slots?.end_time}</span>
              <button className="btn-secondary text-danger" onClick={() => cancel(a.id)}>Cancel</button>
            </div>
          ))}
          <div>
            <label htmlFor="hr" className="field-label">Reason (optional, keep it short)</label>
            <input id="hr" maxLength={200} className="field-input max-w-md" placeholder="e.g. prenatal check-up, blood pressure" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {!slots.data ? <Spinner /> : slots.data.slots.length === 0 ? <p className="text-muted">No open slots right now.</p> : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {slots.data.slots.map((s) => (
                <li key={s.id} className="card flex items-center justify-between gap-2">
                  <span><span className="font-semibold">{s.service}</span><br /><span className="text-sm text-muted">{formatDate(s.slot_date)} · {s.start_time}–{s.end_time} · {s.capacity - s.taken} left</span></span>
                  {s.mine ? <span className="text-sm text-ok">Booked</span> : <button className="btn-primary" disabled={s.taken >= s.capacity} onClick={() => book(s.id)}>Book</button>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

type PollItem = { id: string; question: string; options: string[]; closes_at: string | null; closed: boolean; my_vote: number | null; total: number | null; counts: number[] | null; can_manage: boolean };

export function PollsPage() {
  const { data, error, load } = useLoad<PollItem[]>('/polls');
  const [msg, setMsg] = useState('');
  async function vote(id: string, i: number) {
    setMsg('');
    try {
      await api(`/polls/${id}/vote`, { method: 'POST', json: { option_index: i } });
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Polls" subtitle="One vote per person. Your vote is not shown to others." />
      {(error || msg) && <Alert tone="danger">{error || msg}</Alert>}
      {!data && !error && <Spinner />}
      {data?.length === 0 && <p className="text-muted">No polls right now.</p>}
      {data?.map((p) => (
        <div key={p.id} className="card space-y-3">
          <p className="text-lg font-semibold">{p.question}</p>
          <p className="text-sm text-muted">{p.closed ? 'Closed' : p.closes_at ? `Closes ${formatDateTime(p.closes_at)}` : 'Open'}{p.total !== null ? ` · ${p.total} vote(s)` : ''}</p>
          <ul className="space-y-2">
            {p.options.map((o, i) => {
              const pct = p.counts && p.total ? Math.round((p.counts[i]! / p.total) * 100) : null;
              return (
                <li key={i}>
                  {p.my_vote === null && !p.closed ? (
                    <button className="btn-secondary w-full justify-start" onClick={() => vote(p.id, i)}>{o}</button>
                  ) : (
                    <div className="relative overflow-hidden rounded-lg border border-line px-3 py-2">
                      {pct !== null && <div className="absolute inset-y-0 left-0 bg-brand-soft" style={{ width: `${pct}%` }} aria-hidden />}
                      <span className="relative">{o}{p.my_vote === i ? ' ✓ your vote' : ''}{pct !== null ? ` · ${pct}%` : ''}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

type Need = { id: string; title: string; description: string; need_date: string; start_time: string | null; venue: string | null; slots: number | null; hours: number; taken: number; signed_up: boolean };

export function VolunteersPage() {
  const { data, error, load } = useLoad<{ needs: Need[]; my_hours: number }>('/volunteers');
  const ph = usePhotos('volunteer', (data?.needs ?? []).map((x) => x.id));
  const [msg, setMsg] = useState('');
  async function act(id: string, kind: 'signup' | 'cancel') {
    setMsg('');
    try {
      await api(`/volunteers/${id}/${kind}`, { method: 'POST' });
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Volunteer" subtitle={data ? `Your volunteer hours so far: ${data.my_hours}` : undefined} />
      {(error || msg) && <Alert tone="danger">{error || msg}</Alert>}
      {!data && !error && <Spinner />}
      {data?.needs.length === 0 && <p className="text-muted">No volunteer needs right now.</p>}
      <ul className="space-y-2">
        {data?.needs.map((n) => (
          <li key={n.id} className="card space-y-2">
            <p className="font-semibold">{n.title}</p>
            <p className="text-sm text-muted">{formatDate(n.need_date)}{n.start_time ? ` · ${n.start_time}` : ''}{n.venue ? ` · ${n.venue}` : ''} · {n.hours} hour(s){n.slots ? ` · ${Math.max(0, n.slots - n.taken)} slot(s) left` : ''}</p>
            {n.description && <p className="whitespace-pre-wrap text-sm">{n.description}</p>}
            <PhotoGallery photos={ph.photos[n.id]} alt={n.title} />
            {n.signed_up ? <button className="btn-secondary" onClick={() => act(n.id, 'cancel')}>Cancel sign-up</button> : <button className="btn-primary" disabled={!!n.slots && n.taken >= n.slots} onClick={() => act(n.id, 'signup')}>Sign up</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

type Job = { id: string; kind: string; title: string; employer: string; description: string; requirements: string | null; how_to_apply: string | null; deadline: string | null; saved: boolean };

export function JobsPage() {
  const { data, error, load } = useLoad<Job[]>('/jobs');
  const ph = usePhotos('job', (data ?? []).map((x) => x.id));
  const [onlySaved, setOnlySaved] = useState(false);
  async function save(j: Job) {
    await api(`/jobs/${j.id}/save`, { method: 'POST', json: { saved: !j.saved } }).catch(() => undefined);
    load();
  }
  const list = (data ?? []).filter((j) => !onlySaved || j.saved);
  return (
    <div className="space-y-4">
      <PageHeader title="Jobs and livelihood" subtitle="Every post is checked by the barangay. Never pay to apply." />
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={onlySaved} onChange={(e) => setOnlySaved(e.target.checked)} /> Saved only</label>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && list.length === 0 && <p className="text-muted">Nothing here.</p>}
      <ul className="space-y-2">
        {list.map((j) => (
          <li key={j.id} className="card space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{j.title}</p>
                <p className="text-sm text-muted">{j.employer} · {j.kind}{j.deadline ? ` · apply by ${formatDate(j.deadline)}` : ''}</p>
              </div>
              <button className="btn-secondary" onClick={() => save(j)} aria-pressed={j.saved}>{j.saved ? 'Saved' : 'Save'}</button>
            </div>
            {j.description && <p className="whitespace-pre-wrap text-sm">{j.description}</p>}
            {j.requirements && <p className="whitespace-pre-wrap text-sm"><span className="font-semibold">Requirements:</span> {j.requirements}</p>}
            {j.how_to_apply && <p className="whitespace-pre-wrap text-sm"><span className="font-semibold">How to apply:</span> {j.how_to_apply}</p>}
            <PhotoGallery photos={ph.photos[j.id]} alt={j.title} />
          </li>
        ))}
      </ul>
    </div>
  );
}

type Project = { id: string; title: string; description: string; location: string | null; budget: number | null; in_charge: string | null; target_date: string | null; status: string; completed_at: string | null };

export function ProjectsPage() {
  const { data, error } = useLoad<Project[]>('/projects');
  const ph = usePhotos('project', (data ?? []).map((x) => x.id));
  return (
    <div className="space-y-4">
      <PageHeader title="Projects" />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data?.length === 0 && <p className="text-muted">No projects listed yet.</p>}
      <ul className="space-y-2">
        {data?.map((p) => (
          <li key={p.id}>
            <Link to={`/community/projects/${p.id}`} className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
              {ph.photos[p.id]?.[0] && <img src={ph.photos[p.id]![0]!.url} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-lg object-cover" />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{p.title}</p>
                <p className="text-sm text-muted">{[p.location, p.budget !== null ? peso(p.budget) : null, p.target_date ? `target ${formatDate(p.target_date)}` : null].filter(Boolean).join(' · ')}</p>
              </div>
              <ProjectStatus status={p.status} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProjectStatus({ status }: { status: string }) {
  const cls = { planned: 'bg-brand-soft text-brand', ongoing: 'bg-warn-soft text-warn', done: 'bg-ok-soft text-ok', delayed: 'bg-danger-soft text-danger' }[status] ?? 'bg-canvas';
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${cls}`}>{status}</span>;
}

export function ProjectDetailPage() {
  const { id } = useParams();
  const { data, error } = useLoad<{ project: Project; updates: { id: string; note: string; photo_url: string | null; created_at: string }[]; linked_reports: number }>(`/projects/${id}`);
  const ph = usePhotos('project', id ? [id] : []);
  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  const p = data.project;
  return (
    <div className="space-y-4">
      <PageHeader title={p.title} actions={<ProjectStatus status={p.status} />} />
      <div className="card space-y-1">
        {p.description && <p className="whitespace-pre-wrap">{p.description}</p>}
        {p.location && <p><span className="font-semibold">Location:</span> {p.location}</p>}
        {p.budget !== null && <p><span className="font-semibold">Budget:</span> {peso(p.budget)}</p>}
        {p.in_charge && <p><span className="font-semibold">In charge:</span> {p.in_charge}</p>}
        {p.target_date && <p><span className="font-semibold">Target date:</span> {formatDate(p.target_date)}</p>}
        {p.completed_at && <p><span className="font-semibold">Completed:</span> {formatDate(p.completed_at)}</p>}
        <PhotoGallery photos={ph.photos[p.id]} alt={p.title} />
        {data.linked_reports > 0 && <p className="text-sm text-muted">{data.linked_reports} resident report(s) are linked to this project.</p>}
      </div>
      <h2 className="text-lg font-semibold">Progress</h2>
      {data.updates.length === 0 && <p className="text-muted">No updates yet.</p>}
      <ul className="space-y-3">
        {data.updates.map((u) => (
          <li key={u.id} className="card space-y-2">
            <p className="text-sm text-muted">{formatDateTime(u.created_at)}</p>
            <p className="whitespace-pre-wrap">{u.note}</p>
            {u.photo_url && <SaverImage src={u.photo_url} href={u.photo_url} alt="Progress photo" className="max-h-80 rounded-lg" />}
          </li>
        ))}
      </ul>
    </div>
  );
}

type TDoc = { id: string; office_id: string; title: string; category: string; year: number; quarter: number | null; file_url: string; file_name: string };

export function TransparencyPage() {
  const { bootstrap } = useAuth();
  const { data, error } = useLoad<TDoc[]>('/transparency');
  const years = [...new Set((data ?? []).map((d) => d.year))];
  const officeName = (id: string) => bootstrap?.offices.find((o) => o.id === id)?.name ?? '';
  return (
    <div className="space-y-4">
      <PageHeader title="Transparency board" subtitle="Budgets, spending reports and project lists from the barangay and SK." />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data?.length === 0 && <p className="text-muted">Nothing posted yet.</p>}
      {years.map((y) => (
        <section key={y}>
          <h2 className="mb-2 text-lg font-semibold">{y}</h2>
          <ul className="space-y-2">
            {data!.filter((d) => d.year === y).map((d) => (
              <li key={d.id}>
                <a href={d.file_url} target="_blank" rel="noreferrer" className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
                  <span><span className="font-semibold">{d.title}</span><br /><span className="text-sm text-muted">{officeName(d.office_id)} · {d.category}{d.quarter ? ` · Q${d.quarter}` : ''}</span></span>
                  <span className="text-sm underline">Open</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type Ord = { id: string; number: string; title: string; kind: string; date_approved: string | null; summary: string | null; file_url: string | null };

export function OrdinancesPage() {
  const [q, setQ] = useState('');
  const [path, setPath] = useState('/ordinances');
  const { data, error } = useLoad<Ord[]>(path);
  function search(e: FormEvent) {
    e.preventDefault();
    setPath(q.trim() ? `/ordinances?q=${encodeURIComponent(q.trim())}` : '/ordinances');
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Ordinances library" />
      <form onSubmit={search} className="flex gap-2">
        <input aria-label="Search ordinances" placeholder="Search by number, title or topic" className="field-input max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-secondary">Search</button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data?.length === 0 && <p className="text-muted">No matches.</p>}
      <ul className="space-y-2">
        {data?.map((o) => (
          <li key={o.id} className="card space-y-1">
            <p className="font-semibold">{o.kind[0]!.toUpperCase() + o.kind.slice(1)} No. {o.number}: {o.title}</p>
            {o.date_approved && <p className="text-sm text-muted">Approved {formatDate(o.date_approved)}</p>}
            {o.summary && <p className="text-sm">{o.summary}</p>}
            {o.file_url && <a className="text-sm underline" href={o.file_url} target="_blank" rel="noreferrer">Open the document</a>}
          </li>
        ))}
      </ul>
    </div>
  );
}

