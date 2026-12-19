import { DocumentPaper, PaperFrame, PaperPrintStyle, type PaperData } from '../../components/DocumentPaper';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { useLang } from '../../lib/i18n';
import { FeedbackBox, PickupPicker } from '../community/ResidentExtras';
import { MessagesFromOffice } from '../../components/OfficeMessages';
import { AssistedBanner, Field, peso, QrImage, ServiceStatus, Timeline, useAssisted, type TimelineItem } from '../../components/services';

export type FormFieldDef = { key: string; label: string; type: 'text' | 'textarea' | 'number' | 'date' | 'select'; options?: string[]; required?: boolean };
export type RequestTypeInfo = {
  id: string;
  slug: string;
  name: string;
  category: 'certificate' | 'permit' | 'dispute' | 'service';
  service_group?: string | null;
  handled_note?: string | null;
  link_to?: string | null;
  description: string | null;
  form_fields: FormFieldDef[];
  purposes: string[];
  requires_pickup: boolean;
  validity_days: number | null;
  is_private: boolean;
  fee: number;
  exemptions: { id: string; name: string; proof_required: boolean; proof_hint: string | null }[];
  what_to_bring: string[];
};
export type RequestItem = {
  id: string;
  request_number: string;
  type: { id: string; slug: string; name: string; requires_pickup: boolean } | null;
  status: string;
  raw_status: string;
  purposes: string[];
  other_purpose: string | null;
  form_data: Record<string, string>;
  preferred_pickup_date: string | null;
  exemption: { name: string; status: string } | null;
  fee: number | null;
  fee_locked: boolean;
  or_number: string | null;
  paid_at?: string | null;
  review_note: string | null;
  /** Parts staff asked to fix; empty means the whole form. */
  change_fields?: string[];
  issued_date: string | null;
  valid_until: string | null;
  verification_code: string | null;
  released_at: string | null;
  created_at: string;
  is_void: boolean;
  assisted: boolean;
  resident_name?: string | null;
  purok?: string | null;
  internal_note?: string | null;
  can_handle?: boolean;
};

/** The barangay's service groups, in this order. */
const GROUPS: { name: string; icon: string; who: string }[] = [
  { name: 'Certificates', icon: '📄', who: 'Secretary prepares, Punong Barangay signs, Treasurer collects fees' },
  { name: 'Permits and clearances', icon: '🏗️', who: 'Secretary processes, Treasurer collects, Punong Barangay approves' },
  { name: 'IDs and records', icon: '🪪', who: 'Secretary' },
  { name: 'Assistance and referrals', icon: '🤝', who: 'Secretary drafts, Punong Barangay or a Kagawad endorses' },
  { name: 'Health', icon: '➕', who: 'Health Center and BHWs' },
  { name: 'Youth', icon: '🏀', who: 'SK Chairperson and SK Kagawads' },
  { name: 'Peace and order', icon: '🛡️', who: 'Chief Tanod' },
  { name: 'Property', icon: '🪑', who: 'Secretary schedules, Punong Barangay approves' },
  { name: 'Disputes', icon: '⚖️', who: 'Lupon Secretary and Punong Barangay' },
];
const OLD_GROUP: Record<string, string> = { certificate: 'Certificates', permit: 'Permits and clearances', dispute: 'Disputes', service: 'Assistance and referrals' };
const groupOf = (t: RequestTypeInfo) => t.service_group || OLD_GROUP[t.category] || 'Certificates';

// Drafts keep only form answers, never uploads, IDs or private details.
const draftKey = (slug: string) => `brgy:draft:request:${slug}`;

export function RequestFormPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const assisted = useAssisted();
  const navigate = useNavigate();
  const [types, setTypes] = useState<RequestTypeInfo[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<RequestTypeInfo[]>('/request-types').then(setTypes).catch((e) => setError(errorMessage(e)));
  }, []);

  const keep = assisted ? `?for=${assisted.id}&name=${encodeURIComponent(assisted.name)}` : '';
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!types) return <Spinner />;

  const type = types.find((t) => t.slug === slug);
  if (type?.link_to) return <Navigate to={type.link_to} replace />;
  if (!slug || !type) return <ServicePicker types={types} keep={keep} assisted={assisted} />;
  return <RequestForm type={type} assistedFor={assisted} replaces={params.get('replaces')} onDone={(id) => navigate(`/requests/${id}`)} />;
}

function ServicePicker({ types, keep, assisted }: { types: RequestTypeInfo[]; keep: string; assisted: { id: string; name: string } | null }) {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = types.filter((t) => (!group || groupOf(t) === group) && (!needle || `${t.name} ${t.description ?? ''}`.toLowerCase().includes(needle)));
  const groups = [...GROUPS, ...[...new Set(types.map(groupOf))].filter((g) => !GROUPS.some((x) => x.name === g)).map((name) => ({ name, icon: '•', who: '' }))]
    .map((g) => ({ ...g, list: shown.filter((t) => groupOf(t) === g.name) }))
    .filter((g) => g.list.length);
  return (
    <div>
      {assisted && <AssistedBanner name={assisted.name} />}
      <PageHeader title="Request a document or service" subtitle="Pick what you need. You will see the fee and what to bring before you send." />
      <div className="mb-5 space-y-3">
        <input type="search" className="field-input max-w-md" placeholder="Search, for example: clearance, indigency, tent" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search services" />
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Service groups">
          {[{ name: '', icon: '', who: '' }, ...GROUPS].map((g) => (
            <button key={g.name || 'all'} role="tab" aria-selected={group === g.name} onClick={() => setGroup(g.name)} className={`min-h-9 whitespace-nowrap rounded-full border px-3 text-xs font-bold transition ${group === g.name ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface text-[#3b6451] hover:bg-brand-soft'}`}>
              {g.name ? `${g.icon} ${g.name}` : 'All services'}
            </button>
          ))}
        </div>
      </div>
      {groups.length === 0 && <p className="card text-muted">No service matches "{q}".</p>}
      <div className="space-y-8">
        {groups.map((g) => (
          <section key={g.name}>
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
              <h2 className="text-lg font-bold">{g.icon} {g.name}</h2>
              {g.who && <p className="text-xs text-muted">{g.who}</p>}
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {g.list.map((t) => (
                <li key={t.id}>
                  <Link to={t.link_to ?? `/services/request/${t.slug}${keep}`} className="card flex h-full flex-col hover:bg-brand-soft">
                    <p className="font-semibold">{t.name}</p>
                    {t.description && <p className="mt-1 text-sm text-muted">{t.description}</p>}
                    <p className="mt-auto pt-2 text-xs font-semibold text-[#3b6451]">
                      {t.link_to ? 'Opens its own page →' : <>{t.fee > 0 ? `Fee: ${peso(t.fee)}` : 'Free'}{t.requires_pickup ? ' · Pick up at the hall' : ''}{t.is_private ? ' · 🔒 Private' : ''}</>}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function RequestForm({ type, assistedFor, replaces, onDone }: { type: RequestTypeInfo; assistedFor: { id: string; name: string } | null; replaces: string | null; onDone: (id: string) => void }) {
  const saved = useMemo(() => {
    if (assistedFor || type.is_private) return null;
    try {
      return JSON.parse(localStorage.getItem(draftKey(type.slug)) ?? 'null') as { form: Record<string, string>; purposes: string[]; other: string } | null;
    } catch {
      return null;
    }
  }, [type.slug, type.is_private, assistedFor]);
  const [form, setForm] = useState<Record<string, string>>(saved?.form ?? {});
  const [purposes, setPurposes] = useState<string[]>(saved?.purposes ?? []);
  const [other, setOther] = useState(saved?.other ?? '');
  const [pickupDate, setPickupDate] = useState('');
  const [exemption, setExemption] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (assistedFor || type.is_private) return;
    localStorage.setItem(draftKey(type.slug), JSON.stringify({ form, purposes, other }));
  }, [form, purposes, other, type.slug, type.is_private, assistedFor]);

  const ex = type.exemptions.find((e) => e.id === exemption);
  const fee = ex ? 0 : type.fee;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData();
    data.set('request_type_id', type.id);
    data.set('form_data', JSON.stringify(form));
    data.set('purposes', JSON.stringify(purposes));
    data.set('other_purpose', other);
    data.set('preferred_pickup_date', pickupDate);
    data.set('exemption_type_id', exemption);
    if (assistedFor) data.set('for_user_id', assistedFor.id);
    if (replaces) data.set('replaces_request_id', replaces);
    if (exemption && proof) data.set('exemption_proof', proof);
    try {
      const created = await api<{ id: string }>('/requests', { method: 'POST', form: data });
      localStorage.removeItem(draftKey(type.slug));
      onDone(created.id);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  return (
    <form onSubmit={submit} className="space-y-5">
      {assistedFor && <AssistedBanner name={assistedFor.name} />}
      <PageHeader title={type.name} subtitle={type.description ?? undefined} />
      {type.is_private && <Alert tone="info">Only the Barangay Secretary and Punong Barangay see this request. Your answers are not saved on this device.</Alert>}
      {replaces && <Alert tone="info">This replaces an earlier document. The old one will show as replaced when checked.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}

      {type.form_fields.length > 0 && (
        <div className="card grid gap-4 sm:grid-cols-2">
          {type.form_fields.map((f) => {
            const id = `ff-${f.key}`;
            const value = form[f.key] ?? '';
            const set = (v: string) => setForm((x) => ({ ...x, [f.key]: v }));
            const label = `${f.label}${f.required ? '' : ' (optional)'}`;
            return (
              <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
                <Field id={id} label={label}>
                  {f.type === 'textarea' ? (
                    <textarea id={id} rows={4} required={f.required} maxLength={2000} className="field-input" value={value} onChange={(e) => set(e.target.value)} />
                  ) : f.type === 'select' ? (
                    <select id={id} required={f.required} className="field-input" value={value} onChange={(e) => set(e.target.value)}>
                      <option value="">Choose…</option>
                      {f.options?.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input id={id} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} step="any" required={f.required} maxLength={200} className="field-input" value={value} onChange={(e) => set(e.target.value)} />
                  )}
                </Field>
              </div>
            );
          })}
        </div>
      )}

      {type.purposes.length > 0 && (
        <fieldset className="card">
          <legend className="px-1 font-semibold">Purpose (choose one or more)</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {type.purposes.map((p) => (
              <label key={p} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="h-5 w-5" checked={purposes.includes(p)} onChange={(e) => setPurposes((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} />
                {p}
              </label>
            ))}
          </div>
          <div className="mt-3">
            <Field id="other-purpose" label="Other purpose (optional)">
              <input id="other-purpose" maxLength={200} className="field-input" value={other} onChange={(e) => setOther(e.target.value)} />
            </Field>
          </div>
        </fieldset>
      )}

      <div className="card space-y-4">
        {type.requires_pickup && (
          <Field id="pickup" label="Preferred pickup date (optional)" hint="The office tells you when it is ready.">
            <input id="pickup" type="date" min={today} className="field-input max-w-xs" value={pickupDate} onChange={(e) => setPickupDate(e.target.value)} />
          </Field>
        )}
        {type.exemptions.length > 0 && (
          <Field id="exemption" label="Fee exemption (optional)">
            <select id="exemption" className="field-input max-w-sm" value={exemption} onChange={(e) => setExemption(e.target.value)}>
              <option value="">None</option>
              {type.exemptions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
        )}
        {ex && (
          <Field id="proof" label={`Proof for ${ex.name}${ex.proof_required ? '' : ' (optional)'}`} hint={ex.proof_hint ?? 'Photo or PDF, up to 10 MB. Bring the original at pickup.'}>
            <input id="proof" type="file" accept="image/*,application/pdf" required={ex.proof_required} className="field-input" onChange={(e) => setProof(e.target.files?.[0] ?? null)} />
          </Field>
        )}
        <p className="text-lg">
          <span className="font-semibold">Fee:</span> {fee > 0 ? `${peso(fee)}, paid at the barangay hall` : ex ? 'No fee if your exemption is approved' : 'No fee'}
        </p>
        {type.what_to_bring.length > 0 && (
          <div>
            <p className="font-semibold">What to bring at pickup</p>
            <ul className="ml-5 list-disc text-sm">{type.what_to_bring.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
        <Link to="/services/request" className="btn-secondary">Back</Link>
      </div>
    </form>
  );
}

export function MyRequestsPage() {
  const [list, setList] = useState<RequestItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<RequestItem[]>('/requests').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  return (
    <div>
      <PageHeader title="My requests" actions={<Link to="/services/request" className="btn-primary">New request</Link>} />
      {error && <Alert tone="danger">{error}</Alert>}
      {!list && !error && <Spinner />}
      {list && list.length === 0 && <p className="text-muted">No requests yet.</p>}
      {list && list.length > 0 && (
        <ul className="space-y-3">
          {list.map((r) => (
            <li key={r.id}>
              <Link to={`/requests/${r.id}`} className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
                <div>
                  <p className="font-semibold">{r.type?.name}</p>
                  <p className="text-sm text-muted">{r.request_number} · {formatDate(r.created_at)}</p>
                </div>
                <ServiceStatus status={r.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Detail = { request: RequestItem; events: TimelineItem[]; what_to_bring: string[]; type: { name: string; form_fields: FormFieldDef[]; purposes: string[] } };

export function RequestDetailPage() {
  const { id } = useParams();
  const { t } = useLang();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api<Detail>(`/requests/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  async function cancel() {
    if (!window.confirm('Cancel this request?')) return;
    try {
      await api(`/requests/${id}/cancel`, { method: 'POST' });
      load();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  const r = data.request;
  const verifyUrl = r.verification_code ? `${window.location.origin}/verify/${r.verification_code}` : null;
  return (
    <div className="space-y-5">
      <PageHeader title={r.type?.name ?? 'Request'} subtitle={`Request ${r.request_number} · sent ${formatDateTime(r.created_at)}`} actions={<ServiceStatus status={r.status} />} />
      {msg && <Alert tone="danger">{msg}</Alert>}
      <MessagesFromOffice type="request" id={r.id} />
      {r.status === 'returned' && (
        <Alert tone="warn" title="Please fix your request">
          <p>{r.review_note}</p>
          <ResubmitForm item={r} type={data.type} onDone={load} />
        </Alert>
      )}
      {r.status === 'denied' && <Alert tone="danger" title="Denied">{r.review_note}</Alert>}

      {r.status === 'ready' && (
        <div className="card space-y-3 border-ok/50">
          <h2 className="text-lg font-semibold text-ok">Ready for pickup: claim stub</h2>
          <div className="flex flex-wrap items-center gap-5">
            <QrImage value={r.request_number} label={`QR code for request ${r.request_number}`} />
            <div>
              <p className="text-2xl font-bold tracking-wider">{r.request_number}</p>
              <p>Show this at the barangay hall.</p>
              <p className="mt-2"><span className="font-semibold">Fee:</span> {r.fee && r.fee > 0 ? `${peso(r.fee)}, paid at the hall` : 'No fee due'}</p>
            </div>
          </div>
          <PickupPicker requestId={r.id} />
          {data.what_to_bring.length > 0 && (
            <div>
              <p className="font-semibold">Bring</p>
              <ul className="ml-5 list-disc">{data.what_to_bring.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
        </div>
      )}

      {(r.status === 'released' || r.status === 'expired') && (
        <div className="card space-y-2">
          <p><span className="font-semibold">Released:</span> {formatDateTime(r.released_at)}</p>
          {r.valid_until && <p><span className="font-semibold">Valid until:</span> {formatDate(r.valid_until)}</p>}
          {verifyUrl && <p className="text-sm text-muted">Anyone can check it is genuine by scanning the QR code on the document.</p>}
          <div className="flex flex-wrap gap-2">
            {r.type && <Link to={`/services/request/${r.type.slug}`} className="btn-secondary">Request again</Link>}
            {r.type && <Link to={`/services/request/${r.type.slug}?replaces=${r.id}`} className="btn-secondary">Lost it? Request a replacement</Link>}
          </div>
        </div>
      )}

      {!['denied', 'cancelled'].includes(r.raw_status) && !r.is_void && (
        <div className="card space-y-3 border-l-4 border-l-[#b99a64]">
          <h2 className="text-lg font-semibold">Your filled-in form</h2>
          <p className="text-sm text-muted">Your details are already on the paper. Choose one:</p>
          <ol className="space-y-1.5 text-sm">
            <li><b>1. Print it yourself</b> and bring it to the barangay hall when you are told it is approved, or on your pickup date, for the Punong Barangay's signature, the dry seal and the fee (if any).</li>
            <li><b>2. Or just wait.</b> The barangay prints it for you, and you claim it on your schedule.</li>
          </ol>
          <Link to={`/requests/${r.id}/paper`} className="btn-primary">View and print my form</Link>
        </div>
      )}

      <div className="card space-y-2">
        <h2 className="text-lg font-semibold">Details</h2>
        {data.type.form_fields.map((f) => r.form_data[f.key] && <p key={f.key}><span className="font-semibold">{f.label}:</span> {r.form_data[f.key]}</p>)}
        {(r.purposes.length > 0 || r.other_purpose) && <p><span className="font-semibold">Purpose:</span> {[...r.purposes, r.other_purpose].filter(Boolean).join(', ')}</p>}
        {r.exemption && <p><span className="font-semibold">Exemption:</span> {r.exemption.name} ({r.exemption.status === 'claimed' ? 'being checked' : r.exemption.status})</p>}
        <p><span className="font-semibold">Fee:</span> {r.fee && r.fee > 0 ? peso(r.fee) : 'None'}{r.fee_locked ? '' : ' (final amount set on approval)'}</p>
        {r.fee !== null && r.fee > 0 && ['approved', 'ready', 'released'].includes(r.raw_status ?? '') && <p><span className="font-semibold">{t('Payment', 'Bayad')}:</span> {r.paid_at ? <span className="font-semibold text-ok">{t('Paid', 'Bayad na')}{r.or_number ? ` · OR ${r.or_number}` : ''}</span> : <span className="font-semibold text-warn">{t('Not paid yet: pay at the barangay hall', 'Hindi pa bayad: magbayad sa barangay hall')}</span>}</p>}
        {r.assisted && <p className="text-sm text-muted">Filed at the barangay hall with staff help.</p>}
      </div>

      {['released', 'denied'].includes(r.raw_status) && <FeedbackBox targetType="request" targetId={r.id} />}
      <section>
        <h2 className="mb-2 text-lg font-semibold">Timeline</h2>
        <Timeline items={data.events} />
      </section>
      {['submitted', 'under_review', 'returned'].includes(r.raw_status) && (
        <button className="btn-secondary text-danger" onClick={cancel}>Cancel request</button>
      )}
    </div>
  );
}

function ResubmitForm({ item, type, onDone }: { item: RequestItem; type: Detail['type']; onDone: () => void }) {
  const [form, setForm] = useState<Record<string, string>>(item.form_data);
  const [purposes, setPurposes] = useState(item.purposes);
  const [other, setOther] = useState(item.other_purpose ?? '');
  const [pickup, setPickup] = useState(item.preferred_pickup_date ?? '');
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Only the parts staff named are open; with none named, the whole form is.
  const only = item.change_fields ?? [];
  const open = (k: string) => only.length === 0 || only.includes(k);
  const labelOf = (k: string) => type.form_fields.find((f) => f.key === k)?.label ?? ({ purposes: 'Purpose', pickup_date: 'Preferred pickup date', exemption: 'Proof for the fee exemption' } as Record<string, string>)[k] ?? k;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (open('exemption') && only.includes('exemption') && !proof) return setError('Add a new, clear picture of your proof.');
    setBusy(true);
    setError('');
    const data = new FormData();
    data.set('form_data', JSON.stringify(form));
    data.set('purposes', JSON.stringify(purposes));
    data.set('other_purpose', other);
    if (pickup) data.set('preferred_pickup_date', pickup);
    if (proof) data.set('exemption_proof', proof);
    try {
      await api(`/requests/${item.id}/resubmit`, { method: 'POST', form: data });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-3 text-ink">
      {only.length > 0 && (
        <p className="text-sm"><b>Fix only:</b> {only.map(labelOf).join(', ')}. Everything else stays as you sent it.</p>
      )}
      {error && <p className="text-danger">{error}</p>}
      {type.form_fields.filter((f) => open(f.key)).map((f) => (
        <Field key={f.key} id={`rs-${f.key}`} label={f.label}>
          {f.type === 'select' ? (
            <select id={`rs-${f.key}`} className="field-input" value={form[f.key] ?? ''} onChange={(e) => setForm((x) => ({ ...x, [f.key]: e.target.value }))}>
              <option value="">Choose…</option>
              {f.options?.map((o) => <option key={o}>{o}</option>)}
            </select>
          ) : (
            <input id={`rs-${f.key}`} type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'} className="field-input" value={form[f.key] ?? ''} onChange={(e) => setForm((x) => ({ ...x, [f.key]: e.target.value }))} />
          )}
        </Field>
      ))}
      {type.purposes.length > 0 && open('purposes') && (
        <div className="flex flex-wrap gap-3">
          {type.purposes.map((p) => (
            <label key={p} className="flex items-center gap-2">
              <input type="checkbox" checked={purposes.includes(p)} onChange={(e) => setPurposes((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} />
              {p}
            </label>
          ))}
          <input aria-label="Other purpose" placeholder="Other purpose" className="field-input" value={other} onChange={(e) => setOther(e.target.value)} />
        </div>
      )}
      {only.includes('pickup_date') && (
        <Field id="rs-pickup" label="Preferred pickup date">
          <input id="rs-pickup" type="date" className="field-input max-w-xs" value={pickup} onChange={(e) => setPickup(e.target.value)} />
        </Field>
      )}
      {only.includes('exemption') && (
        <Field id="rs-proof" label="New picture of your proof" hint="Clear and readable, for example your school ID.">
          <input id="rs-proof" type="file" accept="image/*,application/pdf" className="field-input" onChange={(e) => setProof(e.target.files?.[0] ?? null)} />
        </Field>
      )}
      <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send again'}</button>
    </form>
  );
}

type VerifyResult = { request_number: string; document: string; name: string; issued_date: string | null; valid_until: string | null; state: 'valid' | 'expired' | 'void' | 'not_released' };

/** Public page the QR code on a printed document opens. */
export function VerifyPage() {
  const { code } = useParams();
  const [data, setData] = useState<VerifyResult | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<VerifyResult>(`/verify/${code}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [code]);
  if (error) return <Alert tone="danger" title="Not found">{error} If you were given this document, ask the barangay hall to confirm it.</Alert>;
  if (!data) return <Spinner />;
  const tone = data.state === 'valid' ? 'ok' : data.state === 'expired' ? 'warn' : 'danger';
  const text = { valid: 'Valid: issued by the barangay', expired: 'Expired', void: 'Void or replaced: do not accept', not_released: 'Not yet released' }[data.state];
  return (
    <div className="mx-auto max-w-md space-y-4">
      <PageHeader title="Document check" />
      <Alert tone={tone} title={text} />
      <div className="card space-y-1">
        <p><span className="font-semibold">Document:</span> {data.document}</p>
        <p><span className="font-semibold">Issued to:</span> {data.name}</p>
        <p><span className="font-semibold">Number:</span> {data.request_number}</p>
        {data.issued_date && <p><span className="font-semibold">Issued:</span> {formatDate(data.issued_date)}</p>}
        {data.valid_until && <p><span className="font-semibold">Valid until:</span> {formatDate(data.valid_until)}</p>}
      </div>
      <p className="text-sm text-muted">This page shows only what is needed to confirm the document. Compare the name with a valid ID.</p>
    </div>
  );
}

/**
 * The filled-in paper. Residents see an advance copy to print and bring;
 * staff see the official copy (with signature) once the request is ready.
 */
export function RequestPaperPage() {
  const { id } = useParams();
  const [data, setData] = useState<PaperData | null>(null);
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    api<PaperData>(`/requests/${id}/paper`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);

  async function print() {
    if (!data) return;
    setPrinting(true);
    try {
      // Official prints are logged; the fresh call also renews the signature link.
      if (data.official) setData(await api<PaperData>(`/requests/${id}/paper?print=1`));
      await new Promise((r) => setTimeout(r, 400)); // let the signature image load
      window.print();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPrinting(false);
    }
  }

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-4">
      <PaperPrintStyle />
      <PageHeader
        title={data.official ? 'Official copy' : 'Your filled-in form'}
        subtitle={`${data.title} · Request ${data.request_number}`}
      />
      {data.official ? (
        <Alert tone="ok" title="Approved and ready">
          This copy carries the Punong Barangay's signature. Apply the dry seal and have the resident sign and give a thumbmark when you release it. Every print is logged.
        </Alert>
      ) : (
        <Alert tone="info" title="Advance copy">
          Print this on A4 paper and bring it to the barangay hall with a valid ID. It becomes valid once the Punong Barangay signs it and the dry seal is applied. Pay the fee there, if there is one. Or wait, and the barangay will print it for you.
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={print} disabled={printing}>{printing ? 'Preparing…' : 'Print'}</button>
        <button type="button" className="btn-secondary" onClick={() => window.history.back()}>Back</button>
      </div>
      <div className="mx-auto max-w-[794px]">
        <PaperFrame><DocumentPaper d={data} /></PaperFrame>
      </div>
    </div>
  );
}
