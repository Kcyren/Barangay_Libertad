import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { PhotoGallery, usePhotos } from '../../components/Photos';
import { MessagesFromOffice } from '../../components/OfficeMessages';
import { AssistedBanner, QrImage, ServiceStatus, useAssisted } from '../../components/services';

export type ProgramInfo = {
  id: string;
  office_id: string;
  title: string;
  description: string;
  event_date: string | null;
  start_time: string | null;
  venue: string | null;
  target_group: string;
  total_slots: number | null;
  claim_limit: 'person' | 'household';
  claim_deadline: string | null;
  status: string;
  post_id: string | null;
  my_status?: string | null;
  claim_code?: string | null;
};
type Requirement = { id: string; item_text: string; when_needed: 'upload_before' | 'bring_on_day' };
type Detail = {
  program: ProgramInfo;
  requirements: Requirement[];
  slots_left: number | null;
  deadline_passed: boolean;
  registration: { id: string; status: string; claim_code: string; return_reason: string | null; claimed_at: string | null; uploaded: string[] } | null;
  can_manage: boolean;
};

function When({ p }: { p: ProgramInfo }) {
  return (
    <p className="text-sm text-muted">
      {[p.event_date && formatDate(p.event_date), p.start_time, p.venue].filter(Boolean).join(' · ') || 'Schedule to follow'}
    </p>
  );
}

export function ProgramsListPage() {
  const [list, setList] = useState<ProgramInfo[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<ProgramInfo[]>('/programs').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);
  return (
    <div>
      <PageHeader title="Programs and distributions" subtitle="Only programs you qualify for are listed." />
      {error && <Alert tone="danger">{error}</Alert>}
      {!list && !error && <Spinner />}
      {list?.length === 0 && <p className="text-muted">No open programs for you right now. You will be notified when one opens.</p>}
      <ul className="space-y-3">
        {list?.map((p) => (
          <li key={p.id}>
            <Link to={`/programs/${p.id}`} className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
              <div>
                <p className="font-semibold">{p.title}</p>
                <When p={p} />
              </div>
              {p.my_status ? <ServiceStatus status={p.my_status} /> : p.status === 'open' ? <span className="text-sm font-semibold text-brand">Register</span> : <ServiceStatus status={p.status} />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProgramDetailPage() {
  const { id } = useParams();
  const assisted = useAssisted();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<Record<string, File>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const ph = usePhotos('program', id ? [id] : []);
  const load = useCallback(() => {
    api<Detail>(`/programs/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  async function register(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const f = new FormData();
    if (assisted) f.set('for_user_id', assisted.id);
    for (const [reqId, file] of Object.entries(files)) f.set(`req_${reqId}`, file);
    try {
      const r = await api<{ status: string; claim_code: string }>(`/programs/${id}/register`, { method: 'POST', form: f });
      setDone(r.status === 'waitlisted' ? 'Slots are full. Added to the waitlist.' : r.status === 'approved' ? `Registered. Claim code: ${r.claim_code}` : 'Registration sent. The office will check the files.');
      if (!assisted) load();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  async function cancel() {
    if (!window.confirm('Cancel your registration? Your slot goes to the next person.')) return;
    try {
      await api(`/programs/${id}/cancel`, { method: 'POST' });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  const p = data.program;
  const reg = assisted ? null : data.registration;
  const uploads = data.requirements.filter((r) => r.when_needed === 'upload_before');
  const bring = data.requirements.filter((r) => r.when_needed === 'bring_on_day');
  const canRegister = p.status === 'open' && !data.deadline_passed && (!reg || reg.status === 'cancelled' || reg.status === 'returned');

  return (
    <div className="space-y-5">
      {assisted && <AssistedBanner name={assisted.name} />}
      <PageHeader title={p.title} actions={data.can_manage ? <Link to={`/admin/distributions/${p.id}`} className="btn-secondary">Manage</Link> : undefined} />
      <When p={p} />
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="ok">{done}</Alert>}
      {p.description && <p className="whitespace-pre-wrap">{p.description}</p>}
      <PhotoGallery photos={ph.photos[p.id]} alt={p.title} />
      <div className="card space-y-1 text-sm">
        {p.claim_deadline && <p><span className="font-semibold">Register by:</span> {formatDateTime(p.claim_deadline)}{data.deadline_passed ? ' (passed)' : ''}</p>}
        {data.slots_left !== null && <p><span className="font-semibold">Slots left:</span> {data.slots_left}</p>}
        <p><span className="font-semibold">Limit:</span> {p.claim_limit === 'household' ? 'One per household' : 'One per person'}</p>
      </div>

      {reg && reg.status !== 'cancelled' && (
        <div className="card space-y-3">
          <div className="flex items-center gap-2"><span className="font-semibold">Your registration:</span> <ServiceStatus status={reg.status} /></div>
          {reg.status === 'returned' && reg.return_reason && <Alert tone="warn" title="Please fix">{reg.return_reason}</Alert>}
          <MessagesFromOffice type="registration" id={reg.id} />
          {reg.status === 'approved' && (
            <div className="flex flex-wrap items-center gap-5">
              <QrImage value={reg.claim_code} label={`Claim code ${reg.claim_code}`} />
              <div>
                <p className="text-sm text-muted">Claim code</p>
                <p className="text-3xl font-bold tracking-widest">{reg.claim_code}</p>
                <p className="text-sm">Show this on the day. It is yours only; do not share it.</p>
              </div>
            </div>
          )}
          {reg.status === 'claimed' && <p>Claimed on {formatDateTime(reg.claimed_at)}.</p>}
          {['registered', 'approved', 'waitlisted', 'returned'].includes(reg.status) && <button className="btn-secondary text-danger" onClick={cancel}>Cancel registration</button>}
        </div>
      )}

      {bring.length > 0 && (
        <div className="card">
          <p className="font-semibold">Bring on the day</p>
          <ul className="ml-5 list-disc">{bring.map((b) => <li key={b.id}>{b.item_text}</li>)}</ul>
        </div>
      )}

      {canRegister && (
        <form onSubmit={register} className="card space-y-4">
          <h2 className="text-lg font-semibold">{reg?.status === 'returned' ? 'Send again' : 'Register'}</h2>
          {uploads.map((u) => (
            <div key={u.id}>
              <label htmlFor={`req-${u.id}`} className="field-label">{u.item_text}</label>
              <input id={`req-${u.id}`} type="file" required accept="image/*,application/pdf" className="field-input" onChange={(e) => { const file = e.target.files?.[0]; if (file) setFiles((x) => ({ ...x, [u.id]: file })); }} />
            </div>
          ))}
          <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Register'}</button>
        </form>
      )}
    </div>
  );
}
