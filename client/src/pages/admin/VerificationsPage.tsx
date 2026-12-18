import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { MessageButton } from '../../components/OfficeMessages';
import { SeniorBadge } from '../../components/AgeTitle';

interface Pending {
  id: string;
  id_type: string;
  id_photo_url: string | null;
  created_at: string;
  profile: {
    id: string;
    full_name: string;
    birthdate: string;
    age: number;
    sex: string | null;
    address: string;
    phone: string | null;
    email: string;
    guardian_name: string | null;
    purok: string | null;
    last_name?: string | null;
    first_name?: string | null;
    middle_name?: string | null;
    suffix?: string | null;
    civil_status?: string | null;
    place_of_birth?: string | null;
    resident_since?: number | null;
  } | null;
}

function RequestCard({ item, onDone }: { item: Pending; onDone: (msg: string) => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [fix, setFix] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const p = item.profile;
  if (!p) return null;

  async function act(kind: 'approve' | 'reject') {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/verifications/${item.id}/${kind}`, {
        method: 'POST',
        json: kind === 'reject' ? { reason, fields: fix.length ? fix : undefined } : {},
      });
      onDone(kind === 'approve' ? `${p!.full_name} is now verified.` : `${p!.full_name} was asked to fix their details.`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <li className="card">
      <div className="grid gap-5 md:grid-cols-[1fr_18rem]">
        <div>
          <h2 className="text-lg font-semibold">{p.full_name}</h2>
          <dl className="mt-2 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="font-semibold text-muted">Birthdate</dt>
            <dd>{formatDate(p.birthdate)} ({p.age} years old)<SeniorBadge age={p.age} /></dd>
            {p.last_name && (<><dt className="font-semibold text-muted">Name parts</dt><dd>Last: {p.last_name} · First: {p.first_name} · Middle: {p.middle_name ?? '—'}{p.suffix ? ` · ${p.suffix}` : ''}</dd></>)}
            <dt className="font-semibold text-muted">Sex</dt>
            <dd className="capitalize">{p.sex ?? '—'}</dd>
            <dt className="font-semibold text-muted">Civil status</dt>
            <dd className="capitalize">{p.civil_status?.replace('_', '-') ?? '—'}</dd>
            <dt className="font-semibold text-muted">Place of birth</dt>
            <dd>{p.place_of_birth ?? '—'}</dd>
            <dt className="font-semibold text-muted">Resident since</dt>
            <dd>{p.resident_since ?? '—'}</dd>
            <dt className="font-semibold text-muted">Purok</dt>
            <dd>{p.purok ?? '—'}</dd>
            <dt className="font-semibold text-muted">Address</dt>
            <dd>{p.address}</dd>
            <dt className="font-semibold text-muted">Phone</dt>
            <dd>{p.phone ?? '—'}</dd>
            <dt className="font-semibold text-muted">Email</dt>
            <dd className="break-all">{p.email}</dd>
            {p.guardian_name && (
              <>
                <dt className="font-semibold text-muted">Guardian</dt>
                <dd>{p.guardian_name} (minor: guardian consent given)</dd>
              </>
            )}
            <dt className="font-semibold text-muted">ID type</dt>
            <dd>{item.id_type}</dd>
            <dt className="font-semibold text-muted">Submitted</dt>
            <dd>{formatDate(item.created_at)}</dd>
          </dl>
        </div>
        <div>
          {item.id_photo_url ? (
            <a href={item.id_photo_url} target="_blank" rel="noreferrer" title="Open full size">
              <img src={item.id_photo_url} alt={`ID photo of ${p.full_name}`} className="w-full rounded-lg border border-line" />
            </a>
          ) : (
            <p className="text-sm text-muted">No ID photo.</p>
          )}
          <p className="mt-1 text-xs text-muted">Private link, expires in 10 minutes. The photo is deleted after your decision.</p>
        </div>
      </div>

      {error && <div className="mt-3"><Alert tone="danger">{error}</Alert></div>}

      {rejecting ? (
        <div className="mt-4 space-y-3">
          <fieldset className="rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-semibold">What must they fix? Only these open for editing</legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {([
                ['id_photo', 'ID photo (blurry, cut off, wrong ID)'],
                ['name', 'Name'],
                ['birthdate', 'Birthdate'],
                ['sex', 'Sex'],
                ['address', 'Purok and address'],
                ['phone', 'Phone number'],
                ['other', 'Civil status, place of birth, year moved in'],
              ] as const).map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={fix.includes(k)} onChange={(e) => setFix((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} />
                  {l}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Tick nothing to make them fill in everything again.</p>
          </fieldset>
          <label htmlFor={`reason-${item.id}`} className="field-label">Reason the resident will see</label>
          <textarea
            id={`reason-${item.id}`}
            rows={3}
            className="field-input"
            placeholder="For example: The ID photo is blurry. Please upload a clear photo showing your name."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex flex-wrap gap-3">
            <button className="btn-danger" disabled={busy || reason.trim().length < 5} onClick={() => act('reject')}>
              Send back to resident
            </button>
            <button className="btn-secondary" disabled={busy} onClick={() => setRejecting(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="btn-primary" disabled={busy} onClick={() => act('approve')}>Approve</button>
          <button className="btn-secondary" disabled={busy} onClick={() => setRejecting(true)}>Send back to fix…</button>
          <MessageButton type="verification" id={item.id} />
        </div>
      )}
    </li>
  );
}

export function VerificationsPage() {
  const [items, setItems] = useState<Pending[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    api<Pending[]>('/admin/verifications').then(setItems).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Verify residents"
        subtitle="Check each person against barangay records (and the RBI if your office keeps one) before approving."
        actions={<button className="btn-secondary" onClick={load}>Refresh</button>}
      />
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!items && !error && <Spinner />}
      {items?.length === 0 && <p className="text-muted">No one is waiting for verification.</p>}
      <ul className="space-y-4">
        {items?.map((item) => (
          <RequestCard
            key={item.id}
            item={item}
            onDone={(msg) => {
              setNotice(msg);
              setItems((list) => list?.filter((i) => i.id !== item.id) ?? null);
            }}
          />
        ))}
      </ul>
    </div>
  );
}
