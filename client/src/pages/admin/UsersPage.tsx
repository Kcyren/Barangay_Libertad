import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { ROLE_LABELS, type RoleName, type UserStatus } from '../../lib/types';
import { Alert, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { SeniorBadge } from '../../components/AgeTitle';

interface Row {
  id: string;
  full_name: string;
  email: string;
  status: UserStatus;
  purok: string | null;
  created_at: string;
}

interface Detail {
  profile: Row & {
    birthdate: string;
    age: number;
    sex: string | null;
    address: string;
    phone: string | null;
    status_reason: string | null;
    guardian_name: string | null;
    verified_at: string | null;
    parent_claimed: boolean;
    is_parent_guardian: boolean;
  };
  roles: { id: string; expires_at: string | null; roles: { name: RoleName; label: string } | null }[];
  memberships: {
    id: string;
    office_id: string;
    position_title: string | null;
    term_start: string;
    term_end: string | null;
    is_active: boolean;
    offices: { name: string } | null;
  }[];
  programs: {
    id: string;
    program_id: string;
    beneficiary_no: string | null;
    status: 'active' | 'inactive';
    assistance_programs: { name: string; slug: string } | null;
  }[];
}

interface Program {
  id: string;
  name: string;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-4">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function UserDetail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { hasRole, me, bootstrap } = useAuth();
  const isSuper = hasRole('super_admin');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [role, setRole] = useState<RoleName>('barangay_admin');
  const [roleExpires, setRoleExpires] = useState('');
  const [office, setOffice] = useState('');
  const [position, setPosition] = useState('');
  const [termStart, setTermStart] = useState(new Date().toISOString().slice(0, 10));
  const [termEnd, setTermEnd] = useState('');
  const [programId, setProgramId] = useState('');
  const [beneficiaryNo, setBeneficiaryNo] = useState('');
  const [suspendReason, setSuspendReason] = useState('');

  const load = useCallback(() => {
    setError('');
    api<Detail>(`/admin/users/${id}`).then(setDetail).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    api<Program[]>('/admin/programs')
      .then((p) => {
        setPrograms(p);
        setProgramId(p[0]?.id ?? '');
      })
      .catch(() => setPrograms([]));
  }, []);

  async function run(action: () => Promise<unknown>, message: string) {
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(message);
      load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (error && !detail) return <Alert tone="danger">{error}</Alert>;
  if (!detail) return <Spinner />;
  const p = detail.profile;
  const isSelf = me?.user.id === p.id;
  const verified = p.status === 'verified';

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{p.full_name}</h2>
        <StatusBadge status={p.status} />
      </div>
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="font-semibold text-muted">Email</dt><dd className="break-all">{p.email}</dd>
        <dt className="font-semibold text-muted">Birthdate</dt><dd>{formatDate(p.birthdate)} ({p.age})<SeniorBadge age={p.age} /></dd>
        <dt className="font-semibold text-muted">Purok</dt><dd>{p.purok ?? '—'}</dd>
        <dt className="font-semibold text-muted">Address</dt><dd>{p.address}</dd>
        <dt className="font-semibold text-muted">Phone</dt><dd>{p.phone ?? '—'}</dd>
        {p.guardian_name && (<><dt className="font-semibold text-muted">Guardian</dt><dd>{p.guardian_name}</dd></>)}
        {p.status_reason && (<><dt className="font-semibold text-muted">Reason</dt><dd>{p.status_reason}</dd></>)}
      </dl>

      <Section title="Roles">
        {detail.roles.length === 0 ? (
          <p className="text-sm text-muted">No admin roles.</p>
        ) : (
          <ul className="space-y-2">
            {detail.roles.map((r) => r.roles && (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {r.roles.label}
                  {r.expires_at && <span className="text-sm text-muted"> · until {formatDate(r.expires_at)}</span>}
                </span>
                {isSuper && !(isSelf && r.roles.name === 'super_admin') && (
                  <button
                    className="btn-secondary text-danger"
                    onClick={() => run(() => api(`/admin/users/${p.id}/roles/${r.roles!.name}`, { method: 'DELETE' }), 'Role removed.')}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {isSuper && verified && (
          <form
            className="mt-3 grid gap-2 sm:grid-cols-[1fr_10rem_auto]"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(
                () => api(`/admin/users/${p.id}/roles`, { method: 'POST', json: { role, expires_at: roleExpires || undefined } }),
                'Role granted.',
              );
            }}
          >
            <select aria-label="Role" className="field-input" value={role} onChange={(e) => setRole(e.target.value as RoleName)}>
              {(Object.keys(ROLE_LABELS) as RoleName[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
            <input aria-label="Role ends (optional)" title="Role ends (optional)" type="date" className="field-input" value={roleExpires} onChange={(e) => setRoleExpires(e.target.value)} />
            <button className="btn-secondary">Grant role</button>
          </form>
        )}
      </Section>

      <Section title="Office membership">
        {detail.memberships.length === 0 ? (
          <p className="text-sm text-muted">Not a member of any office.</p>
        ) : (
          <ul className="space-y-2">
            {detail.memberships.map((m) => (
              <li key={m.id} className={`flex flex-wrap items-center justify-between gap-2 ${m.is_active ? '' : 'text-muted'}`}>
                <span>
                  {m.offices?.name}{m.position_title ? ` · ${m.position_title}` : ''}
                  <span className="text-sm"> · {formatDate(m.term_start)} to {m.term_end ? formatDate(m.term_end) : 'present'}</span>
                  {!m.is_active && ' (ended)'}
                </span>
                {isSuper && m.is_active && (
                  <button className="btn-secondary" onClick={() => run(() => api(`/admin/memberships/${m.id}/end`, { method: 'POST' }), 'Membership ended.')}>
                    End term now
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {isSuper && verified && (
          <form
            className="mt-3 grid gap-2 sm:grid-cols-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(
                () => api(`/admin/users/${p.id}/memberships`, {
                  method: 'POST',
                  json: { office_id: office, position_title: position, term_start: termStart, term_end: termEnd || undefined },
                }),
                'Added to office.',
              );
            }}
          >
            <select aria-label="Office" required className="field-input" value={office} onChange={(e) => setOffice(e.target.value)}>
              <option value="">Choose office…</option>
              {bootstrap?.offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <input aria-label="Position" placeholder="Position, e.g. SK Kagawad" className="field-input" value={position} onChange={(e) => setPosition(e.target.value)} />
            <label className="text-sm">Term starts<input type="date" required className="field-input" value={termStart} onChange={(e) => setTermStart(e.target.value)} /></label>
            <label className="text-sm">Term ends<input type="date" className="field-input" value={termEnd} onChange={(e) => setTermEnd(e.target.value)} /></label>
            <button className="btn-secondary sm:col-span-2">Add to office</button>
          </form>
        )}
      </Section>

      <Section title="Assistance programs (private)">
        {detail.programs.length === 0 ? (
          <p className="text-sm text-muted">Not tagged in any program.</p>
        ) : (
          <ul className="space-y-2">
            {detail.programs.map((g) => (
              <li key={g.id} className={`flex flex-wrap items-center justify-between gap-2 ${g.status === 'active' ? '' : 'text-muted'}`}>
                <span>
                  {g.assistance_programs?.name}
                  {g.beneficiary_no && ` · no. ${g.beneficiary_no}`}
                  {g.status === 'inactive' && ' (inactive)'}
                </span>
                <button
                  className="btn-secondary"
                  onClick={() =>
                    run(
                      () => api(`/admin/beneficiaries/${g.id}/status`, { method: 'POST', json: { status: g.status === 'active' ? 'inactive' : 'active' } }),
                      g.status === 'active' ? 'Marked inactive.' : 'Marked active.',
                    )
                  }
                >
                  {g.status === 'active' ? 'Mark inactive' : 'Mark active'}
                </button>
              </li>
            ))}
          </ul>
        )}
        {verified && programs.length > 0 && (
          <form
            className="mt-3 grid gap-2 sm:grid-cols-[1fr_10rem_auto]"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(
                () => api(`/admin/users/${p.id}/programs`, { method: 'POST', json: { program_id: programId, beneficiary_no: beneficiaryNo } }),
                'Beneficiary tagged.',
              );
              setBeneficiaryNo('');
            }}
          >
            <select aria-label="Program" className="field-input" value={programId} onChange={(e) => setProgramId(e.target.value)}>
              {programs.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <input aria-label="Beneficiary number" placeholder="Beneficiary no." className="field-input" value={beneficiaryNo} onChange={(e) => setBeneficiaryNo(e.target.value)} />
            <button className="btn-secondary">Tag</button>
          </form>
        )}
      </Section>

      {verified && (
        <Section title="Parent or guardian">
          <p className="mb-2 text-sm">
            {p.is_parent_guardian
              ? 'Confirmed as a parent or guardian.'
              : p.parent_claimed
                ? 'Says they are a parent or guardian. Confirm after checking.'
                : 'Has not said they are a parent or guardian.'}
          </p>
          {p.is_parent_guardian ? (
            <button className="btn-secondary" onClick={() => run(() => api(`/admin/users/${p.id}/parent`, { method: 'POST', json: { confirmed: false } }), 'Parent status removed.')}>
              Remove parent status
            </button>
          ) : (
            <button className="btn-secondary" onClick={() => run(() => api(`/admin/users/${p.id}/parent`, { method: 'POST', json: { confirmed: true } }), 'Confirmed as parent or guardian.')}>
              Confirm as parent or guardian
            </button>
          )}
        </Section>
      )}

      {!isSelf && (
        <Section title="Account access">
          {p.status === 'suspended' ? (
            <button className="btn-primary" onClick={() => run(() => api(`/admin/users/${p.id}/reinstate`, { method: 'POST' }), 'Account reinstated.')}>
              Reinstate account
            </button>
          ) : (
            <form
              className="space-y-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (!window.confirm(`Suspend ${p.full_name}? They will lose access until reinstated.`)) return;
                void run(() => api(`/admin/users/${p.id}/suspend`, { method: 'POST', json: { reason: suspendReason } }), 'Account suspended.');
              }}
            >
              <label htmlFor="suspend-reason" className="field-label">Suspend (for example moved out, or broke the rules)</label>
              <input id="suspend-reason" required minLength={5} placeholder="Reason" className="field-input" value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} />
              <button className="btn-danger">Suspend account</button>
            </form>
          )}
        </Section>
      )}
    </div>
  );
}

export function UsersPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState('');

  const search = useCallback(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (status) params.set('status', status);
    api<Row[]>(`/admin/users?${params}`).then(setRows).catch((e) => setError(errorMessage(e)));
  }, [q, status]);

  useEffect(() => {
    const t = setTimeout(search, 250);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div className="space-y-4">
      <PageHeader title="Accounts" subtitle="The residents list is visible to admins only." />
      <div className="flex flex-wrap gap-3">
        <input aria-label="Search by name or email" placeholder="Search by name or email" className="field-input max-w-sm" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Status" className="field-input w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        <div>
          {!rows ? (
            <Spinner />
          ) : rows.length === 0 ? (
            <p className="text-muted">No accounts found.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    className={`flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-brand-soft ${selected === r.id ? 'bg-brand-soft' : ''}`}
                    onClick={() => setSelected(r.id)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.full_name}</span>
                      <span className="block truncate text-sm text-muted">{r.purok ?? 'No purok'} · {r.email}</span>
                    </span>
                    <StatusBadge status={r.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>{selected ? <UserDetail key={selected} id={selected} onChanged={search} /> : <p className="text-muted">Choose an account to see details.</p>}</div>
      </div>
    </div>
  );
}
