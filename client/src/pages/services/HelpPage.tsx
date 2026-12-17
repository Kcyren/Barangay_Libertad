import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { Alert } from '../../components/ui';

/** Leaves at once and replaces this page in the history, so Back does not return here. */
function quickExit() {
  window.location.replace('https://www.google.com/search?q=weather');
}

/** Confidential help (VAWC / Barangay Protection Order). Plain title, quick exit, nothing kept on the device. */
export function HelpPage() {
  const { me, bootstrap } = useAuth();
  const [message, setMessage] = useState('');
  const [safeContact, setSafeContact] = useState('');
  const [safeTime, setSafeTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const prev = document.title;
    document.title = 'Help';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') quickExit();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.title = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/protection', { method: 'POST', json: { message, safe_contact: safeContact, safe_time: safeTime } });
      setMessage('');
      setSafeContact('');
      setSafeTime('');
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  const vawc = bootstrap?.settings.hotlines?.find((h) => /vawc|women/i.test(h.name));
  return (
    <div className="space-y-5">
      <div className="sticky top-0 z-10 flex justify-end">
        <button className="btn-danger" onClick={quickExit}>Quick exit (Esc)</button>
      </div>
      <h1 className="text-2xl font-bold">Get help now</h1>
      <Alert tone="danger" title="In danger right now?">
        Call <a className="font-bold underline" href="tel:911">911</a>
        {vawc && <> or {vawc.name} <a className="font-bold underline" href={`tel:${vawc.number.replace(/[^0-9+]/g, '')}`}>{vawc.number}</a></>}.
      </Alert>
      {sent ? (
        <Alert tone="ok" title="Received">The assigned desk will reach you in the safe way you described. Nothing about this is shown in your notifications except "Received".</Alert>
      ) : !me?.profile ? (
        <Alert tone="warn">Log in to send a confidential message, or go to the barangay hall and ask for the VAWC desk.</Alert>
      ) : (
        <form onSubmit={submit} className="card space-y-4">
          <p>Only the assigned VAWC desk officer sees this message. It is not shown to other officials. You can also ask for a Barangay Protection Order.</p>
          {error && <Alert tone="danger">{error}</Alert>}
          <div>
            <label htmlFor="h-msg" className="field-label">What do you need?</label>
            <textarea id="h-msg" required minLength={3} maxLength={3000} rows={5} className="field-input" value={message} onChange={(e) => setMessage(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="h-contact" className="field-label">Safe way to reach you (optional)</label>
            <input id="h-contact" maxLength={200} className="field-input" placeholder="e.g. text a friend's number, or visit me at work" value={safeContact} onChange={(e) => setSafeContact(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="h-time" className="field-label">Safe time (optional)</label>
            <input id="h-time" maxLength={200} className="field-input" placeholder="e.g. weekdays 9 to 11 am" value={safeTime} onChange={(e) => setSafeTime(e.target.value)} autoComplete="off" />
          </div>
          <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send confidentially'}</button>
        </form>
      )}
    </div>
  );
}
