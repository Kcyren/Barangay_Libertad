import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { supabase } from '../lib/supabase';
import { ageOn, formatDate } from '../lib/age';
import { SeniorBadge } from '../components/AgeTitle';
import type { Preferences } from '../lib/types';
import { Alert, PageHeader, StatusBadge } from '../components/ui';
import { HouseholdSettings, MyQrCode, PetSettings } from './community/ResidentExtras';
import { ReverifyPrompt } from '../components/LightExtras';

const SIZES: { value: Preferences['text_size']; label: string; sample: string }[] = [
  { value: 'normal', label: 'Normal', sample: 'text-base' },
  { value: 'large', label: 'Large', sample: 'text-lg' },
  { value: 'xlarge', label: 'Extra large', sample: 'text-xl' },
];

function AccessibilitySettings() {
  const { me, applyPreferences, refresh } = useAuth();
  const prefs: Preferences = me?.preferences ?? { text_size: 'normal', high_contrast: false, data_saver: false, language: 'en' };
  const [status, setStatus] = useState('');

  async function save(change: Partial<Preferences>) {
    applyPreferences({ ...prefs, ...change });
    setStatus('Saving…');
    try {
      await api('/me/preferences', { method: 'PUT', json: change });
      await refresh();
      setStatus('Saved.');
    } catch (err) {
      setStatus(errorMessage(err));
    }
  }

  return (
    <section className="card space-y-5" aria-labelledby="a11y">
      <h2 id="a11y" className="text-lg font-semibold">Display and notifications</h2>
      <fieldset>
        <legend className="field-label">Text size</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {SIZES.map((s) => (
            <label
              key={s.value}
              className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border px-3 ${
                prefs.text_size === s.value ? 'border-brand bg-brand-soft' : 'border-line'
              }`}
            >
              <input type="radio" name="text_size" className="h-5 w-5" checked={prefs.text_size === s.value} onChange={() => save({ text_size: s.value })} />
              <span className={s.sample}>{s.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="h-5 w-5" checked={prefs.high_contrast} onChange={(e) => save({ high_contrast: e.target.checked })} />
        <span>High contrast (stronger colors and outlines)</span>
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="h-5 w-5" checked={prefs.data_saver} onChange={(e) => save({ data_saver: e.target.checked })} />
        <span>Data saver (photos load only when tapped)</span>
      </label>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="h-5 w-5" checked={prefs.email_notifications ?? true} onChange={(e) => save({ email_notifications: e.target.checked })} />
        <span>Email me about my account and emergency alerts</span>
      </label>
      <p role="status" className="text-sm text-muted">{status}</p>
    </section>
  );
}

function ParentSettings() {
  const { me, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const p = me?.profile;
  if (!p || p.status !== 'verified') return null;

  async function toggle(claimed: boolean) {
    setBusy(true);
    setError('');
    try {
      await api('/me/parent-claim', { method: 'PUT', json: { claimed } });
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-3" aria-labelledby="parent">
      <h2 id="parent" className="text-lg font-semibold">Parent or guardian</h2>
      {error && <Alert tone="danger">{error}</Alert>}
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className="h-5 w-5" disabled={busy} checked={p.parent_claimed} onChange={(e) => toggle(e.target.checked)} />
        <span>I'm a parent or guardian of a child in the barangay</span>
      </label>
      {p.parent_claimed && (
        <p className="text-sm text-muted">
          {p.is_parent_guardian
            ? 'Confirmed by the barangay. You get posts for parents and guardians.'
            : 'Waiting for the Barangay Admin to confirm. You may be asked to show proof at the barangay hall.'}
        </p>
      )}
    </section>
  );
}

function PasswordSettings() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setMsg({ tone: 'danger', text: 'Use at least 8 characters.' });
    if (password !== confirm) return setMsg({ tone: 'danger', text: 'The passwords do not match.' });
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMsg({ tone: 'danger', text: error.message });
    setPassword('');
    setConfirm('');
    setMsg({ tone: 'ok', text: 'Your password was changed.' });
  }

  return (
    <form onSubmit={submit} className="card space-y-4" aria-labelledby="pw">
      <h2 id="pw" className="text-lg font-semibold">Change password</h2>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="new-pw" className="field-label">New password</label>
          <input id="new-pw" type="password" autoComplete="new-password" className="field-input" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label htmlFor="confirm-pw" className="field-label">Confirm new password</label>
          <input id="confirm-pw" type="password" autoComplete="new-password" className="field-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
      </div>
      <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  );
}

function MyDetails() {
  const { me } = useAuth();
  const p = me?.profile;
  if (!me || !p) return null;
  const age = p.birthdate ? ageOn(p.birthdate) : null;
  const rows: [string, string | null][] = [
    ['Full name', p.full_name],
    ['Email', p.email],
    ['Birthdate', formatDate(p.birthdate) + (age !== null ? ` (${age} years old)` : '')],
    ['Sex', p.sex === 'female' ? 'Female' : p.sex === 'male' ? 'Male' : null],
    ['Purok', p.purok?.name ?? null],
    ['Address', p.address],
    ['Phone', p.phone],
  ];
  return (
    <section className="card" aria-labelledby="mine">
      <div className="flex items-center justify-between gap-2">
        <h2 id="mine" className="text-lg font-semibold">My details<SeniorBadge age={age} /></h2>
        <StatusBadge status={p.status} />
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-[10rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-sm font-semibold text-muted">{k}</dt>
            <dd>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      {me.programs.length > 0 && (
        <div className="mt-4 rounded-lg bg-brand-soft px-4 py-3">
          <p className="font-semibold">Assistance programs</p>
          <ul className="mt-1 text-sm">
            {me.programs.map((g) => (
              <li key={g.assistance_programs?.slug}>
                {g.assistance_programs?.name}
                {g.beneficiary_no ? ` — beneficiary no. ${g.beneficiary_no}` : ''}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">Payout schedules for these programs are sent to you privately.</p>
        </div>
      )}
      <p className="mt-4 text-sm text-muted">
        Only you and the Barangay Admin can see these details. To correct them, visit the barangay hall or message the office.
      </p>
    </section>
  );
}

/** Officials listed in the directory: office hours, Contact on/off, automatic reply. */
function AvailabilitySettings() {
  const { me } = useAuth();
  const [data, setData] = useState<{ office_hours: string; contact_enabled: boolean; auto_reply_text: string } | null>(null);
  const [listed, setListed] = useState(false);
  const [msg, setMsg] = useState('');
  const isOfficial = (me?.memberOffices.length ?? 0) > 0;
  useEffect(() => {
    if (!isOfficial) return;
    api<{ availability: { office_hours: string | null; contact_enabled: boolean; auto_reply_text: string | null }; positions: unknown[] }>('/me/availability')
      .then((d) => {
        setListed(d.positions.length > 0);
        setData({ office_hours: d.availability.office_hours ?? '', contact_enabled: d.availability.contact_enabled, auto_reply_text: d.availability.auto_reply_text ?? '' });
      })
      .catch(() => undefined);
  }, [isOfficial]);
  if (!isOfficial || !data || !listed) return null;
  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/me/availability', { method: 'PUT', json: data });
      setMsg('Saved.');
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <section id="availability" className="card space-y-3" aria-labelledby="avail">
      <h2 id="avail" className="text-lg font-semibold">My availability (Contact an official)</h2>
      <form onSubmit={save} className="space-y-3">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={data.contact_enabled} onChange={(e) => setData({ ...data, contact_enabled: e.target.checked })} />
          Accept messages from residents (when off, your office admin answers instead)
        </label>
        <div>
          <label htmlFor="av-hours" className="field-label">When I usually answer</label>
          <input id="av-hours" maxLength={200} className="field-input" placeholder="Weekdays 8 AM to 5 PM" value={data.office_hours} onChange={(e) => setData({ ...data, office_hours: e.target.value })} />
        </div>
        <div>
          <label htmlFor="av-auto" className="field-label">Automatic reply (optional)</label>
          <textarea id="av-auto" rows={2} maxLength={500} className="field-input" placeholder="Thank you. I will reply during office hours." value={data.auto_reply_text} onChange={(e) => setData({ ...data, auto_reply_text: e.target.value })} />
        </div>
        <div className="flex items-center gap-3">
          <button className="btn-secondary">Save</button>
          <span role="status" className="text-sm text-muted">{msg}</span>
        </div>
      </form>
    </section>
  );
}

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin (System Administrator)',
  barangay_admin: 'Barangay Admin',
  sk_admin: 'SK Admin',
  health_admin: 'Health Admin',
  tanod_admin: 'Tanod Admin',
  vawc_desk: 'VAWC Desk',
};

/** Office logins are not residents: they show the login and its access, never personal details. */
function OfficeAccount() {
  const { me } = useAuth();
  if (!me) return null;
  return (
    <section className="card" aria-labelledby="office">
      <h2 id="office" className="text-lg font-semibold">Office account</h2>
      <p className="mt-1 text-sm text-muted">This login belongs to the office, not to a resident, so it has no personal details and is not counted in the population.</p>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-[160px_1fr]">
        <dt className="text-muted">Account name</dt>
        <dd className="font-semibold">{me.profile?.full_name}</dd>
        <dt className="text-muted">Sign-in</dt>
        <dd className="font-mono">{me.user.email}</dd>
        <dt className="text-muted">Access</dt>
        <dd className="flex flex-wrap gap-1.5">{me.roles.map((r) => <span key={r} className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">{ROLE_LABEL[r] ?? r}</span>)}</dd>
        {me.managedOffices.length > 0 && !me.roles.includes('super_admin') && (
          <>
            <dt className="text-muted">Office</dt>
            <dd>{me.managedOffices.map((o) => o.name).join(', ')}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

export function SettingsPage() {
  const { isOffice } = useAuth();
  if (isOffice) {
    return (
      <div className="space-y-5">
        <PageHeader title="Account settings" />
        <OfficeAccount />
        <AccessibilitySettings />
        <AvailabilitySettings />
        <PasswordSettings />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" />
      <ReverifyPrompt />
      <AccessibilitySettings />
      <MyDetails />
      <ParentSettings />
      <MyQrCode />
      <HouseholdSettings />
      <PetSettings />
      <AvailabilitySettings />
      <PasswordSettings />
    </div>
  );
}
