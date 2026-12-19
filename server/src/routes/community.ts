import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, hasRole, optionalAuth, requireAuth, requireProfile, requireRole, RECORDS } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { ageOn, todayIso } from '../lib/age.js';
import { isoDate, parse } from '../lib/validate.js';
import { audit, notify, notifyMany } from '../lib/audit.js';
import { saveFile, removeFiles } from '../lib/files.js';
import { csv, isStaff } from '../lib/staff.js';
import { requireFeature } from '../lib/features.js';

/**
 * Phase 5 community modules: events calendar, health center schedules and
 * appointments, polls, volunteers, assemblies, ordinances, transparency
 * board, projects tracker and the jobs board.
 */
export const communityRouter = Router();
const PUBLIC = 'public-docs';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const idParam = z.object({ id: z.uuid() });
const auth = [requireAuth, requireProfile];
const blank = (v: unknown) => (v === '' || v === null ? undefined : v);

function publicUrl(path: string | null) {
  return path ? db.storage.from(PUBLIC).getPublicUrl(path).data.publicUrl : null;
}

function verified(req: Request) {
  return req.auth?.profile?.status === 'verified';
}

function assertOffice(req: Request, officeId: string) {
  if (!canManageOffice(req, officeId)) throw forbidden('You can only manage your own office.');
}

async function officeIdBySlug(slug: string) {
  return (check(await db.from('offices').select('id').eq('slug', slug).single()) as { id: string }).id;
}

// =====================================================================
// Events calendar
// =====================================================================
const events = requireFeature('events');

communityRouter.get('/events', events, optionalAuth, async (req, res) => {
  const { from, to } = parse(z.object({ from: isoDate.optional(), to: isoDate.optional() }), req.query);
  const start = from ?? todayIso();
  let q = db.from('events').select('id, office_id, title, description, category, starts_at, ends_at, venue, is_facility_booking, audience').is('deleted_at', null).gte('starts_at', `${start}T00:00:00+08:00`).order('starts_at').limit(300);
  if (to) q = q.lte('starts_at', `${to}T23:59:59+08:00`);
  if (!verified(req)) q = q.eq('audience', 'public');
  res.json(check(await q));
});

const eventSchema = z
  .object({
    office_id: z.uuid(),
    title: z.string().trim().min(3).max(150),
    description: z.string().trim().max(5000).default(''),
    category: z.enum(['assembly', 'meeting', 'sports', 'cleanup', 'health', 'event', 'facility']).default('event'),
    starts_at: z.iso.datetime({ offset: true }),
    ends_at: z.iso.datetime({ offset: true }).nullable().default(null),
    venue: z.string().trim().max(200).nullable().default(null),
    is_facility_booking: z.boolean().default(false),
    audience: z.enum(['public', 'residents']).default('public'),
  })
  .refine((v) => !v.ends_at || v.ends_at > v.starts_at, { message: 'End must be after start', path: ['ends_at'] })
  .refine((v) => !v.is_facility_booking || (v.venue && v.ends_at), { message: 'Facility bookings need a venue and an end time', path: ['venue'] });

/** Two bookings of the same court or hall cannot overlap. */
async function checkOverlap(input: z.infer<typeof eventSchema>, ignoreId?: string) {
  if (!input.is_facility_booking || !input.venue || !input.ends_at) return;
  let q = db.from('events').select('id, title, starts_at, ends_at').is('deleted_at', null).eq('is_facility_booking', true).ilike('venue', input.venue.replace(/[%_\\]/g, '')).lt('starts_at', input.ends_at).gt('ends_at', input.starts_at);
  if (ignoreId) q = q.neq('id', ignoreId);
  const clash = check(await q.limit(1)) as { title: string; starts_at: string }[];
  if (clash.length) throw conflict(`${input.venue} is already booked then (${clash[0]!.title}).`);
}

communityRouter.post('/manage/events', events, ...auth, async (req, res) => {
  const input = parse(eventSchema, req.body);
  assertOffice(req, input.office_id);
  await checkOverlap(input);
  const row = check(await db.from('events').insert({ ...input, created_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'event.created', { type: 'event', id: row.id }, { title: input.title });
  res.status(201).json(row);
});

communityRouter.put('/manage/events/:id', events, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(eventSchema, req.body);
  const ev = check(await db.from('events').select('office_id').eq('id', id).maybeSingle()) as { office_id: string } | null;
  if (!ev) throw notFound();
  assertOffice(req, ev.office_id);
  assertOffice(req, input.office_id);
  await checkOverlap(input, id);
  check(await db.from('events').update(input).eq('id', id));
  await audit(req, 'event.updated', { type: 'event', id }, { title: input.title });
  res.json({ ok: true });
});

communityRouter.delete('/manage/events/:id', events, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const ev = check(await db.from('events').select('office_id').eq('id', id).maybeSingle()) as { office_id: string } | null;
  if (!ev) throw notFound();
  assertOffice(req, ev.office_id);
  check(await db.from('events').update({ deleted_at: new Date().toISOString() }).eq('id', id));
  await audit(req, 'event.deleted', { type: 'event', id }, {});
  res.json({ ok: true });
});

// =====================================================================
// Health center: weekly schedule and appointment slots
// =====================================================================
const health = requireFeature('health');

async function assertHealth(req: Request) {
  assertOffice(req, await officeIdBySlug('health'));
}

communityRouter.get('/health/schedules', health, async (_req, res) => {
  res.json(check(await db.from('health_schedules').select('id, service, weekday, start_time, end_time, notes').eq('is_active', true).order('weekday').order('start_time')));
});

communityRouter.put('/manage/health/schedules', health, ...auth, async (req, res) => {
  await assertHealth(req);
  const { items } = parse(
    z.object({ items: z.array(z.object({ service: z.string().trim().min(2).max(120), weekday: z.number().int().min(0).max(6), start_time: z.string().trim().min(1).max(20), end_time: z.string().trim().min(1).max(20), notes: z.string().trim().max(300).nullable().default(null) })).max(60) }),
    req.body,
  );
  check(await db.from('health_schedules').delete().neq('id', '00000000-0000-0000-0000-000000000000'));
  if (items.length) check(await db.from('health_schedules').insert(items));
  await audit(req, 'health.schedule_updated', { type: 'health_schedules', id: null }, { count: items.length });
  res.json({ ok: true });
});

type Slot = { id: string; service: string; slot_date: string; start_time: string; end_time: string; capacity: number };

communityRouter.get('/health/slots', health, ...auth, async (req, res) => {
  const slots = check(await db.from('appointment_slots').select('*').eq('office', 'health').gte('slot_date', todayIso()).order('slot_date').order('start_time').limit(200)) as Slot[];
  const ids = slots.map((s) => s.id);
  const booked = ids.length ? (check(await db.from('appointments').select('id, slot_id, user_id, status').in('slot_id', ids).eq('status', 'booked')) as { id: string; slot_id: string; user_id: string }[]) : [];
  const mine = check(await db.from('appointments').select('id, slot_id, status, reason, appointment_slots(service, slot_date, start_time, end_time)').eq('user_id', req.auth!.userId).order('created_at', { ascending: false }).limit(20));
  res.json({
    slots: slots.map((s) => ({ ...s, taken: booked.filter((b) => b.slot_id === s.id).length, mine: booked.some((b) => b.slot_id === s.id && b.user_id === req.auth!.userId) })),
    my_appointments: mine,
  });
});

communityRouter.post('/health/slots/:id/book', health, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().max(200).optional() }), req.body);
  if (!verified(req)) throw forbidden('Booking opens once your account is verified.');
  const slot = check(await db.from('appointment_slots').select('*').eq('id', id).maybeSingle()) as Slot | null;
  if (!slot || slot.slot_date < todayIso()) throw notFound('Slot not found.');
  const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('slot_id', id).eq('status', 'booked');
  if ((count ?? 0) >= slot.capacity) throw conflict('This slot is full. Pick another time.');
  const { error } = await db.from('appointments').upsert({ slot_id: id, user_id: req.auth!.userId, reason: reason || null, status: 'booked' }, { onConflict: 'slot_id,user_id' });
  if (error) throw error;
  await notify(req.auth!.userId, 'health', 'Appointment booked', `${slot.service}, ${slot.slot_date} ${slot.start_time}–${slot.end_time} at the Health Center.`, id);
  res.status(201).json({ ok: true });
});

communityRouter.post('/health/appointments/:id/cancel', health, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const a = check(await db.from('appointments').select('user_id, status').eq('id', id).maybeSingle()) as { user_id: string; status: string } | null;
  if (!a || a.user_id !== req.auth!.userId) throw notFound();
  check(await db.from('appointments').update({ status: 'cancelled' }).eq('id', id));
  res.json({ ok: true });
});

communityRouter.post('/manage/health/slots', health, ...auth, async (req, res) => {
  await assertHealth(req);
  const input = parse(
    z.object({ service: z.string().trim().min(2).max(120), slot_date: isoDate, times: z.array(z.object({ start_time: z.string().trim().min(1).max(20), end_time: z.string().trim().min(1).max(20) })).min(1).max(40), capacity: z.number().int().min(1).max(200) }),
    req.body,
  );
  check(await db.from('appointment_slots').insert(input.times.map((t) => ({ service: input.service, slot_date: input.slot_date, capacity: input.capacity, created_by: req.auth!.userId, ...t }))));
  res.status(201).json({ ok: true });
});

communityRouter.get('/manage/health/slots', health, ...auth, async (req, res) => {
  await assertHealth(req);
  const { date } = parse(z.object({ date: isoDate.optional() }), req.query);
  const slots = check(await db.from('appointment_slots').select('*').eq('office', 'health').eq('slot_date', date ?? todayIso()).order('start_time')) as Slot[];
  const ids = slots.map((s) => s.id);
  const appts = ids.length
    ? (check(await db.from('appointments').select('id, slot_id, status, reason, profiles(full_name, phone)').in('slot_id', ids).neq('status', 'cancelled')) as unknown as { slot_id: string }[])
    : [];
  res.json(slots.map((s) => ({ ...s, appointments: appts.filter((a) => a.slot_id === s.id) })));
});

communityRouter.delete('/manage/health/slots/:id', health, ...auth, async (req, res) => {
  await assertHealth(req);
  const { id } = parse(idParam, req.params);
  const booked = check(await db.from('appointments').select('user_id').eq('slot_id', id).eq('status', 'booked')) as { user_id: string }[];
  check(await db.from('appointment_slots').delete().eq('id', id));
  await notifyMany(booked.map((b) => b.user_id), 'health', 'Appointment cancelled', 'The Health Center cancelled this time slot. Please book another.', null);
  res.json({ ok: true });
});

communityRouter.post('/manage/health/appointments/:id', health, ...auth, async (req, res) => {
  await assertHealth(req);
  const { id } = parse(idParam, req.params);
  const { status } = parse(z.object({ status: z.enum(['attended', 'no_show', 'booked']) }), req.body);
  check(await db.from('appointments').update({ status }).eq('id', id));
  res.json({ ok: true });
});

// =====================================================================
// Polls
// =====================================================================
const polls = requireFeature('polls');
type Poll = { id: string; office_id: string; question: string; options: string[]; audience: string; results_public: boolean; closes_at: string | null; created_at: string };

async function audienceOk(req: Request, audience: string) {
  const p = req.auth!.profile!;
  if (p.status !== 'verified') return false;
  if (audience === 'residents') return true;
  const s = check(await db.from('barangay_settings').select('youth_min_age, youth_max_age, senior_age').eq('id', 1).single()) as { youth_min_age: number; youth_max_age: number; senior_age: number };
  const age = ageOn(p.birthdate);
  if (audience === 'youth') return age >= s.youth_min_age && age <= s.youth_max_age;
  if (audience === 'seniors') return age >= s.senior_age;
  if (audience === 'parents') {
    const row = check(await db.from('profiles').select('is_parent_guardian').eq('id', p.id).single()) as { is_parent_guardian: boolean };
    return row.is_parent_guardian;
  }
  return false;
}

communityRouter.get('/polls', polls, ...auth, async (req, res) => {
  const rows = check(await db.from('polls').select('*').is('deleted_at', null).order('created_at', { ascending: false }).limit(50)) as Poll[];
  const visible: Poll[] = [];
  for (const p of rows) if (canManageOffice(req, p.office_id) || (await audienceOk(req, p.audience))) visible.push(p);
  const ids = visible.map((p) => p.id);
  const votes = ids.length ? (check(await db.from('poll_votes').select('poll_id, user_id, option_index').in('poll_id', ids)) as { poll_id: string; user_id: string; option_index: number }[]) : [];
  res.json(
    visible.map((p) => {
      const mine = votes.find((v) => v.poll_id === p.id && v.user_id === req.auth!.userId);
      const closed = !!p.closes_at && Date.parse(p.closes_at) < Date.now();
      const manage = canManageOffice(req, p.office_id);
      const show = manage || ((p.results_public || closed) && (!!mine || closed));
      const counts = p.options.map((_, i) => votes.filter((v) => v.poll_id === p.id && v.option_index === i).length);
      return { ...p, closed, my_vote: mine?.option_index ?? null, can_manage: manage, total: show ? counts.reduce((a, b) => a + b, 0) : null, counts: show ? counts : null };
    }),
  );
});

communityRouter.post('/polls/:id/vote', polls, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { option_index } = parse(z.object({ option_index: z.number().int().min(0).max(9) }), req.body);
  const p = check(await db.from('polls').select('*').eq('id', id).is('deleted_at', null).maybeSingle()) as Poll | null;
  if (!p || !(await audienceOk(req, p.audience))) throw notFound('Poll not found.');
  if (p.closes_at && Date.parse(p.closes_at) < Date.now()) throw conflict('This poll is closed.');
  if (option_index >= p.options.length) throw badRequest('Choose one of the options.');
  const { error } = await db.from('poll_votes').insert({ poll_id: id, user_id: req.auth!.userId, option_index });
  if (error?.code === '23505') throw conflict('You already voted.');
  if (error) throw error;
  res.status(201).json({ ok: true });
});

communityRouter.post('/manage/polls', polls, ...auth, async (req, res) => {
  const input = parse(
    z.object({
      office_id: z.uuid(),
      question: z.string().trim().min(5).max(300),
      options: z.array(z.string().trim().min(1).max(120)).min(2).max(10),
      audience: z.enum(['residents', 'youth', 'seniors', 'parents']).default('residents'),
      results_public: z.boolean().default(true),
      closes_at: z.iso.datetime({ offset: true }).nullable().default(null),
    }),
    req.body,
  );
  assertOffice(req, input.office_id);
  const row = check(await db.from('polls').insert({ ...input, created_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'poll.created', { type: 'poll', id: row.id }, { question: input.question });
  res.status(201).json(row);
});

communityRouter.post('/manage/polls/:id/close', polls, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const p = check(await db.from('polls').select('office_id').eq('id', id).maybeSingle()) as { office_id: string } | null;
  if (!p) throw notFound();
  assertOffice(req, p.office_id);
  check(await db.from('polls').update({ closes_at: new Date().toISOString() }).eq('id', id));
  res.json({ ok: true });
});

communityRouter.delete('/manage/polls/:id', polls, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const p = check(await db.from('polls').select('office_id').eq('id', id).maybeSingle()) as { office_id: string } | null;
  if (!p) throw notFound();
  assertOffice(req, p.office_id);
  check(await db.from('polls').update({ deleted_at: new Date().toISOString() }).eq('id', id));
  await audit(req, 'poll.deleted', { type: 'poll', id }, {});
  res.json({ ok: true });
});

// =====================================================================
// Volunteers
// =====================================================================
const volunteers = requireFeature('volunteers');
type Need = { id: string; office_id: string; title: string; description: string; need_date: string; start_time: string | null; venue: string | null; slots: number | null; hours: number; status: string };

communityRouter.get('/volunteers', volunteers, ...auth, async (req, res) => {
  const rows = check(await db.from('volunteer_needs').select('*').gte('need_date', todayIso()).neq('status', 'done').order('need_date').limit(100)) as Need[];
  const ids = rows.map((r) => r.id);
  const sign = ids.length ? (check(await db.from('volunteer_signups').select('need_id, user_id, status').in('need_id', ids).neq('status', 'cancelled')) as { need_id: string; user_id: string; status: string }[]) : [];
  const mine = check(await db.from('volunteer_signups').select('hours, status').eq('user_id', req.auth!.userId).eq('status', 'attended')) as { hours: number | null }[];
  res.json({
    needs: rows.map((r) => ({ ...r, taken: sign.filter((s) => s.need_id === r.id).length, signed_up: sign.some((s) => s.need_id === r.id && s.user_id === req.auth!.userId), can_manage: canManageOffice(req, r.office_id) })),
    my_hours: mine.reduce((a, b) => a + Number(b.hours ?? 0), 0),
  });
});

communityRouter.post('/volunteers/:id/signup', volunteers, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  if (!verified(req)) throw forbidden('Sign-up opens once your account is verified.');
  const need = check(await db.from('volunteer_needs').select('*').eq('id', id).maybeSingle()) as Need | null;
  if (!need || need.status !== 'open') throw conflict('Sign-up is closed.');
  if (need.slots) {
    const { count } = await db.from('volunteer_signups').select('id', { count: 'exact', head: true }).eq('need_id', id).neq('status', 'cancelled');
    if ((count ?? 0) >= need.slots) throw conflict('All volunteer slots are filled. Thank you!');
  }
  check(await db.from('volunteer_signups').upsert({ need_id: id, user_id: req.auth!.userId, status: 'signed_up' }, { onConflict: 'need_id,user_id' }));
  await notify(req.auth!.userId, 'volunteer', `Signed up: ${need.title}`, `${need.need_date}${need.start_time ? ` ${need.start_time}` : ''}${need.venue ? ` at ${need.venue}` : ''}`, id);
  res.status(201).json({ ok: true });
});

communityRouter.post('/volunteers/:id/cancel', volunteers, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  check(await db.from('volunteer_signups').update({ status: 'cancelled' }).eq('need_id', id).eq('user_id', req.auth!.userId));
  res.json({ ok: true });
});

const needSchema = z.object({
  office_id: z.uuid(),
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().max(3000).default(''),
  need_date: isoDate,
  start_time: z.string().trim().max(40).nullable().default(null),
  venue: z.string().trim().max(200).nullable().default(null),
  slots: z.number().int().min(1).max(10000).nullable().default(null),
  hours: z.number().min(0.5).max(24).default(2),
  status: z.enum(['open', 'closed', 'done']).default('open'),
});

communityRouter.post('/manage/volunteers', volunteers, ...auth, async (req, res) => {
  const input = parse(needSchema, req.body);
  assertOffice(req, input.office_id);
  const row = check(await db.from('volunteer_needs').insert({ ...input, created_by: req.auth!.userId }).select('id').single()) as { id: string };
  res.status(201).json(row);
});

communityRouter.put('/manage/volunteers/:id', volunteers, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(needSchema, req.body);
  const n = check(await db.from('volunteer_needs').select('office_id').eq('id', id).maybeSingle()) as { office_id: string } | null;
  if (!n) throw notFound();
  assertOffice(req, n.office_id);
  assertOffice(req, input.office_id);
  check(await db.from('volunteer_needs').update(input).eq('id', id));
  res.json({ ok: true });
});

communityRouter.get('/manage/volunteers/:id', volunteers, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const n = check(await db.from('volunteer_needs').select('*').eq('id', id).maybeSingle()) as Need | null;
  if (!n) throw notFound();
  assertOffice(req, n.office_id);
  const signups = check(await db.from('volunteer_signups').select('id, status, hours, created_at, profiles(full_name, phone)').eq('need_id', id).order('created_at'));
  res.json({ need: n, signups });
});

communityRouter.post('/manage/volunteer-signups/:id', volunteers, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { status, hours } = parse(z.object({ status: z.enum(['signed_up', 'attended', 'no_show', 'cancelled']), hours: z.number().min(0).max(24).optional() }), req.body);
  const s = check(await db.from('volunteer_signups').select('need_id, volunteer_needs(office_id, hours)').eq('id', id).maybeSingle()) as unknown as { volunteer_needs: { office_id: string; hours: number } } | null;
  if (!s) throw notFound();
  assertOffice(req, s.volunteer_needs.office_id);
  check(await db.from('volunteer_signups').update({ status, hours: status === 'attended' ? (hours ?? s.volunteer_needs.hours) : null }).eq('id', id));
  res.json({ ok: true });
});

// =====================================================================
// Assemblies and attendance
// =====================================================================
const assemblies = requireFeature('assemblies');

communityRouter.get('/me/member-code', ...auth, async (req, res) => {
  const row = check(await db.from('profiles').select('member_code').eq('id', req.auth!.userId).single()) as { member_code: string };
  const attended = check(await db.from('assembly_attendance').select('scanned_at, assemblies(title, assembly_date)').eq('user_id', req.auth!.userId).order('scanned_at', { ascending: false }).limit(20));
  res.json({ member_code: row.member_code, attended });
});

communityRouter.get('/manage/assemblies', assemblies, ...auth, async (req, res) => {
  const offices = req.auth!.managedOfficeIds;
  if (!offices.length) throw forbidden();
  const rows = check(await db.from('assemblies').select('*').in('office_id', offices).order('assembly_date', { ascending: false }).limit(100)) as { id: string }[];
  const ids = rows.map((r) => r.id);
  const att = ids.length ? (check(await db.from('assembly_attendance').select('assembly_id').in('assembly_id', ids)) as { assembly_id: string }[]) : [];
  res.json(rows.map((r) => ({ ...r, attendees: att.filter((a) => a.assembly_id === r.id).length })));
});

communityRouter.post('/manage/assemblies', assemblies, ...auth, async (req, res) => {
  const input = parse(z.object({ office_id: z.uuid(), title: z.string().trim().min(3).max(150), kind: z.enum(['barangay', 'kk', 'seminar', 'other']), assembly_date: isoDate, venue: z.string().trim().max(200).nullable().default(null) }), req.body);
  assertOffice(req, input.office_id);
  const row = check(await db.from('assemblies').insert({ ...input, created_by: req.auth!.userId }).select('id').single()) as { id: string };
  res.status(201).json(row);
});

async function getAssembly(req: Request, id: string) {
  const a = check(await db.from('assemblies').select('*').eq('id', id).maybeSingle()) as { id: string; office_id: string; title: string; assembly_date: string } | null;
  if (!a) throw notFound();
  assertOffice(req, a.office_id);
  return a;
}

communityRouter.post('/manage/assemblies/:id/scan', assemblies, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { code } = parse(z.object({ code: z.string().trim().min(4).max(40) }), req.body);
  await getAssembly(req, id);
  const person = check(await db.from('profiles').select('id, full_name, status').eq('member_code', code.toUpperCase().replace(/[^A-Z0-9]/g, '')).maybeSingle()) as { id: string; full_name: string; status: string } | null;
  if (!person) throw notFound('No resident has this code.');
  const { error } = await db.from('assembly_attendance').insert({ assembly_id: id, user_id: person.id, scanned_by: req.auth!.userId });
  if (error?.code === '23505') {
    res.json({ name: person.full_name, already: true });
    return;
  }
  if (error) throw error;
  res.status(201).json({ name: person.full_name, already: false, status: person.status });
});

communityRouter.get('/manage/assemblies/:id/attendance', assemblies, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { format } = parse(z.object({ format: z.enum(['json', 'csv']).default('json') }), req.query);
  const a = await getAssembly(req, id);
  const rows = check(await db.from('assembly_attendance').select('scanned_at, profiles!assembly_attendance_user_id_fkey(full_name, address, purok_id)').eq('assembly_id', id).order('scanned_at')) as unknown as {
    scanned_at: string;
    profiles: { full_name: string; address: string } | null;
  }[];
  if (format === 'csv') {
    await audit(req, 'assembly.exported', { type: 'assembly', id }, { rows: rows.length });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="attendance-${a.assembly_date}.csv"`);
    res.send(csv([[a.title, a.assembly_date], [], ['Name', 'Address', 'Time in'], ...rows.map((r) => [r.profiles?.full_name, r.profiles?.address, new Date(r.scanned_at).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila' })])]));
    return;
  }
  res.json({ assembly: a, attendees: rows });
});

// =====================================================================
// Ordinances library (Barangay Secretary uploads; everyone reads)
// =====================================================================
const ordinances = requireFeature('ordinances');

communityRouter.get('/ordinances', ordinances, async (req, res) => {
  const { q, kind } = parse(z.object({ q: z.string().trim().max(80).optional(), kind: z.enum(['ordinance', 'resolution', 'minutes']).optional() }), req.query);
  let query = db.from('ordinances').select('id, number, title, kind, date_approved, summary, file_path, file_name').is('deleted_at', null).order('date_approved', { ascending: false, nullsFirst: false }).limit(200);
  if (kind) query = query.eq('kind', kind);
  if (q) {
    const safe = q.replace(/[%_\\,()]/g, ' ');
    query = query.or(`title.ilike.%${safe}%,number.ilike.%${safe}%,summary.ilike.%${safe}%`);
  }
  const rows = check(await query) as { file_path: string | null }[];
  res.json(rows.map(({ file_path, ...r }) => ({ ...r, file_url: publicUrl(file_path) })));
});

communityRouter.post('/manage/ordinances', ordinances, ...auth, requireRole(...RECORDS), upload.single('file'), async (req, res) => {
  const input = parse(
    z.object({ number: z.string().trim().min(1).max(40), title: z.string().trim().min(3).max(300), kind: z.enum(['ordinance', 'resolution', 'minutes']), date_approved: z.preprocess(blank, isoDate.optional()), summary: z.string().trim().max(2000).optional() }),
    req.body,
  );
  const stored = req.file ? await saveFile(PUBLIC, 'ordinances', req.file, { allowPdf: true, label: 'The file' }) : null;
  const { data, error } = await db.from('ordinances').insert({ ...input, date_approved: input.date_approved ?? null, summary: input.summary || null, file_path: stored?.path ?? null, file_name: stored?.name ?? null, uploaded_by: req.auth!.userId }).select('id').single();
  if (error) {
    await removeFiles(PUBLIC, [stored?.path]);
    if (error.code === '23505') throw conflict('That number already exists for this kind.');
    throw error;
  }
  await audit(req, 'ordinance.added', { type: 'ordinance', id: (data as { id: string }).id }, { number: input.number });
  res.status(201).json(data);
});

communityRouter.delete('/manage/ordinances/:id', ordinances, ...auth, requireRole(...RECORDS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  check(await db.from('ordinances').update({ deleted_at: new Date().toISOString() }).eq('id', id));
  await audit(req, 'ordinance.removed', { type: 'ordinance', id }, {});
  res.json({ ok: true });
});

// =====================================================================
// Transparency board (Barangay and SK admins, each for their office)
// =====================================================================
const transparency = requireFeature('transparency');

communityRouter.get('/transparency', transparency, async (_req, res) => {
  const rows = check(await db.from('transparency_documents').select('id, office_id, title, category, year, quarter, file_path, file_name, created_at').is('deleted_at', null).order('year', { ascending: false }).order('quarter', { ascending: false, nullsFirst: false })) as { file_path: string }[];
  res.json(rows.map(({ file_path, ...r }) => ({ ...r, file_url: publicUrl(file_path) })));
});

communityRouter.post('/manage/transparency', transparency, ...auth, upload.single('file'), async (req, res) => {
  const input = parse(
    z.object({ office_id: z.uuid(), title: z.string().trim().min(3).max(200), category: z.enum(['budget', 'spending', 'projects', 'report', 'other']), year: z.coerce.number().int().min(2000).max(2100), quarter: z.preprocess(blank, z.coerce.number().int().min(1).max(4).optional()) }),
    req.body,
  );
  assertOffice(req, input.office_id);
  if (!req.file) throw badRequest('Attach the PDF or image.');
  const stored = await saveFile(PUBLIC, `transparency/${input.year}`, req.file, { allowPdf: true, label: 'The file' });
  const row = check(await db.from('transparency_documents').insert({ ...input, quarter: input.quarter ?? null, file_path: stored.path, file_name: stored.name, uploaded_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'transparency.uploaded', { type: 'transparency_document', id: row.id }, { title: input.title });
  res.status(201).json(row);
});

communityRouter.delete('/manage/transparency/:id', transparency, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const d = check(await db.from('transparency_documents').select('office_id').eq('id', id).maybeSingle()) as { office_id: string } | null;
  if (!d) throw notFound();
  assertOffice(req, d.office_id);
  check(await db.from('transparency_documents').update({ deleted_at: new Date().toISOString() }).eq('id', id));
  await audit(req, 'transparency.removed', { type: 'transparency_document', id }, {});
  res.json({ ok: true });
});

// =====================================================================
// Projects tracker
// =====================================================================
const projects = requireFeature('projects');
type Project = { id: string; title: string; status: string; [k: string]: unknown };

communityRouter.get('/projects', projects, async (_req, res) => {
  res.json(check(await db.from('projects').select('*').order('created_at', { ascending: false }).limit(200)));
});

communityRouter.get('/projects/:id', projects, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const p = check(await db.from('projects').select('*').eq('id', id).maybeSingle()) as Project | null;
  if (!p) throw notFound();
  const updates = check(await db.from('project_updates').select('id, note, stage, photo_path, created_at').eq('project_id', id).order('created_at', { ascending: false })) as { photo_path: string | null }[];
  const { count } = await db.from('resident_reports').select('id', { count: 'exact', head: true }).eq('project_id', id);
  res.json({ project: p, updates: updates.map(({ photo_path, ...u }) => ({ ...u, photo_url: publicUrl(photo_path) })), linked_reports: count ?? 0 });
});

const projectSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(5000).default(''),
  location: z.string().trim().max(200).nullable().default(null),
  purok_id: z.uuid().nullable().default(null),
  budget: z.number().min(0).max(1e12).nullable().default(null),
  in_charge: z.string().trim().max(200).nullable().default(null),
  target_date: isoDate.nullable().default(null),
  status: z.enum(['planned', 'ongoing', 'done', 'delayed']).default('planned'),
  contractor: z.string().trim().max(200).nullable().default(null),
  start_date: isoDate.nullable().default(null),
  progress: z.number().int().min(0).max(100).default(0),
  amount_spent: z.number().min(0).max(1e12).nullable().default(null),
});

/** When a project is done, residents who reported the same problem are told. */
async function projectDone(req: Request, id: string, title: string) {
  const reports = check(await db.from('resident_reports').select('id, user_id, status').eq('project_id', id)) as { id: string; user_id: string | null; status: string }[];
  const users = [...new Set(reports.map((r) => r.user_id).filter((x): x is string => !!x))];
  await notifyMany(users, 'project', 'Project finished', `${title} is done. Thank you for reporting.`, id);
  const open = reports.filter((r) => !['resolved', 'closed', 'rejected'].includes(r.status));
  if (open.length) {
    await db.from('resident_reports').update({ status: 'resolved', resolved_at: new Date().toISOString() }).in('id', open.map((r) => r.id));
    await db.from('resident_report_updates').insert(open.map((r) => ({ report_id: r.id, actor_id: req.auth!.userId, old_status: r.status, new_status: 'resolved', message: `Resolved by the project: ${title}.` })));
  }
}

communityRouter.post('/manage/projects', projects, ...auth, requireRole(...RECORDS), async (req, res) => {
  const input = parse(projectSchema, req.body);
  const row = check(await db.from('projects').insert({ ...input, completed_at: input.status === 'done' ? new Date().toISOString() : null, created_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'project.created', { type: 'project', id: row.id }, { title: input.title });
  res.status(201).json(row);
});

communityRouter.put('/manage/projects/:id', projects, ...auth, requireRole(...RECORDS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(projectSchema, req.body);
  const old = check(await db.from('projects').select('status').eq('id', id).maybeSingle()) as { status: string } | null;
  if (!old) throw notFound();
  const becameDone = input.status === 'done' && old.status !== 'done';
  check(await db.from('projects').update({ ...input, ...(becameDone ? { completed_at: new Date().toISOString() } : {}) }).eq('id', id));
  if (becameDone) await projectDone(req, id, input.title);
  await audit(req, 'project.updated', { type: 'project', id }, { status: input.status });
  res.json({ ok: true });
});

communityRouter.post('/manage/projects/:id/updates', projects, ...auth, requireRole(...RECORDS), upload.single('photo'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { note, stage, progress } = parse(z.object({ note: z.string().trim().min(1).max(2000), stage: z.enum(['before', 'during', 'after']).default('during'), progress: z.coerce.number().int().min(0).max(100).optional() }), req.body);
  const stored = req.file ? await saveFile(PUBLIC, `projects/${id}`, req.file, { label: 'The photo' }) : null;
  check(await db.from('project_updates').insert({ project_id: id, note, stage, photo_path: stored?.path ?? null, posted_by: req.auth!.userId }));
  // A progress number with the update moves the project bar too.
  if (progress !== undefined) check(await db.from('projects').update({ progress }).eq('id', id));
  res.status(201).json({ ok: true });
});

communityRouter.post('/manage/resident-reports/:id/project', projects, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { project_id } = parse(z.object({ project_id: z.uuid().nullable() }), req.body);
  const r = check(await db.from('resident_reports').select('assigned_office_id, category').eq('id', id).maybeSingle()) as { assigned_office_id: string; category: string } | null;
  if (!r || ['blotter', 'mediation'].includes(r.category) || !canManageOffice(req, r.assigned_office_id)) throw notFound();
  check(await db.from('resident_reports').update({ project_id }).eq('id', id));
  await audit(req, 'resident_report.linked_project', { type: 'resident_report', id }, { project_id });
  res.json({ ok: true });
});

// =====================================================================
// Jobs and livelihood board (checked by an admin before it shows)
// =====================================================================
const jobs = requireFeature('jobs');
const jobReviewer = (req: Request) => hasRole(req, ...RECORDS, 'sk_admin');

communityRouter.get('/jobs', jobs, ...auth, async (req, res) => {
  const rows = check(await db.from('job_posts').select('*').eq('status', 'approved').or(`deadline.is.null,deadline.gte.${todayIso()}`).order('created_at', { ascending: false }).limit(100)) as { id: string }[];
  const saved = check(await db.from('job_saves').select('job_id').eq('user_id', req.auth!.userId)) as { job_id: string }[];
  const set = new Set(saved.map((s) => s.job_id));
  res.json(rows.map((r) => ({ ...r, saved: set.has(r.id) })));
});

communityRouter.post('/jobs/:id/save', jobs, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { saved } = parse(z.object({ saved: z.boolean() }), req.body);
  if (saved) check(await db.from('job_saves').upsert({ job_id: id, user_id: req.auth!.userId }));
  else check(await db.from('job_saves').delete().eq('job_id', id).eq('user_id', req.auth!.userId));
  res.json({ ok: true });
});

const jobSchema = z.object({
  kind: z.enum(['job', 'training', 'livelihood']),
  title: z.string().trim().min(3).max(150),
  employer: z.string().trim().min(2).max(150),
  description: z.string().trim().max(5000).default(''),
  requirements: z.string().trim().max(3000).nullable().default(null),
  how_to_apply: z.string().trim().max(1000).nullable().default(null),
  deadline: isoDate.nullable().default(null),
});

communityRouter.post('/manage/jobs', jobs, ...auth, async (req, res) => {
  if (!isStaff(req)) throw forbidden();
  const input = parse(jobSchema, req.body);
  const row = check(await db.from('job_posts').insert({ ...input, posted_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'job.submitted', { type: 'job_post', id: row.id }, { title: input.title });
  res.status(201).json(row);
});

communityRouter.get('/manage/jobs', jobs, ...auth, async (req, res) => {
  if (!jobReviewer(req) && !isStaff(req)) throw forbidden();
  const rows = check(await db.from('job_posts').select('*').order('created_at', { ascending: false }).limit(200));
  res.json({ jobs: rows, can_review: jobReviewer(req) });
});

communityRouter.post('/manage/jobs/:id/review', jobs, ...auth, async (req, res) => {
  if (!jobReviewer(req)) throw forbidden();
  const { id } = parse(idParam, req.params);
  const { status, note, share_youth } = parse(z.object({ status: z.enum(['approved', 'rejected', 'closed']), note: z.string().trim().max(500).optional(), share_youth: z.boolean().default(false) }), req.body);
  const job = check(await db.from('job_posts').select('*').eq('id', id).maybeSingle()) as { title: string; employer: string; deadline: string | null; posted_by: string | null } | null;
  if (!job) throw notFound();
  check(await db.from('job_posts').update({ status, review_note: note ?? null, reviewed_by: req.auth!.userId }).eq('id', id));
  if (status === 'approved' && share_youth) {
    const youth = check(await db.from('chats').select('id').eq('slug', 'youth').maybeSingle()) as { id: string } | null;
    if (youth) await db.from('messages').insert({ chat_id: youth.id, sender_id: req.auth!.userId, body: `New on the jobs board: ${job.title} (${job.employer})${job.deadline ? `, apply by ${job.deadline}` : ''}. Open Community > Jobs in the app.` });
  }
  if (job.posted_by && job.posted_by !== req.auth!.userId) await notify(job.posted_by, 'job', `Job post ${status}`, job.title, id);
  await audit(req, `job.${status}`, { type: 'job_post', id }, { note });
  res.json({ ok: true });
});
