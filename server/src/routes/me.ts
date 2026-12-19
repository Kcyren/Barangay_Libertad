import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { db, BUCKET_ID_DOCS } from '../supabase.js';
import { requireAuth, requireProfile } from '../middleware/auth.js';
import { badRequest, check, conflict, HttpError } from '../lib/errors.js';
import { ageOn, normalizeName } from '../lib/age.js';
import { idPhotoUpload, requireImage } from '../lib/uploads.js';
import { isoDate, optionalText, parse } from '../lib/validate.js';
import { audit } from '../lib/audit.js';

export const meRouter = Router();

meRouter.get('/me', requireAuth, async (req, res) => {
  const ctx = req.auth!;
  let preferences = null;
  let verification = null;
  let purok = null;
  let programs: unknown[] = [];
  if (ctx.profile) {
    const [prefs, ver, pur, progs] = await Promise.all([
      db.from('user_preferences').select('text_size, high_contrast, data_saver, language, email_notifications').eq('user_id', ctx.userId).maybeSingle(),
      db
        .from('verification_requests')
        .select('id, status, reason, id_type, created_at, reviewed_at')
        .eq('user_id', ctx.userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      ctx.profile.purok_id
        ? db.from('puroks').select('id, name').eq('id', ctx.profile.purok_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      db
        .from('assistance_beneficiaries')
        .select('beneficiary_no, assistance_programs(name, slug)')
        .eq('user_id', ctx.userId)
        .eq('status', 'active'),
    ]);
    programs = check(progs) ?? [];
    preferences = check(prefs);
    verification = check(ver);
    purok = check(pur);
  }
  const offices = check(await db.from('offices').select('id, name, slug').order('sort_order')) as {
    id: string;
    name: string;
    slug: string;
  }[];
  res.json({
    user: { id: ctx.userId, email: ctx.email },
    office_account: ctx.officeAccount,
    profile: ctx.profile ? { ...ctx.profile, purok } : null,
    roles: ctx.roles,
    managedOffices: offices.filter((o) => ctx.managedOfficeIds.includes(o.id)),
    memberOffices: offices.filter((o) => ctx.memberOfficeIds.includes(o.id)),
    preferences,
    verification,
    programs,
  });
});

const namePart = (max: number) => z.string().trim().min(1).max(max).regex(/^[\p{L}][\p{L} .'-]*$/u, 'Use letters only');
const onboardingSchema = z.object({
  // Either the name parts (current form) or full_name (older app versions).
  last_name: namePart(60).optional(),
  first_name: namePart(60).optional(),
  middle_name: z.preprocess((v) => (v === '' ? undefined : v), namePart(60).optional()),
  suffix: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['Jr.', 'Sr.', 'II', 'III', 'IV', 'V']).optional()),
  full_name: z.string().trim().min(2).max(120).optional(),
  civil_status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['single', 'married', 'widowed', 'separated', 'annulled', 'live_in']).optional()),
  place_of_birth: optionalText(120),
  resident_since: z.preprocess((v) => (v === '' || v === undefined ? undefined : Number(v)), z.number().int().min(1900).max(2100).optional()),
  birthdate: isoDate,
  sex: z.enum(['male', 'female']),
  purok_id: z.uuid('Choose your purok'),
  address: z.string().trim().min(5).max(250),
  phone: optionalText(20).refine((v) => !v || /^[0-9+\-\s()]{7,20}$/.test(v), 'Enter a valid phone number'),
  id_type: z.string().trim().min(2).max(60),
  privacy_consent: z.literal('true', { error: 'You must agree to the privacy notice' }),
  rules_consent: z.literal('true', { error: 'You must agree to the community rules' }),
  guardian_name: optionalText(120),
  guardian_consent: z.string().optional(),
});

const onboardingLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });

/**
 * Creates the resident profile and a verification request, or resubmits
 * after a rejection. The account stays Pending until a Barangay Admin decides.
 */
meRouter.post('/me/onboarding', onboardingLimiter, requireAuth, idPhotoUpload.single('id_photo'), async (req, res) => {
  const ctx = req.auth!;
  const existing = ctx.profile;
  if (existing && existing.status !== 'rejected') {
    throw conflict(
      existing.status === 'pending'
        ? 'Your details were already sent and are waiting for review.'
        : 'Your profile is already set up.',
    );
  }

  const input = parse(onboardingSchema, req.body);
  const builtName = input.first_name && input.last_name
    ? [input.first_name, input.middle_name, input.last_name, input.suffix].filter(Boolean).join(' ')
    : input.full_name;
  if (!builtName) throw badRequest('Enter your first and last name.');
  if (input.resident_since && input.resident_since > new Date().getFullYear()) throw badRequest('Enter a valid year.');
  // Sent back to fix only some parts: the old ID photo is reused unless it is one of them.
  const rawFix = existing?.status === 'rejected' ? ((existing as { fix_fields?: string[] | null }).fix_fields ?? []) : [];
  // Declined sign-ups fill in the whole form again.
  const fix = rawFix.filter((k) => k !== 'declined');
  let keptPath: string | null = null;
  let keptFrom: string | null = null;
  if (fix.length && !fix.includes('id_photo') && !req.file) {
    const last = check(
      await db.from('verification_requests').select('id, id_photo_path').eq('user_id', ctx.userId).not('id_photo_path', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ) as { id: string; id_photo_path: string } | null;
    keptPath = last?.id_photo_path ?? null;
    keptFrom = last?.id ?? null;
  }
  const photo = keptPath ? null : requireImage(req.file, 'A photo of a valid ID or proof of residency');

  const settings = check(
    await db
      .from('barangay_settings')
      .select('min_signup_age, minor_signup_age, privacy_notice_version, community_rules_version')
      .eq('id', 1)
      .single(),
  ) as { min_signup_age: number; minor_signup_age: number | null; privacy_notice_version: string; community_rules_version: string };

  const birth = new Date(`${input.birthdate}T00:00:00`);
  if (Number.isNaN(birth.getTime()) || birth > new Date()) throw badRequest('Enter a valid birthdate.');
  const age = ageOn(input.birthdate);
  if (age > 120) throw badRequest('Enter a valid birthdate.');
  const lowest = settings.minor_signup_age ?? settings.min_signup_age;
  if (age < lowest) throw badRequest(`You must be at least ${lowest} years old to sign up.`);
  const isMinor = age < settings.min_signup_age;
  if (isMinor && (!input.guardian_name || input.guardian_consent !== 'true')) {
    throw badRequest("Residents under 18 need a parent's or guardian's name and consent.");
  }

  const purok = check(await db.from('puroks').select('id').eq('id', input.purok_id).maybeSingle());
  if (!purok) throw badRequest('Choose your purok.');

  const path = keptPath ?? `${ctx.userId}/${photo!.name}`;
  if (photo) {
    const upload = await db.storage.from(BUCKET_ID_DOCS).upload(path, photo.buffer, { contentType: photo.mime });
    if (upload.error) throw new HttpError(500, 'Could not save the ID photo. Please try again.');
  }

  try {
    const profileRow = {
      id: ctx.userId,
      email: ctx.email,
      full_name: normalizeName(builtName),
      ...(input.first_name && input.last_name
        ? {
            last_name: normalizeName(input.last_name),
            first_name: normalizeName(input.first_name),
            middle_name: input.middle_name ? normalizeName(input.middle_name) : null,
            suffix: input.suffix ?? null,
          }
        : {}),
      civil_status: input.civil_status ?? null,
      place_of_birth: input.place_of_birth ?? null,
      resident_since: input.resident_since ?? null,
      birthdate: input.birthdate,
      sex: input.sex,
      purok_id: input.purok_id,
      address: input.address,
      phone: input.phone,
      guardian_name: isMinor ? input.guardian_name : null,
      status: 'pending' as const,
      status_reason: null,
      ...(rawFix.length ? { fix_fields: [] } : {}),
    };
    const { error: profileError } = await db.from('profiles').upsert(profileRow);
    if (profileError) {
      if (profileError.code === '23505') {
        throw conflict(
          'An account with this full name and birthdate already exists. If this is you, please visit the barangay hall for help.',
        );
      }
      throw new HttpError(500, 'Could not save your profile.');
    }

    const request = check(
      await db
        .from('verification_requests')
        .insert({ user_id: ctx.userId, id_type: input.id_type, id_photo_path: path })
        .select('id')
        .single(),
    ) as { id: string };
    // The photo moves to the new request, so it is deleted only once.
    if (keptFrom) await db.from('verification_requests').update({ id_photo_path: null }).eq('id', keptFrom);

    check(
      await db.from('consents').insert({
        user_id: ctx.userId,
        privacy_notice_version: settings.privacy_notice_version,
        community_rules_version: settings.community_rules_version,
        guardian_name: isMinor ? input.guardian_name : null,
        ip_address: req.ip ?? null,
      }),
    );
    check(await db.from('user_preferences').upsert({ user_id: ctx.userId }, { onConflict: 'user_id', ignoreDuplicates: true }));

    await audit(req, existing ? 'verification.resubmitted' : 'verification.submitted', {
      type: 'verification_request',
      id: request.id,
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    if (photo) await db.storage.from(BUCKET_ID_DOCS).remove([path]);
    throw err;
  }
});

const preferencesSchema = z.object({
  email_notifications: z.boolean().optional(),
  text_size: z.enum(['normal', 'large', 'xlarge']).optional(),
  high_contrast: z.boolean().optional(),
  data_saver: z.boolean().optional(),
  language: z.enum(['en', 'fil']).optional(),
});

meRouter.put('/me/preferences', requireAuth, requireProfile, async (req, res) => {
  const input = parse(preferencesSchema, req.body);
  const saved = check(
    await db
      .from('user_preferences')
      .upsert({ user_id: req.auth!.userId, ...input }, { onConflict: 'user_id' })
      .select('text_size, high_contrast, data_saver, language, email_notifications')
      .single(),
  );
  res.json(saved);
});

meRouter.get('/me/notifications', requireAuth, requireProfile, async (req, res) => {
  const rows = check(
    await db
      .from('notifications')
      .select('id, type, title, body, reference_id, is_read, created_at')
      .eq('user_id', req.auth!.userId)
      .order('created_at', { ascending: false })
      .limit(30),
  );
  res.json(rows);
});

meRouter.post('/me/notifications/read', requireAuth, requireProfile, async (req, res) => {
  check(await db.from('notifications').update({ is_read: true }).eq('user_id', req.auth!.userId).eq('is_read', false));
  res.json({ ok: true });
});

/** "I'm a parent or guardian": the Barangay Admin confirms it before Parents posts and chat open. */
meRouter.put('/me/parent-claim', requireAuth, requireProfile, async (req, res) => {
  const { claimed } = parse(z.object({ claimed: z.boolean() }), req.body);
  const update = claimed ? { parent_claimed: true } : { parent_claimed: false, is_parent_guardian: false };
  check(await db.from('profiles').update(update).eq('id', req.auth!.userId));
  await audit(req, claimed ? 'parent.claimed' : 'parent.withdrawn', { type: 'profile', id: req.auth!.userId });
  res.json({ ok: true });
});

/** Bell badge: unread notifications plus announcements posted since the home feed was last opened. */
meRouter.get('/me/summary', requireAuth, requireProfile, async (req, res) => {
  const viewer = req.auth!.userId;
  const [unread, latest] = await Promise.all([
    db.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', viewer).eq('is_read', false),
    db.rpc('feed_posts', { viewer, scope: 'home', category_filter: null, before_ts: null, max_rows: 50, pinned: false }),
  ]);
  if (unread.error) throw new HttpError(500, 'Database error.');
  const seen = req.auth!.profile!.feed_seen_at ? Date.parse(req.auth!.profile!.feed_seen_at) : 0;
  const posts = (check(latest) as { publish_at: string; author_id: string | null }[]).filter(
    (p) => Date.parse(p.publish_at) > seen && p.author_id !== viewer,
  );
  res.json({ unread_notifications: unread.count ?? 0, new_posts: posts.length });
});

meRouter.post('/me/feed-seen', requireAuth, requireProfile, async (req, res) => {
  check(await db.from('profiles').update({ feed_seen_at: new Date().toISOString() }).eq('id', req.auth!.userId));
  res.json({ ok: true });
});
