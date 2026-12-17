import { Router } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import type { NextFunction, Request, Response } from 'express';
import { holdsRole, requireAuth, requireProfile } from '../middleware/auth.js';
import { check, forbidden, HttpError, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { audit, notify, notifyMany } from '../lib/audit.js';
import { usersWithRole } from '../lib/staff.js';

/**
 * Barangay Protection Order (VAWC) requests. Only holders of the VAWC desk
 * role see them; they never appear in other queues, dashboards or counts.
 * Every view is audited. Notifications say only "received", never the topic,
 * in case someone else sees the resident's phone.
 */
export const protectionRouter = Router();
protectionRouter.use(['/protection', '/manage/protection'], requireAuth, requireProfile);

protectionRouter.post('/protection', async (req, res) => {
  const input = parse(
    z.object({
      message: z.string().trim().min(3).max(3000),
      safe_contact: z.string().trim().max(200).optional(),
      safe_time: z.string().trim().max(200).optional(),
    }),
    req.body,
  );
  const me = req.auth!.userId;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from('protection_requests').select('id', { count: 'exact', head: true }).eq('user_id', me).gte('created_at', since);
  if ((count ?? 0) >= 5) throw new HttpError(429, 'Your earlier requests were received. If you are in danger now, call 911.');
  const row = check(
    await db
      .from('protection_requests')
      .insert({ user_id: me, message: input.message, safe_contact: input.safe_contact || null, safe_time: input.safe_time || null })
      .select('id')
      .single(),
  ) as { id: string };
  await notify(me, 'notice', 'Received', 'The barangay received your message.', null);
  const desk = await usersWithRole('vawc_desk');
  await notifyMany(desk.filter((d) => d !== me), 'desk', 'New confidential request', 'Open the confidential desk.', null);
  await audit(req, 'protection.submitted', { type: 'protection_request', id: row.id }, {});
  res.status(201).json({ ok: true });
});

// Not even the Super Admin passes without holding the role (granting it is audited).
function desk(req: Request, _res: Response, next: NextFunction) {
  if (!holdsRole(req, 'vawc_desk')) throw forbidden();
  next();
}

protectionRouter.get('/manage/protection', desk, async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['received', 'in_progress', 'closed', 'open', 'all']).default('open') }), req.query);
  let q = db.from('protection_requests').select('id, user_id, status, handled_by, created_at, updated_at').order('created_at', { ascending: false }).limit(200);
  if (status === 'open') q = q.in('status', ['received', 'in_progress']);
  else if (status !== 'all') q = q.eq('status', status);
  const rows = check(await q) as { user_id: string; handled_by: string | null; [k: string]: unknown }[];
  const ids = [...new Set(rows.flatMap((r) => [r.user_id, r.handled_by]).filter((x): x is string => !!x))];
  const names = ids.length ? new Map((check(await db.from('profiles').select('id, full_name').in('id', ids)) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name])) : new Map();
  await audit(req, 'protection.list_viewed', { type: 'protection_request', id: null }, { status, count: rows.length });
  res.json(rows.map((r) => ({ ...r, full_name: names.get(r.user_id) ?? null, handled_by_name: r.handled_by ? (names.get(r.handled_by) ?? null) : null })));
});

protectionRouter.get('/manage/protection/:id', desk, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const row = check(await db.from('protection_requests').select('*').eq('id', id).maybeSingle()) as { user_id: string; handled_by: string | null } | null;
  if (!row) throw notFound();
  const person = check(await db.from('profiles').select('full_name, birthdate, address, phone, purok_id').eq('id', row.user_id).maybeSingle());
  const notes = check(await db.from('protection_request_notes').select('id, author_id, note, created_at').eq('request_id', id).order('created_at')) as { author_id: string | null }[];
  const authorIds = [...new Set(notes.map((n) => n.author_id).filter((x): x is string => !!x))];
  const authors = authorIds.length ? (check(await db.from('profiles').select('id, full_name').in('id', authorIds)) as { id: string; full_name: string }[]) : [];
  await audit(req, 'protection.viewed', { type: 'protection_request', id }, {});
  res.json({ request: row, person, notes, author_names: Object.fromEntries(authors.map((a) => [a.id, a.full_name])) });
});

protectionRouter.post('/manage/protection/:id', desk, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { status, note } = parse(z.object({ status: z.enum(['received', 'in_progress', 'closed']).optional(), note: z.string().trim().min(1).max(3000).optional() }), req.body);
  const row = check(await db.from('protection_requests').select('id').eq('id', id).maybeSingle());
  if (!row) throw notFound();
  if (status) check(await db.from('protection_requests').update({ status, handled_by: req.auth!.userId }).eq('id', id));
  if (note) check(await db.from('protection_request_notes').insert({ request_id: id, author_id: req.auth!.userId, note }));
  await audit(req, 'protection.updated', { type: 'protection_request', id }, { status, note_added: !!note });
  res.json({ ok: true });
});
