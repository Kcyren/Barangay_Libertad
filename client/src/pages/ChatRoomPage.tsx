import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { SaverImage } from '../components/SaverImage';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../lib/api';
import { supabase } from '../lib/supabase';
import { fitPhoto } from '../lib/image';
import { fileSize, formatDate, formatDateTime } from '../lib/age';
import { useInterval } from '../lib/useInterval';
import type { ChatDetail, ChatMember, ChatMessage } from '../lib/types';
import { ReportButton } from '../components/ReportButton';
import { Alert, Spinner } from '../components/ui';

function mergeMessages(list: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Text with @mentions of chat members in bold and links made clickable. */
function MessageText({ text, names }: { text: string; names: string[] }) {
  if (!text) return null;
  const mentionPattern = names.length
    ? new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`, 'g')
    : null;
  const parts = text.split(/(https?:\/\/[^\s<>"']+)/g);
  return (
    <p className="whitespace-pre-line break-words">
      {parts.map((part, i) => {
        if (/^https?:\/\//.test(part)) {
          return <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="underline">{part}</a>;
        }
        if (!mentionPattern) return <Fragment key={i}>{part}</Fragment>;
        return (
          <Fragment key={i}>
            {part.split(mentionPattern).map((seg, j) => (seg.startsWith('@') && names.includes(seg.slice(1)) ? <strong key={j}>{seg}</strong> : <Fragment key={j}>{seg}</Fragment>))}
          </Fragment>
        );
      })}
    </p>
  );
}

function MembersPanel({ chat, onClose }: { chat: ChatDetail; onClose: () => void }) {
  const [members, setMembers] = useState<ChatMember[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<{ id: string; name: string; purok: string | null }[]>([]);
  const isMod = chat.role === 'moderator';

  const load = useCallback(() => {
    api<ChatMember[]>(`/chats/${chat.id}/members`).then(setMembers).catch((e) => setError(errorMessage(e)));
  }, [chat.id]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!chat.can_manage || query.trim().length < 2) return setCandidates([]);
    const t = setTimeout(() => {
      api<typeof candidates>(`/chats/${chat.id}/candidates?q=${encodeURIComponent(query.trim())}`).then(setCandidates).catch(() => setCandidates([]));
    }, 300);
    return () => clearTimeout(t);
  }, [query, chat.id, chat.can_manage]);

  async function act(userId: string, action: string, minutes?: number) {
    setError('');
    try {
      await api(`/chats/${chat.id}/members/${userId}`, { method: 'POST', json: { action, minutes } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <aside className="card space-y-3" aria-label="Members">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Members {members && `(${members.length})`}</h2>
        <button className="btn-secondary" onClick={onClose}>Close</button>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {chat.can_manage && (
        <div className="space-y-2">
          <label htmlFor="add-member" className="field-label">Add someone by hand (for example an assigned official)</label>
          <input id="add-member" className="field-input" placeholder="Search verified residents by name" value={query} onChange={(e) => setQuery(e.target.value)} />
          {candidates.length > 0 && (
            <ul className="max-h-48 overflow-y-auto rounded-lg border border-line">
              {candidates.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-1">
                  <span>{c.name} <span className="text-sm text-muted">{c.purok}</span></span>
                  <button className="min-h-11 px-2 text-sm font-semibold text-brand underline" onClick={() => { void act(c.id, 'add'); setQuery(''); }}>Add</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!members ? (
        <Spinner />
      ) : (
        <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
          {members.map((m) => (
            <li key={m.user_id} className="py-2">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{m.name}</span>
                {m.role === 'moderator' && <span className="rounded bg-brand-soft px-1.5 text-xs font-semibold text-brand">Moderator</span>}
                {m.muted_until && <span className="text-xs text-warn">Muted until {formatDateTime(m.muted_until)}</span>}
              </p>
              {isMod && m.role !== 'moderator' && (
                <div className="mt-1 flex flex-wrap gap-x-3 text-sm">
                  {m.muted_until ? (
                    <button className="min-h-11 underline" onClick={() => act(m.user_id, 'unmute')}>Unmute</button>
                  ) : (
                    <button className="min-h-11 underline" onClick={() => act(m.user_id, 'mute', 60)}>Mute 1 hour</button>
                  )}
                  <button className="min-h-11 text-danger underline" onClick={() => window.confirm(`Ban ${m.name} from this chat?`) && act(m.user_id, 'ban')}>Ban</button>
                  {chat.can_manage && <button className="min-h-11 underline" onClick={() => act(m.user_id, 'remove')}>Remove</button>}
                  {chat.can_manage && <button className="min-h-11 underline" onClick={() => act(m.user_id, 'make_moderator')}>Make moderator</button>}
                </div>
              )}
              {chat.can_manage && m.assigned_moderator && (
                <button className="min-h-11 text-sm underline" onClick={() => act(m.user_id, 'remove_moderator')}>Remove as moderator</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

export function ChatRoomPage() {
  const { id } = useParams();
  const [chat, setChat] = useState<ChatDetail | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [sendError, setSendError] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [memberNames, setMemberNames] = useState<{ id: string; name: string }[] | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const mentioned = useRef(new Map<string, string>());

  const loadChat = useCallback(() => {
    api<ChatDetail>(`/chats/${id}`).then(setChat).catch((e) => setError(errorMessage(e)));
  }, [id]);

  const markRead = useCallback(() => {
    void api(`/chats/${id}/read`, { method: 'POST' }).catch(() => undefined);
  }, [id]);

  useEffect(() => {
    setChat(null);
    setMessages([]);
    setError('');
    stickToBottom.current = true;
    loadChat();
    api<{ messages: ChatMessage[]; has_more: boolean }>(`/chats/${id}/messages`)
      .then((d) => {
        setMessages(d.messages);
        setHasMore(d.has_more);
        markRead();
      })
      .catch((e) => setError(errorMessage(e)));
  }, [id, loadChat, markRead]);

  // Fetch anything newer (or changed) than the newest message we have.
  const latestRef = useRef<string | null>(null);
  latestRef.current = messages.at(-1)?.created_at ?? null;
  const syncNewer = useCallback(async () => {
    const after = latestRef.current;
    if (!after) {
      const d = await api<{ messages: ChatMessage[] }>(`/chats/${id}/messages`).catch(() => null);
      if (d) setMessages((list) => mergeMessages(list, d.messages));
      return;
    }
    const d = await api<{ messages: ChatMessage[] }>(`/chats/${id}/messages?after=${encodeURIComponent(after)}`).catch(() => null);
    if (d?.messages.length) {
      setMessages((list) => mergeMessages(list, d.messages));
      if (d.messages.some((m) => m.pinned || m.deleted)) loadChat();
      if (document.visibilityState === 'visible') markRead();
    }
  }, [id, loadChat, markRead]);

  // Live updates through Supabase Realtime; the API stays the source of truth.
  useEffect(() => {
    const channel = supabase
      .channel(`chat:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `chat_id=eq.${id}` }, () => void syncNewer())
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, syncNewer]);
  // Fallback for weak connections or if realtime is blocked.
  useInterval(() => void syncNewer(), 20_000);

  useEffect(() => {
    const on = () => {
      setOnline(true);
      void syncNewer();
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [syncNewer]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
    const el = listRef.current;
    const before = el?.scrollHeight ?? 0;
    stickToBottom.current = false;
    const d = await api<{ messages: ChatMessage[]; has_more: boolean }>(`/chats/${id}/messages?before=${encodeURIComponent(first.created_at)}`);
    setMessages((list) => mergeMessages(list, d.messages));
    setHasMore(d.has_more);
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - before;
    });
  }

  async function ensureMemberNames() {
    if (memberNames) return;
    const list = await api<ChatMember[]>(`/chats/${id}/members`).catch(() => []);
    setMemberNames(list.map((m) => ({ id: m.user_id, name: m.name })));
  }

  function onTextChange(value: string) {
    setText(value);
    const match = /(?:^|\s)@([\p{L} .'-]{0,30})$/u.exec(value);
    if (match) {
      setMentionQuery(match[1] ?? '');
      void ensureMemberNames();
    } else {
      setMentionQuery(null);
    }
  }

  function pickMention(m: { id: string; name: string }) {
    setText((t) => t.replace(/@([\p{L} .'-]{0,30})$/u, `@${m.name} `));
    mentioned.current.set(m.id, m.name);
    setMentionQuery(null);
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (sending || (!text.trim() && !file)) return;
    setSending(true);
    setSendError('');
    try {
      const form = new FormData();
      form.set('body', text);
      const mentionIds = [...mentioned.current.entries()].filter(([, name]) => text.includes(`@${name}`)).map(([uid]) => uid);
      if (mentionIds.length) form.set('mentions', mentionIds.join(','));
      if (file) {
        if (file.type.startsWith('image/')) form.set('attachment', await fitPhoto(file), file.name.replace(/\.[^.]+$/, '.jpg'));
        else form.set('attachment', file, file.name);
      }
      const msg = await api<ChatMessage>(`/chats/${id}/messages`, { method: 'POST', form });
      stickToBottom.current = true;
      setMessages((list) => mergeMessages(list, [msg]));
      setText('');
      setFile(null);
      mentioned.current.clear();
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) {
      e.preventDefault();
      void send();
    }
  }

  async function removeMessage(m: ChatMessage) {
    if (!window.confirm(m.is_mine ? 'Delete your message?' : `Remove this message from ${m.sender_name}?`)) return;
    try {
      await api(`/messages/${m.id}`, { method: 'DELETE' });
      setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '', attachment: null, pinned: false } : x)));
      loadChat();
    } catch (err) {
      setSendError(errorMessage(err));
    }
  }

  async function pin(m: ChatMessage, pinned: boolean) {
    try {
      await api(`/messages/${m.id}/pin`, { method: 'POST', json: { pinned } });
      setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, pinned } : x)));
      loadChat();
    } catch (err) {
      setSendError(errorMessage(err));
    }
  }

  async function updateSettings(change: { mode?: 'open' | 'admins_only'; slow_mode_seconds?: number }) {
    try {
      await api(`/chats/${id}/settings`, { method: 'PUT', json: change });
      loadChat();
    } catch (err) {
      setSendError(errorMessage(err));
    }
  }

  async function toggleNotifications() {
    if (!chat) return;
    await api(`/chats/${id}/notifications`, { method: 'PUT', json: { muted: !chat.notifications_muted } }).catch(() => undefined);
    loadChat();
  }

  if (error) {
    return (
      <div className="space-y-3">
        <Alert tone="danger">{error}</Alert>
        <Link to="/chats" className="btn-secondary">Back to chats</Link>
      </div>
    );
  }
  if (!chat) return <Spinner />;

  const names = memberNames?.map((m) => m.name) ?? [...new Set(messages.map((m) => m.sender_name))];
  const suggestions =
    mentionQuery !== null && memberNames
      ? memberNames.filter((m) => m.name.toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 6)
      : [];
  const isMod = chat.role === 'moderator';
  const senior = chat.slug === 'seniors';

  return (
    <div className={`grid gap-4 ${showMembers ? 'lg:grid-cols-[1fr_22rem]' : ''}`}>
      <section className="flex h-[calc(100vh-11rem)] min-h-[28rem] flex-col overflow-hidden rounded-xl border border-line bg-surface" aria-label={chat.name}>
        <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
          <Link to="/chats" className="min-h-11 py-2 pr-2 font-semibold text-brand" aria-label="Back to chats">←</Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold">{chat.name}</h1>
            <p className="truncate text-xs text-muted">
              {chat.mode === 'admins_only' ? '🔒 Only moderators can send right now' : chat.slow_mode_seconds ? `Slow mode: one message every ${chat.slow_mode_seconds} seconds` : chat.description}
            </p>
          </div>
          <button className="btn-secondary" onClick={toggleNotifications} aria-pressed={chat.notifications_muted}>
            {chat.notifications_muted ? '🔕 Muted' : '🔔'}
            <span className="sr-only">{chat.notifications_muted ? 'Unmute notifications' : 'Mute notifications'}</span>
          </button>
          <button className="btn-secondary" onClick={() => setShowMembers((v) => !v)} aria-expanded={showMembers}>Members</button>
        </header>

        {isMod && (
          <div className="flex flex-wrap items-center gap-3 border-b border-line bg-canvas px-4 py-2 text-sm">
            <span className="font-semibold">Moderator:</span>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5" checked={chat.mode === 'admins_only'} onChange={(e) => updateSettings({ mode: e.target.checked ? 'admins_only' : 'open' })} />
              Lock chat (only moderators send)
            </label>
            <label className="flex items-center gap-2">
              Slow mode
              <select className="field-input min-h-9 w-auto py-1" value={chat.slow_mode_seconds} onChange={(e) => updateSettings({ slow_mode_seconds: Number(e.target.value) })}>
                {[0, 10, 30, 60, 300].map((s) => <option key={s} value={s}>{s === 0 ? 'Off' : s < 60 ? `${s} sec` : `${s / 60} min`}</option>)}
              </select>
            </label>
          </div>
        )}

        {chat.pinned.length > 0 && (
          <div className="border-b border-line bg-brand-soft px-4 py-2 text-sm">
            {chat.pinned.map((p) => (
              <p key={p.id} className="truncate"><span aria-hidden>📌 </span><strong>{p.sender_name}:</strong> {p.body || p.attachment?.name}</p>
            ))}
          </div>
        )}
        {!online && <div className="bg-warn-soft px-4 py-1 text-sm text-warn" role="status">You're offline. Messages will load when the connection comes back.</div>}

        <div
          ref={listRef}
          className={`flex-1 space-y-3 overflow-y-auto px-4 py-3 ${senior ? 'text-lg' : ''}`}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          aria-live="polite"
        >
          {hasMore && (
            <div className="text-center">
              <button className="btn-secondary" onClick={loadOlder}>Load older messages</button>
            </div>
          )}
          {messages.length === 0 && <p className="py-10 text-center text-muted">No messages yet. Say hello!</p>}
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || formatDate(prev.created_at) !== formatDate(m.created_at);
            return (
              <Fragment key={m.id}>
                {newDay && <p className="text-center text-xs font-semibold text-muted">{formatDate(m.created_at)}</p>}
                <div className={`flex ${m.is_mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.deleted ? 'border border-dashed border-line text-muted' : m.is_mine ? 'bg-brand text-on-brand' : m.mentions_me ? 'border-2 border-warn bg-warn-soft' : 'bg-canvas'}`}>
                    {!m.is_mine && <p className="text-xs font-bold">{m.sender_name}</p>}
                    {m.deleted ? (
                      <p className="italic">Message removed</p>
                    ) : (
                      <>
                        <MessageText text={m.body} names={names} />
                        {m.attachment?.url && (m.attachment.mime?.startsWith('image/') ? (
                          <a href={m.attachment.url} target="_blank" rel="noreferrer">
                            <SaverImage src={m.attachment.url} alt={m.attachment.name ?? 'Photo'} className="mt-1 max-h-72 rounded-lg" />
                          </a>
                        ) : (
                          <a href={m.attachment.url} target="_blank" rel="noreferrer" className="mt-1 block underline">
                            📄 {m.attachment.name} {m.attachment.size ? `(${fileSize(m.attachment.size)})` : ''}
                          </a>
                        ))}
                      </>
                    )}
                    <div className={`mt-1 flex flex-wrap items-center gap-x-2 text-xs ${m.is_mine && !m.deleted ? 'text-on-brand/80' : 'text-muted'}`}>
                      <time dateTime={m.created_at}>{new Date(m.created_at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}</time>
                      {m.pinned && <span>📌</span>}
                      {!m.deleted && isMod && <button className="underline" onClick={() => pin(m, !m.pinned)}>{m.pinned ? 'Unpin' : 'Pin'}</button>}
                      {m.can_delete && <button className="underline" onClick={() => removeMessage(m)}>{m.is_mine ? 'Delete' : 'Remove'}</button>}
                      {!m.is_mine && !m.deleted && <ReportButton type="message" id={m.id} className="min-h-0 px-0 text-xs" />}
                    </div>
                  </div>
                </div>
              </Fragment>
            );
          })}
        </div>

        <form onSubmit={send} className="relative border-t border-line p-3">
          {sendError && <div className="mb-2"><Alert tone="danger">{sendError}</Alert></div>}
          {chat.muted_until && <p className="mb-2 text-sm text-warn">A moderator muted you until {formatDateTime(chat.muted_until)}.</p>}
          {suggestions.length > 0 && (
            <ul className="absolute bottom-full left-3 mb-1 w-72 overflow-hidden rounded-lg border border-line bg-surface shadow-lg" role="listbox" aria-label="Mention someone">
              {suggestions.map((s) => (
                <li key={s.id}>
                  <button type="button" className="block min-h-11 w-full px-3 text-left hover:bg-brand-soft" onClick={() => pickMention(s)}>@{s.name}</button>
                </li>
              ))}
            </ul>
          )}
          {file && (
            <p className="mb-2 flex items-center gap-2 text-sm">
              📎 {file.name} ({fileSize(file.size)})
              <button type="button" className="text-danger underline" onClick={() => setFile(null)}>Remove</button>
            </p>
          )}
          {chat.can_send && !chat.muted_until ? (
            <div className="flex items-end gap-2">
              <label className="btn-secondary cursor-pointer px-3" title="Attach a photo or PDF">
                📎<span className="sr-only">Attach a photo or PDF</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              </label>
              <label htmlFor="chat-input" className="sr-only">Message</label>
              <textarea
                id="chat-input"
                rows={senior ? 2 : 1}
                maxLength={2000}
                className={`field-input resize-none ${senior ? 'text-lg' : ''}`}
                placeholder="Write a message… (type @ to mention)"
                value={text}
                onChange={(e) => onTextChange(e.target.value)}
                onKeyDown={onKeyDown}
              />
              <button className="btn-primary" disabled={sending || (!text.trim() && !file)}>{sending ? '…' : 'Send'}</button>
            </div>
          ) : (
            !chat.muted_until && <p className="text-sm text-muted">🔒 This chat is locked. Only moderators can send messages right now.</p>
          )}
        </form>
      </section>
      {showMembers && <MembersPanel chat={chat} onClose={() => setShowMembers(false)} />}
    </div>
  );
}
