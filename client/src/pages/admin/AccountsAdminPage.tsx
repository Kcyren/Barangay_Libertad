import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/age';
import { useLang } from '../../lib/i18n';
import { ROLE_LABELS, ROLE_LABELS_FIL, type RoleName } from '../../lib/types';
import { Alert, PageHeader, Spinner } from '../../components/ui';

type Made = { email: string; full_name: string; password?: string; error?: string; row?: number };
const STAFF: RoleName[] = ['barangay_admin', 'secretary', 'treasurer', 'sk_admin', 'health_admin', 'tanod_admin', 'vawc_desk', 'super_admin'];

/** Shows new passwords once, with a button to save them as a file. */
function Passwords({ list, onClose }: { list: Made[]; onClose: () => void }) {
  const { t } = useLang();
  const ok = list.filter((x) => x.password);
  const download = () => {
    const text = ['Name,Sign-in email,Temporary password', ...ok.map((x) => `"${x.full_name}",${x.email},${x.password}`)].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = 'new-accounts.csv';
    a.click();
  };
  return (
    <div className="card border-2 border-[#d9b25f]">
      <h2 className="text-lg font-bold">{t('Give these to each person', 'Ibigay ito sa bawat tao')}</h2>
      <p className="text-sm text-muted">{t('Passwords are shown only now. Each person should change it in My account after signing in.', 'Ngayon lang ipapakita ang password. Dapat itong palitan ng bawat tao sa Aking account pagka-sign in.')}</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted"><th className="py-1 pr-3">{t('Name', 'Pangalan')}</th><th className="py-1 pr-3">Email</th><th className="py-1">{t('Temporary password', 'Pansamantalang password')}</th></tr></thead>
          <tbody>
            {list.map((x, i) => (
              <tr key={i} className="border-t border-line">
                <td className="py-1.5 pr-3">{x.full_name}</td>
                <td className="py-1.5 pr-3 break-all">{x.email}</td>
                <td className="py-1.5 font-mono font-bold">{x.password ?? <span className="font-sans font-normal text-danger">{x.error}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {ok.length > 0 && <button type="button" className="btn-secondary" onClick={download}>⬇ {t('Save as a file', 'I-save bilang file')}</button>}
        <button type="button" className="btn-primary" onClick={() => { if (confirm(t('Did you save or give out the passwords? They will not be shown again.', 'Na-save o naibigay na ba ang password? Hindi na ito ipapakita ulit.'))) onClose(); }}>{t('Done', 'Tapos na')}</button>
      </div>
    </div>
  );
}

function CreateOne({ onMade }: { onMade: (m: Made[]) => void }) {
  const { t, lang } = useLang();
  const [kind, setKind] = useState<'resident' | 'staff'>('resident');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<RoleName[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api<Made>('/admin/accounts', { method: 'POST', json: { full_name: name, email, kind, roles: kind === 'staff' ? roles : [] } });
      onMade([r]);
      setName('');
      setEmail('');
      setRoles([]);
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card space-y-4">
      <h2 className="text-lg font-bold">{t('Make one account', 'Gumawa ng isang account')}</h2>
      {err && <Alert tone="danger">{err}</Alert>}
      <div className="flex gap-2">
        <button type="button" className={kind === 'resident' ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind('resident')}>{t('Resident', 'Residente')}</button>
        <button type="button" className={kind === 'staff' ? 'btn-primary' : 'btn-secondary'} onClick={() => setKind('staff')}>{t('Staff / office', 'Staff / opisina')}</button>
      </div>
      <p className="text-sm text-muted">
        {kind === 'resident'
          ? t('The resident fills in their own details at first sign-in, and the Secretary checks them. You will not see their records.', 'Pupunan ng residente ang sariling detalye sa unang pag-sign in, at susuriin ng Kalihim. Hindi mo makikita ang kanilang talaan.')
          : t('Office accounts belong to a job (for example the Secretary). They are not counted as residents.', 'Ang account ng opisina ay para sa isang trabaho (halimbawa ang Kalihim). Hindi sila binibilang na residente.')}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="field-label">{kind === 'staff' ? t('Account name (for example: Barangay Secretary)', 'Pangalan ng account (halimbawa: Kalihim ng Barangay)') : t('Full name', 'Buong pangalan')}</span><input className="field-input" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label><span className="field-label">{t('Sign-in email', 'Email sa pag-sign in')}</span><input type="email" className="field-input" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      </div>
      {kind === 'staff' && (
        <fieldset>
          <legend className="field-label">{t('Job (tick one or more)', 'Trabaho (lagyan ng tsek ang isa o higit pa)')}</legend>
          <div className="flex flex-wrap gap-2">
            {STAFF.map((r) => (
              <label key={r} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-semibold ${roles.includes(r) ? 'border-brand bg-brand-soft text-brand' : 'border-line'}`}>
                <input type="checkbox" className="sr-only" checked={roles.includes(r)} onChange={(e) => setRoles((x) => (e.target.checked ? [...x, r] : x.filter((y) => y !== r)))} />
                {roles.includes(r) ? '✓ ' : ''}{(lang === 'fil' ? ROLE_LABELS_FIL : ROLE_LABELS)[r]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <button className="btn-primary" disabled={busy}>{busy ? t('Making…', 'Ginagawa…') : t('Make account', 'Gumawa ng account')}</button>
    </form>
  );
}

function CreateMany({ onMade }: { onMade: (m: Made[]) => void }) {
  const { t } = useLang();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const roleFrom = (s: string): { kind: 'resident' | 'staff'; roles: string[] } => {
    const v = s.trim().toLowerCase().replace(/\s+/g, '_');
    if (!v || v === 'resident' || v === 'residente') return { kind: 'resident', roles: [] };
    const alias: Record<string, string> = { punong_barangay: 'barangay_admin', captain: 'barangay_admin', kapitan: 'barangay_admin', kalihim: 'secretary', ingat_yaman: 'treasurer', sk: 'sk_admin', health: 'health_admin', midwife: 'health_admin', tanod: 'tanod_admin', chief_tanod: 'tanod_admin', vawc: 'vawc_desk', admin: 'super_admin', system_administrator: 'super_admin' };
    return { kind: 'staff', roles: [alias[v] ?? v] };
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((l, i) => !(i === 0 && /name/i.test(l) && /email/i.test(l))).map((l) => {
      const [full_name = '', email = '', role = ''] = l.split(/[,\t;]/).map((x) => x.trim().replace(/^"|"$/g, ''));
      return { full_name, email, ...roleFrom(role) };
    });
    if (!rows.length) return setErr(t('Paste at least one line.', 'Mag-paste ng kahit isang linya.'));
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ results: Made[] }>('/admin/accounts/bulk', { method: 'POST', json: { rows } });
      onMade(r.results);
      setText('');
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card space-y-3">
      <h2 className="text-lg font-bold">{t('Make many accounts at once', 'Gumawa ng maraming account nang sabay')}</h2>
      {err && <Alert tone="danger">{err}</Alert>}
      <p className="text-sm text-muted">{t('One person per line: name, email, job. Leave the job empty for a resident. You can copy the columns straight from Excel or Google Sheets. Up to 200 at a time.', 'Isang tao bawat linya: pangalan, email, trabaho. Iwanang blangko ang trabaho para sa residente. Puwedeng kopyahin diretso mula sa Excel o Google Sheets. Hanggang 200 bawat beses.')}</p>
      <textarea rows={7} className="field-input font-mono text-sm" placeholder={'Juan Dela Cruz, juan@gmail.com\nMaria Santos, maria@gmail.com, secretary\nPedro Reyes, pedro@gmail.com, tanod'} value={text} onChange={(e) => setText(e.target.value)} />
      <p className="text-xs text-muted">{t('Jobs you can write: secretary, treasurer, punong barangay, sk, health, tanod, vawc.', 'Puwedeng isulat na trabaho: secretary, treasurer, punong barangay, sk, health, tanod, vawc.')}</p>
      <button className="btn-primary" disabled={busy}>{busy ? t('Making…', 'Ginagawa…') : t('Make accounts', 'Gumawa ng mga account')}</button>
    </form>
  );
}

function ResetPassword({ onMade }: { onMade: (m: Made[]) => void }) {
  const { t } = useLang();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!confirm(t(`Give ${email} a new temporary password? Their old password will stop working.`, `Bigyan ng bagong pansamantalang password ang ${email}? Hindi na gagana ang luma.`))) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ email: string; password: string }>('/admin/accounts/reset-password', { method: 'POST', json: { email } });
      onMade([{ ...r, full_name: '—' }]);
      setEmail('');
    } catch (e2) {
      setErr(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card space-y-3">
      <h2 className="text-lg font-bold">{t('Reset a password', 'I-reset ang password')}</h2>
      {err && <Alert tone="danger">{err}</Alert>}
      <p className="text-sm text-muted">{t('For someone who forgot their password and cannot use "Forgot password". Check who they are first.', 'Para sa nakalimot ng password at hindi magamit ang "Forgot password". Suriin muna kung sino sila.')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-64 flex-1"><span className="field-label">{t('Their sign-in email', 'Ang kanilang email sa pag-sign in')}</span><input type="email" required className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button className="btn-primary" disabled={busy}>{t('Reset password', 'I-reset ang password')}</button>
      </div>
    </form>
  );
}

function Sessions() {
  const { t } = useLang();
  const [rows, setRows] = useState<{ device: string | null; ip: string | null; created_at: string; profiles: { full_name: string; email: string } | null }[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { api<typeof rows>('/admin/sessions').then(setRows).catch((e) => setErr(errorMessage(e))); }, []);
  if (err) return <Alert tone="danger">{err}</Alert>;
  if (!rows) return <Spinner />;
  const shown = rows.filter((r) => !q || `${r.profiles?.full_name} ${r.profiles?.email} ${r.device}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-bold">{t('Session history', 'Kasaysayan ng pag-sign in')}</h2>
      <p className="text-sm text-muted">{t('The last 300 sign-ins. Look for sign-ins at odd hours or on unknown devices.', 'Ang huling 300 pag-sign in. Hanapin ang pag-sign in sa kakaibang oras o hindi kilalang device.')}</p>
      <input type="search" className="field-input" placeholder={t('Search name, email or device', 'Hanapin ang pangalan, email o device')} value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length === 0 ? <p className="text-muted">{t('No sign-ins recorded yet.', 'Wala pang naitalang pag-sign in.')}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1 pr-3">{t('When', 'Kailan')}</th><th className="py-1 pr-3">{t('Account', 'Account')}</th><th className="py-1 pr-3">{t('Device', 'Device')}</th><th className="py-1">IP</th></tr></thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="whitespace-nowrap py-1.5 pr-3">{formatDateTime(r.created_at)}</td>
                  <td className="py-1.5 pr-3"><span className="font-semibold">{r.profiles?.full_name ?? '—'}</span><span className="block break-all text-xs text-muted">{r.profiles?.email}</span></td>
                  <td className="py-1.5 pr-3">{r.device ?? '—'}</td>
                  <td className="py-1.5 font-mono text-xs">{r.ip ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AccountsAdminPage() {
  const { t } = useLang();
  const [tab, setTab] = useState<'make' | 'many' | 'reset' | 'sessions'>('make');
  const [made, setMade] = useState<Made[] | null>(null);
  const tabs: [typeof tab, string][] = [
    ['make', t('Make one', 'Isa-isa')],
    ['many', t('Make many', 'Maramihan')],
    ['reset', t('Reset password', 'I-reset ang password')],
    ['sessions', t('Session history', 'Kasaysayan ng pag-sign in')],
  ];
  return (
    <div className="space-y-5">
      <PageHeader title={t('Make accounts', 'Gumawa ng account')} subtitle={t('Make sign-ins for residents and staff, one at a time or many at once, and reset passwords.', 'Gumawa ng sign-in para sa residente at staff, isa-isa o maramihan, at mag-reset ng password.')} />
      {made ? <Passwords list={made} onClose={() => setMade(null)} /> : (
        <>
          <div role="tablist" className="flex flex-wrap gap-2">
            {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(k)}>{l}</button>)}
          </div>
          {tab === 'make' && <CreateOne onMade={setMade} />}
          {tab === 'many' && <CreateMany onMade={setMade} />}
          {tab === 'reset' && <ResetPassword onMade={setMade} />}
          {tab === 'sessions' && <Sessions />}
        </>
      )}
    </div>
  );
}
