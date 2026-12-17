import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, timeAgo } from '../../lib/age';
import { Alert, PageHeader, Spinner } from '../../components/ui';
import { Field, ServiceStatus } from '../../components/services';

export type ThreadItem = {
  id: string;
  subject: string;
  status: string;
  office_name: string | null;
  official_name: string | null;
  resident_name: string | null;
  is_minor_sender: boolean;
  admins_only: boolean;
  last_message_at: string;
};

/** Resident side: my conversations and a new-message form (?position=… or ?office=…). */
export function ContactPage() {
  const { bootstrap } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [list, setList] = useState<ThreadItem[] | null>(null);
  const [error, setError] = useState('');
  const positionId = params.get('position');
  const [officeId, setOfficeId] = useState(params.get('office') ?? '');
  const toName = params.get('to');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = !!positionId || params.has('office') || params.has('new');

  useEffect(() => {
    api<ThreadItem[]>('/contact/threads').then(setList).catch((e) => setError(errorMessage(e)));
  }, []);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ id: string }>('/contact/threads', { method: 'POST', json: positionId ? { position_id: positionId, subject, body } : { office_id: officeId, subject, body } });
      navigate(`/contact/${r.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Message an official" subtitle="For questions and follow-ups. Not for emergencies: call the hotline." actions={!writing && <Link to="/contact?new=1" className="btn-primary">New message</Link>} />
      {error && <Alert tone="danger">{error}</Alert>}
      {writing && (
        <form onSubmit={send} className="card space-y-4">
          <h2 className="text-lg font-semibold">{toName ? `To ${toName}` : 'To an office'}</h2>
          {!positionId && (
            <Field id="c-office" label="Office">
              <select id="c-office" required className="field-input" value={officeId} onChange={(e) => setOfficeId(e.target.value)}>
                <option value="">Choose…</option>
                {bootstrap?.offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
          )}
          <Field id="c-subject" label="Subject">
            <input id="c-subject" required minLength={3} maxLength={150} className="field-input" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field id="c-body" label="Message">
            <textarea id="c-body" required rows={5} maxLength={3000} className="field-input" value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <p className="text-sm text-muted">Be respectful. Officials answer during office hours. If an official is unavailable, the office admin answers instead.</p>
          <div className="flex gap-3">
            <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
            <Link to="/contact" className="btn-secondary">Cancel</Link>
          </div>
        </form>
      )}
      {!list && !error && <Spinner />}
      {list?.length === 0 && !writing && <p className="text-muted">No conversations yet. Use the Contact button in the <Link to="/officials" className="underline">officials directory</Link>.</p>}
      <ThreadList list={list ?? []} base="/contact" />
    </div>
  );
}

export function ThreadList({ list, base, staff }: { list: ThreadItem[]; base: string; staff?: boolean }) {
  return (
    <ul className="space-y-3">
      {list.map((t) => (
        <li key={t.id}>
          <Link to={`${base}/${t.id}`} className="card flex flex-wrap items-center justify-between gap-2 hover:bg-brand-soft">
            <div>
              <p className="font-semibold">{t.subject}</p>
              <p className="text-sm text-muted">
                {staff ? `${t.resident_name ?? 'Resident'}${t.is_minor_sender ? ' (minor)' : ''} · ` : ''}
                {t.official_name ?? t.office_name} · {timeAgo(t.last_message_at)}
              </p>
            </div>
            <ServiceStatus status={t.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

type ThreadDetail = {
  thread: ThreadItem & { office_id: string };
  messages: { id: string; body: string; sender_name: string | null; is_auto_reply: boolean; created_at: string; mine: boolean }[];
  can_answer: boolean;
  can_manage: boolean;
  blocked: boolean;
};

export function ContactThreadPage() {
  const { id } = useParams();
  const [data, setData] = useState<ThreadDetail | null>(null);
  const [error, setError] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    api<ThreadDetail>(`/contact/threads/${id}`).then(setData).catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => endRef.current?.scrollIntoView({ block: 'end' }), [data?.messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/contact/threads/${id}/messages`, { method: 'POST', json: { body } });
      setBody('');
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  async function setStatus(status: 'open' | 'closed') {
    try {
      await api(`/manage/contact/${id}/status`, { method: 'POST', json: { status } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function block(blocked: boolean) {
    const reason = blocked ? window.prompt('Reason for blocking (kept in the audit log):') : '';
    if (blocked && reason === null) return;
    try {
      await api(`/manage/contact/${id}/block`, { method: 'POST', json: { blocked, reason: reason || undefined } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!data) return error ? <Alert tone="danger">{error}</Alert> : <Spinner />;
  const t = data.thread;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t.subject}
        subtitle={`${data.can_answer ? `From ${t.resident_name ?? 'resident'}${t.is_minor_sender ? ' (minor)' : ''} · ` : ''}${t.official_name ?? t.office_name ?? ''}`}
        actions={<ServiceStatus status={t.status} />}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      {data.can_answer && t.is_minor_sender && <Alert tone="info">The sender is a minor. Keep replies in this office inbox and do not move the conversation to personal accounts.</Alert>}
      <ol className="space-y-3">
        {data.messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-lg px-4 py-2 ${m.mine ? 'ml-auto bg-brand-soft' : 'bg-surface border border-line'}`}>
            <p className="text-xs text-muted">{m.sender_name ?? 'Removed account'}{m.is_auto_reply ? ' · Automatic reply' : ''} · {formatDateTime(m.created_at)}</p>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ol>
      <div ref={endRef} />
      {t.status !== 'closed' ? (
        <form onSubmit={send} className="space-y-2">
          <label htmlFor="reply" className="field-label">Reply</label>
          <textarea id="reply" required rows={3} maxLength={3000} className="field-input" value={body} onChange={(e) => setBody(e.target.value)} />
          <button className="btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
        </form>
      ) : (
        <p className="text-muted">This conversation is closed.</p>
      )}
      {data.can_answer && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {t.status !== 'closed' ? <button className="btn-secondary" onClick={() => setStatus('closed')}>Close conversation</button> : <button className="btn-secondary" onClick={() => setStatus('open')}>Reopen</button>}
          {data.can_manage && <button className="btn-secondary text-danger" onClick={() => block(!data.blocked)}>{data.blocked ? 'Unblock resident' : 'Block resident from this office'}</button>}
        </div>
      )}
    </div>
  );
}

/** Officials and office admins: messages from residents. */
export function ContactInboxPage() {
  const [status, setStatus] = useState('open');
  const [list, setList] = useState<ThreadItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setList(null);
    api<ThreadItem[]>(`/manage/contact?status=${status}`).then(setList).catch((e) => setError(errorMessage(e)));
  }, [status]);
  return (
    <div className="space-y-4">
      <PageHeader title="Messages from residents" subtitle="You only reply to conversations residents started." actions={<Link to="/settings#availability" className="btn-secondary">My availability</Link>} />
      <div className="flex gap-2">
        {['open', 'answered', 'closed', 'all'].map((s) => (
          <button key={s} className={s === status ? 'btn-primary' : 'btn-secondary'} onClick={() => setStatus(s)}>{s[0]!.toUpperCase() + s.slice(1)}</button>
        ))}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {!list && !error && <Spinner />}
      {list?.length === 0 && <p className="text-muted">Nothing here.</p>}
      <ThreadList list={list ?? []} base="/contact" staff />
    </div>
  );
}
