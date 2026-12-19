import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../supabase.js';
import { EMERGENCY, hasRole, optionalAuth, RECORDS, requireAuth, requireProfile, requireRole, type RoleName } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { ageOn, todayIso } from '../lib/age.js';
import { isoDate, parse } from '../lib/validate.js';
import { audit, notify, notifyMany } from '../lib/audit.js';
import { removeFiles, saveFile } from '../lib/files.js';
import { csv, usersWithRole } from '../lib/staff.js';
import { requireFeature } from '../lib/features.js';

/**
 * More tools: appointments for every office, lost and found, session
 * minutes, equipment log, monthly reports, disaster preparedness list,
 * project comments and budget versus actual spending.
 */
export const toolsRouter = Router();
const PUBLIC = 'public-docs';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const lfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 4 } });
const idParam = z.object({ id: z.uuid() });
const auth = [requireAuth, requireProfile];
const blank = (v: unknown) => (v === '' || v === null ? undefined : v);

function publicUrl(path: string | null) {
  return path ? db.storage.from(PUBLIC).getPublicUrl(path).data.publicUrl : null;
}

function isVerified(req: Request) {
  return req.auth?.profile?.status === 'verified';
}

async function staffIds(...roles: RoleName[]) {
  const lists = await Promise.all(roles.map((r) => usersWithRole(r)));
  return [...new Set(lists.flat())];
}

/** Supabase returns at most 1000 rows a call; this reads every page. */
async function readAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function monthRange(year: number, month: number) {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  return { start, next, startTs: `${start}T00:00:00+08:00`, nextTs: `${next}T00:00:00+08:00` };
}

// =====================================================================
// 1. Appointments for every office
// =====================================================================
const appts = requireFeature('appointments');
const OFFICES = ['health', 'barangay', 'lupon', 'treasurer', 'sk'] as const;
type ApptOffice = (typeof OFFICES)[number];
const OFFICE_ROLES: Record<ApptOffice, RoleName[]> = {
  health: ['barangay_admin', 'health_admin'],
  barangay: RECORDS,
  lupon: RECORDS,
  treasurer: ['barangay_admin', 'treasurer'],
  sk: ['barangay_admin', 'sk_admin'],
};
const OFFICE_NAME: Record<ApptOffice, string> = {
  health: 'Health Center',
  barangay: 'Barangay Hall',
  lupon: 'Lupon Tagapamayapa',
  treasurer: "Treasurer's desk",
  sk: 'SK office',
};
type ApptSlot = { id: string; office: ApptOffice; service: string; slot_date: string; start_time: string; end_time: string; capacity: number; location: string | null };

function canManageAppts(req: Request, office: ApptOffice) {
  return hasRole(req, ...OFFICE_ROLES[office]);
}

toolsRouter.get('/appointments', appts, ...auth, async (req, res) => {
  const { office } = parse(z.object({ office: z.enum(OFFICES).optional() }), req.query);
  let q = db.from('appointment_slots').select('*').gte('slot_date', todayIso()).order('slot_date').order('start_time').limit(400);
  if (office) q = q.eq('office', office);
  const slots = check(await q) as ApptSlot[];
  const ids = slots.map((s) => s.id);
  const booked = ids.length ? (check(await db.from('appointments').select('slot_id, user_id').in('slot_id', ids).eq('status', 'booked')) as { slot_id: string; user_id: string }[]) : [];
  const mine = check(
    await db
      .from('appointments')
      .select('id, slot_id, status, reason, created_at, appointment_slots(office, service, slot_date, start_time, end_time, location)')
      .eq('user_id', req.auth!.userId)
      .order('created_at', { ascending: false })
      .limit(30),
  );
  res.json({
    slots: slots.map((s) => ({ ...s, taken: booked.filter((b) => b.slot_id === s.id).length, mine: booked.some((b) => b.slot_id === s.id && b.user_id === req.auth!.userId) })),
    my_appointments: mine,
    can_manage: OFFICES.filter((o) => canManageAppts(req, o)),
  });
});

toolsRouter.post('/appointments/slots/:id/book', appts, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().max(200).optional() }), req.body);
  if (!isVerified(req)) throw forbidden('Booking opens once your account is verified.');
  const slot = check(await db.from('appointment_slots').select('*').eq('id', id).maybeSingle()) as ApptSlot | null;
  if (!slot || slot.slot_date < todayIso()) throw notFound('That time is no longer open.');
  const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('slot_id', id).eq('status', 'booked');
  if ((count ?? 0) >= slot.capacity) throw conflict('This time is full. Pick another time.');
  // One booking per person per office per day keeps slots fair.
  const sameDay = check(await db.from('appointment_slots').select('id').eq('office', slot.office).eq('slot_date', slot.slot_date)) as { id: string }[];
  const dup = check(await db.from('appointments').select('id, slot_id').eq('user_id', req.auth!.userId).eq('status', 'booked').in('slot_id', sameDay.map((s) => s.id))) as { slot_id: string }[];
  if (dup.some((d) => d.slot_id !== id)) throw conflict('You already have a booking with this office that day. Cancel it first to pick another time.');
  const { error } = await db.from('appointments').upsert({ slot_id: id, user_id: req.auth!.userId, reason: reason || null, status: 'booked' }, { onConflict: 'slot_id,user_id' });
  if (error) throw error;
  await notify(req.auth!.userId, 'appointment', 'Appointment booked', `${slot.service} at the ${OFFICE_NAME[slot.office]}, ${slot.slot_date} ${slot.start_time}–${slot.end_time}.`, id);
  res.status(201).json({ ok: true });
});

toolsRouter.post('/appointments/:id/cancel', appts, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const a = check(await db.from('appointments').select('user_id, status').eq('id', id).maybeSingle()) as { user_id: string; status: string } | null;
  if (!a || a.user_id !== req.auth!.userId) throw notFound();
  if (a.status !== 'booked') throw conflict('This appointment is already closed.');
  check(await db.from('appointments').update({ status: 'cancelled' }).eq('id', id));
  res.json({ ok: true });
});

toolsRouter.get('/manage/appointments', appts, ...auth, async (req, res) => {
  const { office, date } = parse(z.object({ office: z.enum(OFFICES), date: isoDate.optional() }), req.query);
  if (!canManageAppts(req, office)) throw forbidden();
  const day = date ?? todayIso();
  const slots = check(await db.from('appointment_slots').select('*').eq('office', office).eq('slot_date', day).order('start_time')) as ApptSlot[];
  const ids = slots.map((s) => s.id);
  const list = ids.length
    ? (check(await db.from('appointments').select('id, slot_id, status, reason, profiles!appointments_user_id_fkey(full_name, phone)').in('slot_id', ids).neq('status', 'cancelled')) as unknown as { slot_id: string }[])
    : [];
  const upcoming = check(await db.from('appointment_slots').select('slot_date').eq('office', office).gte('slot_date', todayIso()).order('slot_date').limit(500)) as { slot_date: string }[];
  res.json({ date: day, slots: slots.map((s) => ({ ...s, appointments: list.filter((a) => a.slot_id === s.id) })), days_with_slots: [...new Set(upcoming.map((u) => u.slot_date))] });
});

toolsRouter.post('/manage/appointments/slots', appts, ...auth, async (req, res) => {
  const input = parse(
    z.object({
      office: z.enum(OFFICES),
      service: z.string().trim().min(2).max(120),
      location: z.preprocess(blank, z.string().trim().max(120).optional()),
      dates: z.array(isoDate).min(1).max(31),
      times: z.array(z.object({ start_time: z.string().trim().min(1).max(20), end_time: z.string().trim().min(1).max(20) })).min(1).max(40),
      capacity: z.number().int().min(1).max(200),
    }),
    req.body,
  );
  if (!canManageAppts(req, input.office)) throw forbidden();
  if (input.dates.some((d) => d < todayIso())) throw badRequest('Pick today or a later date.');
  const rows = input.dates.flatMap((d) => input.times.map((t) => ({ office: input.office, service: input.service, location: input.location ?? null, slot_date: d, capacity: input.capacity, created_by: req.auth!.userId, ...t })));
  check(await db.from('appointment_slots').insert(rows));
  await audit(req, 'appointments.slots_added', { type: 'appointment_slots', id: null }, { office: input.office, count: rows.length });
  res.status(201).json({ ok: true, count: rows.length });
});

toolsRouter.delete('/manage/appointments/slots/:id', appts, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const slot = check(await db.from('appointment_slots').select('*').eq('id', id).maybeSingle()) as ApptSlot | null;
  if (!slot) throw notFound();
  if (!canManageAppts(req, slot.office)) throw forbidden();
  const booked = check(await db.from('appointments').select('user_id').eq('slot_id', id).eq('status', 'booked')) as { user_id: string }[];
  check(await db.from('appointment_slots').delete().eq('id', id));
  await notifyMany(booked.map((b) => b.user_id), 'appointment', 'Appointment cancelled', `The ${OFFICE_NAME[slot.office]} cancelled ${slot.service} on ${slot.slot_date} ${slot.start_time}. Please book another time.`, null);
  res.json({ ok: true });
});

toolsRouter.post('/manage/appointments/:id', appts, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { status } = parse(z.object({ status: z.enum(['attended', 'no_show', 'booked']) }), req.body);
  const a = check(await db.from('appointments').select('id, appointment_slots(office)').eq('id', id).maybeSingle()) as unknown as { appointment_slots: { office: ApptOffice } | null } | null;
  if (!a?.appointment_slots || !canManageAppts(req, a.appointment_slots.office)) throw notFound();
  check(await db.from('appointments').update({ status }).eq('id', id));
  res.json({ ok: true });
});

// =====================================================================
// 2. Lost and found board
// =====================================================================
const lostFound = requireFeature('lost_found');
type LostFound = {
  id: string;
  user_id: string;
  kind: 'lost' | 'found';
  category: string;
  title: string;
  description: string;
  location: string | null;
  happened_on: string | null;
  photo_path: string | null;
  photos?: { path: string; similar: boolean }[] | null;
  contact_note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'resolved';
  review_note: string | null;
  created_at: string;
  resolved_at: string | null;
};
const lfReviewer = (req: Request) => hasRole(req, ...RECORDS);

// ---- Possible matches: a lost post is compared with found posts (and the other way round).
// Same kind of thing, shared words in the title/details/place, and dates close together.
const LF_STOP = new Set(
  'a an the and or of in on at to for with my our is was are near by from it its this that sa ng na ang mga si ni kay may ko ako akin aking at ay po yung iyong niya nila namin natin malapit lang din rin pa ba kung para nawala napulot nawawala lost found item dito doon'.split(' '),
);
// Different words for the same thing, English and Filipino, so "itim na pitaka" meets "black wallet".
const LF_SAME: Record<string, string> = Object.fromEntries(
  [
    'black itim', 'white puti puting', 'red pula pulang', 'blue asul bughaw', 'green berde luntian', 'yellow dilaw', 'brown kayumanggi kayumangging tsokolate', 'gray grey abo', 'pink rosas', 'gold ginto gintong', 'silver pilak',
    'phone cellphone cellphones selpon telepono mobile smartphone', 'wallet pitaka purse kalupi', 'dog aso asong tuta puppy', 'cat pusa pusang kuting kitten', 'bag bags backpack', 'key keys susi', 'umbrella payong', 'glasses salamin eyeglasses', 'watch relo', 'shoe shoes sapatos', 'slipper slippers tsinelas', 'ring singsing', 'necklace kuwintas kwintas', 'motorcycle motor motorsiklo', 'bicycle bike bisikleta', 'license lisensya', 'chicken manok', 'goat kambing', 'money pera',
  ].flatMap((line) => {
    const [main, ...others] = line.split(' ');
    return others.map((o) => [o, main!]);
  }),
);
const LF_COLORS = new Set('black white red blue green yellow brown gray pink gold silver'.split(' '));
const lfWords = (s: string) =>
  new Set(
    s
      .toLowerCase()
      // "Purok 3" is one place; "purok" alone says nothing.
      .replace(/\bpurok\s*(\d+)/g, 'purok$1')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && w !== 'purok' && !LF_STOP.has(w))
      .map((w) => LF_SAME[w] ?? (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)),
  );
function lfScore(a: LostFound, b: LostFound) {
  if (a.kind === b.kind) return 0;
  if (a.category !== b.category && a.category !== 'other' && b.category !== 'other') return 0;
  const lost = a.kind === 'lost' ? a : b;
  const found = a.kind === 'lost' ? b : a;
  const dayLost = Date.parse(lost.happened_on ?? lost.created_at);
  const dayFound = Date.parse(found.happened_on ?? found.created_at);
  // Something cannot be found long before it was lost; allow a few days for wrong dates.
  if (dayFound < dayLost - 3 * 86400000) return 0;
  const gapDays = Math.abs(dayFound - dayLost) / 86400000;
  if (gapDays > 90) return 0;
  const wa = lfWords(`${a.title} ${a.title} ${a.description}`);
  const wb = lfWords(`${b.title} ${b.title} ${b.description}`);
  let shared = 0;
  let naming = 0;
  for (const w of wa) {
    if (!wb.has(w)) continue;
    shared++;
    if (!LF_COLORS.has(w)) naming++;
  }
  const la = lfWords(a.location ?? '');
  const lb = lfWords(b.location ?? '');
  let place = 0;
  for (const w of la) if (lb.has(w)) place++;
  let score = shared * 3 + Math.min(place, 2) * 2 + (a.category === b.category ? 2 : 0);
  score += gapDays <= 3 ? 2 : gapDays <= 14 ? 1 : 0;
  // A shared color or place alone is not enough; they must also name the same thing.
  return naming === 0 ? 0 : score;

}
function lfMatches(post: LostFound, pool: LostFound[], max = 4) {
  return pool
    .filter((p) => p.id !== post.id && p.status === 'approved')
    .map((p) => ({ p, s: lfScore(post, p) }))
    .filter((x) => x.s >= 5)
    .sort((x, y) => y.s - x.s)
    .slice(0, max)
    .map((x) => x.p.id);
}
/** All photos of a post: the older single photo first, then the newer list. */
const lfPhotos = (p: LostFound) => [...(p.photo_path ? [{ path: p.photo_path, similar: false }] : []), ...(Array.isArray(p.photos) ? p.photos : [])];
const presentLf = ({ photo_path: _p, photos: _ps, user_id: _u, ...p }: LostFound, extra: Record<string, unknown> = {}) => {
  const photos = lfPhotos({ ...p, photo_path: _p, photos: _ps, user_id: _u } as LostFound).map((x) => ({ url: publicUrl(x.path), similar: !!x.similar }));
  return { ...p, photos, photo_url: photos[0]?.url ?? null, ...extra };
};

toolsRouter.get('/lost-found', lostFound, optionalAuth, async (req, res) => {
  const { kind, category } = parse(z.object({ kind: z.enum(['lost', 'found']).optional(), category: z.string().max(20).optional() }), req.query);
  let q = db.from('lost_found_posts').select('*').in('status', ['approved', 'resolved']).order('created_at', { ascending: false }).limit(200);
  if (kind) q = q.eq('kind', kind);
  if (category) q = q.eq('category', category);
  const rows = check(await q) as LostFound[];
  const mine = req.auth ? (check(await db.from('lost_found_posts').select('*').eq('user_id', req.auth.userId).order('created_at', { ascending: false }).limit(30)) as LostFound[]) : [];
  // Matches are looked for among every open post, not only the ones on the current filter.
  const pool = kind || category ? (check(await db.from('lost_found_posts').select('*').eq('status', 'approved').limit(300)) as LostFound[]) : rows;
  const withMatches = (r: LostFound) => (r.status === 'approved' || r.status === 'pending' ? lfMatches(r, pool) : []);
  const matchIds = new Set([...rows, ...mine].flatMap(withMatches));
  // Resolved posts stay up for 14 days so people see the good news, then drop off.
  const cutoff = Date.now() - 14 * 86400000;
  res.json({
    posts: rows.filter((r) => r.status === 'approved' || (r.resolved_at && Date.parse(r.resolved_at) > cutoff)).map((r) => presentLf(r, { mine: r.user_id === req.auth?.userId, match_ids: withMatches(r) })),
    mine: mine.map((r) => presentLf(r, { match_ids: withMatches(r) })),
    // Every post that is named as a match, so the page can show it even if it is filtered out.
    match_posts: pool.filter((p) => matchIds.has(p.id)).map((p) => presentLf(p, { mine: p.user_id === req.auth?.userId })),
    can_review: lfReviewer(req),
  });
});

const lfSchema = z.object({
  kind: z.enum(['lost', 'found']),
  category: z.enum(['item', 'pet', 'id_card', 'document', 'other']).default('item'),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(1500).default(''),
  location: z.preprocess(blank, z.string().trim().max(160).optional()),
  happened_on: z.preprocess(blank, isoDate.optional()),
  contact_note: z.preprocess(blank, z.string().trim().max(200).optional()),
});

toolsRouter.post('/lost-found', lostFound, ...auth, lfUpload.array('photos', 4), async (req, res) => {
  if (!isVerified(req)) throw forbidden('Posting opens once your account is verified.');
  const input = parse(lfSchema, req.body);
  const open = (check(await db.from('lost_found_posts').select('id').eq('user_id', req.auth!.userId).in('status', ['pending', 'approved'])) as { id: string }[]).length;
  if (open >= 5) throw conflict('You already have 5 open posts. Mark one as found or returned first.');
  // "similar" lists, in the same order as the photos, which ones only look like the item.
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const similar = String(req.body.similar ?? '').split(',');
  const photos: { path: string; similar: boolean }[] = [];
  for (const [i, f] of files.entries()) {
    const s = await saveFile(PUBLIC, `lost-found/${req.auth!.userId}`, f, { label: `Photo ${i + 1}` });
    photos.push({ path: s.path, similar: similar[i] === '1' });
  }
  const row = check(
    await db
      .from('lost_found_posts')
      .insert({ ...input, location: input.location ?? null, happened_on: input.happened_on ?? null, contact_note: input.contact_note ?? null, photo_path: null, ...(photos.length ? { photos } : {}), user_id: req.auth!.userId })
      .select('id')
      .single(),
  ) as { id: string };
  await notifyMany(await staffIds('barangay_admin', 'secretary'), 'lost_found', 'New lost and found post to check', input.title, row.id);
  res.status(201).json(row);
});

toolsRouter.post('/lost-found/:id/resolve', lostFound, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const p = check(await db.from('lost_found_posts').select('*').eq('id', id).maybeSingle()) as LostFound | null;
  if (!p || (p.user_id !== req.auth!.userId && !lfReviewer(req))) throw notFound();
  check(await db.from('lost_found_posts').update({ status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', id));
  res.json({ ok: true });
});

toolsRouter.delete('/lost-found/:id', lostFound, ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const p = check(await db.from('lost_found_posts').select('*').eq('id', id).maybeSingle()) as LostFound | null;
  if (!p || (p.user_id !== req.auth!.userId && !lfReviewer(req))) throw notFound();
  const paths = lfPhotos(p).map((x) => x.path);
  if (paths.length) await removeFiles(PUBLIC, paths);

  check(await db.from('lost_found_posts').delete().eq('id', id));
  if (p.user_id !== req.auth!.userId) await audit(req, 'lost_found.removed', { type: 'lost_found', id }, { title: p.title });
  res.json({ ok: true });
});

toolsRouter.get('/manage/lost-found', lostFound, ...auth, async (req, res) => {
  if (!lfReviewer(req)) throw forbidden();
  const rows = check(await db.from('lost_found_posts').select('*, profiles!lost_found_posts_user_id_fkey(full_name, phone)').eq('status', 'pending').order('created_at')) as unknown as (LostFound & { profiles: { full_name: string; phone: string | null } | null })[];
  const pool = check(await db.from('lost_found_posts').select('*').eq('status', 'approved').limit(300)) as LostFound[];
  res.json(rows.map(({ profiles, ...r }) => presentLf(r, { poster: profiles, matches: lfMatches(r as LostFound, pool, 3).map((id) => presentLf(pool.find((p) => p.id === id)!)) })));
});

toolsRouter.post('/manage/lost-found/:id/review', lostFound, ...auth, async (req, res) => {
  if (!lfReviewer(req)) throw forbidden();
  const { id } = parse(idParam, req.params);
  const { approve, note } = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() }), req.body);
  if (!approve && !note) throw badRequest('Tell the resident why it was not posted.');
  const p = check(await db.from('lost_found_posts').select('*').eq('id', id).maybeSingle()) as LostFound | null;
  if (!p || p.status !== 'pending') throw notFound();
  check(await db.from('lost_found_posts').update({ status: approve ? 'approved' : 'rejected', review_note: note || null, reviewed_by: req.auth!.userId, reviewed_at: new Date().toISOString() }).eq('id', id));
  await notify(p.user_id, 'lost_found', approve ? 'Your lost and found post is up' : 'Your lost and found post was not posted', approve ? p.title : `${p.title}: ${note}`, id);
  if (approve) {
    // Tell both sides when the new post looks like one already on the board.
    const pool = check(await db.from('lost_found_posts').select('*').eq('status', 'approved').neq('id', id).limit(300)) as LostFound[];
    const hits = lfMatches(p, pool, 4).map((mid) => pool.find((x) => x.id === mid)!);
    if (hits.length) {
      await notify(p.user_id, 'lost_found', p.kind === 'lost' ? 'Someone may have found your item' : 'This may belong to someone who posted', `${hits.length} possible match(es) for "${p.title}". Open Lost and found to look.`, id);
      for (const h of hits) {
        if (h.user_id === p.user_id) continue;
        await notify(h.user_id, 'lost_found', h.kind === 'lost' ? 'Someone may have found your item' : 'The owner may have posted', `"${p.title}" may match your post "${h.title}". Open Lost and found to look.`, h.id);
      }
    }
  }

  await audit(req, approve ? 'lost_found.approved' : 'lost_found.rejected', { type: 'lost_found', id }, {});
  res.json({ ok: true });
});

// =====================================================================
// 3. Feedback: averages for each office
// =====================================================================
toolsRouter.get('/manage/feedback/offices', ...auth, requireRole(...RECORDS), async (_req, res) => {
  const rows = check(await db.from('service_feedback').select('id, target_type, target_id, rating, office_id, created_at').order('created_at', { ascending: false }).limit(3000)) as {
    id: string;
    target_type: 'request' | 'report';
    target_id: string;
    rating: number;
    office_id: string | null;
    created_at: string;
  }[];
  // Older ratings were saved before the office was remembered; look it up once and keep it.
  const missing = rows.filter((r) => !r.office_id);
  if (missing.length) {
    const reqIds = missing.filter((r) => r.target_type === 'request').map((r) => r.target_id);
    const repIds = missing.filter((r) => r.target_type === 'report').map((r) => r.target_id);
    const reqs = reqIds.length ? (check(await db.from('document_requests').select('id, request_types(handled_by_office_id)').in('id', reqIds)) as unknown as { id: string; request_types: { handled_by_office_id: string } | null }[]) : [];
    const reps = repIds.length ? (check(await db.from('resident_reports').select('id, assigned_office_id').in('id', repIds)) as { id: string; assigned_office_id: string | null }[]) : [];
    for (const r of missing) {
      const office = r.target_type === 'request' ? reqs.find((x) => x.id === r.target_id)?.request_types?.handled_by_office_id : reps.find((x) => x.id === r.target_id)?.assigned_office_id;
      if (office) {
        r.office_id = office;
        await db.from('service_feedback').update({ office_id: office }).eq('id', r.id);
      }
    }
  }
  const offices = check(await db.from('offices').select('id, name').order('sort_order')) as { id: string; name: string }[];
  const since = Date.now() - 30 * 86400000;
  res.json(
    offices
      .map((o) => {
        const mine = rows.filter((r) => r.office_id === o.id);
        const recent = mine.filter((r) => Date.parse(r.created_at) > since);
        const avg = (list: typeof mine) => (list.length ? Math.round((list.reduce((a, b) => a + b.rating, 0) / list.length) * 10) / 10 : null);
        return {
          office_id: o.id,
          office: o.name,
          count: mine.length,
          average: avg(mine),
          last_30_days: { count: recent.length, average: avg(recent) },
          stars: [1, 2, 3, 4, 5].map((n) => mine.filter((r) => r.rating === n).length),
        };
      })
      .filter((o) => o.count > 0),
  );
});

// =====================================================================
// 4. Session and assembly minutes
// =====================================================================
type Minutes = {
  id: string;
  office_id: string;
  title: string;
  kind: string;
  assembly_date: string;
  venue: string | null;
  agenda: string | null;
  minutes: string | null;
  officials_present: string[];
  officials_absent: string[];
  resolutions: { number: string; title: string }[];
  minutes_status: 'draft' | 'approved';
  approved_at: string | null;
  published: boolean;
};

toolsRouter.get('/minutes', async (_req, res) => {
  const rows = check(
    await db
      .from('assemblies')
      .select('id, title, kind, assembly_date, venue, agenda, minutes, officials_present, officials_absent, resolutions, approved_at, offices(name)')
      .eq('published', true)
      .eq('minutes_status', 'approved')
      .order('assembly_date', { ascending: false })
      .limit(100),
  );
  res.json(rows);
});

toolsRouter.get('/manage/minutes', ...auth, requireRole(...RECORDS), async (_req, res) => {
  const rows = check(await db.from('assemblies').select('*, offices(name)').order('assembly_date', { ascending: false }).limit(100)) as Minutes[];
  const ids = rows.map((r) => r.id);
  const att = ids.length ? (check(await db.from('assembly_attendance').select('assembly_id').in('assembly_id', ids)) as { assembly_id: string }[]) : [];
  res.json(rows.map((r) => ({ ...r, attendees: att.filter((a) => a.assembly_id === r.id).length })));
});

const minutesSchema = z.object({
  title: z.string().trim().min(3).max(150),
  kind: z.enum(['barangay', 'kk', 'seminar', 'session', 'other']),
  assembly_date: isoDate,
  venue: z.preprocess(blank, z.string().trim().max(200).optional()),
  agenda: z.string().trim().max(5000).default(''),
  minutes: z.string().trim().max(20000).default(''),
  officials_present: z.array(z.string().trim().min(2).max(120)).max(40).default([]),
  officials_absent: z.array(z.string().trim().min(2).max(120)).max(40).default([]),
  resolutions: z.array(z.object({ number: z.string().trim().min(1).max(40), title: z.string().trim().min(3).max(300) })).max(50).default([]),
});

toolsRouter.post('/manage/minutes', ...auth, requireRole(...RECORDS), async (req, res) => {
  const input = parse(minutesSchema, req.body);
  const office = check(await db.from('offices').select('id').eq('slug', 'barangay').single()) as { id: string };
  const row = check(await db.from('assemblies').insert({ ...input, venue: input.venue ?? null, agenda: input.agenda || null, minutes: input.minutes || null, office_id: office.id, created_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'minutes.created', { type: 'assembly', id: row.id }, { title: input.title });
  res.status(201).json(row);
});

toolsRouter.put('/manage/minutes/:id', ...auth, requireRole(...RECORDS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(minutesSchema, req.body);
  const old = check(await db.from('assemblies').select('minutes_status').eq('id', id).maybeSingle()) as { minutes_status: string } | null;
  if (!old) throw notFound();
  // Changing approved minutes sends them back to draft so they are approved again.
  check(await db.from('assemblies').update({ ...input, venue: input.venue ?? null, agenda: input.agenda || null, minutes: input.minutes || null, minutes_status: 'draft', approved_at: null, approved_by: null, published: false }).eq('id', id));
  await audit(req, 'minutes.updated', { type: 'assembly', id }, { was: old.minutes_status });
  res.json({ ok: true });
});

toolsRouter.post('/manage/minutes/:id/approve', ...auth, requireRole('barangay_admin'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { publish } = parse(z.object({ publish: z.boolean().default(true) }), req.body);
  const m = check(await db.from('assemblies').select('minutes').eq('id', id).maybeSingle()) as { minutes: string | null } | null;
  if (!m) throw notFound();
  if (!m.minutes) throw badRequest('Write the minutes first.');
  check(await db.from('assemblies').update({ minutes_status: 'approved', approved_by: req.auth!.userId, approved_at: new Date().toISOString(), published: publish }).eq('id', id));
  await audit(req, 'minutes.approved', { type: 'assembly', id }, { publish });
  res.json({ ok: true });
});

toolsRouter.post('/manage/minutes/:id/publish', ...auth, requireRole('barangay_admin'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { published } = parse(z.object({ published: z.boolean() }), req.body);
  const m = check(await db.from('assemblies').select('minutes_status').eq('id', id).maybeSingle()) as { minutes_status: string } | null;
  if (!m) throw notFound();
  if (published && m.minutes_status !== 'approved') throw badRequest('Approve the minutes first.');
  check(await db.from('assemblies').update({ published }).eq('id', id));
  await audit(req, published ? 'minutes.published' : 'minutes.unpublished', { type: 'assembly', id }, {});
  res.json({ ok: true });
});

// =====================================================================
// 5. Equipment and vehicle log
// =====================================================================
const equip = requireFeature('equipment');
const EQUIP_ROLES: RoleName[] = ['barangay_admin', 'secretary', 'treasurer'];
type Equipment = { id: string; name: string; category: string; quantity: number; payment_item_id: string | null; notes: string | null; is_active: boolean };
type Loan = { id: string; equipment_id: string; quantity: number; borrower_name: string; borrower_phone: string | null; purpose: string | null; borrowed_at: string; due_at: string; returned_at: string | null; return_condition: string | null; return_note: string | null };

toolsRouter.get('/manage/equipment', equip, ...auth, requireRole(...EQUIP_ROLES), async (_req, res) => {
  const [items, open, recent, charges] = await Promise.all([
    db.from('equipment').select('*').order('name'),
    db.from('equipment_loans').select('*').is('returned_at', null).order('due_at'),
    db.from('equipment_loans').select('*').not('returned_at', 'is', null).order('returned_at', { ascending: false }).limit(50),
    db.from('payment_items').select('id, name, amount, unit, requires_payment').eq('is_active', true).order('sort_order'),
  ]);
  const list = check(items) as Equipment[];
  const loans = check(open) as Loan[];
  const now = Date.now();
  res.json({
    items: list.map((e) => {
      const out = loans.filter((l) => l.equipment_id === e.id).reduce((a, b) => a + b.quantity, 0);
      return { ...e, out, available: Math.max(0, e.quantity - out) };
    }),
    open: loans.map((l) => ({ ...l, overdue: Date.parse(l.due_at) < now, item: list.find((e) => e.id === l.equipment_id)?.name ?? '' })),
    returned: (check(recent) as Loan[]).map((l) => ({ ...l, item: list.find((e) => e.id === l.equipment_id)?.name ?? '' })),
    charges: check(charges),
  });
});

const equipSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(['equipment', 'vehicle', 'furniture', 'tool', 'other']).default('equipment'),
  quantity: z.number().int().min(1).max(10000),
  payment_item_id: z.uuid().nullable().default(null),
  notes: z.preprocess(blank, z.string().trim().max(500).optional()),
  is_active: z.boolean().default(true),
});

toolsRouter.post('/manage/equipment', equip, ...auth, requireRole(...EQUIP_ROLES), async (req, res) => {
  const input = parse(equipSchema, req.body);
  const row = check(await db.from('equipment').insert({ ...input, notes: input.notes ?? null }).select('id').single()) as { id: string };
  await audit(req, 'equipment.added', { type: 'equipment', id: row.id }, { name: input.name });
  res.status(201).json(row);
});

toolsRouter.put('/manage/equipment/:id', equip, ...auth, requireRole(...EQUIP_ROLES), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(equipSchema, req.body);
  check(await db.from('equipment').update({ ...input, notes: input.notes ?? null }).eq('id', id));
  res.json({ ok: true });
});

toolsRouter.post('/manage/equipment/:id/lend', equip, ...auth, requireRole(...EQUIP_ROLES), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(
    z.object({
      quantity: z.number().int().min(1).max(10000),
      borrower_name: z.string().trim().min(2).max(120),
      borrower_phone: z.preprocess(blank, z.string().trim().max(30).optional()),
      purpose: z.preprocess(blank, z.string().trim().max(300).optional()),
      due_at: z.string().min(10).max(40),
    }),
    req.body,
  );
  const due = Date.parse(input.due_at);
  if (!Number.isFinite(due) || due < Date.now() - 60000) throw badRequest('Pick a return date and time that has not passed.');
  const e = check(await db.from('equipment').select('*').eq('id', id).maybeSingle()) as Equipment | null;
  if (!e || !e.is_active) throw notFound();
  const out = (check(await db.from('equipment_loans').select('quantity').eq('equipment_id', id).is('returned_at', null)) as { quantity: number }[]).reduce((a, b) => a + b.quantity, 0);
  if (out + input.quantity > e.quantity) throw conflict(`Only ${Math.max(0, e.quantity - out)} available right now.`);
  const row = check(
    await db
      .from('equipment_loans')
      .insert({ equipment_id: id, quantity: input.quantity, borrower_name: input.borrower_name, borrower_phone: input.borrower_phone ?? null, purpose: input.purpose ?? null, due_at: new Date(due).toISOString(), released_by: req.auth!.userId })
      .select('id')
      .single(),
  ) as { id: string };
  await audit(req, 'equipment.lent', { type: 'equipment_loan', id: row.id }, { item: e.name, quantity: input.quantity });
  res.status(201).json(row);
});

toolsRouter.post('/manage/equipment/loans/:id/return', equip, ...auth, requireRole(...EQUIP_ROLES), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(z.object({ condition: z.enum(['good', 'damaged', 'lost']), note: z.preprocess(blank, z.string().trim().max(500).optional()) }), req.body);
  if (input.condition !== 'good' && !input.note) throw badRequest('Say what happened to it.');
  const l = check(await db.from('equipment_loans').select('returned_at').eq('id', id).maybeSingle()) as { returned_at: string | null } | null;
  if (!l || l.returned_at) throw notFound();
  check(await db.from('equipment_loans').update({ returned_at: new Date().toISOString(), return_condition: input.condition, return_note: input.note ?? null, received_by: req.auth!.userId }).eq('id', id));
  await audit(req, 'equipment.returned', { type: 'equipment_loan', id }, { condition: input.condition });
  res.json({ ok: true });
});

// =====================================================================
// 6. Monthly reports for the municipality
// =====================================================================
const AGE_GROUPS: [string, number, number][] = [
  ['0-4', 0, 4],
  ['5-14', 5, 14],
  ['15-17', 15, 17],
  ['18-59', 18, 59],
  ['60 and over', 60, 200],
];

toolsRouter.get('/manage/monthly-report', ...auth, async (req, res) => {
  const { kind, year, month, format } = parse(
    z.object({
      kind: z.enum(['population', 'documents', 'blotter']),
      year: z.coerce.number().int().min(2000).max(2100),
      month: z.coerce.number().int().min(1).max(12),
      format: z.enum(['json', 'csv']).default('json'),
    }),
    req.query,
  );
  const allowed = kind === 'documents' ? hasRole(req, ...RECORDS, 'treasurer') : hasRole(req, ...RECORDS);
  if (!allowed) throw forbidden();
  const { start, next, startTs, nextTs } = monthRange(year, month);
  const monthName = new Date(`${start}T00:00:00`).toLocaleString('en-PH', { month: 'long' });
  const settings = check(await db.from('barangay_settings').select('barangay_name, municipality, province').limit(1).maybeSingle()) as { barangay_name: string; municipality: string | null; province: string | null } | null;
  let title = '';
  let tables: { heading: string; columns: string[]; rows: (string | number)[][] }[] = [];

  if (kind === 'population') {
    title = 'Population report';
    const [people, puroks] = await Promise.all([
      readAll<{ purok_id: string | null; sex: string | null; birthdate: string; status: string; status_date: string | null; created_at: string; is_pwd: boolean; is_solo_parent: boolean; is_voter: boolean }>((a, b) =>
        db.from('residents').select('purok_id, sex, birthdate, status, status_date, created_at, is_pwd, is_solo_parent, is_voter').range(a, b),
      ),
      db.from('puroks').select('id, name').order('name'),
    ]);
    const asOf = new Date(`${next}T00:00:00+08:00`);
    asOf.setDate(asOf.getDate() - 1);
    const active = people.filter((p) => p.status === 'active' && p.created_at < nextTs);
    const purokList = check(puroks) as { id: string; name: string }[];
    const count = (list: typeof active, f: (p: (typeof active)[number]) => boolean) => list.filter(f).length;
    tables = [
      {
        heading: `Residents by purok, as of the end of ${monthName} ${year}`,
        columns: ['Purok', 'Male', 'Female', 'Total'],
        rows: [
          ...[...purokList, { id: null as unknown as string, name: 'No purok recorded' }].map((pk) => {
            const list = active.filter((p) => (p.purok_id ?? null) === (pk.id ?? null));
            return [pk.name, count(list, (p) => p.sex === 'male'), count(list, (p) => p.sex === 'female'), list.length];
          }).filter((r) => Number(r[3]) > 0),
          ['TOTAL', count(active, (p) => p.sex === 'male'), count(active, (p) => p.sex === 'female'), active.length],
        ],
      },
      {
        heading: 'Residents by age group',
        columns: ['Age group', 'Male', 'Female', 'Total'],
        rows: AGE_GROUPS.map(([label, lo, hi]) => {
          const list = active.filter((p) => {
            const age = ageOn(p.birthdate, asOf);
            return age >= lo && age <= hi;
          });
          return [label, count(list, (p) => p.sex === 'male'), count(list, (p) => p.sex === 'female'), list.length];
        }),
      },
      {
        heading: 'Special groups',
        columns: ['Group', 'Count'],
        rows: [
          ['Senior citizens (60+)', count(active, (p) => ageOn(p.birthdate, asOf) >= 60)],
          ['Persons with disability (PWD)', count(active, (p) => p.is_pwd)],
          ['Solo parents', count(active, (p) => p.is_solo_parent)],
          ['Registered voters', count(active, (p) => p.is_voter)],
        ],
      },
      {
        heading: `Changes during ${monthName} ${year}`,
        columns: ['Change', 'Count'],
        rows: [
          ['Newly added to the list', count(people as typeof active, (p) => p.created_at >= startTs && p.created_at < nextTs)],
          ['Died', count(people as typeof active, (p) => p.status === 'deceased' && !!p.status_date && p.status_date >= start && p.status_date < next)],
          ['Moved out', count(people as typeof active, (p) => p.status === 'moved_out' && !!p.status_date && p.status_date >= start && p.status_date < next)],
        ],
      },
    ];
  } else if (kind === 'documents') {
    title = 'Documents released';
    const rows = await readAll<{ status: string; fee: number | null; released_at: string | null; updated_at: string; request_types: { name: string } | null }>((a, b) =>
      db.from('document_requests').select('status, fee, released_at, updated_at, request_types(name)').or(`and(released_at.gte.${startTs},released_at.lt.${nextTs}),and(status.eq.denied,updated_at.gte.${startTs},updated_at.lt.${nextTs})`).range(a, b) as never,
    );
    const released = rows.filter((r) => r.released_at);
    const names = [...new Set(rows.map((r) => r.request_types?.name ?? 'Other'))].sort();
    const peso = (n: number) => Math.round(n * 100) / 100;
    tables = [
      {
        heading: `Documents released in ${monthName} ${year}`,
        columns: ['Document', 'Released', 'Denied', 'Fees collected (PHP)'],
        rows: [
          ...names.map((n) => {
            const mine = rows.filter((r) => (r.request_types?.name ?? 'Other') === n);
            const rel = mine.filter((r) => r.released_at);
            return [n, rel.length, mine.filter((r) => r.status === 'denied').length, peso(rel.reduce((a, b) => a + Number(b.fee ?? 0), 0))];
          }),
          ['TOTAL', released.length, rows.filter((r) => r.status === 'denied').length, peso(released.reduce((a, b) => a + Number(b.fee ?? 0), 0))],
        ],
      },
    ];
  } else {
    title = 'Blotter and reports summary';
    const rows = await readAll<{ category: string; status: string }>((a, b) => db.from('resident_reports').select('category, status').gte('created_at', startTs).lt('created_at', nextTs).range(a, b));
    const STATUS = ['submitted', 'received', 'assigned', 'in_progress', 'resolved', 'closed', 'rejected'];
    const label: Record<string, string> = { submitted: 'New', received: 'Received', assigned: 'Assigned', in_progress: 'Being handled', resolved: 'Settled / fixed', closed: 'Closed', rejected: 'Not accepted' };
    const cats = [...new Set(rows.map((r) => r.category))].sort((a, b) => (a === 'blotter' ? -1 : b === 'blotter' ? 1 : a.localeCompare(b)));
    tables = [
      {
        heading: `Blotter and mediation cases filed in ${monthName} ${year}`,
        columns: ['Status', 'Blotter', 'Mediation'],
        rows: STATUS.map((s) => [label[s] ?? s, rows.filter((r) => r.category === 'blotter' && r.status === s).length, rows.filter((r) => r.category === 'mediation' && r.status === s).length]).concat([
          ['TOTAL', rows.filter((r) => r.category === 'blotter').length, rows.filter((r) => r.category === 'mediation').length],
        ]),
      },
      {
        heading: 'All reports by kind',
        columns: ['Kind', 'Filed', 'Settled or fixed', 'Still open'],
        rows: cats.map((c) => {
          const mine = rows.filter((r) => r.category === c);
          return [c.replace(/_/g, ' '), mine.length, mine.filter((r) => ['resolved', 'closed'].includes(r.status)).length, mine.filter((r) => !['resolved', 'closed', 'rejected'].includes(r.status)).length];
        }),
      },
    ];
  }

  await audit(req, 'monthly_report.viewed', { type: 'monthly_report', id: null }, { kind, year, month, format });
  const header = { barangay: settings?.barangay_name ?? 'Barangay', municipality: settings?.municipality ?? null, province: settings?.province ?? null, title, period: `${monthName} ${year}` };
  if (format === 'csv') {
    const lines: (string | number | null)[][] = [[header.barangay, header.municipality, header.province], [header.title, header.period], []];
    for (const t of tables) lines.push([t.heading], t.columns, ...t.rows, []);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${kind}-${year}-${String(month).padStart(2, '0')}.csv"`);
    res.send(`﻿${csv(lines)}`);
    return;
  }
  res.json({ ...header, tables });
});

// =====================================================================
// 7. Disaster preparedness list (emergency team only; every view is logged)
// =====================================================================
toolsRouter.get('/manage/preparedness', ...auth, requireRole(...EMERGENCY, 'secretary'), async (req, res) => {
  const { purok_id, format } = parse(z.object({ purok_id: z.uuid().optional(), format: z.enum(['json', 'csv']).default('json') }), req.query);
  const [people, puroks] = await Promise.all([
    readAll<{ id: string; last_name: string; first_name: string; middle_name: string | null; suffix: string | null; birthdate: string; sex: string | null; purok_id: string | null; address: string | null; household_no: string | null; phone: string | null; is_pwd: boolean; is_pregnant: boolean; needs_evacuation_help: boolean }>((a, b) => {
      let q = db.from('residents').select('id, last_name, first_name, middle_name, suffix, birthdate, sex, purok_id, address, household_no, phone, is_pwd, is_pregnant, needs_evacuation_help').eq('status', 'active');
      if (purok_id) q = q.eq('purok_id', purok_id);
      return q.range(a, b);
    }),
    db.from('puroks').select('id, name').order('name'),
  ]);
  const purokList = check(puroks) as { id: string; name: string }[];
  const now = new Date();
  type Person = (typeof people)[number] & { age: number; needs: string[] };
  const tagged: Person[] = people.map((p) => {
    const age = ageOn(p.birthdate, now);
    const needs: string[] = [];
    if (p.needs_evacuation_help) needs.push('bedridden');
    if (p.is_pwd) needs.push('pwd');
    if (p.is_pregnant) needs.push('pregnant');
    if (age < 1) needs.push('infant');
    else if (age < 5) needs.push('young_child');
    if (age >= 60) needs.push('senior');
    return { ...p, age, needs };
  });
  // A household is the household number, or the address when there is none.
  const homes = new Map<string, Person[]>();
  for (const p of tagged) {
    const key = `${p.purok_id ?? '-'}|${(p.household_no || p.address || p.id).trim().toLowerCase()}`;
    homes.set(key, [...(homes.get(key) ?? []), p]);
  }
  const weight: Record<string, number> = { bedridden: 5, pwd: 4, pregnant: 4, infant: 4, senior: 3, young_child: 2 };
  const households = [...homes.values()]
    .filter((members) => members.some((m) => m.needs.length))
    .map((members) => {
      const priority = members.reduce((a, m) => a + m.needs.reduce((x, n) => x + (weight[n] ?? 1), 0), 0);
      const first = members[0]!;
      return {
        purok_id: first.purok_id,
        purok: purokList.find((x) => x.id === first.purok_id)?.name ?? 'No purok recorded',
        household_no: first.household_no,
        address: first.address,
        phone: members.find((m) => m.phone)?.phone ?? null,
        size: members.length,
        priority,
        members: members
          .filter((m) => m.needs.length)
          .map((m) => ({ name: [m.first_name, m.middle_name, m.last_name, m.suffix].filter(Boolean).join(' '), age: m.age, sex: m.sex, needs: m.needs })),
      };
    })
    .sort((a, b) => a.purok.localeCompare(b.purok) || b.priority - a.priority);
  const totals = { households: households.length, people: households.reduce((a, h) => a + h.members.length, 0) };
  const byNeed = ['bedridden', 'pwd', 'pregnant', 'infant', 'young_child', 'senior'].map((n) => ({ need: n, count: tagged.filter((p) => p.needs.includes(n)).length }));
  await audit(req, format === 'csv' ? 'preparedness.exported' : 'preparedness.viewed', { type: 'preparedness', id: null }, { purok_id: purok_id ?? null, households: totals.households });
  if (format === 'csv') {
    const NEED: Record<string, string> = { bedridden: 'Bedridden / needs carrying', pwd: 'PWD', pregnant: 'Pregnant', infant: 'Infant', young_child: 'Child under 5', senior: 'Senior' };
    const lines: (string | number | null)[][] = [['Disaster preparedness list'], ['Purok', 'Household no.', 'Address', 'Phone', 'People in home', 'Name', 'Age', 'Needs']];
    for (const h of households) for (const m of h.members) lines.push([h.purok, h.household_no, h.address, h.phone, h.size, m.name, m.age, m.needs.map((n) => NEED[n] ?? n).join(', ')]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="preparedness-list.csv"');
    res.send(`﻿${csv(lines)}`);
    return;
  }
  res.json({ puroks: purokList, totals, by_need: byNeed, households });
});

// =====================================================================
// 8. Project tracker: resident comments and problem reports
// =====================================================================
toolsRouter.get('/projects/:id/comments', requireFeature('projects'), optionalAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const staff = !!req.auth && hasRole(req, ...RECORDS);
  let q = db.from('project_comments').select('id, user_id, body, is_problem, hidden_at, created_at, profiles!project_comments_user_id_fkey(full_name)').eq('project_id', id).order('created_at', { ascending: false }).limit(200);
  if (!staff) q = q.is('hidden_at', null);
  const rows = check(await q) as unknown as { id: string; user_id: string; body: string; is_problem: boolean; hidden_at: string | null; created_at: string; profiles: { full_name: string } | null }[];
  // Only first names are shown publicly.
  res.json({
    comments: rows.map(({ profiles, user_id, ...c }) => ({ ...c, name: (profiles?.full_name ?? 'Resident').split(' ')[0], mine: user_id === req.auth?.userId })),
    can_comment: !!req.auth && isVerified(req),
    can_moderate: staff,
  });
});

toolsRouter.post('/projects/:id/comments', requireFeature('projects'), ...auth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  if (!isVerified(req)) throw forbidden('Commenting opens once your account is verified.');
  const input = parse(z.object({ body: z.string().trim().min(2).max(1000), is_problem: z.boolean().default(false) }), req.body);
  const p = check(await db.from('projects').select('title').eq('id', id).maybeSingle()) as { title: string } | null;
  if (!p) throw notFound();
  const recent = (check(await db.from('project_comments').select('id').eq('user_id', req.auth!.userId).gte('created_at', new Date(Date.now() - 3600000).toISOString())) as unknown[]).length;
  if (recent >= 10) throw conflict('Please wait a while before posting again.');
  check(await db.from('project_comments').insert({ project_id: id, user_id: req.auth!.userId, body: input.body, is_problem: input.is_problem }));
  if (input.is_problem) await notifyMany(await staffIds('barangay_admin', 'secretary'), 'project', 'A resident reported a problem with a project', `${p.title}: ${input.body.slice(0, 120)}`, id);
  res.status(201).json({ ok: true });
});

toolsRouter.post('/manage/project-comments/:id/hide', requireFeature('projects'), ...auth, requireRole(...RECORDS), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { hidden } = parse(z.object({ hidden: z.boolean() }), req.body);
  check(await db.from('project_comments').update(hidden ? { hidden_at: new Date().toISOString(), hidden_by: req.auth!.userId } : { hidden_at: null, hidden_by: null }).eq('id', id));
  await audit(req, hidden ? 'project_comment.hidden' : 'project_comment.shown', { type: 'project_comment', id }, {});
  res.json({ ok: true });
});

// =====================================================================
// 9. Budget versus actual spending (public)
// =====================================================================
toolsRouter.get('/budget', requireFeature('funds'), async (req, res) => {
  const { year } = parse(z.object({ year: z.coerce.number().int().min(2000).max(2100).default(new Date().getFullYear()) }), req.query);
  const [lines, entries] = await Promise.all([
    db.from('budget_lines').select('id, kind, category, amount, note').eq('fiscal_year', year).order('kind').order('category'),
    readAll<{ kind: string; category: string; amount: number }>((a, b) => db.from('fund_entries').select('kind, category, amount').is('voided_at', null).gte('entry_date', `${year}-01-01`).lte('entry_date', `${year}-12-31`).range(a, b)),
  ]);
  const plan = check(lines) as { id: string; kind: 'income' | 'expense'; category: string; amount: number; note: string | null }[];
  const actual = new Map<string, number>();
  for (const e of entries) actual.set(`${e.kind}|${e.category}`, (actual.get(`${e.kind}|${e.category}`) ?? 0) + Number(e.amount));
  const keys = new Set([...plan.map((p) => `${p.kind}|${p.category}`), ...actual.keys()]);
  const rows = [...keys].map((k) => {
    const [kind, category] = k.split('|') as ['income' | 'expense', string];
    const p = plan.find((x) => x.kind === kind && x.category === category);
    const budget = p ? Number(p.amount) : null;
    const spent = Math.round((actual.get(k) ?? 0) * 100) / 100;
    return { id: p?.id ?? null, kind, category, budget, actual: spent, note: p?.note ?? null, percent: budget ? Math.round((spent / budget) * 100) : null };
  });
  res.json({ year, has_budget: plan.length > 0, rows: rows.sort((a, b) => a.kind.localeCompare(b.kind) || (b.budget ?? 0) - (a.budget ?? 0) || a.category.localeCompare(b.category)) });
});

toolsRouter.put('/manage/budget/:year', requireFeature('funds'), ...auth, requireRole('treasurer'), async (req, res) => {
  const { year } = parse(z.object({ year: z.coerce.number().int().min(2000).max(2100) }), req.params);
  const { lines } = parse(
    z.object({ lines: z.array(z.object({ kind: z.enum(['income', 'expense']), category: z.string().trim().min(2).max(120), amount: z.number().min(0).max(1e12), note: z.preprocess(blank, z.string().trim().max(300).optional()) })).max(80) }),
    req.body,
  );
  const seen = new Set<string>();
  for (const l of lines) {
    const k = `${l.kind}|${l.category.toLowerCase()}`;
    if (seen.has(k)) throw badRequest(`"${l.category}" is listed twice.`);
    seen.add(k);
  }
  check(await db.from('budget_lines').delete().eq('fiscal_year', year));
  if (lines.length) check(await db.from('budget_lines').insert(lines.map((l) => ({ ...l, note: l.note ?? null, fiscal_year: year, created_by: req.auth!.userId }))));
  await audit(req, 'budget.saved', { type: 'budget', id: null }, { year, lines: lines.length, total: lines.reduce((a, b) => a + b.amount, 0) });
  res.json({ ok: true });
});
