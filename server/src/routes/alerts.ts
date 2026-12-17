import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import { hasRole, optionalAuth, requireAuth, requireProfile, requireRole } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { audit, notifyMany } from '../lib/audit.js';
import { emailUsers } from '../lib/mailer.js';

/**
 * Emergency alerts (red banner on every page, notification and email to
 * everyone) and calamity check-in ("We're safe" / "Need help").
 * Only the Punong Barangay or Barangay Admin, or the Super Admin, can send alerts.
 */
export const alertsRouter = Router();

type EventRow = { id: string; type: string; title: string; started_at: string; ended_at: string | null; alert_post_id: string | null };

async function activeEvent(): Promise<EventRow | null> {
  return check(await db.from('calamity_events').select('*').is('ended_at', null).maybeSingle()) as EventRow | null;
}

function isOfficialOrAdmin(req: Request) {
  return (req.auth?.memberOfficeIds.length ?? 0) > 0 || (req.auth?.roles.length ?? 0) > 0;
}

alertsRouter.get('/alerts/active', optionalAuth, async (req, res) => {
  const now = new Date().toISOString();
  const alerts = check(
    await db
      .from('posts')
      .select('id, title, body, publish_at, expires_at')
      .eq('is_emergency', true)
      .eq('audience', 'public')
      .is('deleted_at', null)
      .lte('publish_at', now)
      .or(`expires_at.is.null,expires_at.gt.${now}`)
      .order('publish_at', { ascending: false })
      .limit(3),
  );
  const event = await activeEvent();
  let myCheckin = null;
  if (event && req.auth?.profile) {
    myCheckin = check(
      await db.from('safety_checkins').select('status, note, location, evacuation_center, updated_at').eq('event_id', event.id).eq('user_id', req.auth.userId).maybeSingle(),
    );
  }
  res.json({
    alerts,
    calamity: event ? { ...event, my_checkin: myCheckin, can_view_board: !!req.auth && isOfficialOrAdmin(req) } : null,
  });
});

const alertSchema = z.object({
  title: z.string().trim().min(3).max(150),
  body: z.string().trim().min(3).max(5000),
  hours: z.number().int().min(1).max(24 * 14),
  start_checkin: z.boolean().default(false),
  calamity_type: z.enum(['typhoon', 'flood', 'fire', 'earthquake', 'other']).default('other'),
});

alertsRouter.post('/alerts', requireAuth, requireProfile, requireRole('barangay_admin'), async (req, res) => {
  const input = parse(alertSchema, req.body);
  if (input.start_checkin && (await activeEvent())) throw conflict('A calamity check-in is already running. End it first.');
  const feed = check(await db.from('feeds').select('id').eq('slug', 'all').single()) as { id: string };
  const now = new Date();
  const post = check(
    await db
      .from('posts')
      .insert({
        feed_id: feed.id,
        author_id: req.auth!.userId,
        title: input.title,
        body: input.body,
        category: 'emergency',
        audience: 'public',
        is_emergency: true,
        is_pinned: true,
        comments_enabled: false,
        publish_at: now.toISOString(),
        expires_at: new Date(now.getTime() + input.hours * 3600 * 1000).toISOString(),
      })
      .select('id')
      .single(),
  ) as { id: string };

  let eventId: string | null = null;
  if (input.start_checkin) {
    eventId = (check(
      await db.from('calamity_events').insert({ type: input.calamity_type, title: input.title, alert_post_id: post.id, started_by: req.auth!.userId }).select('id').single(),
    ) as { id: string }).id;
  }

  const everyone = (check(await db.from('profiles').select('id').eq('status', 'verified')) as { id: string }[]).map((p) => p.id);
  const extra = input.start_checkin ? ' Open the app and tap "We\'re safe" or "Need help".' : '';
  await notifyMany(everyone, 'emergency', `⚠️ ${input.title}`, `${input.body.slice(0, 200)}${extra}`, post.id);
  void emailUsers(everyone, `[EMERGENCY] ${input.title}`, `${input.body}\n\n${extra.trim()}\n\nFor emergencies, call the barangay hotline.`);

  await audit(req, 'alert.sent', { type: 'post', id: post.id }, { title: input.title, recipients: everyone.length, calamity_event_id: eventId });
  res.status(201).json({ post_id: post.id, calamity_event_id: eventId, recipients: everyone.length });
});

alertsRouter.post('/alerts/:postId/end', requireAuth, requireProfile, requireRole('barangay_admin'), async (req, res) => {
  const { postId } = parse(z.object({ postId: z.uuid() }), req.params);
  const row = check(
    await db.from('posts').update({ is_emergency: false, is_pinned: false }).eq('id', postId).eq('is_emergency', true).select('id').maybeSingle(),
  );
  if (!row) throw notFound('Active alert not found.');
  await audit(req, 'alert.ended', { type: 'post', id: postId });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Calamity check-in
// ---------------------------------------------------------------------
const checkinSchema = z.object({
  status: z.enum(['safe', 'need_help']),
  note: z.string().trim().max(500).optional(),
  location: z.string().trim().max(200).optional(),
  evacuation_center: z.string().trim().max(120).optional(),
});

async function saveCheckin(eventId: string, userId: string, input: z.infer<typeof checkinSchema>, checkedBy: string | null) {
  const event = check(await db.from('calamity_events').select('id, ended_at').eq('id', eventId).maybeSingle()) as { ended_at: string | null } | null;
  if (!event) throw notFound('Calamity event not found.');
  if (event.ended_at) throw badRequest('This calamity check-in has ended.');
  check(
    await db.from('safety_checkins').upsert(
      {
        event_id: eventId,
        user_id: userId,
        status: input.status,
        note: input.note || null,
        location: input.location || null,
        evacuation_center: input.evacuation_center || null,
        checked_by: checkedBy,
      },
      { onConflict: 'event_id,user_id' },
    ),
  );
}

alertsRouter.post('/calamity/:id/checkin', requireAuth, requireProfile, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(checkinSchema, req.body);
  if (req.auth!.profile!.status !== 'verified') throw forbidden('Only verified residents can check in. Call the hotline if you need help.');
  await saveCheckin(id, req.auth!.userId, input, null);
  if (input.status === 'need_help') {
    await audit(req, 'calamity.need_help', { type: 'calamity_event', id }, { note: input.note ?? null, location: input.location ?? null });
  }
  res.json({ ok: true });
});

/** Staff check in a walk-in resident (for example at an evacuation center). */
alertsRouter.post('/calamity/:id/checkin/:userId', requireAuth, requireProfile, async (req, res) => {
  const { id, userId } = parse(z.object({ id: z.uuid(), userId: z.uuid() }), req.params);
  if (!isOfficialOrAdmin(req)) throw forbidden();
  const input = parse(checkinSchema, req.body);
  const target = check(await db.from('profiles').select('status').eq('id', userId).maybeSingle()) as { status: string } | null;
  if (!target) throw notFound('Resident not found.');
  await saveCheckin(id, userId, input, req.auth!.userId);
  await audit(req, 'calamity.assisted_checkin', { type: 'calamity_event', id }, { user_id: userId, status: input.status });
  res.json({ ok: true });
});

/** Live board for officials: who needs help, who is safe, who has not answered, by purok. */
alertsRouter.get('/calamity/:id/board', requireAuth, requireProfile, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  if (!isOfficialOrAdmin(req)) throw forbidden();
  const event = check(await db.from('calamity_events').select('*').eq('id', id).maybeSingle()) as EventRow | null;
  if (!event) throw notFound('Calamity event not found.');

  const [residents, checkins, puroks] = await Promise.all([
    db.from('profiles').select('id, full_name, purok_id, address, phone').eq('status', 'verified'),
    db.from('safety_checkins').select('user_id, status, note, location, evacuation_center, checked_by, updated_at').eq('event_id', id),
    db.from('puroks').select('id, name, sort_order').order('sort_order'),
  ]);
  type Resident = { id: string; full_name: string; purok_id: string | null; address: string; phone: string | null };
  type Checkin = { user_id: string; status: 'safe' | 'need_help'; note: string | null; location: string | null; evacuation_center: string | null; checked_by: string | null; updated_at: string };
  const people = check(residents) as Resident[];
  const byUser = new Map((check(checkins) as Checkin[]).map((c) => [c.user_id, c]));
  const purokName = new Map((check(puroks) as { id: string; name: string }[]).map((p) => [p.id, p.name]));

  const rows = people.map((p) => {
    const c = byUser.get(p.id);
    return {
      user_id: p.id,
      name: p.full_name,
      purok: p.purok_id ? (purokName.get(p.purok_id) ?? 'No purok') : 'No purok',
      address: p.address,
      phone: p.phone,
      status: (c?.status ?? 'no_answer') as 'safe' | 'need_help' | 'no_answer',
      note: c?.note ?? null,
      location: c?.location ?? null,
      evacuation_center: c?.evacuation_center ?? null,
      assisted: !!c?.checked_by,
      updated_at: c?.updated_at ?? null,
    };
  });
  const counts = { need_help: 0, safe: 0, no_answer: 0 };
  for (const r of rows) counts[r.status]++;
  const order = { need_help: 0, no_answer: 1, safe: 2 } as const;
  rows.sort((a, b) => order[a.status] - order[b.status] || a.purok.localeCompare(b.purok) || a.name.localeCompare(b.name));
  res.json({ event, counts, rows, can_end: hasRole(req, 'barangay_admin') && !event.ended_at });
});

alertsRouter.post('/calamity/:id/end', requireAuth, requireProfile, requireRole('barangay_admin'), async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const row = check(
    await db.from('calamity_events').update({ ended_at: new Date().toISOString(), ended_by: req.auth!.userId }).eq('id', id).is('ended_at', null).select('id').maybeSingle(),
  );
  if (!row) throw notFound('Active calamity event not found.');
  await audit(req, 'calamity.ended', { type: 'calamity_event', id });
  res.json({ ok: true });
});
