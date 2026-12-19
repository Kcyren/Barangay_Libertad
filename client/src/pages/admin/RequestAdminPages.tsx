import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field, peso, QrImage, ServiceStatus, Timeline, type TimelineItem } from '../../components/services';
import { MessageResident } from '../../components/OfficeMessages';
import type { FormFieldDef, RequestItem } from '../services/RequestPages';

const FILTERS = [
  ['active', 'To do'],
  ['submitted', 'New'],
  ['under_review', 'Under review'],
  ['approved', 'Approved'],
  ['ready', 'Ready for pickup'],
  ['returned', 'Returned'],
  ['released', 'Released'],
  ['all', 'All'],
] as const;

export function RequestsQueuePage() {
  const [status, setStatus] = useState('active');
  const [typeId, setTypeId] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{ requests: RequestItem[]; types: { id: string; name: string }[] } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const p = new URLSearchParams({ status });
    if (typeId) p.set('type_id', typeId);
    if (search) p.set('q', search);
    setData(null);
    api<typeof data>(`/manage/requests?${p}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [status, typeId, search]);

  return (
    <div className="space-y-4">
      <PageHeader title="Document requests" actions={<Link to="/admin/desk" className="btn-secondary">Assisted desk</Link>} />
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([k, l]) => <button key={k} className={k === status ? 'btn-primary' : 'btn-secondary'} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}>
        <input aria-label="Search by name or request number" placeholder="Name or request no. (scan the claim stub QR into this box)" className="field-input max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Request type" className="field-input max-w-xs" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          <option value="">All types</option>
          {data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="btn-secondary">Search</button>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <Spinner />}
      {data?.requests.length === 0 && <p className="text-muted">Nothing here.</p>}
      <ul className="space-y-2">
        {data?.requests.map((r) => (
          <li key={r.id}>
            <Link to={`/admin/requests/${r.id}`} className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
              <div>
                <p className="font-semibold">{r.resident_name} <span className="font-normal text-muted">· {r.type?.name}</span></p>
                <p className="text-sm text-muted">{r.request_number} · {formatDateTime(r.created_at)}{r.purok ? ` · ${r.purok}` : ''}{r.exemption ? ` · Exemption: ${r.exemption.name}` : ''}{r.assisted ? ' · Assisted' : ''}</p>
              </div>
              <ServiceStatus status={r.status} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type ManageDetail = {
  request: RequestItem;
  events: TimelineItem[];
  what_to_bring: string[];
  type: { name: string; form_fields: FormFieldDef[]; purposes: string[]; needs_pb_approval?: boolean };
  resident: { full_name: string; birthdate: string; sex: string | null; address: string; phone: string | null; status: string; purok: string | null; age: number };
  exemption_proof_url: string | null;
  blotter_matches: { report_id: string; report_number: string; respondent: string; status: string }[];
  actor_names: Record<string, string>;
  prints: { created_at: string; is_reprint: boolean }[];
};

export function RequestManagePage() {
  const { id } = useParams();
  const { hasRole } = useAuth();
  const [data, setData] = useState<ManageDetail | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [exemption, setExemption] = useState<'' | 'approve' | 'reject'>('');
  const [checks, setChecks] = useState({ id_checked: false, fee_recorded: false, signed_and_thumbmarked: false, dry_seal_applied: false });
  const [orNumber, setOrNumber] = useState('');
  const [payOr, setPayOr] = useState('');
  const [busy, setBusy] = useState(false);
  const [fixParts, setFixParts] = useState<string[]>([]);
  const load = useCallback(() => {
    api<ManageDetail>(`/requests/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  const pbOnly = !!data?.type.needs_pb_approval;
  const isPB = hasRole('barangay_admin');
  async function act(action: string) {
    setBusy(true);
    setError('');
    try {
      await api(`/manage/requests/${id}/action`, { method: 'POST', json: { action, message: message || undefined, exemption: exemption || undefined, fields: action === 'return' ? fixParts : undefined } });
      setFixParts([]);
      setMessage('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  async function markPaid(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/manage/requests/${id}/paid`, { method: 'POST', json: { or_number: payOr } });
      setPayOr('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function release(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/manage/requests/${id}/release`, { method: 'POST', json: { ...checks, or_number: orNumber || undefined } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  async function voidIt() {
    const reason = window.prompt('Why is this document void? (for example: lost, replaced by a new request)');
    if (!reason) return;
    try {
      await api(`/manage/requests/${id}/void`, { method: 'POST', json: { reason } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  const r = data.request;
  const s = r.raw_status;
  const allChecked = Object.values(checks).every(Boolean);
  return (
    <div className="space-y-5">
      <PageHeader title={`${r.type?.name}: ${data.resident.full_name}`} subtitle={`${r.request_number} · sent ${formatDateTime(r.created_at)}${r.assisted ? ' · assisted desk' : ''}`} actions={<ServiceStatus status={r.status} />} />
      {error && <Alert tone="danger">{error}</Alert>}
      {data.resident.status !== 'verified' && <Alert tone="warn">This account is {data.resident.status}.</Alert>}
      {pbOnly && ['submitted', 'under_review'].includes(s) && (
        <Alert tone="info" title="Needs the Punong Barangay's approval">
          {isPB
            ? 'You give the final yes or no on this paper.'
            : s === 'under_review'
              ? 'Checked and waiting for the Punong Barangay. You can still return it for fixing or message the resident.'
              : 'Check the details, then tap "Checked: send to the Punong Barangay". Only the Punong Barangay can approve or deny it.'}
        </Alert>
      )}
      {data.blotter_matches.length > 0 && (
        <Alert tone="warn" title="Open blotter cases name a similar respondent">
          <p>Check before approving. The decision is yours.</p>
          <ul className="ml-5 list-disc">{data.blotter_matches.map((b) => <li key={b.report_id}><Link className="underline" to={`/admin/resident-reports/${b.report_id}`}>{b.report_number}</Link>: {b.respondent} ({b.status})</li>)}</ul>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-1">
          <h2 className="text-lg font-semibold">Resident</h2>
          <p>{data.resident.full_name}, {data.resident.age}{data.resident.sex ? `, ${data.resident.sex}` : ''}</p>
          <p>{data.resident.address}{data.resident.purok ? ` · ${data.resident.purok}` : ''}</p>
          {data.resident.phone && <p>{data.resident.phone}</p>}
          <p className="text-sm text-muted">Born {formatDate(data.resident.birthdate)}</p>
        </div>
        <div className="card space-y-1">
          <h2 className="text-lg font-semibold">Request</h2>
          {data.type.form_fields.map((f) => r.form_data[f.key] && <p key={f.key}><span className="font-semibold">{f.label}:</span> {r.form_data[f.key]}</p>)}
          {(r.purposes.length > 0 || r.other_purpose) && <p><span className="font-semibold">Purpose:</span> {[...r.purposes, r.other_purpose].filter(Boolean).join(', ')}</p>}
          {r.preferred_pickup_date && <p><span className="font-semibold">Preferred pickup:</span> {formatDate(r.preferred_pickup_date)}</p>}
          <p><span className="font-semibold">Fee:</span> {peso(r.fee)}{r.fee_locked ? ' (locked)' : ' (locks on approval)'}</p>
          {r.exemption && (
            <p>
              <span className="font-semibold">Exemption:</span> {r.exemption.name} ({r.exemption.status}){' '}
              {data.exemption_proof_url && <a className="underline" href={data.exemption_proof_url} target="_blank" rel="noreferrer">View proof</a>}
            </p>
          )}
          {r.or_number && <p><span className="font-semibold">OR no.:</span> {r.or_number}</p>}
          {r.fee !== null && r.fee > 0 && <p><span className="font-semibold">Payment:</span> {r.paid_at ? <span className="font-semibold text-ok">Paid {formatDateTime(r.paid_at)}</span> : <span className="font-semibold text-warn">Not paid yet</span>}</p>}
          {r.valid_until && <p><span className="font-semibold">Valid until:</span> {formatDate(r.valid_until)}</p>}
        </div>
      </div>

      {r.fee !== null && r.fee > 0 && !r.paid_at && ['approved', 'ready'].includes(s) && (
        <form onSubmit={markPaid} className="card space-y-3 border-l-4 border-l-warn">
          <h2 className="text-lg font-semibold">Payment at the hall</h2>
          <p className="text-sm text-muted">When the resident pays {peso(r.fee)}, write the official receipt number and tap Mark as paid. The money is added to the funds board.</p>
          <div className="flex flex-wrap items-end gap-2">
            <Field id="pay-or" label="Official receipt (OR) number">
              <input id="pay-or" required maxLength={40} className="field-input max-w-xs" value={payOr} onChange={(e) => setPayOr(e.target.value)} />
            </Field>
            <button className="btn-primary" disabled={busy || !payOr.trim()}>Mark as paid</button>
          </div>
        </form>
      )}

      {['submitted', 'under_review', 'approved'].includes(s) && (
        <div className="card space-y-3">
          <h2 className="text-lg font-semibold">Action</h2>
          {r.exemption?.status === 'claimed' && s !== 'approved' && (
            <fieldset className="flex flex-wrap gap-4">
              <legend className="font-semibold">Fee exemption</legend>
              <label className="flex items-center gap-2"><input type="radio" name="ex" checked={exemption === 'approve'} onChange={() => setExemption('approve')} /> Approve (no fee)</label>
              <label className="flex items-center gap-2"><input type="radio" name="ex" checked={exemption === 'reject'} onChange={() => setExemption('reject')} /> Reject (regular fee)</label>
            </fieldset>
          )}
          <fieldset className="rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-semibold">If you return it: which parts must be fixed?</legend>
            <p className="mb-2 text-xs text-muted">Tick only what is wrong (for example a blurred picture). The resident fixes just those, not the whole form. Tick nothing to reopen the whole form.</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {[
                ...data.type.form_fields.map((f) => [f.key, f.label] as const),
                ...(data.type.purposes.length ? [['purposes', 'Purpose'] as const] : []),
                ['pickup_date', 'Pickup date'] as const,
                ...(r.exemption ? [['exemption', 'Proof for the fee exemption'] as const] : []),
              ].map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={fixParts.includes(k)} onChange={(e) => setFixParts((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} />
                  {l}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Name, birthdate or address wrong? Those come from the resident's account: correct them in Accounts.</p>
          </fieldset>
          <Field id="a-msg" label="Message to the resident" hint="Required when returning or denying: say what to fix, or why it is denied.">
            <textarea id="a-msg" rows={2} maxLength={1000} className="field-input" value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {s === 'submitted' && <button className={pbOnly && !isPB ? 'btn-primary' : 'btn-secondary'} disabled={busy} onClick={() => act('review')}>{pbOnly && !isPB ? 'Checked: send to the Punong Barangay' : 'Mark under review'}</button>}
            {s !== 'approved' && (!pbOnly || isPB) && <button className="btn-primary" disabled={busy} onClick={() => act('approve')}>Approve</button>}
            {s !== 'approved' && <button className="btn-secondary" disabled={busy} onClick={() => act('return')}>Return for fixing</button>}
            {s !== 'approved' && (!pbOnly || isPB) && <button className="btn-secondary text-danger" disabled={busy} onClick={() => act('deny')}>Deny</button>}
            {s === 'approved' && <button className="btn-primary" disabled={busy} onClick={() => act('ready')}>{r.type?.requires_pickup ? 'Ready for pickup' : 'Mark done'}</button>}
            <button className="btn-secondary" disabled={busy || !message} onClick={() => act('note')}>Save as internal note</button>
          </div>
        </div>
      )}

      {!['cancelled', 'void'].includes(s) && <MessageResident type="request" id={r.id} />}

      {s === 'ready' && (
        <form onSubmit={release} className="card space-y-3">
          <h2 className="text-lg font-semibold">Release checklist</h2>
          {([
            ['id_checked', 'Valid ID checked'],
            ['fee_recorded', r.fee && r.fee > 0 ? `Fee of ${peso(r.fee)} received and recorded` : 'No fee due (confirmed)'],
            ['signed_and_thumbmarked', 'Resident signed and gave a right thumbmark'],
            ['dry_seal_applied', 'Dry seal applied'],
          ] as const).map(([k, l]) => (
            <label key={k} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5" checked={checks[k]} onChange={(e) => setChecks((c) => ({ ...c, [k]: e.target.checked }))} /> {l}
            </label>
          ))}
          {r.fee !== null && r.fee > 0 && !r.paid_at && (
            <Field id="or" label="Official receipt number">
              <input id="or" required maxLength={40} className="field-input max-w-xs" value={orNumber} onChange={(e) => setOrNumber(e.target.value)} />
            </Field>
          )}
          <button className="btn-primary" disabled={busy || !allChecked}>Released</button>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        {['ready', 'released'].includes(s) && <Link to={r.type?.slug === 'clearance' ? `/requests/${id}/paper` : `/admin/requests/${id}/print`} className="btn-secondary">{data.prints.length ? 'Reprint' : 'Print'}</Link>}
        {!['denied', 'cancelled'].includes(s) && <Link to={`/requests/${id}/paper`} className="btn-secondary">{['ready', 'released'].includes(s) ? 'View the paper' : 'Preview the filled-in form'}</Link>}
        {s === 'released' && !r.is_void && <button className="btn-secondary text-danger" onClick={voidIt}>Mark void</button>}
      </div>
      {data.prints.length > 0 && <p className="text-sm text-muted">Printed {data.prints.length} time(s); last {formatDateTime(data.prints[data.prints.length - 1]!.created_at)}.</p>}
      <section>
        <h2 className="mb-2 text-lg font-semibold">Timeline</h2>
        <Timeline items={data.events} names={data.actor_names} />
      </section>
    </div>
  );
}

type PrintData = {
  settings: { barangay_name: string; municipality: string | null; province: string | null; punong_barangay_name: string | null; logo_url: string | null };
  title: string;
  body: string;
  request_number: string;
  verification_code: string | null;
  fee: number;
  or_number: string | null;
  exempt: boolean;
  issued_date: string | null;
  valid_until: string | null;
  reprint: boolean;
};

export function RequestPrintPage() {
  const { id } = useParams();
  const [data, setData] = useState<PrintData | null>(null);
  const [error, setError] = useState('');
  const [paper, setPaper] = useState<'A4' | 'legal'>('A4');
  const started = useRef(false);
  useEffect(() => {
    // Each open of this page logs one print (the guard stops a double log in development).
    if (started.current) return;
    started.current = true;
    api<PrintData>(`/manage/requests/${id}/print`, { method: 'POST' }).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  const s = data.settings;
  return (
    <div>
      <style>{`@media print { @page { size: ${paper === 'A4' ? 'A4' : 'legal'}; margin: 18mm; } header, nav, footer, .no-print { display: none !important; } main { max-width: none !important; padding: 0 !important; } body { background: white; } }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={() => window.print()}>Print</button>
        <label className="flex items-center gap-2">Paper
          <select className="field-input" value={paper} onChange={(e) => setPaper(e.target.value as 'A4' | 'legal')}>
            <option value="A4">A4</option>
            <option value="legal">Legal</option>
          </select>
        </label>
        <Link to={`/admin/requests/${id}`} className="btn-secondary">Back</Link>
        {data.reprint && <span className="text-sm font-semibold text-warn">Reprint (logged)</span>}
      </div>
      <article className="mx-auto max-w-[180mm] bg-white p-8 font-serif text-black">
        <header className="text-center" style={{ display: 'block' }}>
          {s.logo_url && <img src={s.logo_url} alt="" className="mx-auto mb-2 h-20 w-20 object-contain" />}
          <p>Republic of the Philippines</p>
          {s.province && <p>Province of {s.province}</p>}
          {s.municipality && <p>{s.municipality}</p>}
          <p className="text-lg font-bold">{s.barangay_name.toUpperCase()}</p>
          <p className="font-semibold">OFFICE OF THE PUNONG BARANGAY</p>
        </header>
        <h1 className="my-8 text-center text-2xl font-bold tracking-wide">{data.title}</h1>
        <div className="whitespace-pre-wrap text-justify leading-8">{data.body}</div>
        <div className="mt-16 flex items-end justify-between gap-6">
          <div className="text-sm">
            {data.verification_code && <QrImage value={`${window.location.origin}/verify/${data.verification_code}`} size={110} label="Scan to check this document" />}
            <p className="mt-1">No. {data.request_number}</p>
            <p>{data.exempt ? 'Fee: exempt' : data.fee > 0 ? `Fee: ${peso(data.fee)}${data.or_number ? ` · OR ${data.or_number}` : ''}` : 'Fee: none'}</p>
            {data.valid_until && <p>Valid until {formatDate(data.valid_until)}</p>}
            <p className="mt-6">Signature: ____________________</p>
            <p>Right thumbmark: ☐</p>
          </div>
          <div className="text-center">
            <p className="font-bold uppercase">{s.punong_barangay_name ?? '______________________'}</p>
            <p>Punong Barangay</p>
          </div>
        </div>
      </article>
    </div>
  );
}

type TypeRow = {
  id: string;
  name: string;
  slug: string;
  is_active: boolean;
  description: string | null;
  requires_pickup: boolean;
  validity_days: number | null;
  template_title: string | null;
  template_body: string | null;
  checks_blotter: boolean;
  needs_pb_approval?: boolean;
  privacy_level: string;
  current_fee: number;
  fee_history: { amount: number; effective_from: string }[];
  exemption_ids: string[];
  what_to_bring: string[];
};
type ExemptionType = { id: string; name: string; proof_required: boolean; proof_hint: string | null; is_active: boolean };

export function RequestTypesPage() {
  const [data, setData] = useState<{ types: TypeRow[]; exemption_types: ExemptionType[] } | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    api<typeof data>('/manage/request-types').then(setData).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);
  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  return (
    <div className="space-y-4">
      <PageHeader title="Request types and fees" subtitle="Fee changes apply to new requests only; approved requests keep their locked fee." />
      {error && <Alert tone="danger">{error}</Alert>}
      <ul className="space-y-2">
        {data.types.map((t) => (
          <li key={t.id} className="card">
            <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id}>
              <span className="font-semibold">{t.name}{t.privacy_level === 'private' ? ' (private)' : ''}{!t.is_active ? ' — off' : ''}</span>
              <span className="text-sm">{peso(t.current_fee)}</span>
            </button>
            {open === t.id && <TypeEditor type={t} exemptions={data.exemption_types} onSaved={load} />}
          </li>
        ))}
      </ul>
      <ExemptionTypes list={data.exemption_types} onSaved={load} />
    </div>
  );
}

function TypeEditor({ type, exemptions, onSaved }: { type: TypeRow; exemptions: ExemptionType[]; onSaved: () => void }) {
  const [form, setForm] = useState({
    is_active: type.is_active,
    description: type.description ?? '',
    requires_pickup: type.requires_pickup,
    validity_days: type.validity_days ? String(type.validity_days) : '',
    template_title: type.template_title ?? '',
    template_body: type.template_body ?? '',
    checks_blotter: type.checks_blotter,
    needs_pb_approval: !!type.needs_pb_approval,
  });
  const [fee, setFee] = useState(String(type.current_fee));
  const [feeDate, setFeeDate] = useState(new Date().toISOString().slice(0, 10));
  const [bring, setBring] = useState(type.what_to_bring.join('\n'));
  const [exIds, setExIds] = useState(type.exemption_ids);
  const [msg, setMsg] = useState('');

  async function run(fn: () => Promise<unknown>) {
    setMsg('');
    try {
      await fn();
      setMsg('Saved.');
      onSaved();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Offered to residents</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.requires_pickup} onChange={(e) => setForm({ ...form, requires_pickup: e.target.checked })} /> Picked up at the hall</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.checks_blotter} onChange={(e) => setForm({ ...form, checks_blotter: e.target.checked })} /> Warn about open blotters</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.needs_pb_approval} onChange={(e) => setForm({ ...form, needs_pb_approval: e.target.checked })} /> Only the Punong Barangay can approve</label>
        <Field id={`vd-${type.id}`} label="Valid for (days, empty = no expiry)">
          <input id={`vd-${type.id}`} type="number" min={1} className="field-input" value={form.validity_days} onChange={(e) => setForm({ ...form, validity_days: e.target.value })} />
        </Field>
      </div>
      <Field id={`d-${type.id}`} label="Description">
        <input id={`d-${type.id}`} className="field-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>
      <Field id={`tt-${type.id}`} label="Printed title">
        <input id={`tt-${type.id}`} className="field-input" value={form.template_title} onChange={(e) => setForm({ ...form, template_title: e.target.value })} />
      </Field>
      <Field id={`tb-${type.id}`} label="Printed text" hint="Placeholders: {{full_name}} {{age}} {{sex}} {{birthdate}} {{address}} {{purok}} {{purposes}} {{issued_date}} {{valid_until}} {{barangay_name}} {{municipality}} {{province}} {{punong_barangay}} {{request_number}}, plus any form field key.">
        <textarea id={`tb-${type.id}`} rows={8} className="field-input font-mono text-sm" value={form.template_body} onChange={(e) => setForm({ ...form, template_body: e.target.value })} />
      </Field>
      <button
        className="btn-primary"
        onClick={() =>
          run(() =>
            api(`/manage/request-types/${type.id}`, {
              method: 'PUT',
              json: { ...form, description: form.description || null, validity_days: form.validity_days ? Number(form.validity_days) : null, template_title: form.template_title || null, template_body: form.template_body || null },
            }),
          )
        }
      >
        Save settings
      </button>

      <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
        <Field id={`fee-${type.id}`} label="New fee (₱)"><input id={`fee-${type.id}`} type="number" min={0} step="0.01" className="field-input w-32" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
        <Field id={`fd-${type.id}`} label="Starting"><input id={`fd-${type.id}`} type="date" className="field-input" value={feeDate} onChange={(e) => setFeeDate(e.target.value)} /></Field>
        <button className="btn-secondary" onClick={() => run(() => api(`/manage/request-types/${type.id}/fee`, { method: 'POST', json: { amount: Number(fee), effective_from: feeDate } }))}>Set fee</button>
      </div>
      {type.fee_history.length > 0 && <p className="text-xs text-muted">History: {type.fee_history.map((f) => `${peso(f.amount)} from ${f.effective_from}`).join(' · ')}</p>}

      <div className="border-t border-line pt-3">
        <Field id={`wb-${type.id}`} label="What to bring (one per line)">
          <textarea id={`wb-${type.id}`} rows={4} className="field-input" value={bring} onChange={(e) => setBring(e.target.value)} />
        </Field>
        <button className="btn-secondary mt-2" onClick={() => run(() => api(`/manage/request-types/${type.id}/what-to-bring`, { method: 'PUT', json: { items: bring.split('\n').map((x) => x.trim()).filter((x) => x.length >= 2) } }))}>Save list</button>
      </div>

      <fieldset className="border-t border-line pt-3">
        <legend className="font-semibold">Fee exemptions allowed</legend>
        <div className="flex flex-wrap gap-4">
          {exemptions.map((x) => (
            <label key={x.id} className="flex items-center gap-2">
              <input type="checkbox" checked={exIds.includes(x.id)} onChange={(e) => setExIds((ids) => (e.target.checked ? [...ids, x.id] : ids.filter((i) => i !== x.id)))} />
              {x.name}{x.is_active ? '' : ' (off)'}
            </label>
          ))}
        </div>
        <button className="btn-secondary mt-2" onClick={() => run(() => api(`/manage/request-types/${type.id}/exemptions`, { method: 'PUT', json: { exemption_type_ids: exIds } }))}>Save exemptions</button>
      </fieldset>
    </div>
  );
}

function ExemptionTypes({ list, onSaved }: { list: ExemptionType[]; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [proof, setProof] = useState(true);
  const [hint, setHint] = useState('');
  const [msg, setMsg] = useState('');
  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/manage/exemption-types', { method: 'POST', json: { name, proof_required: proof, proof_hint: hint || undefined } });
      setName('');
      setHint('');
      onSaved();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">Exemption types</h2>
      <ul className="space-y-1">
        {list.map((x) => (
          <li key={x.id} className="flex items-center justify-between gap-2">
            <span>{x.name}{x.proof_required ? ' · proof required' : ''}</span>
            <button className="btn-secondary" onClick={() => api(`/manage/exemption-types/${x.id}`, { method: 'PUT', json: { is_active: !x.is_active } }).then(onSaved)}>{x.is_active ? 'Turn off' : 'Turn on'}</button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <Field id="ex-name" label="New exemption (e.g. Senior citizen, PWD, Solo parent)"><input id="ex-name" required className="field-input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field id="ex-hint" label="Proof hint"><input id="ex-hint" className="field-input" value={hint} onChange={(e) => setHint(e.target.value)} /></Field>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={proof} onChange={(e) => setProof(e.target.checked)} /> Proof required</label>
        <button className="btn-secondary">Add</button>
      </form>
      {msg && <p className="text-sm text-danger">{msg}</p>}
    </section>
  );
}
