import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { ManagePhotos, PhotoPicker, uploadContentPhotos, usePhotos } from '../../components/Photos';
import { downloadFile, Field, peso, ServiceStatus } from '../../components/services';
import { MessageButton } from '../../components/OfficeMessages';
import { REPORT_CATEGORIES, type ReportItem } from '../services/ReportPages';

// ---------------------------------------------------------------------
// Resident reports queue
// ---------------------------------------------------------------------
export function ResidentReportsQueuePage() {
  const { bootstrap } = useAuth();
  const [filters, setFilters] = useState({ status: 'open', category: '', purok_id: '', mine: false });
  const [list, setList] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const p = new URLSearchParams({ status: filters.status });
    if (filters.category) p.set('category', filters.category);
    if (filters.purok_id) p.set('purok_id', filters.purok_id);
    if (filters.mine) p.set('mine', 'true');
    setList(null);
    api<ReportItem[]>(`/manage/resident-reports?${p}`).then(setList).catch((e) => setError(errorMessage(e)));
  }, [filters]);
  return (
    <div className="space-y-4">
      <PageHeader title="Resident reports" subtitle="Sira, garbage, peace and order, blotter, health, requests and suggestions." />
      <div className="flex flex-wrap gap-2">
        <select aria-label="Status" className="field-input max-w-[12rem]" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="open">Open</option>
          {['submitted', 'received', 'assigned', 'in_progress', 'resolved', 'closed', 'rejected', 'all'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <select aria-label="Category" className="field-input max-w-[14rem]" value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
          <option value="">All categories</option>
          {Object.entries(REPORT_CATEGORIES).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
        </select>
        <select aria-label="Purok" className="field-input max-w-[10rem]" value={filters.purok_id} onChange={(e) => setFilters({ ...filters, purok_id: e.target.value })}>
          <option value="">All puroks</option>
          {bootstrap?.puroks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={filters.mine} onChange={(e) => setFilters({ ...filters, mine: e.target.checked })} /> Assigned to me</label>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {!list && !error && <Spinner />}
      {list?.length === 0 && <p className="text-muted">Nothing here.</p>}
      <ul className="space-y-2">
        {list?.map((r) => (
          <li key={r.id}>
            <Link to={`/admin/resident-reports/${r.id}`} className={`card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft ${r.urgency === 'urgent' ? 'border-danger/50' : ''}`}>
              <div>
                <p className="font-semibold">{r.urgency === 'urgent' && <span className="text-danger">Urgent · </span>}{r.title}</p>
                <p className="text-sm text-muted">
                  {REPORT_CATEGORIES[r.category]?.label} · {r.report_number} · {r.reporter_name} · {formatDateTime(r.created_at)}{r.purok ? ` · ${r.purok}` : ''}
                  {r.assigned_to_name ? ` · ${r.assigned_to_name}` : ''}{r.flagged_false ? ' · flagged false' : ''}
                </p>
              </div>
              <ServiceStatus status={r.status} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------
// Programs and distributions
// ---------------------------------------------------------------------
type ProgramRow = {
  id: string;
  office_id: string;
  title: string;
  description: string;
  event_date: string | null;
  start_time: string | null;
  venue: string | null;
  target_group: string;
  min_age: number | null;
  max_age: number | null;
  purok_id: string | null;
  assistance_program_id: string | null;
  total_slots: number | null;
  claim_limit: 'person' | 'household';
  claim_deadline: string | null;
  status: string;
  post_id: string | null;
  counts?: Record<string, number>;
};
type Req = { item_text: string; when_needed: 'upload_before' | 'bring_on_day' };

const GROUPS: Record<string, string> = { residents: 'All verified residents', youth: 'Youth', parents: 'Parents and guardians', seniors: 'Senior citizens', purok: 'One purok', program: 'Assistance program (e.g. 4Ps)' };

export function ProgramsManagePage() {
  const [list, setList] = useState<ProgramRow[] | null>(null);
  const [editing, setEditing] = useState<{ program: ProgramRow | null; requirements: Req[] } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api<ProgramRow[]>('/manage/programs').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function edit(id: string) {
    try {
      const d = await api<{ program: ProgramRow; requirements: Req[] }>(`/manage/programs/${id}`);
      setEditing(d);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Programs and distributions" subtitle="School supplies, relief packs, vaccination drives, payouts." actions={!editing && <button className="btn-primary" onClick={() => setEditing({ program: null, requirements: [] })}>New program</button>} />
      {error && <Alert tone="danger">{error}</Alert>}
      {editing && <ProgramEditor initial={editing} onDone={() => { setEditing(null); load(); }} />}
      {!list && !error && <Spinner />}
      <ul className="space-y-2">
        {list?.map((p) => (
          <li key={p.id} className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">{p.title} <ServiceStatus status={p.status} /></p>
              <p className="text-sm text-muted">
                {GROUPS[p.target_group]}{p.event_date ? ` · ${formatDate(p.event_date)}` : ''}
                {' · '}{Object.entries(p.counts ?? {}).map(([k, v]) => `${v} ${k}`).join(', ') || 'no registrations'}
              </p>
            </div>
            <div className="flex gap-2">
              <Link to={`/admin/distributions/${p.id}`} className="btn-primary">Claim desk</Link>
              <button className="btn-secondary" onClick={() => edit(p.id)}>Edit</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProgramEditor({ initial, onDone }: { initial: { program: ProgramRow | null; requirements: Req[] }; onDone: () => void }) {
  const { me, bootstrap } = useAuth();
  const p = initial.program;
  const offices = me?.managedOffices ?? [];
  const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
  const [f, setF] = useState({
    office_id: p?.office_id ?? offices[0]?.id ?? '',
    title: p?.title ?? '',
    description: p?.description ?? '',
    event_date: p?.event_date ?? '',
    start_time: p?.start_time ?? '',
    venue: p?.venue ?? '',
    target_group: p?.target_group ?? 'residents',
    min_age: p?.min_age?.toString() ?? '',
    max_age: p?.max_age?.toString() ?? '',
    purok_id: p?.purok_id ?? '',
    assistance_program_id: p?.assistance_program_id ?? '',
    total_slots: p?.total_slots?.toString() ?? '',
    claim_limit: p?.claim_limit ?? 'person',
    claim_deadline: toLocal(p?.claim_deadline ?? null),
    status: p?.status ?? 'open',
  });
  const [reqs, setReqs] = useState<Req[]>(initial.requirements);
  const [pics, setPics] = useState<File[]>([]);
  const ph = usePhotos('program', p ? [p.id] : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (v: string) => (v === '' ? null : Number(v));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      ...f,
      event_date: f.event_date || null,
      start_time: f.start_time || null,
      venue: f.venue || null,
      min_age: num(f.min_age),
      max_age: num(f.max_age),
      purok_id: f.target_group === 'purok' ? f.purok_id || null : null,
      assistance_program_id: f.target_group === 'program' ? f.assistance_program_id || null : null,
      total_slots: num(f.total_slots),
      claim_deadline: f.claim_deadline ? new Date(f.claim_deadline).toISOString() : null,
      requirements: reqs.filter((r) => r.item_text.trim().length >= 2),
    };
    try {
      let id = p?.id;
      if (id) await api(`/manage/programs/${id}`, { method: 'PUT', json: body });
      else id = (await api<{ id: string }>('/manage/programs', { method: 'POST', json: body })).id;
      await uploadContentPhotos('program', id, pics);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function announce() {
    if (!p) return;
    setMsg('');
    try {
      const r = await api<{ done: string[] }>(`/manage/programs/${p.id}/announce`, { method: 'POST', json: { post: true, chat: true, notify: true } });
      setMsg(`Announced: ${r.done.join(', ')}.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4">
      <h2 className="text-lg font-semibold">{p ? 'Edit program' : 'New program'}</h2>
      {error && <Alert tone="danger">{error}</Alert>}
      {msg && <Alert tone="ok">{msg}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        {offices.length > 1 && (
          <Field id="pg-office" label="Office">
            <select id="pg-office" className="field-input" value={f.office_id} onChange={set('office_id')}>{offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          </Field>
        )}
        <div className="sm:col-span-2"><Field id="pg-title" label="Title"><input id="pg-title" required minLength={3} maxLength={150} className="field-input" value={f.title} onChange={set('title')} /></Field></div>
        <div className="sm:col-span-2"><Field id="pg-desc" label="Description"><textarea id="pg-desc" rows={3} className="field-input" value={f.description} onChange={set('description')} /></Field></div>
        <Field id="pg-date" label="Date"><input id="pg-date" type="date" className="field-input" value={f.event_date} onChange={set('event_date')} /></Field>
        <Field id="pg-time" label="Time"><input id="pg-time" placeholder="8:00 AM to 12 noon" className="field-input" value={f.start_time} onChange={set('start_time')} /></Field>
        <Field id="pg-venue" label="Venue"><input id="pg-venue" className="field-input" value={f.venue} onChange={set('venue')} /></Field>
        <Field id="pg-group" label="Who qualifies">
          <select id="pg-group" className="field-input" value={f.target_group} onChange={set('target_group')}>{Object.entries(GROUPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </Field>
        {f.target_group === 'purok' && (
          <Field id="pg-purok" label="Purok"><select id="pg-purok" required className="field-input" value={f.purok_id} onChange={set('purok_id')}><option value="">Choose…</option>{bootstrap?.puroks.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        )}
        {f.target_group === 'program' && (
          <Field id="pg-ap" label="Assistance program"><select id="pg-ap" required className="field-input" value={f.assistance_program_id} onChange={set('assistance_program_id')}><option value="">Choose…</option>{bootstrap?.programs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        )}
        <Field id="pg-min" label="Minimum age (optional)"><input id="pg-min" type="number" min={0} max={120} className="field-input" value={f.min_age} onChange={set('min_age')} /></Field>
        <Field id="pg-max" label="Maximum age (optional)"><input id="pg-max" type="number" min={0} max={120} className="field-input" value={f.max_age} onChange={set('max_age')} /></Field>
        <Field id="pg-slots" label="Slots (empty = no limit)" hint="When full, new registrations go to the waitlist."><input id="pg-slots" type="number" min={1} className="field-input" value={f.total_slots} onChange={set('total_slots')} /></Field>
        <Field id="pg-limit" label="Claim limit"><select id="pg-limit" className="field-input" value={f.claim_limit} onChange={set('claim_limit')}><option value="person">One per person</option><option value="household">One per household</option></select></Field>
        <Field id="pg-deadline" label="Registration deadline" hint="After this, unconfirmed registrations expire and slots stop."><input id="pg-deadline" type="datetime-local" className="field-input" value={f.claim_deadline} onChange={set('claim_deadline')} /></Field>
        <Field id="pg-status" label="Status"><select id="pg-status" className="field-input" value={f.status} onChange={set('status')}>{['draft', 'open', 'closed', 'completed'].map((s) => <option key={s}>{s}</option>)}</select></Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="font-semibold">Requirements</legend>
        {reqs.map((r, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <input aria-label={`Requirement ${i + 1}`} className="field-input flex-1" value={r.item_text} onChange={(e) => setReqs((x) => x.map((y, j) => (j === i ? { ...y, item_text: e.target.value } : y)))} />
            <select aria-label="When" className="field-input w-48" value={r.when_needed} onChange={(e) => setReqs((x) => x.map((y, j) => (j === i ? { ...y, when_needed: e.target.value as Req['when_needed'] } : y)))}>
              <option value="bring_on_day">Bring on the day</option>
              <option value="upload_before">Upload before</option>
            </select>
            <button type="button" className="btn-secondary" aria-label="Remove requirement" onClick={() => setReqs((x) => x.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button type="button" className="btn-secondary" onClick={() => setReqs((x) => [...x, { item_text: '', when_needed: 'bring_on_day' }])}>Add requirement</button>
      </fieldset>
      {p && <div><p className="field-label">Pictures already added</p><ManagePhotos type="program" id={p.id} photos={ph.photos[p.id]} onChange={ph.reload} /></div>}
      <PhotoPicker files={pics} onChange={setPics} label={p ? 'Add more pictures (optional)' : 'Pictures (optional): poster, venue, what will be given'} />
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        {p && p.status === 'open' && <button type="button" className="btn-secondary" onClick={announce}>Announce (post, group chat, notify)</button>}
        <button type="button" className="btn-secondary" onClick={onDone}>Close</button>
      </div>
    </form>
  );
}

type Registration = {
  id: string;
  user_id: string;
  status: string;
  claim_code: string;
  full_name: string;
  address: string;
  age?: number | null;
  return_reason: string | null;
  claimed_at: string | null;
  created_at: string;
  files?: { requirement_id: string; url: string | null }[];
};

type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** Camera QR scan where the browser supports it; manual code entry always works. */
export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let stop = false;
    const Detector = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
    const detector = new Detector({ formats: ['qr_code'] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        while (!stop) {
          const found = await detector.detect(videoRef.current).catch(() => []);
          if (found[0]?.rawValue) {
            onCode(found[0].rawValue);
            setOn(false);
            break;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch {
        setOn(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, onCode]);
  if (!supported) return null;
  return (
    <div>
      <button type="button" className="btn-secondary" onClick={() => setOn((x) => !x)}>{on ? 'Stop camera' : 'Scan QR'}</button>
      {on && <video ref={videoRef} className="mt-2 w-full max-w-sm rounded" muted playsInline />}
    </div>
  );
}

export function ProgramDeskPage() {
  const { id } = useParams();
  const [regs, setRegs] = useState<Registration[] | null>(null);
  const [tab, setTab] = useState<'desk' | 'list'>('desk');
  const [code, setCode] = useState('');
  const [lookup, setLookup] = useState<{ matches: Registration[]; bring_on_day: { id: string; item_text: string }[] } | null>(null);
  const [checks, setChecks] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api<Registration[]>(`/manage/programs/${id}/registrations`).then(setRegs).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  const find = useCallback(async (value: string) => {
    setError('');
    setMsg('');
    setChecks([]);
    try {
      setLookup(await api(`/manage/programs/${id}/lookup?code=${encodeURIComponent(value)}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  async function claim(regId: string) {
    setError('');
    try {
      await api(`/manage/registrations/${regId}/claim`, { method: 'POST', json: { bring_checks: checks } });
      setMsg('Released. Logged with your name and the time.');
      setLookup(null);
      setCode('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function review(regId: string, action: 'approve' | 'return' | 'cancel') {
    const reason = action === 'approve' ? undefined : window.prompt(action === 'return' ? 'What needs fixing?' : 'Reason (optional)') ?? undefined;
    if (action === 'return' && !reason) return;
    try {
      await api(`/manage/registrations/${regId}/review`, { method: 'POST', json: { action, reason } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Claim desk" actions={<button className="btn-secondary" onClick={() => downloadFile(`/manage/programs/${id}/export`, 'program-list.csv').catch((e) => setError(errorMessage(e)))}>Export list (CSV)</button>} />
      <div className="flex gap-2">
        <button className={tab === 'desk' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('desk')}>Claim</button>
        <button className={tab === 'list' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('list')}>Registrations ({regs?.length ?? '…'})</button>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {msg && <Alert tone="ok">{msg}</Alert>}
      {tab === 'desk' && (
        <div className="space-y-4">
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void find(code.trim()); }}>
            <Field id="code" label="Claim code or name"><input id="code" autoFocus className="field-input text-lg tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <button className="btn-primary">Find</button>
            <Scanner onCode={(c) => { setCode(c); void find(c); }} />
          </form>
          {lookup && lookup.matches.length === 0 && <Alert tone="warn">No registration matches. They may not be registered for this program.</Alert>}
          {lookup?.matches.map((m) => (
            <div key={m.id} className="card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xl font-semibold">{m.full_name}{m.age != null ? `, ${m.age}` : ''}</p>
                  <p className="text-sm text-muted">{m.address} · code {m.claim_code}</p>
                </div>
                <ServiceStatus status={m.status} />
              </div>
              {m.status === 'claimed' && <Alert tone="danger" title="Already claimed">{formatDateTime(m.claimed_at)}</Alert>}
              {m.status === 'approved' && (
                <>
                  {lookup.bring_on_day.map((b) => (
                    <label key={b.id} className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" className="h-5 w-5" checked={checks.includes(b.id)} onChange={(e) => setChecks((x) => (e.target.checked ? [...x, b.id] : x.filter((y) => y !== b.id)))} /> {b.item_text}
                    </label>
                  ))}
                  <button className="btn-primary" disabled={checks.length < lookup.bring_on_day.length} onClick={() => claim(m.id)}>Release</button>
                </>
              )}
              {['registered', 'returned', 'waitlisted'].includes(m.status) && <p className="text-warn">Not approved yet. Check their files under Registrations.</p>}
            </div>
          ))}
        </div>
      )}
      {tab === 'list' && (
        <ul className="space-y-2">
          {regs?.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">{r.full_name} <ServiceStatus status={r.status} /></p>
                <p className="text-sm text-muted">{r.claim_code} · {formatDate(r.created_at)}{r.return_reason ? ` · ${r.return_reason}` : ''}</p>
                {r.files && r.files.length > 0 && <p className="text-sm">{r.files.map((f, i) => f.url && <a key={i} className="mr-2 underline" href={f.url} target="_blank" rel="noreferrer">File {i + 1}</a>)}</p>}
              </div>
              {['registered', 'returned', 'waitlisted', 'approved'].includes(r.status) && (
                <div className="flex gap-2">
                  {r.status !== 'approved' && <button className="btn-secondary" onClick={() => review(r.id, 'approve')}>Approve</button>}
                  {r.status === 'registered' && <button className="btn-secondary" onClick={() => review(r.id, 'return')}>Return</button>}
                  <button className="btn-secondary text-danger" onClick={() => review(r.id, 'cancel')}>Cancel</button>
                </div>
              )}
              {!['cancelled', 'expired'].includes(r.status) && <MessageButton type="registration" id={r.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// VAWC desk (protection order requests)
// ---------------------------------------------------------------------
type ProtectionRow = { id: string; full_name: string | null; status: string; handled_by_name: string | null; created_at: string };
type ProtectionDetail = {
  request: { id: string; message: string; safe_contact: string | null; safe_time: string | null; status: string; created_at: string };
  person: { full_name: string; birthdate: string; address: string; phone: string | null } | null;
  notes: { id: string; author_id: string | null; note: string; created_at: string }[];
  author_names: Record<string, string>;
};

export function ProtectionPage() {
  const [list, setList] = useState<ProtectionRow[] | null>(null);
  const [status, setStatus] = useState('open');
  const [open, setOpen] = useState<ProtectionDetail | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api<ProtectionRow[]>(`/manage/protection?status=${status}`).then(setList).catch((e) => setError(errorMessage(e)));
  }, [status]);
  useEffect(load, [load]);

  async function view(id: string) {
    try {
      setOpen(await api<ProtectionDetail>(`/manage/protection/${id}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function update(body: { status?: string; note?: string }) {
    if (!open) return;
    try {
      await api(`/manage/protection/${open.request.id}`, { method: 'POST', json: body });
      setNote('');
      await view(open.request.id);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Confidential desk" subtitle="Protection order and VAWC requests. Every view is recorded in the audit log." />
      {error && <Alert tone="danger">{error}</Alert>}
      {open ? (
        <div className="card space-y-3">
          <button className="btn-secondary" onClick={() => setOpen(null)}>Back to list</button>
          <p className="text-sm text-muted">{formatDateTime(open.request.created_at)} · <ServiceStatus status={open.request.status} /></p>
          {open.person && <p className="font-semibold">{open.person.full_name} · {open.person.address}{open.person.phone ? ` · ${open.person.phone}` : ''}</p>}
          <p className="whitespace-pre-wrap">{open.request.message}</p>
          {open.request.safe_contact && <p><span className="font-semibold">Safe contact:</span> {open.request.safe_contact}</p>}
          {open.request.safe_time && <p><span className="font-semibold">Safe time:</span> {open.request.safe_time}</p>}
          <Alert tone="warn">Use only the safe contact and time given. Do not call or message the household phone unless the person said it is safe.</Alert>
          <div className="flex flex-wrap gap-2">
            {['received', 'in_progress', 'closed'].map((s) => <button key={s} className={open.request.status === s ? 'btn-primary' : 'btn-secondary'} onClick={() => update({ status: s })}>{s.replace('_', ' ')}</button>)}
          </div>
          <ol className="space-y-2">
            {open.notes.map((n) => <li key={n.id} className="rounded bg-canvas p-2 text-sm"><span className="text-muted">{formatDateTime(n.created_at)} · {n.author_id ? open.author_names[n.author_id] : ''}</span><p className="whitespace-pre-wrap">{n.note}</p></li>)}
          </ol>
          <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) void update({ note }); }} className="space-y-2">
            <label htmlFor="pn" className="field-label">Case note</label>
            <textarea id="pn" rows={3} className="field-input" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="btn-secondary">Add note</button>
          </form>
        </div>
      ) : (
        <>
          <div className="flex gap-2">{['open', 'closed', 'all'].map((s) => <button key={s} className={s === status ? 'btn-primary' : 'btn-secondary'} onClick={() => setStatus(s)}>{s}</button>)}</div>
          {!list && <Spinner />}
          {list?.length === 0 && <p className="text-muted">No requests.</p>}
          <ul className="space-y-2">
            {list?.map((r) => (
              <li key={r.id}>
                <button className="card flex w-full flex-wrap items-center justify-between gap-2 text-left hover:bg-brand-soft" onClick={() => view(r.id)}>
                  <span><span className="font-semibold">{r.full_name}</span> <span className="text-sm text-muted">· {formatDateTime(r.created_at)}{r.handled_by_name ? ` · ${r.handled_by_name}` : ''}</span></span>
                  <ServiceStatus status={r.status} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Assisted desk
// ---------------------------------------------------------------------
type DeskResident = { id: string; full_name: string; birthdate: string; address: string; status: string };

export function DeskPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [list, setList] = useState<DeskResident[] | null>(null);
  const [pick, setPick] = useState<DeskResident | null>(null);
  const [error, setError] = useState('');
  async function search(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      setList(await api<DeskResident[]>(`/manage/desk/residents?q=${encodeURIComponent(q)}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  const qs = pick ? `?for=${pick.id}&name=${encodeURIComponent(pick.full_name)}` : '';
  return (
    <div className="space-y-4">
      <PageHeader title="Assisted desk" subtitle="For walk-in residents without a phone or who need help. Ask to see a valid ID first." />
      {error && <Alert tone="danger">{error}</Alert>}
      {!pick ? (
        <>
          <form onSubmit={search} className="flex flex-wrap gap-2">
            <input aria-label="Resident name" placeholder="Resident's name" minLength={2} required className="field-input max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn-primary">Find</button>
          </form>
          {list?.length === 0 && <Alert tone="warn">No account found. The resident can sign up at the desk with staff help, using their own email.</Alert>}
          <ul className="space-y-2">
            {list?.map((r) => (
              <li key={r.id}>
                <button className="card flex w-full flex-wrap items-center justify-between gap-2 text-left hover:bg-brand-soft" onClick={() => setPick(r)} disabled={r.status !== 'verified'}>
                  <span><span className="font-semibold">{r.full_name}</span> <span className="text-sm text-muted">· born {formatDate(r.birthdate)} · {r.address}</span></span>
                  <span className="text-sm">{r.status === 'verified' ? 'Select' : r.status}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="card space-y-3">
          <p className="text-lg font-semibold">{pick.full_name}</p>
          <p className="text-sm text-muted">Born {formatDate(pick.birthdate)} · {pick.address}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => navigate(`/services/request${qs}`)}>Request a document</button>
            <button className="btn-primary" onClick={() => navigate(`/reports/new${qs}`)}>File a report</button>
            <Link className="btn-secondary" to="/admin/distributions">Register for a program</Link>
            <button className="btn-secondary" onClick={() => setPick(null)}>Another resident</button>
          </div>
          <p className="text-sm text-muted">To register for a program: open the program's page and add <code>{qs}</code> to the address, or use the claim desk list.</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Monthly summary
// ---------------------------------------------------------------------
type Stats = {
  month: string;
  scope: string;
  requests: { by_type: { name: string; submitted: number; released: number; denied: number; fees: number }[]; total_submitted: number; total_released: number; fees_collected: number };
  reports: { total: number; resolved: number; avg_days_to_resolve: number | null; by_category: { category: string; count: number }[] };
  programs: { title: string; claimed: number }[];
  new_verified_residents: number | null;
};

export function StatsPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setData(null);
    api<Stats>(`/manage/stats?month=${month}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [month]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Monthly summary"
        actions={
          <div className="flex gap-2">
            <input type="month" aria-label="Month" className="field-input" value={month} onChange={(e) => setMonth(e.target.value)} />
            <button className="btn-secondary" onClick={() => downloadFile(`/manage/stats?month=${month}&format=csv`, `summary-${month}.csv`).catch((e) => setError(errorMessage(e)))}>Download CSV</button>
          </div>
        }
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && (
        <>
          <p className="text-sm text-muted">{data.scope}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Requests received', data.requests.total_submitted],
              ['Documents released', data.requests.total_released],
              ['Fees collected', peso(data.requests.fees_collected)],
              ['Reports received', data.reports.total],
              ['Reports resolved', data.reports.resolved],
              ['Average days to resolve', data.reports.avg_days_to_resolve ?? '—'],
              ...(data.new_verified_residents !== null ? [['New verified residents', data.new_verified_residents] as const] : []),
            ].map(([l, v]) => (
              <div key={String(l)} className="card"><p className="text-sm font-semibold text-muted">{l}</p><p className="mt-1 text-2xl font-bold">{v}</p></div>
            ))}
          </div>
          {data.requests.by_type.length > 0 && (
            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="mb-2 text-left text-lg font-semibold">Requests by type</caption>
                <thead><tr className="border-b border-line"><th className="py-2">Type</th><th>Received</th><th>Released</th><th>Denied</th><th>Fees</th></tr></thead>
                <tbody>{data.requests.by_type.map((r) => <tr key={r.name} className="border-b border-line"><td className="py-2">{r.name}</td><td>{r.submitted}</td><td>{r.released}</td><td>{r.denied}</td><td>{peso(r.fees)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {data.reports.by_category.length > 0 && (
            <div className="card">
              <h2 className="mb-2 text-lg font-semibold">Reports by category</h2>
              <ul>{data.reports.by_category.map((c) => <li key={c.category}>{REPORT_CATEGORIES[c.category]?.label ?? c.category}: {c.count}</li>)}</ul>
            </div>
          )}
          {data.programs.length > 0 && (
            <div className="card">
              <h2 className="mb-2 text-lg font-semibold">Distributions claimed</h2>
              <ul>{data.programs.map((p) => <li key={p.title}>{p.title}: {p.claimed}</li>)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Backups
// ---------------------------------------------------------------------
export function ExportsPage() {
  const { hasRole } = useAuth();
  const [days, setDays] = useState<{ day: string; files: { name: string; path: string; size: number | null }[] }[] | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api<typeof days>('/manage/exports').then(setDays).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);
  async function open(path: string) {
    try {
      const { url } = await api<{ url: string }>('/manage/exports/link', { method: 'POST', json: { path } });
      window.location.href = url;
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function runNow() {
    setMsg('Running…');
    try {
      await api('/jobs/daily', { method: 'POST' });
      setMsg('Done.');
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Backups" subtitle="Daily CSV copies of residents, released documents and the audit log. Kept about 30 days." actions={hasRole('super_admin') && <button className="btn-secondary" onClick={runNow}>Run daily job now</button>} />
      {msg && <p role="status">{msg}</p>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!days && !error && <Spinner />}
      {days?.length === 0 && <p className="text-muted">No backups yet. Schedule the daily job (see README).</p>}
      <ul className="space-y-2">
        {days?.map((d) => (
          <li key={d.day} className="card">
            <p className="font-semibold">{formatDate(d.day)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {d.files.map((f) => <button key={f.path} className="btn-secondary" onClick={() => open(f.path)}>{f.name}</button>)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
