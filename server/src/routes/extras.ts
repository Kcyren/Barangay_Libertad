import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, BUCKET_ID_DOCS } from '../supabase.js';
import { canManageOffice, hasRole, requireAuth, requireProfile, requireRole, RECORDS } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { todayIso } from '../lib/age.js';
import { isoDate, parse } from '../lib/validate.js';
import { audit, notify, notifyMany } from '../lib/audit.js';
import { idPhotoUpload, requireImage } from '../lib/uploads.js';
import { removeFiles, signedUrls } from '../lib/files.js';
import { csv } from '../lib/staff.js';
import { clearFeatureCache, isEnabled, requireFeature } from '../lib/features.js';
import { inTerm } from '../lib/terms.js';

/**
 * Phase 5 resident extras: households, pets, service feedback, pickup
 * slots, announcement read counts, purok leaders, re-verification prompts
 * and the feature toggles.
 */
export const extrasRouter = Router();
const auth = [requireAuth, requireProfile];
const idParam = z.object({ id: z.uuid() });

// =====================================================================
// Feature toggles (Super Admin)
// =====================================================================
extrasRouter.get('/admin/features', ...auth, requireRole('super_admin'), async (_req, res) => {
  res.json(check(await db.from('feature_flags').select('module_name, label, is_enabled').order('label')));
});

extrasRouter.put('/admin/features/:name', ...auth, requireRole('super_admin'), async (req, res) => {
  const { name } = parse(z.object({ name: z.string().regex(/^[a-z_]{2,40}$/) }), req.params);
  const { is_enabled } = parse(z.object({ is_enabled: z.boolean() }), req.body);
  check(await db.from('feature_flags').update({ is_enabled, updated_by: req.auth!.userId }).eq('module_name', name));
  clearFeatureCache();
  await audit(req, 'feature.toggled', { type: 'feature_flag', id: null }, { name, is_enabled });
  res.json({ ok: true });
});

// =====================================================================
// Households
// =====================================================================
const households = requireFeature('households');
type Household = { id: string; head_user_id: string; purok_id: string | null; address: string };
type Member = { id: string; household_id: string; user_id: string | null; full_name: string; relationship: string; birthdate: string | null; link_status: string };

async function myHousehold(userId: string): Promise<{ household: Household | null; isHead: boolean }> {
  const head = check(await db.from('households').select('*').eq('head_user_id', userId).maybeSingle()) as Household | null;
  if (head) return { household: head, isHead: true };
  const m = check(await db.from('household_members').select('household_id').eq('user_id', userId).eq('link_status', 'accepted').maybeSingle()) as { household_id: string } | null;
  if (!m) return { household: null, isHead: false };
  return { household: check(await db.from('households').select('*').eq('id', m.household_id).single()) as Household, isHead: false };
}

/** Household id for a person (head or accepted member), used for one-claim-per-household. */
export async function householdOf(userId: string): Promise<string | null> {
  return (await myHousehold(userId)).household?.id ?? null;
}

extrasRouter.get('/households/mine', households, ...auth, async (req, res) => {
  const me = req.auth!.userId;
  const { household, isHead } = await myHousehold(me);
  const invites = check(await db.from('household_members').select('id, relationship, households(address, profiles!households_head_user_id_fkey(full_name))').eq('user_id', me).eq('link_status', 'pending'));
  if (!household) {
    res.json({ household: null, invites });
    return;
  }
  const head = check(await db.from('profiles').select('full_name').eq('id', household.head_user_id).single()) as { full_name: string };
  // Members are visible only to the head (and the Barangay Admin).
  const members = isHead ? (check(await db.from('household_members').select('*').eq('household_id', household.id).neq('link_status', 'declined').order('created_at')) as Member[]) : [];
  res.json({ household: { ...household, head_name: head.full_name }, is_head: isHead, members, invites });
});

extrasRouter.post('/households', households, ...auth, async (req, res) => {
  const p = req.auth!.profile!;
  if (p.status !== 'verified') throw forbidden('Households open once your account is verified.');
  if ((await myHousehold(p.id)).household) throw conflict('You already belong to a household.');
  const row = check(await db.from('households').insert({ head_user_id: p.id, purok_id: p.purok_id, address: p.address }).select('*').single()) as Household;
  await audit(req, 'household.created', { type: 'household', id: row.id }, {});
  res.status(201).json(row);
});

extrasRouter.post('/households/members', households, ...auth, async (req, res) => {
  const input = parse(
    z.object({
      full_name: z.string().trim().min(2).max(120).optional(),
      relationship: z.string().trim().min(2).max(40),
      birthdate: isoDate.optional(),
      // An adult with their own account: their code from Settings > My QR code.
      member_code: z.string().trim().min(4).max(40).optional(),
    }),
    req.body,
  );
  const { household, isHead } = await myHousehold(req.auth!.userId);
  if (!household || !isHead) throw forbidden('Only the head of the household can add members.');
  if (input.member_code) {
    const person = check(await db.from('profiles').select('id, full_name, birthdate').eq('member_code', input.member_code.toUpperCase().replace(/[^A-Z0-9]/g, '')).maybeSingle()) as { id: string; full_name: string; birthdate: string } | null;
    if (!person) throw notFound('No account has this code.');
    if (person.id === req.auth!.userId) throw badRequest('You are already the head.');
    if ((await myHousehold(person.id)).household) throw conflict('That person already belongs to a household.');
    check(await db.from('household_members').insert({ household_id: household.id, user_id: person.id, full_name: person.full_name, relationship: input.relationship, birthdate: person.birthdate, link_status: 'pending' }));
    await notify(person.id, 'household', 'Household invitation', `${req.auth!.profile!.full_name} added you to their household. Open Settings to accept or decline.`, household.id);
  } else {
    if (!input.full_name) throw badRequest('Enter the name.');
    check(await db.from('household_members').insert({ household_id: household.id, full_name: input.full_name, relationship: input.relationship, birthdate: input.birthdate ?? null, link_status: 'accepted' }));
  }
  await audit(req, 'household.member_added', { type: 'household', id: household.id }, { with_account: !!input.member_code });
  res.status(201).json({ ok: true });
});

extrasRouter.delete('/households/members/:id', households, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const m = check(await db.from('household_members').select('*').eq('id', id).maybeSingle()) as Member | null;
  if (!m) throw notFound();
  const h = check(await db.from('households').select('head_user_id').eq('id', m.household_id).single()) as { head_user_id: string };
  // The head removes anyone; a member can leave.
  if (h.head_user_id !== req.auth!.userId && m.user_id !== req.auth!.userId) throw forbidden();
  check(await db.from('household_members').delete().eq('id', id));
  await audit(req, 'household.member_removed', { type: 'household', id: m.household_id }, {});
  res.json({ ok: true });
});

extrasRouter.post('/households/invites/:id', households, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { accept } = parse(z.object({ accept: z.boolean() }), req.body);
  const m = check(await db.from('household_members').select('*').eq('id', id).maybeSingle()) as Member | null;
  if (!m || m.user_id !== req.auth!.userId || m.link_status !== 'pending') throw notFound();
  if (accept && (await myHousehold(req.auth!.userId)).household) throw conflict('Leave your current household first.');
  check(await db.from('household_members').update({ link_status: accept ? 'accepted' : 'declined' }).eq('id', id));
  res.json({ ok: true });
});

extrasRouter.get('/admin/households', households, ...auth, requireRole(...RECORDS), async (req, res) => {
  const { purok_id, format } = parse(z.object({ purok_id: z.uuid().optional(), format: z.enum(['json', 'csv']).default('json') }), req.query);
  let q = db.from('households').select('id, address, purok_id, head_user_id, profiles!households_head_user_id_fkey(full_name, phone)').order('address');
  if (purok_id) q = q.eq('purok_id', purok_id);
  const rows = check(await q) as unknown as { id: string; address: string; purok_id: string | null; profiles: { full_name: string; phone: string | null } | null }[];
  const ids = rows.map((r) => r.id);
  const members = ids.length ? (check(await db.from('household_members').select('household_id, full_name, relationship, birthdate').in('household_id', ids).eq('link_status', 'accepted')) as Member[]) : [];
  const out = rows.map((r) => ({ ...r, head_name: r.profiles?.full_name ?? null, members: members.filter((m) => m.household_id === r.id) }));
  if (format === 'csv') {
    const puroks = new Map((check(await db.from('puroks').select('id, name')) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
    await audit(req, 'households.exported', { type: 'household', id: null }, { rows: out.length });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="households.csv"');
    res.send(csv([['Head of household', 'Purok', 'Address', 'Members (incl. head)', 'Member names'], ...out.map((h) => [h.head_name, h.purok_id ? puroks.get(h.purok_id) : '', h.address, h.members.length + 1, h.members.map((m) => `${m.full_name} (${m.relationship})`).join('; ')])]));
    return;
  }
  res.json(out);
});

// =====================================================================
// Pets
// =====================================================================
const pets = requireFeature('pets');
const petSchema = z.object({ kind: z.enum(['dog', 'cat', 'other']), name: z.string().trim().min(1).max(60), color: z.string().trim().max(60).nullable().default(null), last_vaccination_date: isoDate.nullable().default(null) });
const petStaff = (req: Request) => hasRole(req, 'barangay_admin', 'health_admin');

extrasRouter.get('/pets', pets, ...auth, async (req, res) => {
  res.json(check(await db.from('pets').select('*').eq('owner_user_id', req.auth!.userId).order('created_at')));
});

extrasRouter.post('/pets', pets, ...auth, async (req, res) => {
  const input = parse(petSchema, req.body);
  if (req.auth!.profile!.status !== 'verified') throw forbidden('Pet registration opens once your account is verified.');
  const household = await householdOf(req.auth!.userId);
  check(await db.from('pets').insert({ ...input, owner_user_id: req.auth!.userId, household_id: household }));
  res.status(201).json({ ok: true });
});

extrasRouter.put('/pets/:id', pets, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(petSchema, req.body);
  const { data, error } = await db.from('pets').update(input).eq('id', id).eq('owner_user_id', req.auth!.userId).select('id');
  if (error) throw error;
  if (!data?.length) throw notFound();
  res.json({ ok: true });
});

extrasRouter.delete('/pets/:id', pets, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  check(await db.from('pets').delete().eq('id', id).eq('owner_user_id', req.auth!.userId));
  res.json({ ok: true });
});

extrasRouter.get('/manage/pets', pets, ...auth, async (req, res) => {
  if (!petStaff(req)) throw forbidden();
  const { format } = parse(z.object({ format: z.enum(['json', 'csv']).default('json') }), req.query);
  const rows = check(await db.from('pets').select('id, kind, name, color, last_vaccination_date, owner_user_id, profiles!pets_owner_user_id_fkey(full_name, address)').order('created_at')) as unknown as {
    id: string;
    kind: string;
    name: string;
    color: string | null;
    last_vaccination_date: string | null;
    profiles: { full_name: string; address: string } | null;
  }[];
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="pets.csv"');
    res.send(csv([['Owner', 'Address', 'Kind', 'Name', 'Color', 'Last vaccination'], ...rows.map((r) => [r.profiles?.full_name, r.profiles?.address, r.kind, r.name, r.color, r.last_vaccination_date])]));
    return;
  }
  res.json(rows);
});

/** Mark a pet vaccinated at the drive (tracks who came). */
extrasRouter.post('/manage/pets/:id/vaccinated', pets, ...auth, async (req, res) => {
  if (!petStaff(req)) throw forbidden();
  const { id } = parse(idParam, req.params);
  const { date } = parse(z.object({ date: isoDate.default(todayIso()) }), req.body);
  check(await db.from('pets').update({ last_vaccination_date: date }).eq('id', id));
  res.json({ ok: true });
});

/** Anti-rabies drive announcement to registered owners. */
extrasRouter.post('/manage/pets/notify', pets, ...auth, async (req, res) => {
  if (!petStaff(req)) throw forbidden();
  const { title, message, kind } = parse(z.object({ title: z.string().trim().min(3).max(150), message: z.string().trim().min(3).max(1000), kind: z.enum(['dog', 'cat', 'other', 'all']).default('all') }), req.body);
  let q = db.from('pets').select('owner_user_id');
  if (kind !== 'all') q = q.eq('kind', kind);
  const owners = [...new Set((check(await q) as { owner_user_id: string }[]).map((r) => r.owner_user_id))];
  await notifyMany(owners, 'pets', title, message, null);
  await audit(req, 'pets.notified', { type: 'pets', id: null }, { owners: owners.length, kind });
  res.json({ ok: true, notified: owners.length });
});

// =====================================================================
// Service feedback
// =====================================================================
const feedback = requireFeature('feedback');

extrasRouter.post('/feedback', feedback, ...auth, async (req, res) => {
  const input = parse(z.object({ target_type: z.enum(['request', 'report']), target_id: z.uuid(), rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() }), req.body);
  let serviceKey: string;
  let officeId: string | null = null;
  if (input.target_type === 'request') {
    const r = check(await db.from('document_requests').select('user_id, status, request_types(name, handled_by_office_id)').eq('id', input.target_id).maybeSingle()) as unknown as { user_id: string; status: string; request_types: { name: string; handled_by_office_id: string } | null } | null;
    if (!r || r.user_id !== req.auth!.userId) throw notFound();
    if (!['released', 'denied'].includes(r.status)) throw conflict('You can rate it once it is finished.');
    serviceKey = r.request_types?.name ?? 'Request';
    officeId = r.request_types?.handled_by_office_id ?? null;
  } else {
    const r = check(await db.from('resident_reports').select('user_id, status, category, assigned_office_id').eq('id', input.target_id).maybeSingle()) as { user_id: string | null; status: string; category: string; assigned_office_id: string | null } | null;
    if (!r || r.user_id !== req.auth!.userId) throw notFound();
    if (!['resolved', 'closed', 'rejected'].includes(r.status)) throw conflict('You can rate it once it is closed.');
    serviceKey = `Report: ${r.category}`;
    officeId = r.assigned_office_id;
  }
  const { error } = await db.from('service_feedback').insert({ ...input, comment: input.comment || null, service_key: serviceKey, office_id: officeId, user_id: req.auth!.userId });
  if (error?.code === '23505') throw conflict('You already rated this.');
  if (error) throw error;
  res.status(201).json({ ok: true });
});

extrasRouter.get('/feedback/given', feedback, ...auth, async (req, res) => {
  const { target_id } = parse(z.object({ target_id: z.uuid() }), req.query);
  const row = check(await db.from('service_feedback').select('rating').eq('target_id', target_id).eq('user_id', req.auth!.userId).maybeSingle());
  res.json({ given: !!row, enabled: true });
});

extrasRouter.get('/manage/feedback', feedback, ...auth, requireRole(...RECORDS), async (_req, res) => {
  const rows = check(await db.from('service_feedback').select('service_key, rating, comment, created_at').order('created_at', { ascending: false }).limit(2000)) as { service_key: string; rating: number; comment: string | null; created_at: string }[];
  const keys = [...new Set(rows.map((r) => r.service_key))];
  res.json({
    services: keys.map((k) => {
      const mine = rows.filter((r) => r.service_key === k);
      return { service: k, count: mine.length, average: Math.round((mine.reduce((a, b) => a + b.rating, 0) / mine.length) * 10) / 10 };
    }),
    // Comments are private to admins; no names are shown.
    comments: rows.filter((r) => r.comment).slice(0, 100),
  });
});

// =====================================================================
// Pickup appointment slots
// =====================================================================
const slots = requireFeature('pickup_slots');
type PickupSlot = { id: string; slot_date: string; start_time: string; end_time: string; capacity: number };

async function slotLoad(rows: PickupSlot[]) {
  const ids = rows.map((r) => r.id);
  const bookings = ids.length ? (check(await db.from('pickup_bookings').select('slot_id').in('slot_id', ids)) as { slot_id: string }[]) : [];
  return rows.map((r) => ({ ...r, booked: bookings.filter((b) => b.slot_id === r.id).length }));
}

extrasRouter.get('/pickup-slots', slots, ...auth, async (_req, res) => {
  const rows = check(await db.from('pickup_slots').select('*').gte('slot_date', todayIso()).order('slot_date').order('start_time').limit(200)) as PickupSlot[];
  res.json((await slotLoad(rows)).filter((s) => s.booked < s.capacity));
});

extrasRouter.get('/requests/:id/pickup', slots, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const r = check(await db.from('document_requests').select('user_id').eq('id', id).maybeSingle()) as { user_id: string } | null;
  if (!r || (r.user_id !== req.auth!.userId && !req.auth!.managedOfficeIds.length)) throw notFound();
  const b = check(await db.from('pickup_bookings').select('slot_id, pickup_slots(slot_date, start_time, end_time)').eq('request_id', id).maybeSingle());
  res.json({ booking: b });
});

extrasRouter.post('/requests/:id/pickup', slots, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { slot_id } = parse(z.object({ slot_id: z.uuid() }), req.body);
  const r = check(await db.from('document_requests').select('user_id, status').eq('id', id).maybeSingle()) as { user_id: string; status: string } | null;
  if (!r || r.user_id !== req.auth!.userId) throw notFound();
  if (r.status !== 'ready') throw conflict('Pick a time once the document is ready for pickup.');
  const slot = check(await db.from('pickup_slots').select('*').eq('id', slot_id).maybeSingle()) as PickupSlot | null;
  if (!slot || slot.slot_date < todayIso()) throw notFound('Slot not found.');
  const { count } = await db.from('pickup_bookings').select('request_id', { count: 'exact', head: true }).eq('slot_id', slot_id).neq('request_id', id);
  if ((count ?? 0) >= slot.capacity) throw conflict('That time is full. Pick another.');
  check(await db.from('pickup_bookings').upsert({ request_id: id, slot_id }));
  await notify(r.user_id, 'request', 'Pickup time saved', `${slot.slot_date}, ${slot.start_time}–${slot.end_time} at the barangay hall.`, id);
  res.json({ ok: true });
});

extrasRouter.get('/manage/pickup-slots', slots, ...auth, requireRole(...RECORDS), async (req, res) => {
  const { date } = parse(z.object({ date: isoDate.optional() }), req.query);
  const rows = check(await db.from('pickup_slots').select('*').gte('slot_date', date ?? todayIso()).order('slot_date').order('start_time').limit(300)) as PickupSlot[];
  const loaded = await slotLoad(rows);
  const ids = rows.map((r) => r.id);
  const who = ids.length ? (check(await db.from('pickup_bookings').select('slot_id, request_id, document_requests(request_number, profiles!document_requests_user_id_fkey(full_name))').in('slot_id', ids)) as unknown as { slot_id: string }[]) : [];
  res.json(loaded.map((s) => ({ ...s, bookings: who.filter((w) => w.slot_id === s.id) })));
});

function addMinutes(t: string, m: number) {
  const [h, mm] = t.split(':').map(Number) as [number, number];
  const total = h * 60 + mm + m;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Open a day: slots from start to end, using the slot length and capacity in settings. */
extrasRouter.post('/manage/pickup-slots', slots, ...auth, requireRole(...RECORDS), async (req, res) => {
  const input = parse(z.object({ slot_date: isoDate, start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/), skip_lunch: z.boolean().default(true) }), req.body);
  if (input.end <= input.start) throw badRequest('End must be after start.');
  const s = check(await db.from('barangay_settings').select('pickup_slot_minutes, pickup_slot_capacity').eq('id', 1).single()) as { pickup_slot_minutes: number; pickup_slot_capacity: number };
  const rows: Record<string, unknown>[] = [];
  for (let t = input.start; addMinutes(t, s.pickup_slot_minutes) <= input.end; t = addMinutes(t, s.pickup_slot_minutes)) {
    const end = addMinutes(t, s.pickup_slot_minutes);
    if (input.skip_lunch && t < '13:00' && end > '12:00') continue;
    rows.push({ slot_date: input.slot_date, start_time: t, end_time: end, capacity: s.pickup_slot_capacity, created_by: req.auth!.userId });
  }
  if (!rows.length) throw badRequest('No slots fit between those times.');
  check(await db.from('pickup_slots').upsert(rows, { onConflict: 'slot_date,start_time', ignoreDuplicates: true }));
  res.status(201).json({ created: rows.length });
});

extrasRouter.delete('/manage/pickup-slots/:id', slots, ...auth, requireRole(...RECORDS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const booked = check(await db.from('pickup_bookings').select('request_id, document_requests(user_id)').eq('slot_id', id)) as unknown as { document_requests: { user_id: string } | null }[];
  check(await db.from('pickup_slots').delete().eq('id', id));
  await notifyMany(booked.map((b) => b.document_requests?.user_id).filter((x): x is string => !!x), 'request', 'Pickup time cancelled', 'The office closed that pickup time. Please choose another.', null);
  res.json({ ok: true });
});

// =====================================================================
// Announcement read counts (admins only; each person once)
// =====================================================================
extrasRouter.post('/posts/:id/read', ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  if (req.auth!.profile!.status === 'verified' && (await isEnabled('read_counts'))) {
    await db.from('post_reads').upsert({ post_id: id, user_id: req.auth!.userId }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });
  }
  res.json({ ok: true });
});

extrasRouter.get('/manage/posts/:id/reads', requireFeature('read_counts'), ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const post = check(await db.from('posts').select('feeds(office_id)').eq('id', id).maybeSingle()) as unknown as { feeds: { office_id: string } | null } | null;
  if (!post?.feeds || !canManageOffice(req, post.feeds.office_id)) throw notFound();
  const [{ count: reads }, { count: residents }] = await Promise.all([
    db.from('post_reads').select('user_id', { count: 'exact', head: true }).eq('post_id', id),
    db.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'verified'),
  ]);
  res.json({ reads: reads ?? 0, verified_residents: residents ?? 0 });
});

// =====================================================================
// Purok leaders
// =====================================================================
const leaders = requireFeature('purok_leaders');

async function ledPuroks(userId: string): Promise<string[]> {
  const rows = check(await db.from('purok_leaders').select('purok_id, term_start, term_end').eq('user_id', userId)) as { purok_id: string; term_start: string | null; term_end: string | null }[];
  return rows.filter((r) => inTerm(r)).map((r) => r.purok_id);
}

extrasRouter.get('/admin/purok-leaders', leaders, ...auth, requireRole(...RECORDS), async (_req, res) => {
  res.json(check(await db.from('purok_leaders').select('id, purok_id, user_id, term_start, term_end, profiles!purok_leaders_user_id_fkey(full_name)').order('created_at')));
});

extrasRouter.post('/admin/purok-leaders', leaders, ...auth, requireRole(...RECORDS), async (req, res) => {
  const input = parse(z.object({ purok_id: z.uuid(), user_id: z.uuid(), term_start: isoDate.nullable().default(null), term_end: isoDate.nullable().default(null) }), req.body);
  const person = check(await db.from('profiles').select('status, purok_id').eq('id', input.user_id).maybeSingle()) as { status: string; purok_id: string | null } | null;
  if (!person || person.status !== 'verified') throw badRequest('The leader must be a verified resident.');
  check(await db.from('purok_leaders').upsert({ ...input, created_by: req.auth!.userId }, { onConflict: 'purok_id,user_id' }));
  await audit(req, 'purok_leader.assigned', { type: 'profile', id: input.user_id }, { purok_id: input.purok_id });
  res.status(201).json({ ok: true });
});

extrasRouter.delete('/admin/purok-leaders/:id', leaders, ...auth, requireRole(...RECORDS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  check(await db.from('purok_leaders').delete().eq('id', id));
  await audit(req, 'purok_leader.removed', { type: 'purok_leader', id }, {});
  res.json({ ok: true });
});

extrasRouter.get('/purok/mine', leaders, ...auth, async (req, res) => {
  const puroks = await ledPuroks(req.auth!.userId);
  if (!puroks.length) {
    res.json({ puroks: [], pending: [] });
    return;
  }
  // Names and addresses only: no ID photos, no birthdates, no approve button.
  const pending = check(await db.from('profiles').select('id, full_name, address, purok_id, created_at').eq('status', 'pending').in('purok_id', puroks).order('created_at'));
  res.json({ puroks, pending });
});

/** A purok leader shares an announcement to their purok (shown on the home feed to that purok). */
extrasRouter.post('/purok/announce', leaders, ...auth, async (req, res) => {
  const { purok_id, title, body } = parse(z.object({ purok_id: z.uuid(), title: z.string().trim().min(3).max(150), body: z.string().trim().min(1).max(5000) }), req.body);
  if (!(await ledPuroks(req.auth!.userId)).includes(purok_id)) throw forbidden('You can only post to the purok you lead.');
  const feed = check(await db.from('feeds').select('id').eq('slug', 'all').single()) as { id: string };
  const row = check(await db.from('posts').insert({ feed_id: feed.id, author_id: req.auth!.userId, title, body, category: 'announcement', audience: 'purok', audience_purok_id: purok_id, comments_enabled: false }).select('id').single()) as { id: string };
  await audit(req, 'purok.announced', { type: 'post', id: row.id }, { purok_id });
  res.status(201).json(row);
});

// =====================================================================
// Residency re-verification
// =====================================================================
const reverify = requireFeature('reverification');

async function reverifyCutoff(): Promise<string | null> {
  const s = check(await db.from('barangay_settings').select('reverify_months').eq('id', 1).single()) as { reverify_months: number | null };
  if (!s.reverify_months) return null;
  const d = new Date();
  d.setMonth(d.getMonth() - s.reverify_months);
  return d.toISOString().slice(0, 10);
}

extrasRouter.get('/me/reverify', reverify, ...auth, async (req, res) => {
  const cutoff = await reverifyCutoff();
  const p = check(await db.from('profiles').select('status, proof_of_address_date, reverify_submitted_at').eq('id', req.auth!.userId).single()) as { status: string; proof_of_address_date: string | null; reverify_submitted_at: string | null };
  const due = !!cutoff && p.status === 'verified' && (!p.proof_of_address_date || p.proof_of_address_date < cutoff);
  res.json({ due, submitted: !!p.reverify_submitted_at, proof_of_address_date: p.proof_of_address_date });
});

extrasRouter.post('/me/reverify', reverify, ...auth, idPhotoUpload.single('proof'), async (req, res) => {
  const photo = requireImage(req.file, 'Proof of address');
  const old = check(await db.from('profiles').select('reverify_proof_path').eq('id', req.auth!.userId).single()) as { reverify_proof_path: string | null };
  const path = `reverify/${req.auth!.userId}/${photo.name}`;
  const { error } = await db.storage.from(BUCKET_ID_DOCS).upload(path, photo.buffer, { contentType: photo.mime });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  check(await db.from('profiles').update({ reverify_proof_path: path, reverify_submitted_at: new Date().toISOString() }).eq('id', req.auth!.userId));
  await removeFiles(BUCKET_ID_DOCS, [old.reverify_proof_path]);
  await audit(req, 'reverify.submitted', { type: 'profile', id: req.auth!.userId }, {});
  res.status(201).json({ ok: true });
});

extrasRouter.get('/admin/reverify', reverify, ...auth, requireRole(...RECORDS), async (_req, res) => {
  const cutoff = await reverifyCutoff();
  const submitted = check(await db.from('profiles').select('id, full_name, address, proof_of_address_date, reverify_proof_path, reverify_submitted_at').not('reverify_submitted_at', 'is', null).order('reverify_submitted_at')) as {
    reverify_proof_path: string | null;
    [k: string]: unknown;
  }[];
  const urls = await signedUrls(BUCKET_ID_DOCS, submitted.map((s) => s.reverify_proof_path), 600);
  let overdue = 0;
  if (cutoff) {
    const { count } = await db.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'verified').or(`proof_of_address_date.is.null,proof_of_address_date.lt.${cutoff}`);
    overdue = count ?? 0;
  }
  res.json({ cutoff, overdue, submitted: submitted.map(({ reverify_proof_path, ...s }) => ({ ...s, proof_url: reverify_proof_path ? (urls.get(reverify_proof_path) ?? null) : null })) });
});

extrasRouter.post('/admin/reverify/:id', reverify, ...auth, requireRole(...RECORDS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { approve, reason } = parse(z.object({ approve: z.boolean(), reason: z.string().trim().max(300).optional() }), req.body);
  const p = check(await db.from('profiles').select('reverify_proof_path').eq('id', id).maybeSingle()) as { reverify_proof_path: string | null } | null;
  if (!p) throw notFound();
  // The proof is deleted either way (keep only what is needed).
  await removeFiles(BUCKET_ID_DOCS, [p.reverify_proof_path]);
  check(await db.from('profiles').update({ reverify_proof_path: null, reverify_submitted_at: null, ...(approve ? { proof_of_address_date: todayIso() } : {}) }).eq('id', id));
  await notify(id, 'notice', approve ? 'Address confirmed' : 'Please upload proof of address again', approve ? 'Thank you. Your address is confirmed.' : (reason ?? 'The photo could not be accepted.'), null);
  await audit(req, approve ? 'reverify.approved' : 'reverify.rejected', { type: 'profile', id }, { reason });
  res.json({ ok: true });
});

/** Reminder in the daily job: tell residents whose proof is old (once a month at most). */
export async function reverifyReminders(): Promise<number> {
  if (!(await isEnabled('reverification'))) return 0;
  const cutoff = await reverifyCutoff();
  if (!cutoff || new Date().getDate() !== 1) return 0;
  const rows = check(await db.from('profiles').select('id').eq('status', 'verified').is('reverify_submitted_at', null).or(`proof_of_address_date.is.null,proof_of_address_date.lt.${cutoff}`).limit(5000)) as { id: string }[];
  await notifyMany(rows.map((r) => r.id), 'notice', 'Please confirm your address', 'Upload a new proof of address in Settings so your account stays verified.', null);
  return rows.length;
}
