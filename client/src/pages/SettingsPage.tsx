import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { supabase } from '../lib/supabase';
import { ageOn, formatDate, formatDateTime } from '../lib/age';
import { useLang, LanguageToggle } from '../lib/i18n';
import { pushIsOn, pushSupported, turnPushOff, turnPushOn } from '../lib/push';
import { SeniorBadge } from '../components/AgeTitle';
import { ROLE_LABELS, ROLE_LABELS_FIL, type Preferences, type RoleName } from '../lib/types';
import { Alert, PageHeader, StatusBadge } from '../components/ui';
import { HouseholdSettings, MyQrCode, PetSettings } from './community/ResidentExtras';
import { ReverifyPrompt } from '../components/LightExtras';

/** On/off switch with a label and a short explanation. */
function Switch({ label, hint, checked, onChange, disabled, icon }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; icon?: ReactNode }) {
  return (
    <label className={`flex min-h-14 items-center justify-between gap-4 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
      <span className="min-w-0">
        <span className="flex items-center gap-2 font-semibold">{icon}{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-7 w-12 rounded-full bg-line transition peer-checked:bg-brand peer-focus-visible:ring-4 peer-focus-visible:ring-brand/30" />
        <span className="absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

function Card({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="card" aria-label={title}>
      <h2 className="mb-3 font-[family-name:var(--font-display)] text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

/** Name and sign-in email, like the sample: each with its own Edit button. */
function AccountCard() {
  const { me, isOffice, refresh, session } = useAuth();
  const { t, lang } = useLang();
  const [editing, setEditing] = useState<'name' | 'email' | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  if (!me) return null;
  const signIn = me.user.email ?? '';
  const noEmail = signIn.endsWith('@no-email.invalid');

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (editing === 'name') {
        await api('/me/name', { method: 'PUT', json: { full_name: name } });
        setMsg({ tone: 'ok', text: t('Your name was changed.', 'Napalitan ang iyong pangalan.') });
      } else {
        await api('/me/email', { method: 'PUT', json: { email, password } });
        // Sign in again so the new email is used from now on.
        await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        setMsg({ tone: 'ok', text: t('Your sign-in email was changed. Use it the next time you sign in.', 'Napalitan ang iyong email sa pag-sign in. Gamitin ito sa susunod mong pag-sign in.') });
      }
      setEditing(null);
      setPassword('');
      await refresh();
    } catch (err) {
      setMsg({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t('Account', 'Account')}>
      {msg && <div className="mb-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      <div className="divide-y divide-line">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="text-sm text-muted">{t('Name', 'Pangalan')}</p>
            <p className="font-semibold">{me.profile?.full_name ?? '—'}</p>
          </div>
          {isOffice ? (
            <button type="button" className="btn-secondary min-h-10" onClick={() => { setName(me.profile?.full_name ?? ''); setEditing(editing === 'name' ? null : 'name'); setMsg(null); }}>✎ {t('Edit name', 'Baguhin ang pangalan')}</button>
          ) : (
            <p className="max-w-xs text-xs text-muted">{t('This is your legal name. To correct it, visit the barangay hall or message the office.', 'Ito ang iyong legal na pangalan. Para itama, pumunta sa barangay hall o magpadala ng mensahe sa opisina.')}</p>
          )}
        </div>
        {editing === 'name' && (
          <form onSubmit={save} className="flex flex-wrap items-end gap-2 py-3">
            <label className="min-w-56 flex-1">
              <span className="field-label">{t('New name', 'Bagong pangalan')}</span>
              <input className="field-input" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button className="btn-primary" disabled={busy}>{t('Save', 'I-save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>{t('Cancel', 'Kanselahin')}</button>
          </form>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="text-sm text-muted">{t('Sign-in email', 'Email sa pag-sign in')}</p>
            <p className="flex items-center gap-2 break-all font-semibold">✉ {noEmail ? t('None (signs in with the Resident ID number)', 'Wala (nagsa-sign in gamit ang Resident ID number)') : signIn}</p>
          </div>
          {session && (
            <button type="button" className="btn-secondary min-h-10" onClick={() => { setEmail(''); setPassword(''); setEditing(editing === 'email' ? null : 'email'); setMsg(null); }}>✎ {t('Edit sign-in email', 'Baguhin ang email')}</button>
          )}
        </div>
        {editing === 'email' && (
          <form onSubmit={save} className="grid gap-3 py-3 sm:grid-cols-2">
            <label>
              <span className="field-label">{t('New email', 'Bagong email')}</span>
              <input type="email" className="field-input" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              <span className="field-label">{t('Your current password', 'Ang kasalukuyan mong password')}</span>
              <input type="password" className="field-input" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button className="btn-primary" disabled={busy}>{busy ? t('Saving…', 'Sine-save…') : t('Save email', 'I-save ang email')}</button>
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>{t('Cancel', 'Kanselahin')}</button>
            </div>
          </form>
        )}
        {me.roles.length > 0 && (
          <div className="py-3">
            <p className="text-sm text-muted">{t('Job in the barangay', 'Trabaho sa barangay')}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {me.roles.map((r) => <span key={r} className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">{(lang === 'fil' ? ROLE_LABELS_FIL : ROLE_LABELS)[r as RoleName] ?? r}</span>)}
            </div>
            <Link to="/admin/duties" className="mt-1 inline-block text-sm font-semibold text-brand underline">{t('What I can do', 'Ano ang puwede kong gawin')}</Link>
          </div>
        )}
        {isOffice && (
          <p className="pt-3 text-sm text-muted">{t('This sign-in belongs to the office, not to a resident, so it has no personal details and is not counted in the population.', 'Ang sign-in na ito ay sa opisina, hindi sa residente, kaya walang personal na detalye at hindi kasama sa populasyon.')}</p>
        )}
      </div>
    </Card>
  );
}

const SIZES: { value: Preferences['text_size']; en: string; fil: string; sample: string }[] = [
  { value: 'normal', en: 'Normal', fil: 'Karaniwan', sample: 'text-base' },
  { value: 'large', en: 'Large', fil: 'Malaki', sample: 'text-lg' },
  { value: 'xlarge', en: 'Extra large', fil: 'Napakalaki', sample: 'text-xl' },
];

function usePrefs() {
  const { me, applyPreferences, refresh } = useAuth();
  const { t } = useLang();
  const prefs: Preferences = me?.preferences ?? { text_size: 'normal', high_contrast: false, data_saver: false, language: 'en' };
  const [status, setStatus] = useState('');
  async function save(change: Partial<Preferences>) {
    applyPreferences({ ...prefs, ...change });
    setStatus(t('Saving…', 'Sine-save…'));
    try {
      await api('/me/preferences', { method: 'PUT', json: change });
      await refresh();
      setStatus(t('Saved.', 'Na-save.'));
    } catch (err) {
      setStatus(errorMessage(err));
    }
  }
  return { prefs, save, status };
}

function AppearanceCard() {
  const { t } = useLang();
  const { prefs, save, status } = usePrefs();
  const [dark, setDark] = useState(() => localStorage.getItem('brgy-theme') === 'dark');
  const setTheme = (on: boolean) => {
    setDark(on);
    localStorage.setItem('brgy-theme', on ? 'dark' : 'light');
    document.documentElement.dataset.theme = on ? 'dark' : 'light';
  };
  return (
    <Card title={t('Appearance', 'Itsura')}>
      <div className="divide-y divide-line">
        <Switch label={t('Dark mode', 'Dark mode')} hint={t('Easier on the eyes at night. Saved on this device.', 'Mas magaan sa mata sa gabi. Naka-save sa device na ito.')} checked={dark} onChange={setTheme} />
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <span>
            <span className="block font-semibold">{t('Language', 'Wika')}</span>
            <span className="block text-sm text-muted">{t('Every page shows in the language you pick.', 'Lahat ng pahina ay ipapakita sa wikang pipiliin mo.')}</span>
          </span>
          <LanguageToggle />
        </div>
        <fieldset className="py-3">
          <legend className="font-semibold">{t('Text size', 'Laki ng letra')}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {SIZES.map((s) => (
              <label key={s.value} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 ${prefs.text_size === s.value ? 'border-brand bg-brand-soft' : 'border-line'}`}>
                <input type="radio" name="text_size" className="h-5 w-5" checked={prefs.text_size === s.value} onChange={() => save({ text_size: s.value })} />
                <span className={s.sample}>{t(s.en, s.fil)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Switch label={t('High contrast', 'Mataas na contrast')} hint={t('Stronger colors and outlines.', 'Mas matingkad na kulay at linya.')} checked={prefs.high_contrast} onChange={(v) => save({ high_contrast: v })} />
        <Switch label={t('Data saver', 'Tipid sa data')} hint={t('Photos load only when you tap them.', 'Lalabas lang ang larawan kapag pinindot.')} checked={prefs.data_saver} onChange={(v) => save({ data_saver: v })} />
      </div>
      <p role="status" className="mt-2 text-sm text-muted">{status}</p>
    </Card>
  );
}

function NotificationsCard() {
  const { t } = useLang();
  const { prefs, save, status } = usePrefs();
  const [phone, setPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { void pushIsOn().then(setPhone); }, []);
  async function togglePhone(on: boolean) {
    setBusy(true);
    setErr('');
    try {
      if (on) await turnPushOn();
      else await turnPushOff();
      setPhone(on);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={t('Notifications', 'Mga abiso')}>
      {err && <div className="mb-2"><Alert tone="warn">{err}</Alert></div>}
      <div className="divide-y divide-line">
        <Switch
          icon={<span aria-hidden>🔔</span>}
          label={t('Phone notifications', 'Abiso sa phone')}
          hint={pushSupported()
            ? t('Get updates on your requests, messages and emergency alerts on this device, even when the website is closed.', 'Makatanggap ng balita sa iyong hiling, mensahe at babala sa emerhensiya sa device na ito, kahit sarado ang website.')
            : t('This browser cannot show phone notifications. On iPhone, add the app to your Home Screen first.', 'Hindi kaya ng browser na ito ang abiso sa phone. Sa iPhone, idagdag muna ang app sa Home Screen.')}
          checked={phone}
          disabled={busy || !pushSupported()}
          onChange={togglePhone}
        />
        <Switch icon={<span aria-hidden>✉</span>} label={t('Email notifications', 'Abiso sa email')} hint={t('Email me about my account and emergency alerts.', 'I-email ako tungkol sa aking account at babala sa emerhensiya.')} checked={prefs.email_notifications ?? true} onChange={(v) => save({ email_notifications: v })} />
      </div>
      <p role="status" className="mt-2 text-sm text-muted">{status}</p>
    </Card>
  );
}

function ParentSettings() {
  const { me, refresh } = useAuth();
  const { t } = useLang();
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
    <Card title={t('Parent or guardian', 'Magulang o tagapag-alaga')}>
      {error && <Alert tone="danger">{error}</Alert>}
      <Switch label={t("I'm a parent or guardian of a child in the barangay", 'Ako ay magulang o tagapag-alaga ng bata sa barangay')} checked={p.parent_claimed} disabled={busy} onChange={toggle} />
      {p.parent_claimed && (
        <p className="text-sm text-muted">
          {p.is_parent_guardian
            ? t('Confirmed by the barangay. You get posts for parents and guardians.', 'Kumpirmado ng barangay. Makakatanggap ka ng post para sa mga magulang at tagapag-alaga.')
            : t('Waiting for the barangay to confirm. You may be asked to show proof at the barangay hall.', 'Hinihintay ang kumpirmasyon ng barangay. Maaaring hingan ka ng patunay sa barangay hall.')}
        </p>
      )}
    </Card>
  );
}

function PasswordSettings() {
  const { t } = useLang();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setMsg({ tone: 'danger', text: t('Use at least 8 characters.', 'Gumamit ng hindi bababa sa 8 titik o numero.') });
    if (password !== confirm) return setMsg({ tone: 'danger', text: t('The passwords do not match.', 'Hindi magkapareho ang password.') });
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMsg({ tone: 'danger', text: error.message });
    setPassword('');
    setConfirm('');
    setMsg({ tone: 'ok', text: t('Your password was changed.', 'Napalitan ang iyong password.') });
  }

  return (
    <form onSubmit={submit} className="card space-y-4" aria-label={t('Change password', 'Palitan ang password')}>
      <h2 className="font-[family-name:var(--font-display)] text-lg font-bold">{t('Change password', 'Palitan ang password')}</h2>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="new-pw" className="field-label">{t('New password', 'Bagong password')}</label>
          <input id="new-pw" type="password" autoComplete="new-password" className="field-input" placeholder={t('At least 8 characters', 'Hindi bababa sa 8')} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div>
          <label htmlFor="confirm-pw" className="field-label">{t('Confirm password', 'Ulitin ang password')}</label>
          <input id="confirm-pw" type="password" autoComplete="new-password" className="field-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
      </div>
      <button className="btn-primary" disabled={busy || !password}>{busy ? t('Saving…', 'Sine-save…') : t('Update password', 'I-update ang password')}</button>
    </form>
  );
}

/** Recent sign-ins on this account, so people can spot one that was not them. */
function SessionHistory() {
  const { t } = useLang();
  const [rows, setRows] = useState<{ created_at: string; device: string | null; ip: string | null }[] | null>(null);
  useEffect(() => { api<typeof rows>('/me/sessions').then(setRows).catch(() => setRows([])); }, []);
  if (!rows?.length) return null;
  return (
    <Card title={t('Recent sign-ins', 'Mga huling pag-sign in')}>
      <ul className="divide-y divide-line text-sm">
        {rows.map((r, i) => (
          <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
            <span className="font-semibold">{r.device ?? t('Unknown device', 'Hindi kilalang device')}</span>
            <span className="text-muted">{formatDateTime(r.created_at)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">{t('Not you? Change your password right away.', 'Hindi ikaw? Palitan agad ang iyong password.')}</p>
    </Card>
  );
}

function MyDetails() {
  const { me } = useAuth();
  const { t } = useLang();
  const p = me?.profile;
  if (!me || !p) return null;
  const age = p.birthdate ? ageOn(p.birthdate) : null;
  const rows: [string, string | null][] = [
    [t('Full name', 'Buong pangalan'), p.full_name],
    [t('Email', 'Email'), p.email],
    [t('Birthdate', 'Kaarawan'), formatDate(p.birthdate) + (age !== null ? t(` (${age} years old)`, ` (${age} taong gulang)`) : '')],
    [t('Sex', 'Kasarian'), p.sex === 'female' ? t('Female', 'Babae') : p.sex === 'male' ? t('Male', 'Lalaki') : null],
    [t('Purok', 'Purok'), p.purok?.name ?? null],
    [t('Address', 'Tirahan'), p.address],
    [t('Phone', 'Telepono'), p.phone],
  ];
  return (
    <section className="card" aria-label={t('My details', 'Aking detalye')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-[family-name:var(--font-display)] text-lg font-bold">{t('My details', 'Aking detalye')}<SeniorBadge age={age} /></h2>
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
          <p className="font-semibold">{t('Assistance programs', 'Mga programang tulong')}</p>
          <ul className="mt-1 text-sm">
            {me.programs.map((g) => (
              <li key={g.assistance_programs?.slug}>
                {g.assistance_programs?.name}
                {g.beneficiary_no ? ` — ${t('beneficiary no.', 'numero ng benepisyaryo')} ${g.beneficiary_no}` : ''}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">{t('Payout schedules for these programs are sent to you privately.', 'Ipinapadala sa iyo nang pribado ang iskedyul ng payout.')}</p>
        </div>
      )}
      <p className="mt-4 text-sm text-muted">
        {t('Only you and the barangay office can see these details. To correct them, visit the barangay hall or message the office.', 'Ikaw at ang opisina ng barangay lang ang makakakita ng mga detalyeng ito. Para itama, pumunta sa barangay hall o magpadala ng mensahe sa opisina.')}
      </p>
    </section>
  );
}

/** Officials listed in the directory: office hours, Contact on/off, automatic reply. */
function AvailabilitySettings() {
  const { me } = useAuth();
  const { t } = useLang();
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
      setMsg(t('Saved.', 'Na-save.'));
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }
  return (
    <Card id="availability" title={t('My availability (messages from residents)', 'Aking availability (mensahe ng residente)')}>
      <form onSubmit={save} className="space-y-3">
        <Switch label={t('Accept messages from residents', 'Tumanggap ng mensahe mula sa residente')} hint={t('When off, your office answers instead.', 'Kapag naka-off, ang iyong opisina ang sasagot.')} checked={data.contact_enabled} onChange={(v) => setData({ ...data, contact_enabled: v })} />
        <div>
          <label htmlFor="av-hours" className="field-label">{t('When I usually answer', 'Kailan ako karaniwang sumasagot')}</label>
          <input id="av-hours" maxLength={200} className="field-input" placeholder={t('Weekdays 8 AM to 5 PM', 'Lunes hanggang Biyernes, 8 AM hanggang 5 PM')} value={data.office_hours} onChange={(e) => setData({ ...data, office_hours: e.target.value })} />
        </div>
        <div>
          <label htmlFor="av-auto" className="field-label">{t('Automatic reply (optional)', 'Awtomatikong sagot (opsyonal)')}</label>
          <textarea id="av-auto" rows={2} maxLength={500} className="field-input" placeholder={t('Thank you. I will reply during office hours.', 'Salamat. Sasagot ako sa oras ng opisina.')} value={data.auto_reply_text} onChange={(e) => setData({ ...data, auto_reply_text: e.target.value })} />
        </div>
        <div className="flex items-center gap-3">
          <button className="btn-secondary">{t('Save', 'I-save')}</button>
          <span role="status" className="text-sm text-muted">{msg}</span>
        </div>
      </form>
    </Card>
  );
}

export function SettingsPage() {
  const { isOffice } = useAuth();
  const { t } = useLang();
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t('My account', 'Aking account')} subtitle={t('Your sign-in details and how the website looks and notifies you.', 'Ang iyong sign-in at kung paano lumalabas at nag-aabiso ang website.')} />
      {!isOffice && <ReverifyPrompt />}
      <AccountCard />
      {!isOffice && <MyDetails />}
      <AppearanceCard />
      <NotificationsCard />
      {!isOffice && <ParentSettings />}
      {!isOffice && <MyQrCode />}
      {!isOffice && <HouseholdSettings />}
      {!isOffice && <PetSettings />}
      <AvailabilitySettings />
      <PasswordSettings />
      <SessionHistory />
      <p className="text-sm text-muted">
        <Link to="/rules" className="underline">{t('Community rules', 'Mga patakaran')}</Link> · <Link to="/privacy" className="underline">{t('Privacy notice', 'Abiso sa privacy')}</Link>
      </p>
    </div>
  );
}
