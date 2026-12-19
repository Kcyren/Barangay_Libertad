import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import { ADMIN_ROLES, requireAuth, requireProfile, requireRole, RECORDS } from '../middleware/auth.js';
import { badRequest, check, conflict, notFound } from '../lib/errors.js';
import { isoDate, optionalText, parse } from '../lib/validate.js';
import { audit } from '../lib/audit.js';
import { csv } from '../lib/staff.js';
import { ageOn, todayIso } from '../lib/age.js';
import { temporaryPassword } from './residentIds.js';

/**
 * Population page and the residents list (Records of Barangay Inhabitants).
 *
 * Every office admin sees the counts (no names). Only the Barangay office
 * sees, adds and edits the people themselves, and every export is logged.
 */
export const populationRouter = Router();
const anyAdmin = [requireAuth, requireProfile, requireRole(...ADMIN_ROLES)];
const office = [requireAuth, requireProfile, requireRole(...RECORDS)];
const idParam = z.object({ id: z.uuid() });

const CIVIL = ['single', 'married', 'widowed', 'separated', 'annulled', 'live_in'] as const;
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const STATUS = ['active', 'moved_out', 'deceased'] as const;
const emptyToNull = (v: unknown) => (v === '' ? null : v);
const SELECT = '*, puroks(name), profile:profiles!residents_profile_id_fkey(email, status)';

/** Age groups the filters offer, as [youngest, oldest]. */
const AGE_GROUPS: Record<string, [number, number]> = {
  under_1: [0, 0],
  under_5: [0, 4],
  children: [0, 17],
  school_age: [5, 17],
  youth: [15, 30],
  working_age: [15, 64],
  voting_age: [18, 200],
  adults: [18, 59],
  seniors: [60, 200],
};

/** Birthdates for people aged min..max today (Philippine date). */
function birthRange(min: number, max: number) {
  const t = new Date(`${todayIso()}T00:00:00Z`);
  const shift = (years: number, days = 0) => {
    const d = new Date(t);
    d.setUTCFullYear(d.getUTCFullYear() - years);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  return { latest: shift(min), earliest: shift(max + 1, 1) };
}

// ---------------------------------------------------------------- counts

populationRouter.get('/manage/population', ...anyAdmin, async (_req, res) => {
  const stats = check(await db.rpc('population_stats'));
  res.json({ stats });
});

// ---------------------------------------------------------------- residents list

const listQuery = z.object({
  q: z.string().trim().max(80).optional(),
  purok: z.union([z.uuid(), z.literal('none')]).optional().catch(undefined),
  sex: z.enum(['male', 'female', 'unknown']).optional().catch(undefined),
  age: z.enum(Object.keys(AGE_GROUPS) as [string, ...string[]]).optional().catch(undefined),
  flag: z.enum(['voter', 'pwd', 'solo_parent', 'with_id', 'no_id', 'no_account']).optional().catch(undefined),
  status: z.enum(STATUS).catch('active'),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});
const PAGE = 50;

function filtered(req: Request, select: string, opts?: { count?: boolean }) {
  const f = parse(listQuery, req.query);
  let query = db.from('residents').select(select, opts?.count ? { count: 'exact' } : undefined).eq('status', f.status);
  if (f.q) {
    const q = f.q.replace(/[,()%*\\]/g, ' ').trim();
    // Every word must match somewhere, so "Juan Dela Cruz" finds Juan Santos Dela Cruz.
    for (const w of q.split(/\s+/).filter(Boolean).slice(0, 5)) {
      query = query.or(`last_name.ilike.%${w}%,first_name.ilike.%${w}%,middle_name.ilike.%${w}%,resident_id_number.ilike.%${w}%,household_no.ilike.%${w}%`);
    }
  }
  if (f.purok === 'none') query = query.is('purok_id', null);
  else if (f.purok) query = query.eq('purok_id', f.purok);
  if (f.sex === 'unknown') query = query.is('sex', null);
  else if (f.sex) query = query.eq('sex', f.sex);
  if (f.age) {
    const [min, max] = AGE_GROUPS[f.age]!;
    const { latest, earliest } = birthRange(min, Math.min(max, 150));
    query = query.lte('birthdate', latest).gte('birthdate', earliest);
  }
  if (f.flag === 'voter') query = query.eq('is_voter', true);
  if (f.flag === 'pwd') query = query.eq('is_pwd', true);
  if (f.flag === 'solo_parent') query = query.eq('is_solo_parent', true);
  if (f.flag === 'with_id') query = query.not('resident_id_number', 'is', null);
  if (f.flag === 'no_id') query = query.is('resident_id_number', null);
  if (f.flag === 'no_account') query = query.is('profile_id', null);
  return { query: query.order('last_name').order('first_name'), page: f.page };
}

type Row = Record<string, unknown> & { birthdate: string; puroks?: { name: string } | null };
const shape = (r: Row) => ({ ...r, age: ageOn(r.birthdate), purok_name: r.puroks?.name ?? null, puroks: undefined });

populationRouter.get('/manage/residents', ...office, async (req, res) => {
  const { query, page } = filtered(req, SELECT, { count: true });
  const { data, error, count } = await query.range((page - 1) * PAGE, page * PAGE - 1);
  if (error) throw error;
  res.json({ residents: (data as unknown as Row[]).map(shape), total: count ?? 0, page, page_size: PAGE });
});

populationRouter.get('/manage/residents/export', ...office, async (req, res) => {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { query } = filtered(req, SELECT);
    const { data, error } = await query.range(from, from + 999);
    if (error) throw error;
    rows.push(...(data as unknown as Row[]));
    if (!data || data.length < 1000) break;
  }
  await audit(req, 'residents.exported', { type: 'residents', id: null }, { rows: rows.length, filters: req.query });
  const v = (r: Row, k: string) => (r[k] as string | null) ?? '';
  const yes = (b: unknown) => (b ? 'Yes' : '');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="residents-${todayIso()}.csv"`);
  res.send(
    csv([
      ['Last name', 'First name', 'Middle name', 'Suffix', 'Birthdate', 'Age', 'Sex', 'Civil status', 'Purok', 'Address', 'Household no.', 'Phone', 'Occupation', 'Voter', 'PWD', 'Solo parent', 'Resident ID no.', 'Blood type', 'Emergency contact', 'Emergency phone', 'Status'],
      ...rows.map((r) => [
        v(r, 'last_name'), v(r, 'first_name'), v(r, 'middle_name'), v(r, 'suffix'), r.birthdate, ageOn(r.birthdate), v(r, 'sex'), v(r, 'civil_status'),
        r.puroks?.name ?? '', v(r, 'address'), v(r, 'household_no'), v(r, 'phone'), v(r, 'occupation'),
        yes(r.is_voter), yes(r.is_pwd), yes(r.is_solo_parent), v(r, 'resident_id_number'), v(r, 'blood_type'),
        v(r, 'emergency_name'), v(r, 'emergency_tel'), v(r, 'status'),
      ]),
    ]),
  );
});

populationRouter.get('/manage/residents/:id', ...office, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = check(await db.from('residents').select(SELECT).eq('id', id).maybeSingle()) as unknown as Row | null;
  if (!row) throw notFound();
  res.json({ resident: shape(row) });
});

// ---------------------------------------------------------------- add and edit

const residentBody = z.object({
  last_name: z.string().trim().min(1).max(80),
  first_name: z.string().trim().min(1).max(80),
  middle_name: optionalText(80),
  suffix: optionalText(10),
  birthdate: isoDate,
  sex: z.preprocess(emptyToNull, z.enum(['male', 'female']).nullable()).default(null),
  civil_status: z.preprocess(emptyToNull, z.enum(CIVIL).nullable()).default(null),
  place_of_birth: optionalText(120),
  purok_id: z.preprocess(emptyToNull, z.uuid().nullable()).default(null),
  address: optionalText(200),
  household_no: optionalText(30),
  phone: optionalText(30),
  occupation: optionalText(80),
  tin: optionalText(20),
  blood_type: z.preprocess(emptyToNull, z.enum(BLOOD).nullable()).default(null),
  weight: optionalText(20),
  height: optionalText(20),
  is_voter: z.boolean().default(false),
  is_pwd: z.boolean().default(false),
  is_solo_parent: z.boolean().default(false),
  is_pregnant: z.boolean().default(false),
  needs_evacuation_help: z.boolean().default(false),
  emergency_name: optionalText(120),
  emergency_address: optionalText(200),
  emergency_tel: optionalText(30),
  emergency_relationship: optionalText(40),
  notes: optionalText(1000),
});

function checkBirthdate(d: string) {
  if (d > todayIso()) throw badRequest('Birthdate cannot be in the future.');
  if (d < '1900-01-01') throw badRequest('Check the birthdate.');
}
const duplicate = (e: { code?: string } | null) => e?.code === '23505';

populationRouter.post('/manage/residents', ...office, async (req, res) => {
  const body = parse(residentBody, req.body);
  checkBirthdate(body.birthdate);
  const { data, error } = await db
    .from('residents')
    .insert({ ...body, source: 'manual', created_by: req.auth!.userId, updated_by: req.auth!.userId })
    .select('id')
    .single();
  if (duplicate(error)) throw conflict('This person is already on the list (same name and birthdate). Search for them instead.');
  if (error) throw error;
  await audit(req, 'resident.added', { type: 'resident', id: data.id });
  res.status(201).json({ id: data.id });
});

populationRouter.put('/manage/residents/:id', ...office, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(residentBody, req.body);
  checkBirthdate(body.birthdate);
  const { data, error } = await db
    .from('residents')
    .update({ ...body, updated_by: req.auth!.userId })
    .eq('id', id)
    .select('id')
    .maybeSingle();
  if (duplicate(error)) throw conflict('Another person on the list already has this name and birthdate.');
  if (error) throw error;
  if (!data) throw notFound();
  await audit(req, 'resident.updated', { type: 'resident', id });
  res.json({ ok: true });
});

/** Moved out, died, or back to active. They stay on file but leave the counts. */
populationRouter.post('/manage/residents/:id/status', ...office, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(
    z.object({ status: z.enum(STATUS), date: isoDate.optional(), note: optionalText(300) }),
    req.body,
  );
  const active = body.status === 'active';
  const { data, error } = await db
    .from('residents')
    .update({
      status: body.status,
      status_date: active ? null : (body.date ?? todayIso()),
      status_note: active ? null : body.note,
      updated_by: req.auth!.userId,
    })
    .eq('id', id)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw notFound();
  await audit(req, 'resident.status', { type: 'resident', id }, { status: body.status });
  res.json({ ok: true });
});

/**
 * For residents who signed up through the Resident ID form without an email
 * (they cannot use "Forgot password"). Staff hand them a temporary password
 * in person; it is shown once and never stored.
 */
populationRouter.post('/manage/residents/:id/reset-password', ...office, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = check(await db.from('residents').select('profile_id').eq('id', id).maybeSingle()) as { profile_id: string | null } | null;
  if (!row) throw notFound();
  if (!row.profile_id) throw badRequest('This person has no account yet.');
  const temp = temporaryPassword();
  const { error } = await db.auth.admin.updateUserById(row.profile_id, { password: temp });
  if (error) throw badRequest('Could not reset the password. Try again.');
  await audit(req, 'resident.password_reset', { type: 'profile', id: row.profile_id });
  res.json({ password: temp });
});
