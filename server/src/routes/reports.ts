import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, hasRole, requireAuth, requireProfile } from '../middleware/auth.js';
import { check, conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { audit, notify } from '../lib/audit.js';

/** Report buttons on posts, comments and chat messages, and the moderators' queue. */
export const reportsRouter = Router();
reportsRouter.use(['/reports', '/manage/reports'], requireAuth, requireProfile);

type TargetType = 'post' | 'comment' | 'message';
type Target = { chatId?: string; feedOfficeId?: string; postId?: string; preview: string; authorId: string | null; deleted: boolean };

async function loadTarget(type: TargetType, id: string): Promise<Target | null> {
  if (type === 'message') {
    const m = check(await db.from('messages').select('chat_id, sender_id, body, deleted_at').eq('id', id).maybeSingle()) as
      | { chat_id: string; sender_id: string | null; body: string; deleted_at: string | null }
      | null;
    return m && { chatId: m.chat_id, preview: m.body, authorId: m.sender_id, deleted: !!m.deleted_at };
  }
  const postId =
    type === 'post'
      ? id
      : ((check(await db.from('comments').select('post_id').eq('id', id).maybeSingle()) as { post_id: string } | null)?.post_id ?? null);
  if (!postId) return null;
  const post = check(await db.from('posts').select('id, title, author_id, deleted_at, feeds(office_id)').eq('id', postId).maybeSingle()) as unknown as
    | { id: string; title: string; author_id: string | null; deleted_at: string | null; feeds: { office_id: string } | null }
    | null;
  if (!post) return null;
  if (type === 'post') {
    return { feedOfficeId: post.feeds?.office_id, postId, preview: post.title, authorId: post.author_id, deleted: !!post.deleted_at };
  }
  const c = check(await db.from('comments').select('user_id, body, deleted_at').eq('id', id).maybeSingle()) as
    | { user_id: string; body: string; deleted_at: string | null }
    | null;
  return c && { feedOfficeId: post.feeds?.office_id, postId, preview: c.body, authorId: c.user_id, deleted: !!c.deleted_at };
}

async function canSee(req: Request, type: TargetType, t: Target): Promise<boolean> {
  const viewer = req.auth!.userId;
  if (t.chatId) {
    const { data } = await db.rpc('chat_role', { target_chat: t.chatId, viewer });
    return !!data;
  }
  const { data } = await db.rpc('post_visible_by_id', { target_post: t.postId!, viewer });
  return data === true && (type === 'post' || !t.deleted);
}

async function canHandle(req: Request, t: Target): Promise<boolean> {
  if (hasRole(req, 'super_admin')) return true;
  if (t.chatId) {
    const { data } = await db.rpc('chat_role', { target_chat: t.chatId, viewer: req.auth!.userId });
    return data === 'moderator';
  }
  return !!t.feedOfficeId && canManageOffice(req, t.feedOfficeId);
}

const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.userId ?? 'anonymous',
});

const reportSchema = z.object({
  target_type: z.enum(['post', 'comment', 'message']),
  target_id: z.uuid(),
  reason: z.string().trim().min(3).max(500),
});

reportsRouter.post('/reports', reportLimiter, async (req, res) => {
  const input = parse(reportSchema, req.body);
  if (req.auth!.profile!.status !== 'verified') throw forbidden('Only verified residents can report content.');
  const target = await loadTarget(input.target_type, input.target_id);
  if (!target || !(await canSee(req, input.target_type, target))) throw notFound('Content not found.');
  const { error } = await db.from('reports').insert({ reporter_id: req.auth!.userId, ...input });
  if (error?.code === '23505') throw conflict('You already reported this. Thank you, the moderators will check it.');
  if (error) throw new HttpError(500, 'Could not send the report.');
  res.status(201).json({ ok: true });
});

reportsRouter.get('/manage/reports', async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['open', 'resolved', 'dismissed']).default('open') }), req.query);
  const rows = check(
    await db.from('reports').select('*').eq('status', status).order('created_at', { ascending: status === 'open' }).limit(200),
  ) as { id: string; reporter_id: string | null; target_type: TargetType; target_id: string; reason: string; status: string; created_at: string; resolution: string | null; handled_at: string | null }[];

  const out = [];
  const nameIds = new Set<string>();
  for (const r of rows) {
    const target = await loadTarget(r.target_type, r.target_id);
    if (!target || !(await canHandle(req, target))) continue;
    if (r.reporter_id) nameIds.add(r.reporter_id);
    if (target.authorId) nameIds.add(target.authorId);
    let where: string | null = null;
    if (target.chatId) {
      where = ((check(await db.from('chats').select('name').eq('id', target.chatId).maybeSingle()) as { name: string } | null)?.name ?? null);
    }
    out.push({ ...r, target, where });
  }
  const people = nameIds.size
    ? (check(await db.from('profiles').select('id, full_name').in('id', [...nameIds])) as { id: string; full_name: string }[])
    : [];
  const name = new Map(people.map((p) => [p.id, p.full_name]));
  res.json(
    out.map(({ target, reporter_id, ...r }) => ({
      ...r,
      reporter_name: reporter_id ? (name.get(reporter_id) ?? null) : null,
      author_name: target.authorId ? (name.get(target.authorId) ?? null) : null,
      preview: target.deleted ? '(already removed)' : target.preview,
      already_removed: target.deleted,
      chat_id: target.chatId ?? null,
      post_id: target.postId ?? null,
      where: r.where ?? null,
    })),
  );
});

const handleSchema = z.object({
  action: z.enum(['remove', 'dismiss']),
  note: z.string().trim().max(300).optional(),
});

reportsRouter.post('/manage/reports/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { action, note } = parse(handleSchema, req.body);
  const report = check(await db.from('reports').select('*').eq('id', id).eq('status', 'open').maybeSingle()) as
    | { reporter_id: string | null; target_type: TargetType; target_id: string; reason: string }
    | null;
  if (!report) throw notFound('Open report not found.');
  const target = await loadTarget(report.target_type, report.target_id);
  if (!target || !(await canHandle(req, target))) throw forbidden();

  if (action === 'remove' && !target.deleted) {
    const now = new Date().toISOString();
    await audit(req, `${report.target_type}.removed`, { type: report.target_type, id: report.target_id }, {
      via_report: id,
      reason: report.reason,
      content: target.preview,
      author_id: target.authorId,
    });
    if (report.target_type === 'message') {
      check(
        await db
          .from('messages')
          .update({ deleted_at: now, deleted_by: req.auth!.userId, body: '', attachment_path: null, attachment_name: null, attachment_mime: null, attachment_size: null, mentions: [], pinned_at: null })
          .eq('id', report.target_id),
      );
    } else if (report.target_type === 'comment') {
      check(await db.from('comments').update({ deleted_at: now, deleted_by: req.auth!.userId }).eq('id', report.target_id));
    } else {
      check(await db.from('posts').update({ deleted_at: now, deleted_by: req.auth!.userId, delete_reason: `Reported: ${report.reason}`, is_pinned: false }).eq('id', report.target_id));
    }
  }

  // Close every open report about the same content.
  check(
    await db
      .from('reports')
      .update({ status: action === 'remove' ? 'resolved' : 'dismissed', handled_by: req.auth!.userId, handled_at: new Date().toISOString(), resolution: note || null })
      .eq('target_type', report.target_type)
      .eq('target_id', report.target_id)
      .eq('status', 'open'),
  );
  await audit(req, `report.${action === 'remove' ? 'resolved' : 'dismissed'}`, { type: 'report', id }, { note: note ?? null });
  if (report.reporter_id) {
    await notify(
      report.reporter_id,
      'report',
      'Update on your report',
      action === 'remove' ? 'Thank you. The content you reported was removed.' : 'Thank you. A moderator checked your report and left the content up.',
      id,
    );
  }
  res.json({ ok: true });
});
