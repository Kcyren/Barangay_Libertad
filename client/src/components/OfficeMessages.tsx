import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../lib/api';
import { formatDateTime } from '../lib/age';
import { useLang } from '../lib/i18n';

export type MessageItem = 'request' | 'resident_id' | 'verification' | 'registration' | 'medicine';
type Msg = { id: string; body: string; created_at: string; sender?: string | null };

/** Ready-made messages staff can tap, then edit. */
const QUICK = [
  'Kindly come to the barangay hall tomorrow, 8:00 AM to 5:00 PM. Please bring a valid ID.',
  'Please wait for our announcement. We will message you when it is ready.',
  'Your document is ready. You can claim it at the barangay hall during office hours.',
  'Please bring the original copy of your ID when you come to the hall.',
  'Please prepare the fee and pay it at the barangay hall.',
];

/** Staff: send a message to the resident about this request, at any step. */
export function MessageResident({ type, id, title = 'Message the resident' }: { type: MessageItem; id: string; title?: string }) {
  const [list, setList] = useState<Msg[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    api<Msg[]>(`/manage/messages?type=${type}&id=${id}`).then(setList).catch(() => setList([]));
  }, [type, id]);
  useEffect(load, [load]);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await api('/manage/messages', { method: 'POST', json: { type, id, body: text } });
      setText('');
      setNote({ ok: true, text: 'Sent. The resident gets a notification.' });
      load();
    } catch (err) {
      setNote({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="card space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted">For anything they need to know: when to come, what to bring, or to wait for an announcement. They get a notification and see it on their request.</p>
      </div>
      {list && list.length > 0 && (
        <ul className="space-y-2">
          {list.map((m) => (
            <li key={m.id} className="rounded-lg bg-canvas px-3 py-2 text-sm">
              <p className="whitespace-pre-wrap">{m.body}</p>
              <p className="mt-1 text-xs text-muted">{m.sender ? `${m.sender} · ` : ''}{formatDateTime(m.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {QUICK.map((q) => (
          <button key={q} type="button" className="rounded-full border border-line px-3 py-1 text-left text-xs hover:border-brand hover:text-brand" onClick={() => setText(q)}>
            {q.length > 48 ? `${q.slice(0, 46)}…` : q}
          </button>
        ))}
      </div>
      <label htmlFor={`msg-${id}`} className="sr-only">Message</label>
      <textarea id={`msg-${id}`} rows={3} maxLength={1000} required className="field-input" placeholder="Tap a ready message above or write your own" value={text} onChange={(e) => setText(e.target.value)} />
      {note && <p className={`text-sm ${note.ok ? 'text-ok' : 'text-danger'}`}>{note.text}</p>}
      <button className="btn-primary" disabled={busy || text.trim().length < 2}>{busy ? 'Sending…' : 'Send message'}</button>
    </form>
  );
}

/** Resident: messages from the barangay office about this request. Hidden when there are none. */
export function MessagesFromOffice({ type, id }: { type: MessageItem; id: string }) {
  const { t } = useLang();
  const [list, setList] = useState<Msg[]>([]);
  useEffect(() => {
    api<Msg[]>(`/messages?type=${type}&id=${id}`).then(setList).catch(() => setList([]));
  }, [type, id]);
  if (!list.length) return null;
  return (
    <section className="card space-y-2 border-l-4 border-l-brand">
      <h2 className="text-lg font-semibold">{t('Messages from the barangay', 'Mensahe mula sa barangay')}</h2>
      <ul className="space-y-2">
        {list.map((m) => (
          <li key={m.id} className="rounded-lg bg-brand-soft px-3 py-2">
            <p className="whitespace-pre-wrap">{m.body}</p>
            <p className="mt-1 text-xs text-muted">{formatDateTime(m.created_at)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A "Message" button that opens the message box in place, for lists. */
export function MessageButton({ type, id }: { type: MessageItem; id: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>✉ Message</button>;
  return (
    <div className="w-full">
      <MessageResident type={type} id={id} />
      <button type="button" className="mt-1 text-sm underline" onClick={() => setOpen(false)}>Close</button>
    </div>
  );
}
