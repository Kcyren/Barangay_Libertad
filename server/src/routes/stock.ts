import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import { hasRole, requireAuth, requireProfile } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { isoDate, optionalText, parse } from '../lib/validate.js';
import { audit, notify, notifyMany } from '../lib/audit.js';
import { removeFiles, saveFile, signedUrls } from '../lib/files.js';
import { attachmentUpload } from '../lib/uploads.js';
import { csv, usersWithRole } from '../lib/staff.js';
import { ageOn, todayIso } from '../lib/age.js';

/**
 * Health center medicine stock. Every change is a movement (stock in, given
 * to a resident, removed), so the stock card and the logbook are always in
 * step. Residents and guests see only In stock / Low / Out.
 */
export const stockRouter = Router();

const BUCKET = 'health-stock';
const FORMS = ['tablet', 'capsule', 'syrup', 'suspension', 'drops', 'sachet', 'injection', 'ointment', 'inhaler', 'other'] as const;
const AGES = ['all', 'infants', 'children', 'teens', 'adults', 'seniors', 'pregnant'] as const;
const SOURCES = ['rhu', 'doh', 'lgu', 'donation', 'other'] as const;
const REASONS = ['expired', 'damaged', 'lost', 'returned', 'correction', 'other'] as const;
const EXPIRY_WARN_DAYS = 30;

type Medicine = {
  id: string; name: string; form: string; strength: string | null; age_group: string; unit: string;
  low_stock_level: number; notes: string | null; uses: string | null; how_to_use: string | null; is_active: boolean; alert_state: 'ok' | 'low' | 'out'; updated_at: string;
};
type Batch = {
  id: string; medicine_id: string; quantity_received: number; quantity_left: number; expiry_date: string | null;
  source: string; reference_no: string | null; received_on: string; slip_path: string | null; slip_name: string | null; created_at: string;
};

const auth = [requireAuth, requireProfile];
const isHealthStaff = (req: Request) => hasRole(req, 'health_admin', 'barangay_admin');
function staffOnly(req: Request) {
  if (!isHealthStaff(req)) throw forbidden('Only the health center staff can do this.');
}

const usable = (b: { expiry_date: string | null }, today = todayIso()) => !b.expiry_date || b.expiry_date >= today;
function level(m: Medicine, available: number): 'ok' | 'low' | 'out' {
  if (available <= 0) return 'out';
  return available <= m.low_stock_level ? 'low' : 'ok';
}

async function loadAll(activeOnly: boolean) {
  let q = db.from('medicines').select('*').order('name');
  if (activeOnly) q = q.eq('is_active', true);
  const meds = check(await q) as Medicine[];
  const batches = meds.length
    ? (check(await db.from('medicine_batches').select('*').in('medicine_id', meds.map((m) => m.id)).gt('quantity_left', 0).order('expiry_date', { ascending: true, nullsFirst: false })) as Batch[])
    : [];
  const byMed = new Map<string, Batch[]>();
  for (const b of batches) byMed.set(b.medicine_id, [...(byMed.get(b.medicine_id) ?? []), b]);
  return meds.map((m) => {
    const list = byMed.get(m.id) ?? [];
    const available = list.filter((b) => usable(b)).reduce((n, b) => n + b.quantity_left, 0);
    const expired = list.filter((b) => !usable(b)).reduce((n, b) => n + b.quantity_left, 0);
    return { m, batches: list, available, expired, status: level(m, available) };
  });
}

/** Tells the health staff once when a medicine becomes low or runs out. */
async function checkAlert(medicineId: string) {
  const [row] = (await loadAll(false)).filter((x) => x.m.id === medicineId);
  if (!row || row.status === row.m.alert_state) return;
  await db.from('medicines').update({ alert_state: row.status }).eq('id', medicineId);
  if (row.status === 'ok' || !row.m.is_active) return;
  const name = `${row.m.name}${row.m.strength ? ` ${row.m.strength}` : ''}`;
  await notifyMany(
    await healthStaff(),
    'stock',
    row.status === 'out' ? `Out of stock: ${name}` : `Low stock: ${name}`,
    row.status === 'out' ? 'None left. Request more from the RHU.' : `Only ${row.available} ${row.m.unit} left. Time to request more.`,
    medicineId,
  );
}

async function healthStaff(): Promise<string[]> {
  const health = await usersWithRole('health_admin');
  return health.length ? health : usersWithRole('barangay_admin');
}

const medicineSchema = z.object({
  name: z.string().trim().min(2).max(120),
  form: z.enum(FORMS),
  strength: optionalText(60),
  age_group: z.enum(AGES),
  unit: z.string().trim().min(1).max(30),
  low_stock_level: z.coerce.number().int().min(0).max(100000),
  notes: optionalText(300),
  uses: optionalText(1000),
  how_to_use: optionalText(1000),
});

// ---------------------------------------------------------------- public

/** Everyone, signed in or not: what is available, with no counts and no names. */
stockRouter.get('/medicines', async (_req, res) => {
  const rows = await loadAll(true);
  res.json(
    rows.map(({ m, status }) => ({
      id: m.id, name: m.name, form: m.form, strength: m.strength, age_group: m.age_group, notes: m.notes, uses: m.uses, how_to_use: m.how_to_use,
      status: status === 'ok' ? 'in_stock' : status, updated_at: m.updated_at,
    })),
  );
});

// ---------------------------------------------------------------- staff

stockRouter.get('/manage/medicines', ...auth, async (req, res) => {
  staffOnly(req);
  const all = req.query.all === '1';
  const rows = await loadAll(!all);
  const soon = new Date(Date.now() + EXPIRY_WARN_DAYS * 86400000).toISOString().slice(0, 10);
  const today = todayIso();
  const paths = rows.flatMap((r) => r.batches.map((b) => b.slip_path));
  const urls = await signedUrls(BUCKET, paths, 600);
  res.json({
    medicines: rows.map(({ m, batches, available, expired, status }) => ({
      ...m,
      available,
      expired,
      status,
      expiring_soon: batches.filter((b) => b.expiry_date && b.expiry_date >= today && b.expiry_date <= soon).reduce((n, b) => n + b.quantity_left, 0),
      batches: batches.map(({ slip_path, ...b }) => ({ ...b, expired: !usable(b, today), slip_url: slip_path ? (urls.get(slip_path) ?? null) : null })),
    })),
    expiry_warn_days: EXPIRY_WARN_DAYS,
  });
});

stockRouter.post('/manage/medicines', ...auth, async (req, res) => {
  staffOnly(req);
  const input = parse(medicineSchema, req.body);
  const row = check(await db.from('medicines').insert({ ...input, alert_state: 'out', created_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'medicine.created', { type: 'medicine', id: row.id }, { name: input.name });
  res.status(201).json(row);
});

stockRouter.put('/manage/medicines/:id', ...auth, async (req, res) => {
  staffOnly(req);
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(medicineSchema.extend({ is_active: z.boolean().optional() }), req.body);
  const row = check(await db.from('medicines').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle());
  if (!row) throw notFound('Medicine not found.');
  await audit(req, 'medicine.updated', { type: 'medicine', id }, { name: input.name, is_active: input.is_active });
  await checkAlert(id);
  res.json({ ok: true });
});

/** Stock arrived: how many, expiry date, where from, and a photo of the delivery slip. */
stockRouter.post('/manage/medicines/:id/stock-in', ...auth, attachmentUpload.single('slip'), async (req, res) => {
  staffOnly(req);
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(
    z.object({
      quantity: z.coerce.number().int().min(1).max(1000000),
      expiry_date: z.preprocess((v) => (v === '' ? undefined : v), isoDate.optional()),
      source: z.enum(SOURCES),
      reference_no: optionalText(60),
      received_on: z.preprocess((v) => (v === '' ? undefined : v), isoDate.optional()),
    }),
    req.body,
  );
  const med = check(await db.from('medicines').select('id, name').eq('id', id).maybeSingle()) as { id: string; name: string } | null;
  if (!med) throw notFound('Medicine not found.');
  if (input.received_on && input.received_on > todayIso()) throw badRequest('The date received cannot be in the future.');
  const slip = req.file ? await saveFile(BUCKET, `slips/${id}`, req.file, { allowPdf: true, label: 'The delivery slip' }) : null;
  try {
    const batch = check(
      await db.from('medicine_batches').insert({
        medicine_id: id, quantity_received: input.quantity, quantity_left: input.quantity, expiry_date: input.expiry_date ?? null,
        source: input.source, reference_no: input.reference_no, received_on: input.received_on ?? todayIso(),
        slip_path: slip?.path ?? null, slip_name: slip?.name ?? null, received_by: req.auth!.userId,
      }).select('id').single(),
    ) as { id: string };
    check(await db.from('medicine_movements').insert({ medicine_id: id, batch_id: batch.id, kind: 'in', quantity: input.quantity, created_by: req.auth!.userId }));
  } catch (err) {
    if (slip) await removeFiles(BUCKET, [slip.path]);
    throw err;
  }
  await db.from('medicines').update({ updated_at: new Date().toISOString() }).eq('id', id);
  await audit(req, 'medicine.stock_in', { type: 'medicine', id }, { quantity: input.quantity, source: input.source });
  await checkAlert(id);
  res.status(201).json({ ok: true });
});

/** Takes stock out, oldest expiry first. Returns how much came from each batch. */
async function takeOut(medicineId: string, quantity: number, onlyBatch?: string) {
  const today = todayIso();
  let q = db.from('medicine_batches').select('*').eq('medicine_id', medicineId).gt('quantity_left', 0).order('expiry_date', { ascending: true, nullsFirst: false }).order('created_at');
  if (onlyBatch) q = q.eq('id', onlyBatch);
  const batches = (check(await q) as Batch[]).filter((b) => onlyBatch || usable(b, today));
  const have = batches.reduce((n, b) => n + b.quantity_left, 0);
  if (have < quantity) throw conflict(have ? `Only ${have} left${onlyBatch ? ' in that delivery' : ' that are not expired'}.` : 'None left that are not expired.');
  const taken: { batch_id: string; quantity: number }[] = [];
  let need = quantity;
  for (const b of batches) {
    if (!need) break;
    const n = Math.min(need, b.quantity_left);
    // Only succeeds if nobody else changed this batch in the meantime.
    const done = check(await db.from('medicine_batches').update({ quantity_left: b.quantity_left - n }).eq('id', b.id).eq('quantity_left', b.quantity_left).select('id').maybeSingle());
    if (!done) {
      for (const t of taken) {
        const cur = check(await db.from('medicine_batches').select('quantity_left').eq('id', t.batch_id).single()) as { quantity_left: number };
        await db.from('medicine_batches').update({ quantity_left: cur.quantity_left + t.quantity }).eq('id', t.batch_id);
      }
      throw conflict('Someone else changed this stock at the same time. Please try again.');
    }
    taken.push({ batch_id: b.id, quantity: n });
    need -= n;
  }
  return taken;
}

/** Given to a resident (or someone not on the list, by name). Replaces the logbook. */
stockRouter.post('/manage/medicines/:id/dispense', ...auth, async (req, res) => {
  staffOnly(req);
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(
    z.object({ quantity: z.coerce.number().int().min(1).max(100000), resident_id: z.uuid().optional(), recipient_name: optionalText(120), note: optionalText(300) }),
    req.body,
  );
  if (!input.resident_id && !input.recipient_name) throw badRequest('Choose the resident, or type the name of the person.');
  const taken = await takeOut(id, input.quantity);
  check(await db.from('medicine_movements').insert(taken.map((t) => ({
    medicine_id: id, batch_id: t.batch_id, kind: 'dispensed', quantity: t.quantity,
    resident_id: input.resident_id ?? null, recipient_name: input.resident_id ? null : input.recipient_name, note: input.note, created_by: req.auth!.userId,
  }))));
  await db.from('medicines').update({ updated_at: new Date().toISOString() }).eq('id', id);
  await audit(req, 'medicine.dispensed', { type: 'medicine', id }, { quantity: input.quantity });
  await checkAlert(id);
  res.json({ ok: true });
});

/** Removed from stock: expired, damaged, lost, returned to the RHU, or a count correction. */
stockRouter.post('/manage/medicines/:id/remove', ...auth, async (req, res) => {
  staffOnly(req);
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(
    z.object({ quantity: z.coerce.number().int().min(1).max(1000000), reason: z.enum(REASONS), batch_id: z.uuid().optional(), note: optionalText(300) }),
    req.body,
  );
  if (input.reason === 'other' && !input.note) throw badRequest('Say why it is being removed.');
  const taken = await takeOut(id, input.quantity, input.batch_id);
  check(await db.from('medicine_movements').insert(taken.map((t) => ({
    medicine_id: id, batch_id: t.batch_id, kind: 'removed', quantity: t.quantity, reason: input.reason, note: input.note, created_by: req.auth!.userId,
  }))));
  await db.from('medicines').update({ updated_at: new Date().toISOString() }).eq('id', id);
  await audit(req, 'medicine.removed', { type: 'medicine', id }, { quantity: input.quantity, reason: input.reason });
  await checkAlert(id);
  res.json({ ok: true });
});

/** The stock card of one medicine. Names of people who received medicine are health data: every view is logged. */
stockRouter.get('/manage/medicines/:id/history', ...auth, async (req, res) => {
  staffOnly(req);
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  type Row = {
    id: string; kind: string; quantity: number; reason: string | null; note: string | null; recipient_name: string | null; created_at: string;
    resident: { first_name: string; last_name: string } | null; by: { full_name: string } | null;
    batch: { expiry_date: string | null; source: string; reference_no: string | null; slip_path: string | null } | null;
  };
  const rows = check(
    await db.from('medicine_movements')
      .select('id, kind, quantity, reason, note, recipient_name, created_at, resident:residents(first_name, last_name), by:profiles!medicine_movements_created_by_fkey(full_name), batch:medicine_batches(expiry_date, source, reference_no, slip_path)')
      .eq('medicine_id', id).order('created_at', { ascending: false }).limit(300),
  ) as unknown as Row[];
  const urls = await signedUrls(BUCKET, rows.map((r) => (r.kind === 'in' ? r.batch?.slip_path : null)), 600);
  await audit(req, 'medicine.history_viewed', { type: 'medicine', id }, {});
  res.json(rows.map((r) => ({
    id: r.id, kind: r.kind, quantity: r.quantity, reason: r.reason, note: r.note, created_at: r.created_at,
    to: r.resident ? `${r.resident.first_name} ${r.resident.last_name}` : r.recipient_name,
    by: r.by?.full_name ?? null,
    expiry_date: r.batch?.expiry_date ?? null, source: r.kind === 'in' ? (r.batch?.source ?? null) : null, reference_no: r.kind === 'in' ? (r.batch?.reference_no ?? null) : null,
    slip_url: r.kind === 'in' && r.batch?.slip_path ? (urls.get(r.batch.slip_path) ?? null) : null,
  })));
});

/** Find a resident to give medicine to: name, age and purok only. */
stockRouter.get('/manage/medicines-residents', ...auth, async (req, res) => {
  staffOnly(req);
  const { q } = parse(z.object({ q: z.string().trim().min(2).max(80) }), req.query);
  let query = db.from('residents').select('id, first_name, last_name, middle_name, suffix, birthdate, puroks(name)').eq('status', 'active').limit(8);
  for (const w of q.replace(/[,()%*\\]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4)) {
    query = query.or(`last_name.ilike.%${w}%,first_name.ilike.%${w}%,middle_name.ilike.%${w}%`);
  }
  type R = { id: string; first_name: string; last_name: string; middle_name: string | null; suffix: string | null; birthdate: string; puroks: { name: string } | null };
  const rows = check(await query) as unknown as R[];
  res.json(rows.map((r) => ({ id: r.id, name: [r.first_name, r.middle_name ? `${r.middle_name[0]}.` : null, r.last_name, r.suffix].filter(Boolean).join(' '), age: ageOn(r.birthdate), purok: r.puroks?.name ?? null })));
});

/** Monthly report for the RHU: start, in, given out, removed, end, per medicine. */
stockRouter.get('/manage/medicines-report', ...auth, async (req, res) => {
  staffOnly(req);
  const { month, format } = parse(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), format: z.enum(['json', 'csv']).optional() }), req.query);
  const start = `${month}-01T00:00:00+08:00`;
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const next = `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}-01T00:00:00+08:00`;
  const meds = check(await db.from('medicines').select('id, name, form, strength, unit, age_group, is_active').order('name')) as { id: string; name: string; form: string; strength: string | null; unit: string; age_group: string; is_active: boolean }[];
  const moves: { medicine_id: string; kind: string; quantity: number; created_at: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await db.from('medicine_movements').select('medicine_id, kind, quantity, created_at').lt('created_at', next).order('created_at').range(from, from + 999)) as typeof moves;
    moves.push(...page);
    if (page.length < 1000) break;
  }
  const startMs = Date.parse(start);
  const rows = meds.map((m) => {
    let opening = 0, received = 0, given = 0, removed = 0;
    for (const x of moves) {
      if (x.medicine_id !== m.id) continue;
      const sign = x.kind === 'in' ? 1 : -1;
      if (Date.parse(x.created_at) < startMs) opening += sign * x.quantity;
      else if (x.kind === 'in') received += x.quantity;
      else if (x.kind === 'dispensed') given += x.quantity;
      else removed += x.quantity;
    }
    return { id: m.id, name: `${m.name}${m.strength ? ` ${m.strength}` : ''}`, form: m.form, unit: m.unit, age_group: m.age_group, opening, received, given, removed, closing: opening + received - given - removed };
  }).filter((r) => r.opening || r.received || r.given || r.removed || r.closing || meds.find((m) => m.id === r.id)?.is_active);
  await audit(req, 'medicine.report', { type: 'medicine', id: null }, { month, format: format ?? 'json' });
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="medicine-stock-${month}.csv"`);
    res.send(csv([['Medicine', 'Form', 'Unit', 'For', 'Start of month', 'Received', 'Given to residents', 'Removed', 'End of month'], ...rows.map((r) => [r.name, r.form, r.unit, r.age_group, r.opening, r.received, r.given, r.removed, r.closing])]));
    return;
  }
  res.json({ month, rows });
});

/** Daily job: warn about medicines expiring within 30 days (once per delivery). */
export async function medicineExpiryWarnings(): Promise<number> {
  const today = todayIso();
  const soon = new Date(Date.now() + EXPIRY_WARN_DAYS * 86400000).toISOString().slice(0, 10);
  type B = { id: string; quantity_left: number; expiry_date: string; medicines: { name: string; strength: string | null; unit: string } | null };
  const rows = check(
    await db.from('medicine_batches').select('id, quantity_left, expiry_date, medicines(name, strength, unit)').gt('quantity_left', 0).eq('expiry_warned', false).gte('expiry_date', today).lte('expiry_date', soon),
  ) as unknown as B[];
  if (!rows.length) return 0;
  const staff = await healthStaff();
  for (const b of rows) {
    const name = `${b.medicines?.name ?? 'Medicine'}${b.medicines?.strength ? ` ${b.medicines.strength}` : ''}`;
    await notifyMany(staff, 'stock', `Expiring soon: ${name}`, `${b.quantity_left} ${b.medicines?.unit ?? ''} expire on ${b.expiry_date}. Give these out first.`, null);
    await db.from('medicine_batches').update({ expiry_warned: true }).eq('id', b.id);
  }
  return rows.length;
}

// ---------------------------------------------------------------- requests

type MedRequest = {
  id: string; user_id: string; medicine_id: string | null; medicine_name: string | null; quantity: number | null; patient_name: string; patient_age: number | null;
  reason: string; status: 'pending' | 'approved' | 'declined' | 'given' | 'cancelled'; pickup_at: string | null; staff_note: string | null; created_at: string;
  medicines?: { name: string; strength: string | null; unit: string } | null;
};
const REQ_SELECT = 'id, user_id, medicine_id, medicine_name, quantity, patient_name, patient_age, reason, status, pickup_at, staff_note, created_at, medicines(name, strength, unit)';
const reqLabel = (r: MedRequest) => (r.medicines ? `${r.medicines.name}${r.medicines.strength ? ` ${r.medicines.strength}` : ''}` : (r.medicine_name ?? 'medicine'));

/** A resident asks for a medicine (or for one to be stocked). Stays pending until staff decide. */
stockRouter.post('/medicine-requests', ...auth, async (req, res) => {
  if (req.auth!.profile?.status !== 'verified') throw forbidden('Only verified residents can request medicine. Visit the health center for help.');
  const input = parse(
    z.object({
      medicine_id: z.uuid().optional(),
      medicine_name: optionalText(120),
      quantity: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(1).max(1000).optional()),
      patient_name: z.string().trim().min(3, 'Write the full name of the patient.').max(120),
      patient_age: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(0).max(130).optional()),
      reason: z.string().trim().min(3, 'Write the reason or purpose.').max(500),
    }),
    req.body,
  );
  if (!input.medicine_id && !input.medicine_name) throw badRequest('Choose a medicine, or type the name of the one you need.');
  if (input.medicine_id) {
    const med = check(await db.from('medicines').select('id').eq('id', input.medicine_id).eq('is_active', true).maybeSingle());
    if (!med) throw badRequest('That medicine is no longer listed.');
  }
  const { count } = await db.from('medicine_requests').select('id', { count: 'exact', head: true }).eq('user_id', req.auth!.userId).in('status', ['pending', 'approved']);
  if ((count ?? 0) >= 5) throw conflict('You already have 5 open medicine requests. Wait for those first, or cancel one.');
  const row = check(
    await db.from('medicine_requests').insert({
      user_id: req.auth!.userId, medicine_id: input.medicine_id ?? null, medicine_name: input.medicine_id ? null : input.medicine_name,
      quantity: input.quantity ?? null, patient_name: input.patient_name, patient_age: input.patient_age ?? null, reason: input.reason,
    }).select(REQ_SELECT).single(),
  ) as unknown as MedRequest;
  await notifyMany(await healthStaff(), 'stock', input.medicine_id ? `Medicine request: ${reqLabel(row)}` : `Request to stock: ${reqLabel(row)}`, `For ${input.patient_name}. ${input.reason.slice(0, 150)}`, row.id);
  await audit(req, 'medicine_request.created', { type: 'medicine_request', id: row.id }, {});
  res.status(201).json({ id: row.id });
});

stockRouter.get('/medicine-requests/mine', ...auth, async (req, res) => {
  const rows = check(await db.from('medicine_requests').select(REQ_SELECT).eq('user_id', req.auth!.userId).order('created_at', { ascending: false }).limit(30)) as unknown as MedRequest[];
  res.json(rows.map(({ user_id: _u, ...r }) => r));
});

stockRouter.post('/medicine-requests/:id/cancel', ...auth, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const row = check(await db.from('medicine_requests').update({ status: 'cancelled' }).eq('id', id).eq('user_id', req.auth!.userId).in('status', ['pending', 'approved']).select('id').maybeSingle());
  if (!row) throw conflict('This request can no longer be cancelled.');
  res.json({ ok: true });
});

stockRouter.get('/manage/medicine-requests', ...auth, async (req, res) => {
  staffOnly(req);
  const { status } = parse(z.object({ status: z.enum(['open', 'pending', 'approved', 'declined', 'given', 'cancelled']).default('open') }), req.query);
  let q = db.from('medicine_requests').select(`${REQ_SELECT}, requester:profiles!medicine_requests_user_id_fkey(full_name, phone, puroks(name))`).order('created_at', { ascending: status === 'open' || status === 'pending' }).limit(200);
  q = status === 'open' ? q.in('status', ['pending', 'approved']) : q.eq('status', status);
  type Row = MedRequest & { requester: { full_name: string; phone: string | null; puroks: { name: string } | null } | null };
  const rows = check(await q) as unknown as Row[];
  // How many of each medicine are available right now, to help decide.
  const stock = new Map((await loadAll(false)).map((x) => [x.m.id, x.available]));
  const { count: pending } = await db.from('medicine_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending');
  await audit(req, 'medicine_request.list_viewed', { type: 'medicine_request', id: null }, { status });
  res.json({
    pending: pending ?? 0,
    requests: rows.map(({ requester, ...r }) => ({
      ...r, label: reqLabel(r), available: r.medicine_id ? (stock.get(r.medicine_id) ?? 0) : null,
      requester: requester ? { name: requester.full_name, phone: requester.phone, purok: requester.puroks?.name ?? null } : null,
    })),
  });
});

/** Approve with a pickup date and time, decline with a reason, or record that it was given. */
stockRouter.post('/manage/medicine-requests/:id/decide', ...auth, async (req, res) => {
  staffOnly(req);
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(
    z.object({
      action: z.enum(['approve', 'decline', 'given']),
      pickup_at: z.iso.datetime({ offset: true }).optional(),
      note: optionalText(500),
      quantity: z.coerce.number().int().min(1).max(1000).optional(),
    }),
    req.body,
  );
  const r = check(await db.from('medicine_requests').select(REQ_SELECT).eq('id', id).maybeSingle()) as unknown as MedRequest | null;
  if (!r) throw notFound('Request not found.');
  const label = reqLabel(r);
  const now = new Date().toISOString();

  if (input.action === 'approve') {
    if (r.status !== 'pending' && r.status !== 'approved') throw conflict('This request was already decided.');
    if (!input.pickup_at) throw badRequest('Set the date and time to come to the health center.');
    check(await db.from('medicine_requests').update({ status: 'approved', pickup_at: input.pickup_at, staff_note: input.note, decided_by: req.auth!.userId, decided_at: now }).eq('id', id));
    const when = new Date(input.pickup_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    await notify(r.user_id, 'medicine', `Approved: ${label}`, `Please come to the health center on ${when} for ${r.patient_name}. Bring a valid ID.${input.note ? ` ${input.note}` : ''}`, id);
  } else if (input.action === 'decline') {
    if (r.status !== 'pending' && r.status !== 'approved') throw conflict('This request was already decided.');
    if (!input.note) throw badRequest('Give the reason. The resident will see it.');
    check(await db.from('medicine_requests').update({ status: 'declined', staff_note: input.note, decided_by: req.auth!.userId, decided_at: now }).eq('id', id));
    await notify(r.user_id, 'medicine', `Not approved: ${label}`, input.note, id);
  } else {
    if (r.status !== 'approved' && r.status !== 'pending') throw conflict('Only an open request can be marked as given.');
    if (r.medicine_id) {
      const qty = input.quantity ?? r.quantity;
      if (!qty) throw badRequest('Enter how many were given.');
      const taken = await takeOut(r.medicine_id, qty);
      const resident = check(await db.from('residents').select('id').eq('profile_id', r.user_id).eq('status', 'active').maybeSingle()) as { id: string } | null;
      // The patient may be a family member: keep their name when it is not the account holder.
      check(await db.from('medicine_movements').insert(taken.map((t) => ({
        medicine_id: r.medicine_id, batch_id: t.batch_id, kind: 'dispensed', quantity: t.quantity,
        resident_id: resident ? resident.id : null, recipient_name: r.patient_name, note: `Request: ${r.reason}`.slice(0, 300), created_by: req.auth!.userId,
      }))));
      await db.from('medicines').update({ updated_at: now }).eq('id', r.medicine_id);
      await checkAlert(r.medicine_id);
    }
    check(await db.from('medicine_requests').update({ status: 'given', given_at: now, quantity: input.quantity ?? r.quantity, decided_by: req.auth!.userId }).eq('id', id));
  }
  await audit(req, `medicine_request.${input.action}`, { type: 'medicine_request', id }, {});
  res.json({ ok: true });
});
