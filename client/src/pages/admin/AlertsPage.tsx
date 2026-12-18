import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/age';
import type { ActiveAlerts } from '../../lib/types';
import { Alert, PageHeader } from '../../components/ui';
import { PhotoPicker, uploadPhotos } from '../../components/Photos';

/** Punong Barangay / Barangay Admin: send an emergency alert to everyone. */
export function AlertsPage() {
  const [active, setActive] = useState<ActiveAlerts | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [hours, setHours] = useState('24');
  const [checkin, setCheckin] = useState(true);
  const [type, setType] = useState('typhoon');
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () => api<ActiveAlerts>('/alerts/active').then(setActive).catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!window.confirm(`Send this emergency alert to every resident now?\n\n${title}`)) return;
    setBusy(true);
    setError('');
    try {
      const r = await api<{ post_id: string; recipients: number; calamity_event_id: string | null }>('/alerts', {
        method: 'POST',
        json: { title, body, hours: Number(hours), start_checkin: checkin, calamity_type: type },
      });
      try {
        await uploadPhotos(`/posts/${r.post_id}/attachments`, 'attachments', photos, setProgress);
      } catch (err) {
        setError(`The alert was sent, but the pictures could not be added: ${errorMessage(err)}`);
      }
      setProgress('');
      setPhotos([]);
      setNotice(`Alert sent to ${r.recipients} residents.${r.calamity_event_id ? ' Calamity check-in started.' : ''}`);
      setTitle('');
      setBody('');
      window.dispatchEvent(new Event('brgy:alerts-refresh'));
      void load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function endAlert(id: string) {
    if (!window.confirm('End this alert? The red banner disappears; the post stays on the feed.')) return;
    await api(`/alerts/${id}/end`, { method: 'POST' }).catch((e) => setError(errorMessage(e)));
    window.dispatchEvent(new Event('brgy:alerts-refresh'));
    void load();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Emergency alerts" subtitle="For typhoons, floods, fire and other emergencies. Everyone gets a red banner, a notification and an email." />
      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}

      {active && (active.alerts.length > 0 || active.calamity) && (
        <section className="card space-y-3">
          <h2 className="text-lg font-semibold">Active now</h2>
          {active.alerts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger px-3 py-2">
              <div>
                <p className="font-semibold">{a.title}</p>
                <p className="text-sm text-muted">Until {formatDateTime(a.expires_at)}</p>
              </div>
              <button className="btn-secondary" onClick={() => endAlert(a.id)}>End alert</button>
            </div>
          ))}
          {active.calamity && (
            <p>
              Calamity check-in running: <strong>{active.calamity.title}</strong>.{' '}
              <Link to={`/calamity/${active.calamity.id}`} className="font-semibold text-brand underline">Open the board</Link>
            </p>
          )}
        </section>
      )}

      <form onSubmit={send} className="card space-y-4 border-2 border-danger">
        <h2 className="text-lg font-semibold">Send a new alert</h2>
        <div>
          <label htmlFor="al-title" className="field-label">Headline</label>
          <input id="al-title" required minLength={3} maxLength={150} className="field-input" placeholder="For example: Signal No. 3: prepare to evacuate" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label htmlFor="al-body" className="field-label">What residents should do</label>
          <textarea id="al-body" required rows={5} maxLength={5000} className="field-input" placeholder="Where to go, what to bring, hotline numbers" value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="al-hours" className="field-label">Show the banner for</label>
            <select id="al-hours" className="field-input" value={hours} onChange={(e) => setHours(e.target.value)}>
              {[6, 12, 24, 48, 72, 168].map((h) => <option key={h} value={h}>{h < 24 ? `${h} hours` : `${h / 24} day${h === 24 ? '' : 's'}`}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="al-type" className="field-label">Type</label>
            <select id="al-type" className="field-input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="typhoon">Typhoon</option>
              <option value="flood">Flood</option>
              <option value="fire">Fire</option>
              <option value="earthquake">Earthquake</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>
        <PhotoPicker files={photos} onChange={setPhotos} label="Pictures (optional): map, evacuation route, flyer" />
        <label className="flex min-h-11 items-start gap-3">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={checkin} onChange={(e) => setCheckin(e.target.checked)} />
          <span>Start calamity check-in: residents tap "We're safe" or "Need help", and officials see a live list by purok.</span>
        </label>
        <button className="btn-danger" disabled={busy}>{busy ? progress || 'Sending…' : 'Send emergency alert'}</button>
      </form>
    </div>
  );
}
