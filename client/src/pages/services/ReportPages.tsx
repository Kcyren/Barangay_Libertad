import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { fitPhoto } from '../../lib/image';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { FeedbackBox } from '../community/ResidentExtras';
import { KP_NATURE, KpCaseCard, KpCheck, KpGuide, type KpCaseInfo } from './KpCase';
import { AssistedBanner, Field, ServiceStatus, Timeline, useAssisted, type TimelineItem } from '../../components/services';

/** Report types, in the order residents see them. `hidden` ones still show on older reports. */
export const REPORT_CATEGORIES: Record<string, { label: string; hint: string; office?: string; private?: boolean; icon?: string; hidden?: boolean }> = {
  blotter: { icon: '📝', label: 'Blotter / incident', hint: 'Fights, threats, theft, harassment, noise, property damage.', office: 'Barangay office · private', private: true },
  mediation: { icon: '⚖️', label: 'Katarungan pang Barangay', hint: 'Complaint for mediation: disputes between neighbors, unpaid debts, boundary and family disputes, settled by the Lupon.', office: 'Lupon Tagapamayapa · private', private: true },
  repair: { icon: '🔧', label: 'Broken or damaged facilities', hint: 'Streetlights, roads, drainage, water lines, waiting sheds, the court.', office: 'Barangay office' },
  garbage: { icon: '🌿', label: 'Sanitation and environment', hint: 'Uncollected garbage, illegal dumping, clogged canals, stray animals, illegal cutting of trees.', office: 'Barangay office' },
  peace_order: { icon: '🛡️', label: 'Peace and order', hint: 'Suspicious persons, curfew and drinking violations, illegal gambling.', office: 'Barangay Tanod' },
  health: { icon: '➕', label: 'Health concerns', hint: 'Dengue breeding sites, sick neighbors needing a BHW visit, sanitation hazards.', office: 'Health Center' },
  disaster: { icon: '🌊', label: 'Disaster and emergency', hint: 'Flooding, landslide, fire, fallen trees and power lines, evacuation needs. Sent as urgent.', office: 'Barangay office (BDRRM)' },
  suggestion: { icon: '💡', label: 'Suggestions and requests', hint: 'Project ideas, program requests, feedback on services. Suggestions can be anonymous.', office: 'Barangay office' },
  request: { icon: '💡', label: 'Request', hint: 'Ask the barangay for help or an action', hidden: true },
  other: { icon: '•', label: 'Other', hint: 'Anything not listed above.', office: 'Barangay office' },
};

export type ReportItem = {
  id: string;
  report_number: string;
  category: string;
  title: string;
  status: string;
  urgency: 'normal' | 'urgent';
  purok: string | null;
  office: string | null;
  created_at: string;
  merged_into: string | null;
  reporter_name?: string | null;
  assigned_to_name?: string | null;
  flagged_false?: boolean;
};

export function ReportFormPage() {
  const { bootstrap } = useAuth();
  const assisted = useAssisted();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [category, setCategory] = useState(() => { const c = params.get('category') ?? ''; return REPORT_CATEGORIES[c] && !REPORT_CATEGORIES[c]!.hidden ? c : ''; });
  const [kpOk, setKpOk] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', purok_id: '', landmark: '', occurred_at: '', urgency: 'normal', complainant: '', respondent: '', narrative: '', witnesses: '', nature: '' });
  const [anonymous, setAnonymous] = useState(false);
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    setError('');
    try {
      const resized = await Promise.all([...files].slice(0, 3 - photos.length).map((f) => fitPhoto(f)));
      setPhotos((p) => [...p, ...resized].slice(0, 3));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function locate() {
    if (!navigator.geolocation) return setError('This device cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (pos) => setCoords({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }),
      () => setError('Location was not shared. You can describe the place instead.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData();
    data.set('category', category);
    for (const [k, v] of Object.entries(form)) {
      if (k === 'occurred_at') data.set(k, v ? new Date(v).toISOString() : '');
      else if (k === 'nature') { if (category === 'mediation') data.set(k, v); }
      else if (category === 'blotter' || category === 'mediation' || !['complainant', 'respondent', 'narrative', 'witnesses'].includes(k)) data.set(k, v);
    }
    data.set('is_anonymous', String(category === 'suggestion' && anonymous));
    if (coords) {
      data.set('latitude', String(coords.lat));
      data.set('longitude', String(coords.lng));
    }
    if (assisted) data.set('for_user_id', assisted.id);
    photos.forEach((p, i) => data.append('photos', p, `photo-${i + 1}.jpg`));
    try {
      const created = await api<{ id: string }>('/resident-reports', { method: 'POST', form: data });
      navigate(assisted ? `/admin/resident-reports/${created.id}` : `/reports/${created.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (!category) {
    return (
      <div>
        {assisted && <AssistedBanner name={assisted.name} />}
        <PageHeader title="Report a problem" subtitle="For emergencies, call the hotline. Reports are read during office hours." />
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(REPORT_CATEGORIES).filter(([, c]) => !c.hidden).map(([key, c]) => (
            <li key={key}>
              <button className="card flex h-full w-full gap-3 text-left hover:bg-brand-soft" onClick={() => setCategory(key)}>
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-lg">{c.icon}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{c.label}</span>
                  {c.hint && <span className="mt-1 block text-sm text-muted">{c.hint}</span>}
                  {c.office && <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${c.private ? 'bg-[#f3ecdf] text-[#896a32]' : 'bg-canvas text-muted'}`}>{c.private ? '🔒 ' : ''}{c.office}</span>}
                </span>
              </button>
            </li>
          ))}
          <li>
            <Link to="/help" className="card flex h-full gap-3 border-danger/40 text-left hover:bg-danger-soft">
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-danger-soft text-lg">💜</span>
              <span className="min-w-0">
                <span className="block font-semibold text-danger">VAWC and child protection</span>
                <span className="mt-1 block text-sm text-muted">Abuse or violence against women and children. Opens the confidential help page; only the VAW desk sees it.</span>
                <span className="mt-2 inline-block rounded-full bg-danger-soft px-2 py-0.5 text-[0.7rem] font-semibold text-danger">🔒 VAW desk · confidential</span>
              </span>
            </Link>
          </li>
        </ul>
      </div>
    );
  }

  if (category === 'mediation' && !kpOk) {
    return (
      <div className="space-y-5">
        {assisted && <AssistedBanner name={assisted.name} />}
        <PageHeader title="Katarungan pang Barangay" subtitle="Settle disputes at the barangay before going to court. Check first if your case can be handled here." />
        <KpGuide />
        <KpCheck onPass={() => setKpOk(true)} />
        <button type="button" className="btn-secondary" onClick={() => setCategory('')}>Back to report types</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {assisted && <AssistedBanner name={assisted.name} />}
      <PageHeader title={REPORT_CATEGORIES[category]!.label} subtitle={REPORT_CATEGORIES[category]!.hint} />
      {category === 'disaster' && <Alert tone="danger" title="Life in danger? Call the hotline now.">{bootstrap?.settings.office_hotline ? `Barangay hotline: ${bootstrap.settings.office_hotline}. ` : ''}This report is sent as urgent, but a phone call is faster.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="card grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field id="r-title" label="Short title" hint="Example: Streetlight out near the chapel">
            <input id="r-title" required minLength={3} maxLength={150} className="field-input" value={form.title} onChange={set('title')} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field id="r-desc" label="What happened?">
            <textarea id="r-desc" required minLength={5} maxLength={5000} rows={5} className="field-input" value={form.description} onChange={set('description')} />
          </Field>
        </div>
        <Field id="r-purok" label="Purok (optional)">
          <select id="r-purok" className="field-input" value={form.purok_id} onChange={set('purok_id')}>
            <option value="">Not sure</option>
            {bootstrap?.puroks.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field id="r-landmark" label="Landmark (optional)">
          <input id="r-landmark" maxLength={200} className="field-input" value={form.landmark} onChange={set('landmark')} />
        </Field>
        <Field id="r-when" label="When did it happen? (optional)">
          <input id="r-when" type="datetime-local" className="field-input" value={form.occurred_at} onChange={set('occurred_at')} />
        </Field>
        <Field id="r-urgency" label="How urgent?">
          <select id="r-urgency" className="field-input" value={form.urgency} onChange={set('urgency')}>
            <option value="normal">Normal</option>
            <option value="urgent">Urgent (still call the hotline for emergencies)</option>
          </select>
        </Field>
        <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-secondary" onClick={locate}>Add my location</button>
          {coords && <span className="text-sm">Location added ({coords.lat}, {coords.lng}) <button type="button" className="underline" onClick={() => setCoords(null)}>remove</button></span>}
        </div>
      </div>

      {(category === 'blotter' || category === 'mediation') && (
        <fieldset className="card grid gap-4 sm:grid-cols-2">
          <legend className="px-1 font-semibold">{category === 'mediation' ? 'Complaint details (Katarungan pang Barangay)' : 'Blotter details'}</legend>
          {category === 'mediation' && <p className="sm:col-span-2 text-sm text-muted">The Punong Barangay will call both sides to a mediation hearing. You get a case number and are notified of each hearing. Only the Barangay office sees this complaint.</p>}
          {category === 'mediation' && (
            <div className="sm:col-span-2">
              <Field id="b-nature" label="What kind of dispute?">
                <select id="b-nature" required className="field-input" value={form.nature} onChange={set('nature')}>
                  <option value="">Choose…</option>
                  {Object.entries(KP_NATURE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
            </div>
          )}
          <Field id="b-comp" label="Complainant (who is reporting)">
            <input id="b-comp" required maxLength={200} className="field-input" value={form.complainant} onChange={set('complainant')} />
          </Field>
          <Field id="b-resp" label={category === 'mediation' ? 'Respondent (the other side: full name and address)' : 'Respondent (who it is about)'}>
            <input id="b-resp" required maxLength={200} className="field-input" value={form.respondent} onChange={set('respondent')} />
          </Field>
          <div className="sm:col-span-2">
            <Field id="b-narr" label="Narrative">
              <textarea id="b-narr" required rows={5} maxLength={5000} className="field-input" value={form.narrative} onChange={set('narrative')} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id="b-wit" label="Witnesses (optional)">
              <input id="b-wit" maxLength={1000} className="field-input" value={form.witnesses} onChange={set('witnesses')} />
            </Field>
          </div>
        </fieldset>
      )}

      <div className="card space-y-3">
        <p className="font-semibold">Photos (up to 3, optional)</p>
        <div className="flex flex-wrap gap-3">
          {photos.map((p, i) => (
            <div key={i} className="relative">
              <img src={URL.createObjectURL(p)} alt={`Photo ${i + 1}`} className="h-24 w-24 rounded object-cover" />
              <button type="button" className="absolute right-1 top-1 rounded bg-surface px-1 text-sm" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((x) => x.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          {photos.length < 3 && (
            <label className="btn-secondary cursor-pointer">
              Add photo
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => addPhotos(e.target.files)} />
            </label>
          )}
        </div>
        {category === 'suggestion' && (
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
            Send anonymously (officials will not see your name)
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
        <button type="button" className="btn-secondary" onClick={() => setCategory('')}>Back</button>
      </div>
    </form>
  );
}

export function MyReportsPage() {
  const [list, setList] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<ReportItem[]>('/resident-reports').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  return (
    <div>
      <PageHeader title="My reports" actions={<Link to="/reports/new" className="btn-primary">New report</Link>} />
      {error && <Alert tone="danger">{error}</Alert>}
      {!list && !error && <Spinner />}
      {list?.length === 0 && <p className="text-muted">No reports yet.</p>}
      <ul className="space-y-3">
        {list?.map((r) => (
          <li key={r.id}>
            <Link to={`/reports/${r.id}`} className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
              <div>
                <p className="font-semibold">{r.title}</p>
                <p className="text-sm text-muted">{REPORT_CATEGORIES[r.category]?.label} · {r.report_number} · {formatDate(r.created_at)}</p>
              </div>
              <ServiceStatus status={r.status} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type ReportDetail = {
  report: ReportItem & {
    description: string;
    landmark: string | null;
    latitude: number | null;
    longitude: number | null;
    occurred_at: string | null;
    is_anonymous: boolean;
    resolved_at: string | null;
    photos: { id: string; kind: string; url: string | null }[];
    blotter: { complainant: string; respondent: string; narrative: string; witnesses: string | null; logbook_entry_no: string | null } | null;
    kp_case?: KpCaseInfo | null;
  };
  timeline: TimelineItem[];
  can_handle: boolean;
  actor_names?: Record<string, string>;
  offices?: { id: string; name: string }[];
  staff_by_office?: { office_id: string; people: { id: string; name: string }[] }[];
  reporter?: { full_name: string; phone: string | null; address: string } | null;
  repeat_warnings?: { report_id: string; report_number: string; respondent: string; status: string }[];
  assigned_office_id?: string;
  assigned_to?: string | null;
};

/** One page for the resident and for staff; staff get the handling panel. */
export function ReportDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState<ReportDetail | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api<ReportDetail>(`/resident-reports/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  const r = data.report;
  return (
    <div className="space-y-5">
      <PageHeader title={r.title} subtitle={`${REPORT_CATEGORIES[r.category]?.label} · ${r.report_number} · ${formatDateTime(r.created_at)}`} actions={<ServiceStatus status={r.status} />} />
      {r.merged_into && <Alert tone="info">This report is tracked together with another report about the same problem.</Alert>}
      {data.repeat_warnings && data.repeat_warnings.length > 0 && (
        <Alert tone="warn" title="Other open blotters name a similar respondent">
          <ul className="ml-5 list-disc">{data.repeat_warnings.map((w) => <li key={w.report_id}><Link className="underline" to={`/admin/resident-reports/${w.report_id}`}>{w.report_number}</Link>: {w.respondent} ({w.status})</li>)}</ul>
        </Alert>
      )}
      <div className="card space-y-2">
        {data.can_handle && (
          <p><span className="font-semibold">Reported by:</span> {r.is_anonymous ? 'Anonymous' : data.reporter ? `${data.reporter.full_name}${data.reporter.phone ? ` · ${data.reporter.phone}` : ''}` : '—'}</p>
        )}
        <p className="whitespace-pre-wrap">{r.description}</p>
        {(r.purok || r.landmark) && <p><span className="font-semibold">Where:</span> {[r.purok, r.landmark].filter(Boolean).join(', ')}</p>}
        {r.latitude !== null && r.longitude !== null && (
          <p><a className="underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${r.latitude}&mlon=${r.longitude}#map=18/${r.latitude}/${r.longitude}`}>Open the location on a map</a></p>
        )}
        {r.occurred_at && <p><span className="font-semibold">When:</span> {formatDateTime(r.occurred_at)}</p>}
        {r.urgency === 'urgent' && <p className="font-semibold text-danger">Marked urgent</p>}
        {r.office && <p><span className="font-semibold">Handled by:</span> {r.office}{r.assigned_to_name ? ` · ${r.assigned_to_name}` : ''}</p>}
        {r.photos.length > 0 && (
          <div className="flex flex-wrap gap-3 pt-2">
            {r.photos.map((p) => p.url && (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                <img src={p.url} alt={p.kind === 'resolution' ? 'Proof the problem was fixed' : 'Photo from the report'} className="h-28 w-28 rounded object-cover" />
                {p.kind === 'resolution' && <span className="block text-xs text-ok">After</span>}
              </a>
            ))}
          </div>
        )}
      </div>
      {r.blotter && (
        <div className="card space-y-1">
          <h2 className="text-lg font-semibold">{r.category === 'mediation' ? 'Complaint details' : 'Blotter details'}</h2>
          <p><span className="font-semibold">Complainant:</span> {r.blotter.complainant}</p>
          <p><span className="font-semibold">Respondent:</span> {r.blotter.respondent}</p>
          <p className="whitespace-pre-wrap"><span className="font-semibold">Narrative:</span> {r.blotter.narrative}</p>
          {r.blotter.witnesses && <p><span className="font-semibold">Witnesses:</span> {r.blotter.witnesses}</p>}
          {r.blotter.logbook_entry_no && <p><span className="font-semibold">Logbook entry:</span> {r.blotter.logbook_entry_no}</p>}
        </div>
      )}
      {r.kp_case && <KpCaseCard kp={r.kp_case} canHandle={data.can_handle} onChange={load} />}
      {data.can_handle && <HandlePanel data={data} onDone={load} />}
      {!data.can_handle && ['resolved', 'closed', 'rejected'].includes(r.status) && <FeedbackBox targetType="report" targetId={r.id} />}
      <section>
        <h2 className="mb-2 text-lg font-semibold">Updates</h2>
        <Timeline items={data.timeline} names={data.actor_names} />
      </section>
    </div>
  );
}

function HandlePanel({ data, onDone }: { data: ReportDetail; onDone: () => void }) {
  const r = data.report;
  const [status, setStatus] = useState('');
  const [message, setMessage] = useState('');
  const [internal, setInternal] = useState(false);
  const [office, setOffice] = useState(data.assigned_office_id ?? '');
  const [assignee, setAssignee] = useState(data.assigned_to ?? '');
  const [logbook, setLogbook] = useState(r.blotter?.logbook_entry_no ?? '');
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [mergeInto, setMergeInto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const people = data.staff_by_office?.find((s) => s.office_id === office)?.people ?? [];

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData();
    if (status) f.set('status', status);
    if (message) f.set('message', message);
    f.set('is_internal', String(internal));
    if (office !== data.assigned_office_id) f.set('assigned_office_id', office);
    if (assignee !== (data.assigned_to ?? '')) f.set('assigned_to', assignee);
    if (r.blotter) f.set('logbook_entry_no', logbook);
    if (photo) f.set('resolution_photo', photo, 'after.jpg');
    try {
      await api(`/manage/resident-reports/${r.id}/update`, { method: 'POST', form: f });
      setStatus('');
      setMessage('');
      setPhoto(null);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  async function merge() {
    if (!mergeInto.trim()) return;
    try {
      await api(`/manage/resident-reports/${r.id}/merge`, { method: 'POST', json: { into: mergeInto.trim() } });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function flag() {
    try {
      await api(`/manage/resident-reports/${r.id}/flag`, { method: 'POST', json: { flagged: !r.flagged_false } });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 border-brand/40">
      <h2 className="text-lg font-semibold">Handle this report</h2>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="h-status" label="Change status">
          <select id="h-status" className="field-input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Keep ({r.status.replace('_', ' ')})</option>
            {['received', 'assigned', 'in_progress', 'resolved', 'closed', 'rejected'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
          </select>
        </Field>
        {r.category !== 'blotter' && r.category !== 'mediation' && (
          <Field id="h-office" label="Office">
            <select id="h-office" className="field-input" value={office} onChange={(e) => { setOffice(e.target.value); setAssignee(''); }}>
              {data.offices?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
        )}
        <Field id="h-assign" label="Assigned to">
          <select id="h-assign" className="field-input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Nobody yet</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      </div>
      <Field id="h-msg" label="Message" hint={internal ? 'Internal: only staff see it.' : 'The resident sees this and is notified.'}>
        <textarea id="h-msg" rows={3} maxLength={2000} className="field-input" value={message} onChange={(e) => setMessage(e.target.value)} />
      </Field>
      <label className="flex items-center gap-2">
        <input type="checkbox" className="h-5 w-5" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
        Internal note only
      </label>
      {r.blotter && (
        <Field id="h-logbook" label="Logbook entry number">
          <input id="h-logbook" maxLength={60} className="field-input max-w-xs" value={logbook} onChange={(e) => setLogbook(e.target.value)} />
        </Field>
      )}
      <div>
        <label className="btn-secondary cursor-pointer">
          {photo ? 'Proof photo added' : 'Add "after" photo'}
          <input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhoto(await fitPhoto(f)); }} />
        </label>
      </div>
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn-secondary" onClick={flag}>{r.flagged_false ? 'Remove false-report flag' : 'Flag as false report'}</button>
      </div>
      <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
        <Field id="h-merge" label="Same problem as report number">
          <input id="h-merge" placeholder="RPT-…" className="field-input" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)} />
        </Field>
        <button type="button" className="btn-secondary" onClick={merge}>Merge</button>
      </div>
    </form>
  );
}
