import { useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { Alert, PageHeader, Spinner } from '../../components/ui';

export function BarangaySettingsPage() {
  const { bootstrap } = useAuth();
  if (!bootstrap) return <Spinner />;
  return <SettingsForm initial={bootstrap.settings} />;
}

function SettingsForm({ initial }: { initial: NonNullable<ReturnType<typeof useAuth>['bootstrap']>['settings'] }) {
  const [form, setForm] = useState({
    barangay_name: initial.barangay_name,
    municipality: initial.municipality ?? '',
    province: initial.province ?? '',
    punong_barangay_name: initial.punong_barangay_name ?? '',
    office_hotline: initial.office_hotline ?? '',
    office_hours: initial.office_hours ?? '',
    min_signup_age: String(initial.min_signup_age),
    minor_signup_age: initial.minor_signup_age === null ? '' : String(initial.minor_signup_age),
    youth_min_age: String(initial.youth_min_age),
    youth_max_age: String(initial.youth_max_age),
    senior_age: String(initial.senior_age),
  });
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api('/admin/settings', {
        method: 'PUT',
        json: {
          ...form,
          min_signup_age: Number(form.min_signup_age),
          minor_signup_age: form.minor_signup_age === '' ? null : Number(form.minor_signup_age),
          youth_min_age: Number(form.youth_min_age),
          youth_max_age: Number(form.youth_max_age),
          senior_age: Number(form.senior_age),
        },
      });
      setMsg({ tone: 'ok', text: 'Saved. Reload the page to see the changes everywhere.' });
    } catch (err) {
      setMsg({ tone: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const text = (key: keyof typeof form, label: string, required = false) => (
    <div>
      <label htmlFor={`s-${key}`} className="field-label">{label}</label>
      <input id={`s-${key}`} required={required} className="field-input" value={form[key]} onChange={set(key)} />
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-5">
      <PageHeader title="Barangay settings" subtitle="Stored in settings, not in the code, so they can change after an election." />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <section className="card grid gap-4 sm:grid-cols-2">
        {text('barangay_name', 'Barangay name', true)}
        {text('punong_barangay_name', 'Punong Barangay')}
        {text('municipality', 'Municipality or city')}
        {text('province', 'Province')}
        {text('office_hotline', 'Barangay hall hotline')}
        {text('office_hours', 'Office hours')}
      </section>
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Sign-up age</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="s-min" className="field-label">Sign up on their own from age</label>
            <input id="s-min" type="number" min={10} max={100} required className="field-input" value={form.min_signup_age} onChange={set('min_signup_age')} />
          </div>
          <div>
            <label htmlFor="s-minor" className="field-label">With parent's consent from age (empty = not allowed)</label>
            <input id="s-minor" type="number" min={10} max={100} className="field-input" value={form.minor_signup_age} onChange={set('minor_signup_age')} />
          </div>
        </div>
      </section>
      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">Audience age ranges</h2>
        <p className="text-sm text-muted">Used for Youth and Senior citizen posts (and their chats later).</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="s-ymin" className="field-label">Youth from age</label>
            <input id="s-ymin" type="number" min={10} max={40} required className="field-input" value={form.youth_min_age} onChange={set('youth_min_age')} />
          </div>
          <div>
            <label htmlFor="s-ymax" className="field-label">Youth up to age</label>
            <input id="s-ymax" type="number" min={10} max={40} required className="field-input" value={form.youth_max_age} onChange={set('youth_max_age')} />
          </div>
          <div>
            <label htmlFor="s-senior" className="field-label">Senior citizen from age</label>
            <input id="s-senior" type="number" min={50} max={80} required className="field-input" value={form.senior_age} onChange={set('senior_age')} />
          </div>
        </div>
      </section>
      <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
    </form>
  );
}
