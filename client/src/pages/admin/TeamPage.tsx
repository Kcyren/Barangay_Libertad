import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Member = { id: string; full_name: string; email: string; status: string; roles: { name: string; label: string; expires_at: string | null }[] };

/** What each role opens, in plain words. */
const ROLE_INFO: { name: string; label: string; pages: string }[] = [
  { name: 'super_admin', label: 'System Administrator', pages: 'Accounts, roles, barangay settings, website parts, activity history and backups. No residents\' private data, health records or VAWC cases.' },
  { name: 'barangay_admin', label: 'Punong Barangay', pages: 'Sees every office tool, gives the final yes or no on clearances and certificates, sends alerts and posts. Money is view only.' },
  { name: 'secretary', label: 'Barangay Secretary', pages: 'New sign-ups, Resident IDs, population, families, document requests (prepares; the Punong Barangay approves the important ones).' },
  { name: 'treasurer', label: 'Barangay Treasurer', pages: 'Payments, money in and out, fees and the money summary.' },
  { name: 'sk_admin', label: 'SK', pages: 'SK posts and chats, youth programs, SK requests, job posts.' },
  { name: 'health_admin', label: 'Health Center', pages: 'Medicines, health requests and reports, pets and rabies shots.' },
  { name: 'tanod_admin', label: 'Chief Tanod', pages: 'Peace and order reports, emergency alerts, escort and patrol requests.' },
  { name: 'vawc_desk', label: 'VAWC desk', pages: 'Confidential VAWC and child protection requests only. Every view is logged.' },
];
const info = (name: string) => ROLE_INFO.find((r) => r.name === name);

function RoleChips({ value, onChange, disabled, lock }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean; lock?: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {ROLE_INFO.map((r) => {
        const on = value.includes(r.name);
        const locked = lock?.includes(r.name);
        return (
          <label
            key={r.name}
            title={r.pages}
            className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition ${on ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface text-[#3b6451] hover:bg-canvas'} ${disabled || locked ? 'cursor-not-allowed opacity-60' : ''}`}
          >
            <input type="checkbox" className="h-4 w-4" checked={on} disabled={disabled || locked} onChange={(e) => onChange(e.target.checked ? [...value, r.name] : value.filter((x) => x !== r.name))} />
            {r.label}
          </label>
        );
      })}
    </div>
  );
}

export function TeamPage() {
  const { me } = useAuth();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = () => api<{ members: Member[] }>('/admin/team').then((r) => setMembers(r.members)).catch((e) => setError(errorMessage(e)));
  useEffect(() => { void load(); }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Team and roles" subtitle="Add barangay staff by the email they signed up with, and choose what they can use." />
      {ok && <Alert tone="ok">{ok}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <AddMember onAdded={(m) => { setOk(m); setError(''); void load(); }} onError={(m) => { setError(m); setOk(''); }} />

      <section className="card">
        <h2 className="mb-3 font-bold">What each role can use</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          {ROLE_INFO.map((r) => (
            <div key={r.name} className="rounded-xl bg-canvas p-3">
              <dt className="text-sm font-bold">{r.label}</dt>
              <dd className="mt-0.5 text-xs text-muted">{r.pages}</dd>
            </div>
          ))}
        </dl>
      </section>

      {!members ? (
        <Spinner />
      ) : (
        <ul className="space-y-3">
          {members.map((m) => <MemberCard key={m.id} m={m} isSelf={m.id === me?.profile?.id} onChange={(msg) => { setOk(msg); setError(''); void load(); }} onError={(msg) => { setError(msg); setOk(''); }} />)}
        </ul>
      )}
    </div>
  );
}

function AddMember({ onAdded, onError }: { onAdded: (msg: string) => void; onError: (msg: string) => void }) {
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<string[]>([]);
  const [until, setUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/admin/team', { method: 'POST', json: { email, roles, expires_at: until || undefined } });
      onAdded(`${email} was added. They see the new pages the next time they open the app.`);
      setEmail('');
      setRoles([]);
      setUntil('');
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 text-[#8a6b39]" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6" strokeLinecap="round" /></svg>
          Add a member
        </h2>
        <p className="text-sm text-muted">The person must already have a verified account in this system (email or Google sign-in).</p>
      </div>
      <input type="email" required className="field-input max-w-md" placeholder="name@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Member email" />
      <div>
        <p className="field-label">Roles</p>
        <RoleChips value={roles} onChange={setRoles} />
      </div>
      <div className="rounded-xl border border-line bg-canvas p-3">
        <label className="field-label" htmlFor="team-until">Role ends on (optional)</label>
        <input id="team-until" type="date" className="field-input max-w-xs" value={until} onChange={(e) => setUntil(e.target.value)} />
        <p className="mt-1 text-xs text-muted">For officials with a fixed term. Leave blank to keep the role until removed. They keep their resident account either way.</p>
      </div>
      <button className="btn-primary" disabled={busy || !email || !roles.length}>{busy ? 'Adding…' : 'Add member'}</button>
    </form>
  );
}

function MemberCard({ m, isSelf, onChange, onError }: { m: Member; isSelf: boolean; onChange: (msg: string) => void; onError: (msg: string) => void }) {
  const names = m.roles.map((r) => r.name);
  const [roles, setRoles] = useState(names);
  const [busy, setBusy] = useState(false);
  const isMain = names.includes('super_admin');
  const dirty = roles.slice().sort().join() !== names.slice().sort().join();
  const ends = m.roles.map((r) => r.expires_at).filter(Boolean).sort()[0];

  const save = async (next: string[], msg: string) => {
    setBusy(true);
    try {
      await api(`/admin/team/${m.id}/roles`, { method: 'PUT', json: { roles: next } });
      onChange(msg);
    } catch (err) {
      onError(errorMessage(err));
      setRoles(names);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="card space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-lg font-bold">{m.full_name}</p>
            {isMain ? (
              <span className="rounded-full bg-[#f3ecdf] px-2.5 py-0.5 text-xs font-bold text-[#896a32]">👑 System Administrator</span>
            ) : (
              <span className="rounded-full bg-canvas px-2.5 py-0.5 text-xs font-bold text-muted">Member</span>
            )}
            {isSelf && <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-bold text-brand">You</span>}
          </div>
          <p className="text-sm text-muted">{m.email}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${m.status === 'verified' ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn'}`}>{m.status === 'verified' ? '✓ Verified resident' : m.status}</span>
            {ends && <span className="rounded-full bg-canvas px-2 py-0.5 text-[0.7rem] font-bold text-muted">Role ends {formatDate(ends)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isMain && (
            <button className="btn-secondary min-h-9 px-3 text-xs" disabled={busy} onClick={() => { if (confirm(`Make ${m.full_name} a System Administrator? They will manage accounts and settings.`)) void save([...new Set([...names, 'super_admin'])], `${m.full_name} is now a System Administrator.`); }}>
              Make System Administrator
            </button>
          )}
          {!isSelf && (
            <button className="btn-secondary min-h-9 border-danger/40 px-3 text-xs text-danger" disabled={busy} onClick={() => { if (confirm(`Remove ${m.full_name} from the team? Their resident account stays.`)) void save([], `${m.full_name} was removed from the team.`); }}>
              Remove
            </button>
          )}
        </div>
      </div>
      {isMain && names.length === 1 ? (
        <p className="text-sm text-muted">{info('super_admin')?.pages}</p>
      ) : (
        <>
          <RoleChips value={roles} onChange={setRoles} disabled={busy} lock={isSelf ? ['super_admin'] : undefined} />
          {dirty && (
            <div className="flex gap-2">
              <button className="btn-primary min-h-9 px-4 text-sm" disabled={busy} onClick={() => save(roles, `Roles of ${m.full_name} were updated.`)}>Save roles</button>
              <button className="btn-secondary min-h-9 px-4 text-sm" onClick={() => setRoles(names)}>Cancel</button>
            </div>
          )}
        </>
      )}
    </li>
  );
}
