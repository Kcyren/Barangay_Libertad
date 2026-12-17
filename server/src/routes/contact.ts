import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, requireAuth, requireProfile } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { ageOn } from '../lib/age.js';
import { parse } from '../lib/validate.js';
import { audit, notify, notifyMany } from '../lib/audit.js';
import { inTerm } from '../lib/terms.js';

/**
 * Contact an official: a small inbox, not an open chat. Residents start a
 * thread; officials only reply to threads residents started.
 */
export const contactRouter = Router();
contactRouter.use(['/contact', '/manage/contact', '/me/availability'], requireAuth, requireProfile);

type Thread = {
  id: string;
  resident_id: string;
  official_user_id: string | null;
  office_id: string;
  admins_only: boolean;
  subject: string;
  status: 'open' | 'answered' | 'closed';
  is_minor_sender: boolean;
  last_message_at: string;
  created_at: string;
};

/** Officials see threads written to them (unless they turned Contact off); the office's admins see every thread of the office. */
function canAnswer(req: Request, t: Thread) {
  if (canManageOffice(req, t.office_id)) return true;
  return !t.admins_only && t.official_user_id === req.auth!.userId;
}

async function officeAdmins(officeId: string): Promise<string[]> {
  type Row = { user_id: string; expires_at: string | null; roles: { office_id: string | null } | null };
  const rows = check(await db.from('user_roles').select('user_id, expires_at, roles!inner(office_id)').eq('roles.office_id', officeId)) as unknown as Row[];
  return [...new Set(rows.filter((r) => !r.expires_at || Date.parse(r.expires_at) > Date.now()).map((r) => r.user_id))];
}

const startSchema = z
  .object({
    position_id: z.uuid().optional(),
    office_id: z.uuid().optional(),
    subject: z.string().trim().min(3).max(150),
    body: z.string().trim().min(1).max(3000),
  })
  .refine((v) => !!v.position_id !== !!v.office_id, { message: 'Pick an official or an office' });

contactRouter.post('/contact/threads', async (req, res) => {
  const input = parse(startSchema, req.body);
  const me = req.auth!.profile!;
  if (me.status !== 'verified') throw forbidden('Messaging officials opens once your account is verified.');

  let officeId: string;
  let officialUserId: string | null = null;
  if (input.position_id) {
    const pos = check(await db.from('official_positions').select('*').eq('id', input.position_id).maybeSingle()) as {
      office_id: string;
      user_id: string | null;
      contact_enabled: boolean;
      term_start: string | null;
      term_end: string | null;
    } | null;
    if (!pos || !inTerm(pos) || !pos.user_id || !pos.contact_enabled) throw notFound('This official cannot be messaged here. Try messaging the office.');
    officeId = pos.office_id;
    officialUserId = pos.user_id;
  } else {
    officeId = input.office_id!;
    const office = check(await db.from('offices').select('id').eq('id', officeId).maybeSingle());
    if (!office) throw notFound('Office not found.');
  }
  if (officialUserId === me.id) throw badRequest('You cannot message yourself.');

  const blocked = check(await db.from('contact_blocks').select('reason').eq('office_id', officeId).eq('resident_id', me.id).maybeSingle());
  if (blocked) throw forbidden('This office is not accepting messages from your account. Please visit the barangay hall.');

  const settings = check(await db.from('barangay_settings').select('contact_daily_limit, min_signup_age').eq('id', 1).single()) as { contact_daily_limit: number; min_signup_age: number };
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from('contact_threads').select('id', { count: 'exact', head: true }).eq('resident_id', me.id).gte('created_at', since);
  if ((count ?? 0) >= settings.contact_daily_limit) throw new HttpError(429, `You can start up to ${settings.contact_daily_limit} conversations a day. For emergencies, call the hotline.`);

  // Minors never message one official directly: their message goes to the office inbox.
  const isMinor = ageOn(me.birthdate) < 18;
  if (isMinor) officialUserId = null;

  let adminsOnly = false;
  let autoReply: string | null = null;
  if (officialUserId) {
    const avail = check(await db.from('official_availability').select('contact_enabled, auto_reply_text').eq('user_id', officialUserId).maybeSingle()) as {
      contact_enabled: boolean;
      auto_reply_text: string | null;
    } | null;
    if (avail && !avail.contact_enabled) adminsOnly = true;
    autoReply = avail?.contact_enabled !== false ? (avail?.auto_reply_text ?? null) : null;
  }

  const thread = check(
    await db
      .from('contact_threads')
      .insert({ resident_id: me.id, official_user_id: officialUserId, office_id: officeId, admins_only: adminsOnly, subject: input.subject, is_minor_sender: isMinor })
      .select('*')
      .single(),
  ) as Thread;
  check(await db.from('contact_messages').insert({ thread_id: thread.id, sender_id: me.id, body: input.body }));
  if (autoReply) await db.from('contact_messages').insert({ thread_id: thread.id, sender_id: officialUserId, body: autoReply, is_auto_reply: true });

  const recipients = officialUserId && !adminsOnly ? [officialUserId] : await officeAdmins(officeId);
  await notifyMany(recipients.filter((r) => r !== me.id), 'contact', 'New message from a resident', input.subject, thread.id);
  await audit(req, isMinor ? 'contact.started_by_minor' : 'contact.started', { type: 'contact_thread', id: thread.id }, { office: officeId, to_official: !!officialUserId, admins_only: adminsOnly });
  res.status(201).json({ id: thread.id });
});

async function present(threads: Thread[]) {
  const ids = [...new Set(threads.flatMap((t) => [t.resident_id, t.official_user_id]).filter((x): x is string => !!x))];
  const names = ids.length ? new Map((check(await db.from('profiles').select('id, full_name').in('id', ids)) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name])) : new Map();
  const offices = new Map((check(await db.from('offices').select('id, name')) as { id: string; name: string }[]).map((o) => [o.id, o.name]));
  return threads.map((t) => ({
    ...t,
    resident_name: names.get(t.resident_id) ?? null,
    official_name: t.official_user_id ? (names.get(t.official_user_id) ?? null) : null,
    office_name: offices.get(t.office_id) ?? null,
  }));
}

contactRouter.get('/contact/threads', async (req, res) => {
  const rows = check(await db.from('contact_threads').select('*').eq('resident_id', req.auth!.userId).order('last_message_at', { ascending: false }).limit(100)) as Thread[];
  res.json(await present(rows));
});

contactRouter.get('/contact/threads/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const t = check(await db.from('contact_threads').select('*').eq('id', id).maybeSingle()) as Thread | null;
  if (!t) throw notFound('Conversation not found.');
  const own = t.resident_id === req.auth!.userId;
  const staff = canAnswer(req, t);
  if (!own && !staff) throw notFound('Conversation not found.');
  const msgs = check(await db.from('contact_messages').select('id, sender_id, body, is_auto_reply, created_at').eq('thread_id', id).order('created_at')) as {
    sender_id: string | null;
    [k: string]: unknown;
  }[];
  const senderIds = [...new Set(msgs.map((m) => m.sender_id).filter((x): x is string => !!x))];
  const names = senderIds.length ? (check(await db.from('profiles').select('id, full_name').in('id', senderIds)) as { id: string; full_name: string }[]) : [];
  const nameOf = new Map(names.map((n) => [n.id, n.full_name]));
  const [item] = await present([t]);
  let blocked = false;
  if (staff) blocked = !!check(await db.from('contact_blocks').select('resident_id').eq('office_id', t.office_id).eq('resident_id', t.resident_id).maybeSingle());
  res.json({
    thread: item,
    messages: msgs.map((m) => ({ ...m, sender_name: m.sender_id ? (nameOf.get(m.sender_id) ?? null) : null, mine: m.sender_id === req.auth!.userId })),
    can_answer: staff,
    can_manage: canManageOffice(req, t.office_id),
    blocked,
  });
});

contactRouter.post('/contact/threads/:id/messages', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { body } = parse(z.object({ body: z.string().trim().min(1).max(3000) }), req.body);
  const t = check(await db.from('contact_threads').select('*').eq('id', id).maybeSingle()) as Thread | null;
  if (!t) throw notFound('Conversation not found.');
  const own = t.resident_id === req.auth!.userId;
  const staff = canAnswer(req, t);
  if (!own && !staff) throw notFound('Conversation not found.');
  if (t.status === 'closed') throw conflict('This conversation is closed. Start a new one if you need to.');
  if (own) {
    const blocked = check(await db.from('contact_blocks').select('resident_id').eq('office_id', t.office_id).eq('resident_id', t.resident_id).maybeSingle());
    if (blocked) throw forbidden('This office is not accepting messages from your account.');
    // Ten replies in a row without an answer is enough.
    const recent = check(await db.from('contact_messages').select('sender_id').eq('thread_id', id).order('created_at', { ascending: false }).limit(10)) as { sender_id: string | null }[];
    if (recent.length === 10 && recent.every((m) => m.sender_id === t.resident_id)) throw new HttpError(429, 'Please wait for the office to answer.');
  }
  check(await db.from('contact_messages').insert({ thread_id: id, sender_id: req.auth!.userId, body }));
  const status = own ? 'open' : 'answered';
  await db.from('contact_threads').update({ last_message_at: new Date().toISOString(), status }).eq('id', id);
  if (own) {
    const to = t.official_user_id && !t.admins_only ? [t.official_user_id] : await officeAdmins(t.office_id);
    await notifyMany(to, 'contact', 'New reply from a resident', t.subject, id);
  } else {
    await notify(t.resident_id, 'contact', 'The barangay replied', t.subject, id);
    await audit(req, 'contact.replied', { type: 'contact_thread', id }, {});
  }
  res.status(201).json({ ok: true });
});

// ---------------------------------------------------------------------
// Officials' inbox
// ---------------------------------------------------------------------
contactRouter.get('/manage/contact', async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['open', 'answered', 'closed', 'all']).default('open') }), req.query);
  const me = req.auth!.userId;
  const managed = req.auth!.managedOfficeIds;
  let q1 = db.from('contact_threads').select('*').eq('official_user_id', me).eq('admins_only', false);
  if (status !== 'all') q1 = q1.eq('status', status);
  const lists = [check(await q1.limit(200)) as Thread[]];
  if (managed.length) {
    let q2 = db.from('contact_threads').select('*').in('office_id', managed);
    if (status !== 'all') q2 = q2.eq('status', status);
    lists.push(check(await q2.limit(300)) as Thread[]);
  }
  const map = new Map<string, Thread>();
  for (const t of lists.flat()) map.set(t.id, t);
  const rows = [...map.values()].sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
  res.json(await present(rows));
});

contactRouter.post('/manage/contact/:id/status', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { status } = parse(z.object({ status: z.enum(['open', 'closed']) }), req.body);
  const t = check(await db.from('contact_threads').select('*').eq('id', id).maybeSingle()) as Thread | null;
  if (!t || !canAnswer(req, t)) throw notFound('Conversation not found.');
  check(await db.from('contact_threads').update({ status }).eq('id', id));
  await audit(req, `contact.${status === 'closed' ? 'closed' : 'reopened'}`, { type: 'contact_thread', id }, {});
  res.json({ ok: true });
});

/** Office admins can stop a resident who keeps sending abusive messages. */
contactRouter.post('/manage/contact/:id/block', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { blocked, reason } = parse(z.object({ blocked: z.boolean(), reason: z.string().trim().max(300).optional() }), req.body);
  const t = check(await db.from('contact_threads').select('*').eq('id', id).maybeSingle()) as Thread | null;
  if (!t || !canManageOffice(req, t.office_id)) throw forbidden('Only the office admin can block.');
  if (blocked) {
    check(await db.from('contact_blocks').upsert({ office_id: t.office_id, resident_id: t.resident_id, blocked_by: req.auth!.userId, reason: reason ?? null }));
    await db.from('contact_threads').update({ status: 'closed' }).eq('id', id);
  } else {
    check(await db.from('contact_blocks').delete().eq('office_id', t.office_id).eq('resident_id', t.resident_id));
  }
  await audit(req, blocked ? 'contact.blocked' : 'contact.unblocked', { type: 'profile', id: t.resident_id }, { office: t.office_id, reason });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// The official's own availability
// ---------------------------------------------------------------------
contactRouter.get('/me/availability', async (req, res) => {
  const me = req.auth!.userId;
  const row = check(await db.from('official_availability').select('office_hours, contact_enabled, auto_reply_text').eq('user_id', me).maybeSingle());
  const positions = check(await db.from('official_positions').select('id, position_title, office_id, contact_enabled, term_start, term_end').eq('user_id', me)) as {
    term_start: string | null;
    term_end: string | null;
    [k: string]: unknown;
  }[];
  res.json({ availability: row ?? { office_hours: null, contact_enabled: true, auto_reply_text: null }, positions: positions.filter((p) => inTerm(p)) });
});

contactRouter.put('/me/availability', async (req, res) => {
  const input = parse(
    z.object({
      office_hours: z.string().trim().max(200).nullable().default(null),
      contact_enabled: z.boolean(),
      auto_reply_text: z.string().trim().max(500).nullable().default(null),
    }),
    req.body,
  );
  const positions = check(await db.from('official_positions').select('id').eq('user_id', req.auth!.userId).limit(1)) as unknown[];
  if (!positions.length) throw forbidden('Only officials listed in the directory have availability settings.');
  check(await db.from('official_availability').upsert({ user_id: req.auth!.userId, ...input, office_hours: input.office_hours || null, auto_reply_text: input.auto_reply_text || null }));
  res.json({ ok: true });
});

