import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, requireAuth, requireProfile } from '../middleware/auth.js';
import { badRequest, check, forbidden, HttpError, notFound } from '../lib/errors.js';
import { attachmentUpload, cleanFileName, sniffAttachment } from '../lib/uploads.js';
import { parse } from '../lib/validate.js';
import { audit, notifyMany } from '../lib/audit.js';

export const chatsRouter = Router();
chatsRouter.use(['/chats', '/messages'], requireAuth, requireProfile);

const BUCKET = 'chat-attachments';
const PAGE = 40;

type Role = 'member' | 'moderator';
type Chat = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  rule: string;
  moderating_office_id: string;
  mode: 'open' | 'admins_only';
  slow_mode_seconds: number;
  word_filter: boolean;
};
type MessageRow = {
  id: string;
  chat_id: string;
  sender_id: string | null;
  body: string;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  mentions: string[];
  pinned_at: string | null;
  deleted_at: string | null;
  created_at: string;
};

const idParam = z.object({ id: z.uuid() });

async function roleIn(chatId: string, viewer: string): Promise<Role | null> {
  const { data, error } = await db.rpc('chat_role', { target_chat: chatId, viewer });
  if (error) throw new HttpError(500, 'Database error.');
  return (data as Role | null) ?? null;
}

async function loadChat(chatId: string): Promise<Chat> {
  const chat = check(await db.from('chats').select('*').eq('id', chatId).eq('is_active', true).maybeSingle()) as Chat | null;
  if (!chat) throw notFound('Chat not found.');
  return chat;
}

/** Loads the chat and the viewer's role; 404 for non-members so chats stay private. */
async function access(req: Request, chatId: string) {
  const role = await roleIn(chatId, req.auth!.userId);
  if (!role) throw notFound('Chat not found.');
  return { chat: await loadChat(chatId), role };
}

/** Admins of the moderating office (and the Super Admin) manage members and settings. */
function isManager(req: Request, chat: Chat) {
  return canManageOffice(req, chat.moderating_office_id);
}

async function memberState(chatId: string, userId: string) {
  return check(
    await db.from('chat_members').select('*').eq('chat_id', chatId).eq('user_id', userId).maybeSingle(),
  ) as { membership: string; is_moderator: boolean; muted_until: string | null; notifications_muted: boolean; last_read_at: string | null } | null;
}

function maskWords(text: string, words: string[]): string {
  if (!words.length) return text;
  const escaped = words.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return text;
  const pattern = new RegExp(`(?<![\\p{L}])(${escaped.join('|')})(?![\\p{L}])`, 'giu');
  return text.replace(pattern, (m) => m[0] + '*'.repeat(Math.max(m.length - 1, 1)));
}

async function presentMessages(viewer: string, role: Role, rows: MessageRow[]) {
  const senderIds = [...new Set(rows.map((r) => r.sender_id).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (senderIds.length) {
    const people = check(await db.from('profiles').select('id, full_name').in('id', senderIds)) as { id: string; full_name: string }[];
    for (const p of people) names.set(p.id, p.full_name);
  }
  const paths = rows.filter((r) => !r.deleted_at && r.attachment_path).map((r) => r.attachment_path!);
  const signed = paths.length ? (check(await db.storage.from(BUCKET).createSignedUrls(paths, 60 * 60)) ?? []) : [];
  const urlFor = new Map(signed.map((s) => [s.path, s.signedUrl]));

  return rows.map((r) => ({
    id: r.id,
    sender_id: r.sender_id,
    sender_name: r.sender_id ? (names.get(r.sender_id) ?? 'Former member') : 'System',
    body: r.deleted_at ? '' : r.body,
    deleted: !!r.deleted_at,
    attachment:
      !r.deleted_at && r.attachment_path
        ? { name: r.attachment_name, mime: r.attachment_mime, size: r.attachment_size, url: urlFor.get(r.attachment_path) ?? null }
        : null,
    mentions_me: r.mentions.includes(viewer),
    pinned: !!r.pinned_at && !r.deleted_at,
    created_at: r.created_at,
    is_mine: r.sender_id === viewer,
    can_delete: !r.deleted_at && (r.sender_id === viewer || role === 'moderator'),
  }));
}

// ---------------------------------------------------------------------
// Lists and reading
// ---------------------------------------------------------------------
chatsRouter.get('/chats', async (req, res) => {
  const viewer = req.auth!.userId;
  const list = check(await db.rpc('chat_list', { viewer })) as { chat_id: string; role: Role; unread: number; last_message_at: string | null }[];
  if (!list.length) {
    res.json([]);
    return;
  }
  const ids = list.map((l) => l.chat_id);
  const [chats, states] = await Promise.all([
    db.from('chats').select('id, name, slug, description, mode').in('id', ids),
    db.from('chat_members').select('chat_id, notifications_muted').eq('user_id', viewer).in('chat_id', ids),
  ]);
  const byId = new Map((check(chats) as { id: string }[]).map((c) => [c.id, c]));
  const muted = new Set((check(states) as { chat_id: string; notifications_muted: boolean }[]).filter((s) => s.notifications_muted).map((s) => s.chat_id));
  res.json(
    list.map((l) => ({
      ...byId.get(l.chat_id),
      role: l.role,
      unread: Number(l.unread),
      last_message_at: l.last_message_at,
      notifications_muted: muted.has(l.chat_id),
    })),
  );
});

chatsRouter.get('/chats/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { chat, role } = await access(req, id);
  const state = await memberState(id, req.auth!.userId);
  const pinned = check(
    await db
      .from('messages')
      .select('*')
      .eq('chat_id', id)
      .not('pinned_at', 'is', null)
      .is('deleted_at', null)
      .order('pinned_at', { ascending: false })
      .limit(5),
  ) as MessageRow[];
  res.json({
    id: chat.id,
    name: chat.name,
    slug: chat.slug,
    description: chat.description,
    mode: chat.mode,
    slow_mode_seconds: chat.slow_mode_seconds,
    role,
    can_manage: isManager(req, chat),
    can_send: chat.mode === 'open' || role === 'moderator',
    muted_until: state?.muted_until && Date.parse(state.muted_until) > Date.now() ? state.muted_until : null,
    notifications_muted: state?.notifications_muted ?? false,
    pinned: await presentMessages(req.auth!.userId, role, pinned),
  });
});

const pageSchema = z.object({
  before: z.iso.datetime({ offset: true }).optional(),
  after: z.iso.datetime({ offset: true }).optional(),
});

chatsRouter.get('/chats/:id/messages', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { before, after } = parse(pageSchema, req.query);
  const { role } = await access(req, id);
  let query = db.from('messages').select('*').eq('chat_id', id);
  if (after) {
    // Newer messages, plus anything changed (removed, pinned) since then.
    query = query.or(`created_at.gt.${after},updated_at.gt.${after}`).order('created_at', { ascending: true }).limit(200);
  } else {
    if (before) query = query.lt('created_at', before);
    query = query.order('created_at', { ascending: false }).limit(PAGE);
  }
  const rows = check(await query) as MessageRow[];
  const ordered = after ? rows : rows.reverse();
  res.json({ messages: await presentMessages(req.auth!.userId, role, ordered), has_more: !after && rows.length === PAGE });
});

chatsRouter.get('/chats/:id/members', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { chat } = await access(req, id);
  const members = check(await db.rpc('chat_member_list', { target_chat: id })) as { user_id: string; role: Role }[];
  const ids = members.map((m) => m.user_id);
  const people = ids.length
    ? (check(await db.from('profiles').select('id, full_name').in('id', ids)) as { id: string; full_name: string }[])
    : [];
  const name = new Map(people.map((p) => [p.id, p.full_name]));
  const manager = isManager(req, chat);
  let states = new Map<string, { membership: string; is_moderator: boolean; muted_until: string | null }>();
  if (manager || members.find((m) => m.user_id === req.auth!.userId)?.role === 'moderator') {
    const rows = check(await db.from('chat_members').select('user_id, membership, is_moderator, muted_until').eq('chat_id', id)) as {
      user_id: string;
      membership: string;
      is_moderator: boolean;
      muted_until: string | null;
    }[];
    states = new Map(rows.map((r) => [r.user_id, r]));
  }
  res.json(
    members
      .map((m) => {
        const st = states.get(m.user_id);
        return {
          user_id: m.user_id,
          name: name.get(m.user_id) ?? 'Member',
          role: m.role,
          // Only moderators see moderation details. Ages and birthdates are never sent.
          added_by_hand: st?.membership === 'added',
          assigned_moderator: st?.is_moderator ?? false,
          muted_until: st?.muted_until && Date.parse(st.muted_until) > Date.now() ? st.muted_until : null,
        };
      })
      .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'moderator' ? -1 : 1)),
  );
});

// ---------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------
const sendLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.userId ?? 'anonymous',
  message: { error: 'You are sending messages too fast. Please slow down.' },
});

chatsRouter.post('/chats/:id/messages', sendLimiter, attachmentUpload.single('attachment'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(
    z.object({ body: z.string().max(2000).default(''), mentions: z.string().max(2000).optional() }),
    req.body,
  );
  const viewer = req.auth!.userId;
  const { chat, role } = await access(req, id);
  const body = input.body.trim();
  if (!body && !req.file) throw badRequest('Type a message or attach a file.');

  if (role !== 'moderator') {
    if (chat.mode === 'admins_only') throw forbidden('Only moderators can send messages in this chat right now.');
    const state = await memberState(id, viewer);
    if (state?.muted_until && Date.parse(state.muted_until) > Date.now()) {
      throw forbidden(`A moderator muted you in this chat until ${new Date(state.muted_until).toLocaleString('en-PH')}.`);
    }
    if (chat.slow_mode_seconds > 0) {
      const last = check(
        await db.from('messages').select('created_at').eq('chat_id', id).eq('sender_id', viewer).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ) as { created_at: string } | null;
      const wait = last ? chat.slow_mode_seconds - Math.floor((Date.now() - Date.parse(last.created_at)) / 1000) : 0;
      if (wait > 0) throw new HttpError(429, `Slow mode is on. You can send again in ${wait} second${wait === 1 ? '' : 's'}.`);
    }
  }

  let finalBody = body;
  if (chat.word_filter && body) {
    const settings = check(await db.from('barangay_settings').select('blocked_words').eq('id', 1).single()) as { blocked_words: string[] };
    finalBody = maskWords(body, settings.blocked_words);
  }

  // Keep only mentions of people who are actually in this chat.
  let mentions: string[] = [];
  const requested = [...new Set((input.mentions ?? '').split(',').map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s)))].slice(0, 20);
  if (requested.length) {
    const checks = await Promise.all(requested.map(async (uid) => ((await roleIn(id, uid)) ? uid : null)));
    mentions = checks.filter((x): x is string => !!x && x !== viewer);
  }

  let attachment: { path: string; name: string; mime: string; size: number } | null = null;
  if (req.file) {
    const kind = sniffAttachment(req.file.buffer);
    if (!kind) throw badRequest('Attach a JPG, PNG, WebP or PDF file.');
    const path = `${id}/${randomUUID()}.${kind.ext}`;
    const { error } = await db.storage.from(BUCKET).upload(path, req.file.buffer, { contentType: kind.mime });
    if (error) throw new HttpError(500, 'Could not save the attachment.');
    attachment = { path, name: cleanFileName(Buffer.from(req.file.originalname, 'latin1').toString('utf8'), kind.ext), mime: kind.mime, size: req.file.size };
  }

  const row = check(
    await db
      .from('messages')
      .insert({
        chat_id: id,
        sender_id: viewer,
        body: finalBody,
        mentions,
        attachment_path: attachment?.path ?? null,
        attachment_name: attachment?.name ?? null,
        attachment_mime: attachment?.mime ?? null,
        attachment_size: attachment?.size ?? null,
      })
      .select('*')
      .single(),
  ) as MessageRow;

  await db.from('chat_members').upsert({ chat_id: id, user_id: viewer, last_read_at: row.created_at }, { onConflict: 'chat_id,user_id' });

  if (mentions.length) {
    const mutedRows = check(
      await db.from('chat_members').select('user_id').eq('chat_id', id).eq('notifications_muted', true).in('user_id', mentions),
    ) as { user_id: string }[];
    const muted = new Set(mutedRows.map((m) => m.user_id));
    const preview = finalBody.length > 120 ? `${finalBody.slice(0, 120)}…` : finalBody;
    await notifyMany(
      mentions.filter((m) => !muted.has(m)),
      'mention',
      `${req.auth!.profile!.full_name} mentioned you in ${chat.name}`,
      preview || 'Sent an attachment',
      id,
    );
  }

  const [presented] = await presentMessages(viewer, role, [row]);
  res.status(201).json(presented);
});

chatsRouter.post('/chats/:id/read', async (req, res) => {
  const { id } = parse(idParam, req.params);
  await access(req, id);
  check(
    await db
      .from('chat_members')
      .upsert({ chat_id: id, user_id: req.auth!.userId, last_read_at: new Date().toISOString() }, { onConflict: 'chat_id,user_id' }),
  );
  res.json({ ok: true });
});

chatsRouter.put('/chats/:id/notifications', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { muted } = parse(z.object({ muted: z.boolean() }), req.body);
  await access(req, id);
  check(
    await db.from('chat_members').upsert({ chat_id: id, user_id: req.auth!.userId, notifications_muted: muted }, { onConflict: 'chat_id,user_id' }),
  );
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Moderation
// ---------------------------------------------------------------------
chatsRouter.delete('/messages/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const msg = check(await db.from('messages').select('*').eq('id', id).is('deleted_at', null).maybeSingle()) as MessageRow | null;
  if (!msg) throw notFound('Message not found.');
  const role = await roleIn(msg.chat_id, req.auth!.userId);
  const own = msg.sender_id === req.auth!.userId;
  if (!role || (!own && role !== 'moderator')) throw forbidden();
  // Every removed message stays in the audit log (important for the Youth chat).
  await audit(req, own ? 'message.deleted_by_sender' : 'message.removed', { type: 'message', id }, {
    chat_id: msg.chat_id,
    sender_id: msg.sender_id,
    body: msg.body,
    attachment_path: msg.attachment_path,
    sent_at: msg.created_at,
  });
  check(
    await db
      .from('messages')
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: req.auth!.userId,
        body: '',
        attachment_path: null,
        attachment_name: null,
        attachment_mime: null,
        attachment_size: null,
        mentions: [],
        pinned_at: null,
      })
      .eq('id', id),
  );
  res.json({ ok: true });
});

chatsRouter.post('/messages/:id/pin', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { pinned } = parse(z.object({ pinned: z.boolean() }), req.body);
  const msg = check(await db.from('messages').select('id, chat_id').eq('id', id).is('deleted_at', null).maybeSingle()) as { chat_id: string } | null;
  if (!msg) throw notFound('Message not found.');
  if ((await roleIn(msg.chat_id, req.auth!.userId)) !== 'moderator') throw forbidden('Only moderators can pin messages.');
  check(
    await db
      .from('messages')
      .update(pinned ? { pinned_at: new Date().toISOString(), pinned_by: req.auth!.userId } : { pinned_at: null, pinned_by: null })
      .eq('id', id),
  );
  await audit(req, pinned ? 'message.pinned' : 'message.unpinned', { type: 'message', id }, { chat_id: msg.chat_id });
  res.json({ ok: true });
});

const settingsSchema = z.object({
  mode: z.enum(['open', 'admins_only']).optional(),
  slow_mode_seconds: z.number().int().min(0).max(3600).optional(),
});

/** Moderators can lock the chat (for example during an emergency) and set slow mode. */
chatsRouter.put('/chats/:id/settings', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(settingsSchema, req.body);
  const { role } = await access(req, id);
  if (role !== 'moderator') throw forbidden('Only moderators can change chat settings.');
  check(await db.from('chats').update(input).eq('id', id));
  await audit(req, 'chat.settings_changed', { type: 'chat', id }, input);
  res.json({ ok: true });
});

const memberAction = z.object({
  action: z.enum(['add', 'remove', 'restore', 'ban', 'unban', 'mute', 'unmute', 'make_moderator', 'remove_moderator']),
  minutes: z.number().int().min(1).max(60 * 24 * 30).optional(),
});

chatsRouter.post('/chats/:id/members/:userId', async (req, res) => {
  const { id, userId } = parse(z.object({ id: z.uuid(), userId: z.uuid() }), req.params);
  const { action, minutes } = parse(memberAction, req.body);
  const { chat, role } = await access(req, id);
  const manager = isManager(req, chat);
  const managerOnly = ['add', 'remove', 'restore', 'make_moderator', 'remove_moderator'].includes(action);
  if (managerOnly ? !manager : role !== 'moderator') throw forbidden();
  if (userId === req.auth!.userId) throw badRequest('You cannot do this to yourself.');

  const target = check(await db.from('profiles').select('id, status').eq('id', userId).maybeSingle()) as { status: string } | null;
  if (!target || target.status !== 'verified') throw notFound('Verified account not found.');
  const targetRole = await roleIn(id, userId);
  if ((action === 'ban' || action === 'mute') && targetRole === 'moderator') throw forbidden('Moderators cannot be muted or banned.');

  const changes: Record<string, unknown> = {
    add: { membership: 'added', added_by: req.auth!.userId },
    remove: { membership: 'removed', is_moderator: false },
    restore: { membership: 'auto' },
    ban: { membership: 'banned', is_moderator: false },
    unban: { membership: 'auto' },
    mute: { muted_until: new Date(Date.now() + (minutes ?? 60) * 60 * 1000).toISOString() },
    unmute: { muted_until: null },
    make_moderator: { is_moderator: true, membership: 'added' },
    remove_moderator: { is_moderator: false },
  }[action] as Record<string, unknown>;
  check(await db.from('chat_members').upsert({ chat_id: id, user_id: userId, ...changes }, { onConflict: 'chat_id,user_id' }));
  await audit(req, `chat.member_${action}`, { type: 'chat', id }, { user_id: userId, minutes: minutes ?? null });
  res.json({ ok: true });
});

/** Verified people a chat manager can add by hand (for example officials assigned to the Parents chat). */
chatsRouter.get('/chats/:id/candidates', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { q } = parse(z.object({ q: z.string().trim().min(2).max(80) }), req.query);
  const { chat } = await access(req, id);
  if (!isManager(req, chat)) throw forbidden();
  const safe = q.replace(/[%_,()\\]/g, ' ');
  const rows = check(
    await db.from('profiles').select('id, full_name, puroks(name)').eq('status', 'verified').ilike('full_name', `%${safe}%`).order('full_name').limit(20),
  ) as unknown as { id: string; full_name: string; puroks: { name: string } | null }[];
  res.json(rows.map((r) => ({ id: r.id, name: r.full_name, purok: r.puroks?.name ?? null })));
});
