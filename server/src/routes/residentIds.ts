import { Router, type Request } from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { rateLimit } from 'express-rate-limit';
import { env } from '../env.js';
import multer from 'multer';
import { z } from 'zod';
import { db, BUCKET_ID_DOCS } from '../supabase.js';
import { requireAuth, requireProfile, requireRole, RECORDS } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { isoDate, optionalText, parse } from '../lib/validate.js';
import { audit, notify } from '../lib/audit.js';
import { removeFiles, saveFile, signedUrls } from '../lib/files.js';
import { requireFeature } from '../lib/features.js';
import { todayIso } from '../lib/age.js';
import { residentFromIdApplication, residentFromProfile } from '../lib/residents.js';
import { normalizeName } from '../lib/age.js';

/**
 * Barangay Resident ID.
 *
 * Residents apply once with a form, a white-background photo and an
 * optional signature. On approval the ID number, issue date and the
 * Punong Barangay's name are filled in automatically and the card goes to
 * the "For printing" list. Staff print it, take the thumbmark and release it.
 */
export const residentIdsRouter = Router();
const BUCKET = 'resident-ids';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 2 } });
const signatureUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
const feature = requireFeature('resident_id');
const resident = [requireAuth, requireProfile, feature];
const staff = [requireAuth, requireProfile, feature, requireRole(...RECORDS)];
const idParam = z.object({ id: z.uuid() });
const OPEN = ['pending', 'needs_changes', 'for_printing', 'printed'];
const STATUSES = ['pending', 'needs_changes', 'for_printing', 'printed', 'released', 'rejected', 'cancelled'] as const;

/** What staff can ask a resident to fix, and the form fields each one opens. */
export const CHANGE_GROUPS: Record<string, string[]> = {
  photo: [],
  signature: [],
  name: ['last_name', 'first_name', 'middle_name', 'suffix'],
  birthdate: ['birthdate'],
  sex: ['sex'],
  civil_status: ['civil_status'],
  address: ['address', 'purok_id'],
  tel_no: ['tel_no'],
  tin: ['tin'],
  weight_height: ['weight', 'height'],
  blood_type: ['blood_type'],
  emergency: ['emergency_name', 'emergency_address', 'emergency_tel', 'emergency_relationship'],
};
const groupKeys = Object.keys(CHANGE_GROUPS) as [string, ...string[]];

const blankToNull = (v: unknown) => (v === '' || v === undefined ? null : v);
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const need = (label: string, min: number, max: number) =>
  z.string().trim().min(min, `${label} is required`).max(max, `${label} is too long`);

const applySchema = z.object({
  last_name: need('Last name', 1, 80),
  first_name: need('First name', 1, 80),
  middle_name: optionalText(80),
  suffix: optionalText(10),
  birthdate: isoDate,
  sex: z.preprocess(blankToNull, z.enum(['male', 'female']).nullable()),
  civil_status: optionalText(20),
  address: need('Address', 3, 200),
  purok_id: z.preprocess(blankToNull, z.uuid().nullable()),
  tel_no: optionalText(30),
  tin: optionalText(20),
  weight: optionalText(20),
  height: optionalText(20),
  blood_type: z.preprocess(blankToNull, z.enum(BLOOD).nullable()),
  emergency_name: need('Emergency contact name', 2, 120),
  emergency_address: need('Emergency contact address', 3, 200),
  emergency_tel: need('Emergency contact number', 5, 30),
  emergency_relationship: need('Relationship', 2, 40),
  filled_from: z.enum(['manual', 'national_id', 'voters_id', 'other_id']).default('manual'),
});

type App = {
  id: string;
  user_id: string;
  status: string;
  photo_path: string;
  signature_path: string | null;
  punong_barangay_name: string | null;
  [k: string]: unknown;
};

const SELECT = '*, puroks(name)';

/** Name key for matching the same person: case, accents, spaces and punctuation ignored. */
const nameKey = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const samePerson = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  a.birthdate === b.birthdate && nameKey(a.last_name) === nameKey(b.last_name) && nameKey(a.first_name) === nameKey(b.first_name);

type DupRow = { id: string; user_id: string; last_name: string; first_name: string; middle_name: string | null; birthdate: string; status: string; id_number: string | null; reference_no: string | null; created_at: string };
const DUP_SELECT = 'id, user_id, last_name, first_name, middle_name, birthdate, status, id_number, reference_no, created_at';
const LIVE = [...OPEN, 'released'];

/** Applications (open or already released) for the same person: same first and last name and birthdate. */
async function applicationsFor(people: { birthdate: string }[]) {
  const dates = [...new Set(people.map((p) => p.birthdate).filter(Boolean))];
  if (!dates.length) return [] as DupRow[];
  return check(await db.from('resident_id_applications').select(DUP_SELECT).in('birthdate', dates).in('status', LIVE).limit(1000)) as DupRow[];
}

/** Stops a second application for someone who already has one in progress. */
async function refuseDuplicate(body: { last_name: string; first_name: string; birthdate: string }) {
  const dup = (await applicationsFor([body])).find((a) => OPEN.includes(a.status) && samePerson(a, body));
  if (dup) {
    throw conflict(
      'An application for this person is already in progress' +
        (dup.reference_no ? ` (reference ${dup.reference_no}). Check it with the reference and birthdate.` : '. Sign in to the account that applied to follow it.'),
    );
  }
}

async function settings() {
  return check(
    await db
      .from('barangay_settings')
      .select('barangay_name, municipality, province, punong_barangay_name, punong_barangay_signature_path')
      .eq('id', 1)
      .single(),
  ) as {
    barangay_name: string;
    municipality: string | null;
    province: string | null;
    punong_barangay_name: string | null;
    punong_barangay_signature_path: string | null;
  };
}

/**
 * Adds short-lived image links. The Punong Barangay's signature is only
 * given to staff, and only when the card was approved under the current
 * Punong Barangay (a reprint for a former one gets a blank line instead).
 */
async function withUrls(rows: App[], opts: { staff: boolean }) {
  const s = await settings();
  const urls = await signedUrls(BUCKET, [
    ...rows.flatMap((r) => [r.photo_path, r.signature_path]),
    opts.staff ? s.punong_barangay_signature_path : null,
  ], 1800);
  // Staff see how each resident signs in: their email, or their ID number when they have none.
  const logins = new Map<string, string>();
  if (opts.staff && rows.length) {
    const ps = check(await db.from('profiles').select('id, email').in('id', [...new Set(rows.map((r) => r.user_id))])) as { id: string; email: string | null }[];
    for (const p of ps) if (p.email) logins.set(p.id, p.email);
  }
  return rows.map((r) => ({
    ...r,
    login_email: opts.staff ? ((logins.get(r.user_id) ?? '').endsWith('@' + NO_EMAIL_DOMAIN) ? null : (logins.get(r.user_id) ?? null)) : undefined,
    purok_name: (r.puroks as { name: string } | null)?.name ?? null,
    puroks: undefined,
    photo_url: urls.get(r.photo_path) ?? null,
    signature_url: r.signature_path ? (urls.get(r.signature_path) ?? null) : null,
    pb_signature_url:
      opts.staff && s.punong_barangay_signature_path && (!r.punong_barangay_name || r.punong_barangay_name === s.punong_barangay_name)
        ? (urls.get(s.punong_barangay_signature_path) ?? null)
        : null,
  }));
}

/** Card header details (public: they are printed on every card). */
residentIdsRouter.get('/resident-ids/card-settings', feature, async (_req, res) => {
  const s = await settings();
  res.json({
    barangay_name: s.barangay_name,
    municipality: s.municipality,
    province: s.province,
    punong_barangay_name: s.punong_barangay_name,
  });
});

// ---------------------------------------------------------------- resident

residentIdsRouter.get('/resident-ids/mine', ...resident, async (req, res) => {
  const rows = check(
    await db.from('resident_id_applications').select(SELECT).eq('user_id', req.auth!.userId).order('created_at', { ascending: false }).limit(10),
  ) as App[];
  res.json({ applications: await withUrls(rows, { staff: false }) });
});

residentIdsRouter.post(
  '/resident-ids',
  requireAuth,
  feature,
  upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'signature', maxCount: 1 }]),
  async (req, res) => {
    // Anyone signed in may apply, verified or not: an approved Resident ID is itself the proof
    // of residence, so approval verifies the account (see approve below).
    const profile = req.auth!.profile;
    if (profile?.status === 'suspended') throw forbidden('This account is suspended. Please visit the barangay hall.');
    const body = parse(profile ? applySchema : guestSchema.omit({ email: true }), req.body);
    if (body.birthdate > todayIso()) throw badRequest('birthdate: The birth date cannot be in the future.');

    const open = check(
      await db.from('resident_id_applications').select('id').eq('user_id', req.auth!.userId).in('status', OPEN).limit(1),
    ) as { id: string }[];
    if (open.length) throw conflict('You already have a Resident ID application in progress.');
    await refuseDuplicate(body);

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const photo = files?.photo?.[0];
    if (!photo) throw badRequest('photo: Please add your ID photo.');
    const prefix = req.auth!.userId;

    if (!profile) {
      // Signed in (for example with Google) but never filled in the profile: the form makes it, pending until approval.
      const fullName = normalizeName([body.first_name, body.middle_name, body.last_name, body.suffix].filter(Boolean).join(' '));
      const same = check(
        await db.from('profiles').select('id').ilike('full_name', fullName).eq('birthdate', body.birthdate).limit(1),
      ) as { id: string }[];
      if (same.length) throw conflict('This person already has an account. Sign in with that account to apply.');
      const s = check(await db.from('barangay_settings').select('privacy_notice_version, community_rules_version').eq('id', 1).single()) as {
        privacy_notice_version: string;
        community_rules_version: string;
      };
      const civil = ['single', 'married', 'widowed', 'separated', 'annulled', 'live_in'].includes(body.civil_status ?? '') ? body.civil_status : null;
      const { error: pErr } = await db.from('profiles').insert({
        id: req.auth!.userId,
        email: req.auth!.email ?? null,
        full_name: fullName,
        last_name: normalizeName(body.last_name),
        first_name: normalizeName(body.first_name),
        middle_name: body.middle_name ? normalizeName(body.middle_name) : null,
        suffix: ['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'].includes(body.suffix ?? '') ? body.suffix : null,
        civil_status: civil,
        birthdate: body.birthdate,
        sex: body.sex,
        purok_id: body.purok_id,
        address: body.address,
        phone: body.tel_no,
        status: 'pending',
      });
      if (pErr) {
        if (pErr.code === '23505') throw conflict('This person already has an account. Sign in with that account to apply.');
        throw badRequest('Could not save your details. Please check them and try again.');
      }
      await db.from('consents').insert({ user_id: req.auth!.userId, privacy_notice_version: s.privacy_notice_version, community_rules_version: s.community_rules_version, ip_address: req.ip ?? null });
      await db.from('user_preferences').upsert({ user_id: req.auth!.userId }, { onConflict: 'user_id', ignoreDuplicates: true });
    }
    delete (body as Record<string, unknown>).privacy_consent;
    const savedPhoto = await saveFile(BUCKET, prefix, photo, { label: 'The ID photo' });
    const sig = files?.signature?.[0];
    const savedSig = sig ? await saveFile(BUCKET, prefix, sig, { label: 'The signature' }) : null;

    const { data, error } = await db
      .from('resident_id_applications')
      .insert({ ...body, user_id: req.auth!.userId, photo_path: savedPhoto.path, signature_path: savedSig?.path ?? null })
      .select('id')
      .single();
    if (error) {
      await removeFiles(BUCKET, [savedPhoto.path, savedSig?.path]);
      if (error.code === '23505') throw conflict('You already have a Resident ID application in progress.');
      throw badRequest('Could not save your application. Please check the details and try again.');
    }
    await audit(req, 'resident_id.apply', { type: 'resident_id', id: data.id });
    res.status(201).json({ id: data.id });
  },
);

/** After "Needs changes": only the items staff asked about are taken; everything else stays as it was. */
residentIdsRouter.post(
  '/resident-ids/:id/resubmit',
  ...resident,
  upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'signature', maxCount: 1 }]),
  async (req, res) => {
    const { id } = parse(idParam, req.params);
    const row = await load(id);
    if (row.user_id !== req.auth!.userId) throw notFound();
    await resubmit(row, req);
    res.json({ ok: true });
  },
);

/** Takes only the items staff asked about; everything else stays as it was. */
async function resubmit(row: App, req: Request) {
    const id = row.id;
    if (row.status !== 'needs_changes') throw conflict('This application is not waiting for changes.');
    const groups = (row.change_fields as string[]) ?? [];
    const allowed = new Set(groups.flatMap((g) => CHANGE_GROUPS[g] ?? []));

    // Validate the full record (old values + the allowed new ones) so the result is always complete.
    const merged: Record<string, unknown> = {};
    for (const k of Object.keys(applySchema.shape)) merged[k] = row[k] ?? '';
    for (const k of allowed) if (k in req.body) merged[k] = req.body[k];
    merged.filled_from = row.filled_from;
    const body = parse(applySchema, merged);
    if (body.birthdate > todayIso()) throw badRequest('birthdate: The birth date cannot be in the future.');
    const update: Record<string, unknown> = {};
    for (const k of allowed) update[k] = (body as Record<string, unknown>)[k];

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const newPhoto = files?.photo?.[0];
    const newSig = files?.signature?.[0];
    if (groups.includes('photo') && !newPhoto) throw badRequest('photo: Please add a new photo.');
    if (groups.includes('signature') && !newSig) throw badRequest('signature: Please sign again.');
    const oldFiles: (string | null)[] = [];
    if (groups.includes('photo') && newPhoto) {
      update.photo_path = (await saveFile(BUCKET, row.user_id, newPhoto, { label: 'The ID photo' })).path;
      oldFiles.push(row.photo_path);
    }
    if (groups.includes('signature') && newSig) {
      update.signature_path = (await saveFile(BUCKET, row.user_id, newSig, { label: 'The signature' })).path;
      oldFiles.push(row.signature_path);
    }

    const updated = check(
      await db
        .from('resident_id_applications')
        .update({ ...update, status: 'pending', change_fields: [], resubmit_count: Number(row.resubmit_count ?? 0) + 1 })
        .eq('id', id)
        .eq('status', 'needs_changes')
        .select('id')
        .maybeSingle(),
    );
    if (!updated) throw conflict('This application changed. Reload and try again.');
    await removeFiles(BUCKET, oldFiles);
    await audit(req, 'resident_id.resubmit', { type: 'resident_id', id }, { changed: groups });
}

residentIdsRouter.post('/resident-ids/:id/cancel', ...resident, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = check(
    await db.from('resident_id_applications').select('id, user_id, status').eq('id', id).maybeSingle(),
  ) as { id: string; user_id: string; status: string } | null;
  if (!row || row.user_id !== req.auth!.userId) throw notFound();
  if (!['pending', 'needs_changes'].includes(row.status)) throw badRequest('Only an application not yet approved can be cancelled.');
  check(await db.from('resident_id_applications').update({ status: 'cancelled' }).eq('id', id));
  await audit(req, 'resident_id.cancel', { type: 'resident_id', id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- staff

residentIdsRouter.get('/manage/resident-ids', ...staff, async (req, res) => {
  const status = z.enum(STATUSES).catch('pending').parse(req.query.status);
  const rows = check(
    await db
      .from('resident_id_applications')
      .select(`${SELECT}, profile:profiles!resident_id_applications_user_id_fkey(full_name, birthdate, address, status)`)
      .eq('status', status)
      .order(status === 'pending' ? 'created_at' : 'updated_at', { ascending: status === 'pending' })
      .limit(200),
  ) as App[];
  const counts = Object.fromEntries(
    await Promise.all(
      ['pending', 'needs_changes', 'for_printing', 'printed'].map(async (s) => {
        const { count } = await db.from('resident_id_applications').select('id', { count: 'exact', head: true }).eq('status', s);
        return [s, count ?? 0];
      }),
    ),
  );
  const s = await settings();
  // Flag other applications for the same person (open or already released) so staff can cancel the extra one.
  const others = await applicationsFor(rows as unknown as { birthdate: string }[]);
  const withDupes = rows.map((r) => ({
    ...r,
    duplicates: others
      .filter((o) => o.id !== r.id && samePerson(o, r))
      .map(({ id, status, id_number, reference_no, created_at, middle_name }) => ({ id, status, id_number, reference_no, created_at, middle_name })),
  }));
  res.json({
    applications: await withUrls(withDupes, { staff: true }),
    counts,
    punong_barangay_name: s.punong_barangay_name,
    has_pb_signature: !!s.punong_barangay_signature_path,
  });
});

async function load(id: string) {
  const row = check(await db.from('resident_id_applications').select('*').eq('id', id).maybeSingle()) as App | null;
  if (!row) throw notFound();
  return row;
}

residentIdsRouter.post('/manage/resident-ids/:id/approve', ...staff, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = await load(id);
  if (row.status !== 'pending') throw badRequest('Only pending applications can be approved.');
  const s = await settings();
  if (!s.punong_barangay_name) throw badRequest('Add the Punong Barangay\'s name in Barangay settings first. It is printed on every ID.');
  const idNumber = check(await db.rpc('next_resident_id_number')) as string;
  check(
    await db
      .from('resident_id_applications')
      .update({
        status: 'for_printing',
        id_number: idNumber,
        issued_at: todayIso(),
        punong_barangay_name: s.punong_barangay_name,
        reviewed_by: req.auth!.userId,
        reviewed_at: new Date().toISOString(),
        reject_reason: null,
      })
      .eq('id', id)
      .eq('status', 'pending'),
  );
  // An approved Resident ID is proof of residence: an account not yet verified is verified by it.
  const verified = check(
    await db
      .from('profiles')
      .update({ status: 'verified', status_reason: null, verified_at: new Date().toISOString(), verified_by: req.auth!.userId })
      .eq('id', row.user_id)
      .in('status', ['pending', 'rejected'])
      .select('id')
      .maybeSingle(),
  );
  if (verified) {
    await residentFromProfile(row.user_id, req.auth!.userId);
    // Any profile check still waiting is settled by this approval; its ID photo is no longer needed.
    const waiting = check(
      await db.from('verification_requests').select('id, id_photo_path').eq('user_id', row.user_id).eq('status', 'pending'),
    ) as { id: string; id_photo_path: string | null }[];
    if (waiting.length) {
      await db
        .from('verification_requests')
        .update({ status: 'approved', reviewed_by: req.auth!.userId, reviewed_at: new Date().toISOString(), reason: 'Verified by Resident ID approval', id_photo_path: null })
        .in('id', waiting.map((w) => w.id));
      const photos = waiting.map((w) => w.id_photo_path).filter((p): p is string => !!p);
      if (photos.length) await db.storage.from(BUCKET_ID_DOCS).remove(photos);
    }
  }
  // The approved details become the person's record in the residents list.
  await residentFromIdApplication(id, req.auth!.userId);
  await audit(req, 'resident_id.approve', { type: 'resident_id', id }, { id_number: idNumber });
  await notify(
    row.user_id,
    'resident_id',
    'Your Resident ID was approved',
    row.created_via === 'guest'
      ? `ID No. ${idNumber}. You are now a verified resident. Claim your card at the barangay hall: you get your sign-in password there, then sign in with your ID number.`
      : `ID No. ${idNumber}.${verified ? ' Your account is now verified as a resident.' : ''} We will let you know when the card is ready to claim at the barangay hall.`,
    id,
  );
  res.json({ ok: true, id_number: idNumber });
});

residentIdsRouter.post('/manage/resident-ids/:id/request-changes', ...staff, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { fields, note } = parse(
    z.object({
      fields: z.array(z.enum(groupKeys)).min(1, 'Tick at least one thing to fix'),
      note: z.string().trim().min(5, 'Tell the resident what to fix').max(300),
    }),
    req.body,
  );
  const row = await load(id);
  if (row.status !== 'pending') throw badRequest('Only pending applications can be sent back for changes.');
  check(
    await db
      .from('resident_id_applications')
      .update({ status: 'needs_changes', change_fields: [...new Set(fields)], change_note: note, reviewed_by: req.auth!.userId, reviewed_at: new Date().toISOString() })
      .eq('id', id),
  );
  await audit(req, 'resident_id.request_changes', { type: 'resident_id', id }, { fields, note });
  await notify(row.user_id, 'resident_id', 'Please update your Resident ID application', note, id);
  res.json({ ok: true });
});

/** Cancels an application that repeats another one for the same person; the other one stays. */
residentIdsRouter.post('/manage/resident-ids/:id/cancel-duplicate', ...staff, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { keep } = parse(z.object({ keep: z.uuid() }), req.body);
  const row = await load(id);
  if (!['pending', 'needs_changes'].includes(row.status)) throw badRequest('Only an application not yet approved can be cancelled.');
  const other = await load(keep);
  if (other.id === row.id || !samePerson(other, row) || !LIVE.includes(other.status)) throw badRequest('These two applications are not for the same person.');
  const label = (other.id_number as string | null) ?? (other.reference_no as string | null) ?? 'an earlier application';
  const reason = `Duplicate: this person already has ${other.id_number ? `Resident ID No. ${label}` : `an application in progress (${label})`}.`;
  check(
    await db
      .from('resident_id_applications')
      .update({ status: 'cancelled', reject_reason: reason, reviewed_by: req.auth!.userId, reviewed_at: new Date().toISOString() })
      .eq('id', id)
      .in('status', ['pending', 'needs_changes']),
  );
  await audit(req, 'resident_id.cancel_duplicate', { type: 'resident_id', id }, { kept: keep });
  await notify(row.user_id, 'resident_id', 'Your Resident ID application was cancelled', reason, id);
  res.json({ ok: true });
});

residentIdsRouter.post('/manage/resident-ids/:id/reject', ...staff, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Please give a reason the resident can act on').max(300) }), req.body);
  const row = await load(id);
  if (row.status !== 'pending') throw badRequest('Only pending applications can be declined.');
  check(
    await db
      .from('resident_id_applications')
      .update({ status: 'rejected', reject_reason: reason, reviewed_by: req.auth!.userId, reviewed_at: new Date().toISOString() })
      .eq('id', id),
  );
  await audit(req, 'resident_id.reject', { type: 'resident_id', id }, { reason });
  await notify(row.user_id, 'resident_id', 'Your Resident ID application was declined', reason, id);
  res.json({ ok: true });
});

/** After the cards came out of the printer. Also used for reprints (counted and logged). */
residentIdsRouter.post('/manage/resident-ids/mark-printed', ...staff, async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.uuid()).min(1).max(100) }), req.body);
  const rows = check(
    await db.from('resident_id_applications').select('id, user_id, status, print_count, id_number').in('id', ids),
  ) as { id: string; user_id: string; status: string; print_count: number; id_number: string | null }[];
  const now = new Date().toISOString();
  for (const r of rows) {
    if (!['for_printing', 'printed', 'released'].includes(r.status)) continue;
    const first = r.status === 'for_printing';
    check(
      await db
        .from('resident_id_applications')
        .update({ status: first ? 'printed' : r.status, printed_at: now, printed_by: req.auth!.userId, print_count: r.print_count + 1 })
        .eq('id', r.id),
    );
    await audit(req, first ? 'resident_id.print' : 'resident_id.reprint', { type: 'resident_id', id: r.id }, { id_number: r.id_number, copy: r.print_count + 1 });
    if (first) {
      await notify(r.user_id, 'resident_id', 'Your Resident ID is ready', 'Please claim it at the barangay hall. Bring a valid ID; your right thumbmark will be taken on release.', r.id);
    }
  }
  res.json({ ok: true });
});

residentIdsRouter.post('/manage/resident-ids/:id/release', ...staff, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = await load(id);
  if (row.status !== 'printed') throw badRequest('Print the ID first.');
  check(
    await db
      .from('resident_id_applications')
      .update({ status: 'released', released_at: new Date().toISOString(), released_by: req.auth!.userId })
      .eq('id', id),
  );
  await audit(req, 'resident_id.release', { type: 'resident_id', id });
  // Applied without an account: their sign-in is handed over with the card.
  if (row.created_via === 'guest') {
    const password = temporaryPassword();
    const { error } = await db.auth.admin.updateUserById(row.user_id, { password });
    if (error) throw badRequest('The ID is released, but the sign-in password could not be made. Use "Reset password" in Population, Residents list.');
    await audit(req, 'resident_id.login_handed_over', { type: 'profile', id: row.user_id });
    res.json({ ok: true, login: { id_number: row.id_number, password } });
    return;
  }
  res.json({ ok: true });
});

/** Set or change the Punong Barangay printed on new IDs. Approved IDs keep their name. */
residentIdsRouter.put('/manage/resident-ids/pb-name', ...staff, async (req, res) => {
  const { name } = parse(z.object({ name: z.string().trim().min(3, 'Enter the full name').max(120) }), req.body);
  const s = await settings();
  check(await db.from('barangay_settings').update({ punong_barangay_name: name }).eq('id', 1));
  // A new Punong Barangay means the old signature no longer applies.
  if (s.punong_barangay_name && s.punong_barangay_name !== name && s.punong_barangay_signature_path) {
    check(await db.from('barangay_settings').update({ punong_barangay_signature_path: null }).eq('id', 1));
    await removeFiles(BUCKET, [s.punong_barangay_signature_path]);
  }
  await audit(req, 'settings.punong_barangay', { type: 'settings', id: null }, { from: s.punong_barangay_name, to: name });
  res.json({ ok: true });
});

// The Punong Barangay's signature.
residentIdsRouter.get('/manage/resident-ids/pb-signature', ...staff, async (_req, res) => {
  const s = await settings();
  const urls = await signedUrls(BUCKET, [s.punong_barangay_signature_path], 600);
  res.json({ name: s.punong_barangay_name, url: s.punong_barangay_signature_path ? (urls.get(s.punong_barangay_signature_path) ?? null) : null });
});

residentIdsRouter.post('/manage/resident-ids/pb-signature', ...staff, signatureUpload.single('signature'), async (req, res) => {
  if (!req.file) throw badRequest('Choose the signature image.');
  const s = await settings();
  const saved = await saveFile(BUCKET, 'punong-barangay', req.file, { label: 'The signature' });
  check(await db.from('barangay_settings').update({ punong_barangay_signature_path: saved.path }).eq('id', 1));
  await removeFiles(BUCKET, [s.punong_barangay_signature_path]);
  await audit(req, 'resident_id.pb_signature', { type: 'settings', id: null }, { action: 'replaced' });
  res.json({ ok: true });
});

residentIdsRouter.delete('/manage/resident-ids/pb-signature', ...staff, async (req, res) => {
  const s = await settings();
  check(await db.from('barangay_settings').update({ punong_barangay_signature_path: null }).eq('id', 1));
  await removeFiles(BUCKET, [s.punong_barangay_signature_path]);
  await audit(req, 'resident_id.pb_signature', { type: 'settings', id: null }, { action: 'removed' });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- guests

/** Accounts made without an email get an address that never receives mail. */
export const NO_EMAIL_DOMAIN = 'no-email.invalid'; // reserved name: mail to it can never be delivered
const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newReference = () => 'RID-' + Array.from({ length: 6 }, () => REF_CHARS[randomInt(REF_CHARS.length)]).join('');

const guestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many applications from this connection. Try again later.' } });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Wait 15 minutes and try again.' } });

const guestSchema = applySchema.extend({
  sex: z.enum(['male', 'female'], { error: 'Choose male or female' }),
  purok_id: z.uuid('Choose your purok'),
  email: z.preprocess(blankToNull, z.email('Enter a valid email, or leave it blank').max(254).nullable()),
  privacy_consent: z.literal('true', { error: 'You must agree to the privacy notice' }),
});

/**
 * Apply for a Resident ID without an account. The form makes a pending
 * account nobody can sign in to yet; approval verifies it and adds the
 * person to the residents list. On release, staff get a temporary password
 * to hand over with the card: the person signs in with their ID number.
 * Until then they follow the application with the reference and birthdate.
 */
residentIdsRouter.post(
  '/resident-ids/guest',
  guestLimiter,
  feature,
  upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'signature', maxCount: 1 }]),
  async (req, res) => {
    const { email, privacy_consent: _c, ...body } = parse(guestSchema, req.body);
    // Nobody knows this password: the real one is handed over with the card at the hall.
    const password = randomBytes(24).toString('base64url');
    if (body.birthdate > todayIso()) throw badRequest('birthdate: The birth date cannot be in the future.');
    await refuseDuplicate(body);
    const fullName = normalizeName([body.first_name, body.middle_name, body.last_name, body.suffix].filter(Boolean).join(' '));

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const photo = files?.photo?.[0];
    if (!photo) throw badRequest('photo: Please add your ID photo.');

    const same = check(
      await db.from('profiles').select('id, status').ilike('full_name', fullName).eq('birthdate', body.birthdate).limit(1),
    ) as { id: string; status: string }[];
    if (same.length) {
      // Someone whose earlier guest application was declined or cancelled applies again on the same account.
      const prior = same[0]!.status === 'pending'
        ? (check(await db.from('resident_id_applications').select('status').eq('user_id', same[0]!.id).eq('created_via', 'guest')) as { status: string }[])
        : [];
      if (!prior.length) throw conflict('You already have an account. Sign in first, then apply for your Resident ID.');
      if (prior.some((p) => OPEN.includes(p.status))) throw conflict('You already have an application in progress. Check it with your reference number and birthdate.');
      const reference = newReference();
      const userId = same[0]!.id;
      const savedPhoto = await saveFile(BUCKET, userId, photo, { label: 'The ID photo' });
      const sig = files?.signature?.[0];
      const savedSig = sig ? await saveFile(BUCKET, userId, sig, { label: 'The signature' }) : null;
      const { data: app, error } = await db
        .from('resident_id_applications')
        .insert({ ...body, user_id: userId, photo_path: savedPhoto.path, signature_path: savedSig?.path ?? null, reference_no: reference, created_via: 'guest' })
        .select('id')
        .single();
      if (error) {
        await removeFiles(BUCKET, [savedPhoto.path, savedSig?.path]);
        throw badRequest('Could not save your application. Please check the details and try again.');
      }
      await audit(req, 'resident_id.apply_guest', { type: 'resident_id', id: app.id }, { reference, again: true });
      res.status(201).json({ id: app.id, reference_no: reference });
      return;
    }

    const reference = newReference();
    const loginEmail = email ?? `${reference.toLowerCase()}@${NO_EMAIL_DOMAIN}`;
    const created = await db.auth.admin.createUser({ email: loginEmail, password, email_confirm: true, user_metadata: { full_name: fullName, via: 'resident_id' } });
    if (created.error || !created.data.user) {
      if (/already|registered|exists/i.test(created.error?.message ?? '')) throw conflict('This email already has an account. Sign in first, then apply for your Resident ID.');
      throw badRequest('Could not make your account. Check the email and try again.');
    }
    const userId = created.data.user.id;
    const saved: (string | null)[] = [];
    try {
      const s = check(await db.from('barangay_settings').select('privacy_notice_version, community_rules_version').eq('id', 1).single()) as {
        privacy_notice_version: string;
        community_rules_version: string;
      };
      const civil = ['single', 'married', 'widowed', 'separated', 'annulled', 'live_in'].includes(body.civil_status ?? '') ? body.civil_status : null;
      const { error: pErr } = await db.from('profiles').insert({
        id: userId,
        email: loginEmail,
        full_name: fullName,
        last_name: normalizeName(body.last_name),
        first_name: normalizeName(body.first_name),
        middle_name: body.middle_name ? normalizeName(body.middle_name) : null,
        suffix: ['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'].includes(body.suffix ?? '') ? body.suffix : null,
        civil_status: civil,
        birthdate: body.birthdate,
        sex: body.sex,
        purok_id: body.purok_id,
        address: body.address,
        phone: body.tel_no,
        status: 'pending',
      });
      if (pErr) {
        if (pErr.code === '23505') throw conflict('You already have an account. Sign in first, then apply for your Resident ID.');
        throw badRequest('Could not save your details. Please check them and try again.');
      }
      await db.from('consents').insert({ user_id: userId, privacy_notice_version: s.privacy_notice_version, community_rules_version: s.community_rules_version, ip_address: req.ip ?? null });
      await db.from('user_preferences').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });

      const savedPhoto = await saveFile(BUCKET, userId, photo, { label: 'The ID photo' });
      saved.push(savedPhoto.path);
      const sig = files?.signature?.[0];
      const savedSig = sig ? await saveFile(BUCKET, userId, sig, { label: 'The signature' }) : null;
      saved.push(savedSig?.path ?? null);

      const app = check(
        await db
          .from('resident_id_applications')
          .insert({ ...body, user_id: userId, photo_path: savedPhoto.path, signature_path: savedSig?.path ?? null, reference_no: reference, created_via: 'guest' })
          .select('id')
          .single(),
      ) as { id: string };
      await audit(req, 'resident_id.apply_guest', { type: 'resident_id', id: app.id }, { reference });
      res.status(201).json({ id: app.id, reference_no: reference });
    } catch (err) {
      await removeFiles(BUCKET, saved);
      await db.auth.admin.deleteUser(userId); // the profile goes with it
      throw err;
    }
  },
);

/**
 * Sign in with a Resident ID number (2026-00001) or an application
 * reference (RID-XXXXXX) and the password chosen on the form.
 * Returns a normal session; the browser keeps it like any other sign-in.
 */
residentIdsRouter.post('/auth/id-login', loginLimiter, async (req, res) => {
  const { login, password } = parse(z.object({ login: z.string().trim().min(4).max(40), password: z.string().min(1).max(72) }), req.body);
  const code = login.toUpperCase();
  const wrong = () => badRequest('Wrong ID number or password.');
  let q = db.from('resident_id_applications').select('user_id, status').limit(1);
  if (/^\d{4}-\d{5}$/.test(code)) q = q.eq('id_number', code);
  else if (/^RID-[A-Z0-9]{6}$/.test(code)) q = q.eq('reference_no', code);
  else throw badRequest('Enter your Resident ID number (for example 2026-00001), your reference (RID-…) or your email.');
  const { data } = await q.maybeSingle();
  if (!data) throw wrong();
  const user = await db.auth.admin.getUserById(data.user_id);
  const email = user.data.user?.email;
  if (!email) throw wrong();
  const auth = createClient(env.supabaseUrl, env.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: session, error } = await auth.auth.signInWithPassword({ email, password });
  if (error || !session.session) throw wrong();
  res.json({ access_token: session.session.access_token, refresh_token: session.session.refresh_token });
});

/** Easy to read aloud and type: no 0/O or 1/l. */
export function temporaryPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => chars[randomInt(chars.length)]).join('');
}

// ---------------------------------------------------------------- follow an application without signing in

const trackLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many tries. Wait 15 minutes and try again.' } });
const trackSchema = z.object({
  reference: z.string().trim().toUpperCase().regex(/^RID-[A-Z0-9]{6}$/, 'Enter the reference, for example RID-7K3P9Q'),
  birthdate: isoDate,
});

async function tracked(input: unknown) {
  const { reference, birthdate } = parse(trackSchema, input);
  const row = check(
    await db.from('resident_id_applications').select(SELECT).eq('reference_no', reference).eq('birthdate', birthdate).maybeSingle(),
  ) as App | null;
  if (!row) throw notFound('No application matches this reference and birthdate.');
  return row;
}

/** Reference + birthdate: see the status, and what to fix if staff asked. */
residentIdsRouter.post('/resident-ids/track', trackLimiter, feature, async (req, res) => {
  const row = await tracked(req.body);
  const [app] = await withUrls([row], { staff: false });
  res.json({ application: app });
});

residentIdsRouter.post(
  '/resident-ids/track/resubmit',
  trackLimiter,
  feature,
  upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'signature', maxCount: 1 }]),
  async (req, res) => {
    const row = await tracked({ reference: req.body?.reference, birthdate: req.body?.track_birthdate });
    await resubmit(row, req);
    res.json({ ok: true });
  },
);
