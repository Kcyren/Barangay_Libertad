import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';
import { formatDateTime } from '../lib/age';
import type { ActiveAlerts } from '../lib/types';
import { Alert, PageHeader, Spinner } from '../components/ui';

/** "We're safe" / "Need help" during a calamity. Big buttons, few fields. */
export function CheckinPage() {
  const { bootstrap, me } = useAuth();
  const [data, setData] = useState<ActiveAlerts | null>(null);
  const [status, setStatus] = useState<'safe' | 'need_help' | null>(null);
  const [note, setNote] = useState('');
  const [location, setLocation] = useState('');
  const [center, setCenter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api<ActiveAlerts>('/alerts/active')
      .then((d) => {
        setData(d);
        const c = d.calamity?.my_checkin;
        if (c) {
          setStatus(c.status);
          setNote(c.note ?? '');
          setLocation(c.location ?? '');
          setCenter(c.evacuation_center ?? '');
        }
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!data?.calamity || !status) return;
    setBusy(true);
    setError('');
    try {
      await api(`/calamity/${data.calamity.id}/checkin`, { method: 'POST', json: { status, note, location, evacuation_center: center } });
      setSaved(true);
      window.dispatchEvent(new Event('brgy:alerts-refresh'));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const hotline = bootstrap?.settings.office_hotline;
  if (!data && !error) return <Spinner />;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeader title="Calamity check-in" />
      {hotline && (
        <Alert tone="danger" title="In immediate danger? Call now.">
          <a href={`tel:${hotline.replace(/[^0-9+]/g, '')}`} className="text-lg font-bold underline">{hotline}</a>
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {data && !data.calamity && <p className="card text-muted">There is no calamity check-in right now.</p>}
      {data?.calamity && me?.profile?.status !== 'verified' && <Alert tone="warn">Only verified residents can check in here. Please call the hotline if you need help.</Alert>}
      {data?.calamity && me?.profile?.status === 'verified' && (
        <form onSubmit={submit} className="card space-y-4">
          <p className="font-semibold">{data.calamity.title}</p>
          <p className="text-sm text-muted">Started {formatDateTime(data.calamity.started_at)}</p>
          {saved && <Alert tone="ok">Thank you. Your check-in was sent to the barangay.</Alert>}
          <fieldset>
            <legend className="field-label">How are you?</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <button type="button" aria-pressed={status === 'safe'} onClick={() => setStatus('safe')} className={`min-h-20 rounded-xl border-4 text-xl font-bold ${status === 'safe' ? 'border-ok bg-ok text-white' : 'border-ok bg-ok-soft text-ok'}`}>
                ✅ We're safe
              </button>
              <button type="button" aria-pressed={status === 'need_help'} onClick={() => setStatus('need_help')} className={`min-h-20 rounded-xl border-4 text-xl font-bold ${status === 'need_help' ? 'border-danger bg-danger text-white' : 'border-danger bg-danger-soft text-danger'}`}>
                🆘 Need help
              </button>
            </div>
          </fieldset>
          <div>
            <label htmlFor="ci-location" className="field-label">Where are you now? (optional)</label>
            <input id="ci-location" className="field-input" placeholder="For example: home, relative's house in Purok 2" value={location} onChange={(e) => setLocation(e.target.value)} />
          </div>
          <div>
            <label htmlFor="ci-center" className="field-label">Evacuation center, if you are in one (optional)</label>
            <input id="ci-center" className="field-input" value={center} onChange={(e) => setCenter(e.target.value)} />
          </div>
          <div>
            <label htmlFor="ci-note" className="field-label">{status === 'need_help' ? 'What help do you need?' : 'Note (optional)'}</label>
            <textarea id="ci-note" rows={3} maxLength={500} className="field-input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button className="btn-primary w-full text-lg" disabled={busy || !status}>{busy ? 'Sending…' : 'Send check-in'}</button>
        </form>
      )}
      <Link to="/" className="text-sm text-brand underline">Back to home</Link>
    </div>
  );
}
