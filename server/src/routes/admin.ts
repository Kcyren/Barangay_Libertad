import { Router } from 'express';
import { z } from 'zod';
import { db, BUCKET_ID_DOCS } from '../supabase.js';
import { ADMIN_ROLES, RECORDS, hasRole, holdsRole, requireAuth, requireProfile, requireRole } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { ageOn, todayIso } from '../lib/age.js';
import { isoDate, optionalText, parse } from '../lib/validate.js';
import { audit, notify } from '../lib/audit.js';
import { residentFromProfile } from '../lib/residents.js';
import { emailUsers } from '../lib/mailer.js';
import { temporaryPassword } from './residentIds.js';

export const adminRouter = Router();
adminRouter.use('/admin', requireAuth, requireProfile);

const anyAdmin = requireRole(...ADMIN_ROLES);
const verifier = requireRole(...RECORDS);
/** Accounts: suspend or reinstate. The System Administrator helps with logins. */
const accounts = requireRole(...RECORDS, 'super_admin');
const superAdmin = requireRole('super_admin');

const idParam = z.object({ id: z.uuid() });

// ---------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------
adminRouter.get('/admin/dashboard', requireRole(...ADMIN_ROLES, 'vawc_desk'), async (req, res) => {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const r = await q;
    if (r.error) throw r.error;
    return r.count ?? 0;
  };
  const head = { count: 'exact' as const, head: true };

  const result: Record<string, number> = {
    officials_listed: await count(db.from('official_positions').select('id', head)),
    open_reports: await count(db.from('reports').select('id', head).eq('status', 'open')),
    posts_this_week: await count(db.from('posts').select('id', head).is('deleted_at', null).gte('created_at', weekAgo)),
  };

  // Work waiting in the queues this person handles.
  const offices = req.auth!.managedOfficeIds;
  if (offices.length) {
    const types = check(await db.from('request_types').select('id, handled_by_office_id, privacy_level')) as { id: string; handled_by_office_id: string; privacy_level: string }[];
    const mine = types.filter((t) => (t.privacy_level === 'private' ? hasRole(req, ...RECORDS) : offices.includes(t.handled_by_office_id))).map((t) => t.id);
    if (mine.length) result.pending_requests = await count(db.from('document_requests').select('id', head).in('request_type_id', mine).in('status', ['submitted', 'under_review']));
    let rr = db.from('resident_reports').select('id', head).in('assigned_office_id', offices).in('status', ['submitted', 'received', 'assigned', 'in_progress']);
    if (!hasRole(req, ...RECORDS)) rr = rr.not('category', 'in', '(blotter,mediation)');
    result.open_resident_reports = await count(rr);
    result.open_messages = await count(db.from('contact_threads').select('id', head).in('office_id', offices).eq('status', 'open'));
  }
  if (hasRole(req, ...RECORDS)) {
    const { count: reverify } = await db.from('profiles').select('id', head).not('reverify_submitted_at', 'is', null);
    result.reverify_submitted = reverify ?? 0;
    const { count: jobs } = await db.from('job_posts').select('id', head).eq('status', 'pending');
    result.jobs_pending = jobs ?? 0;
  }
  if (holdsRole(req, 'vawc_desk')) {
    result.open_protection = await count(db.from('protection_requests').select('id', head).in('status', ['received', 'in_progress']));
  }

  if (hasRole(req, ...RECORDS)) {
    const [pending, verified, newSignups, rejected, suspended] = await Promise.all([
      count(db.from('verification_requests').select('id', head).eq('status', 'pending')),
      // From the residents list, so office logins (not residents) are not counted.
      count(db.from('residents').select('id', head).eq('status', 'active').not('profile_id', 'is', null)),
      count(db.from('profiles').select('id', head).gte('created_at', weekAgo)),
      count(db.from('profiles').select('id', head).eq('status', 'rejected')),
      count(db.from('profiles').select('id', head).eq('status', 'suspended')),
    ]);
    Object.assign(result, {
      pending_verifications: pending,
      verified_residents: verified,
      new_signups_this_week: newSignups,
      rejected_awaiting_resubmission: rejected,
      suspended_accounts: suspended,
    });
  }
  res.json(result);
});

// ---------------------------------------------------------------------
// Resident verification (Barangay Admin)
// ---------------------------------------------------------------------
adminRouter.get('/admin/verifications', verifier, async (_req, res) => {
  type Row = {
    id: string;
    id_type: string;
    id_photo_path: string | null;
    created_at: string;
    profile: {
      id: string;
      full_name: string;
      birthdate: string;
      sex: string | null;
      address: string;
      phone: string | null;
      email: string;
      guardian_name: string | null;
      puroks: { name: string } | null;
    } | null;
  };
  const rows = check(
    await db
      .from('verification_requests')
      .select(
        'id, id_type, id_photo_path, created_at, profile:profiles!verification_requests_user_id_fkey(id, full_name, last_name, first_name, middle_name, suffix, civil_status, place_of_birth, resident_since, birthdate, sex, address, phone, email, guardian_name, puroks(name))',
      )
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(100),
  ) as unknown as Row[];

  const paths = rows.map((r) => r.id_photo_path).filter((p): p is string => !!p);
  const signed = paths.length
    ? check(await db.storage.from(BUCKET_ID_DOCS).createSignedUrls(paths, 10 * 60))
    : [];
  const urlFor = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  res.json(
    rows.map(({ id_photo_path, profile, ...r }) => ({
      ...r,
      id_photo_url: id_photo_path ? (urlFor.get(id_photo_path) ?? null) : null,
      profile: profile && {
        ...profile,
        purok: profile.puroks?.name ?? null,
        age: ageOn(profile.birthdate),
        puroks: undefined,
      },
    })),
  );
});

/** Parts of a sign-up that can be sent back on their own. */
export const FIX_FIELDS = ['name', 'birthdate', 'sex', 'address', 'phone', 'other', 'id_photo'] as const;
const FIX_LABELS: Record<(typeof FIX_FIELDS)[number], string> = { name: 'name', birthdate: 'birthdate', sex: 'sex', address: 'purok and address', phone: 'phone number', other: 'civil status, place of birth, year moved in', id_photo: 'ID photo' };

async function decide(requestId: string, reviewerId: string, decision: 'approved' | 'rejected', reason: string | null, keepPhoto = false) {
  const request = check(
    await db
      .from('verification_requests')
      .update({ status: decision, reviewed_by: reviewerId, reviewed_at: new Date().toISOString(), reason, ...(keepPhoto ? {} : { id_photo_path: null }) })
      .eq('id', requestId)
      .eq('status', 'pending')
      .select('id, user_id')
      .maybeSingle(),
  ) as { id: string; user_id: string } | null;
  return request;
}

adminRouter.post('/admin/verifications/:id/approve', verifier, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const before = check(
    await db.from('verification_requests').select('id_photo_path').eq('id', id).maybeSingle(),
  ) as { id_photo_path: string | null } | null;
  const request = await decide(id, req.auth!.userId, 'approved', null);
  if (!request) throw conflict('This request was already decided or no longer exists.');

  check(
    await db
      .from('profiles')
      .update({ status: 'verified', status_reason: null, verified_at: new Date().toISOString(), verified_by: req.auth!.userId })
      .eq('id', request.user_id),
  );
  // The person joins the residents list (or is linked to the record staff made).
  await residentFromProfile(request.user_id, req.auth!.userId);
  // Data Privacy Act: the ID photo is not needed once the account is verified.
  if (before?.id_photo_path) await db.storage.from(BUCKET_ID_DOCS).remove([before.id_photo_path]);

  await notify(
    request.user_id,
    'verification',
    'Your account is verified',
    'Welcome, kabarangay! Resident feeds, chats and requests are now open to you.',
    request.id,
  );
  void emailUsers(
    [request.user_id],
    'Your barangay account is verified',
    'Welcome, kabarangay! Your account is verified. You can now read resident posts, join the barangay chats and send requests.',
  );
  await audit(req, 'verification.approved', { type: 'profile', id: request.user_id }, { request_id: request.id });
  res.json({ ok: true });
});

adminRouter.post('/admin/verifications/:id/reject', verifier, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason, fields, decline } = parse(
    z.object({ reason: z.string().trim().min(5, 'Give a clear reason').max(500), fields: z.array(z.enum(FIX_FIELDS)).max(10).optional(), decline: z.boolean().optional() }),
    req.body,
  );
  // Declined: not sent back to fix (for example not a resident). They are told to visit the hall.
  const fix: string[] = decline ? ['declined'] : [...new Set(fields ?? [])];
  // The ID photo stays for the next review unless the resident must send a new one.
  const keepPhoto = !decline && fix.length > 0 && !fix.includes('id_photo');
  const before = check(
    await db.from('verification_requests').select('id_photo_path').eq('id', id).maybeSingle(),
  ) as { id_photo_path: string | null } | null;
  const request = await decide(id, req.auth!.userId, 'rejected', reason, keepPhoto);
  if (!request) throw conflict('This request was already decided or no longer exists.');

  check(await db.from('profiles').update({ status: 'rejected', status_reason: reason }).eq('id', request.user_id));
  if (fix.length) await db.from('profiles').update({ fix_fields: fix }).eq('id', request.user_id); // needs migration 1700
  if (before?.id_photo_path && !keepPhoto) await db.storage.from(BUCKET_ID_DOCS).remove([before.id_photo_path]);

  await notify(
    request.user_id,
    'verification',
    decline ? 'Your sign-up was not approved' : 'Your details need fixing',
    decline ? `${reason} If you think this is a mistake, please visit the barangay hall.` : fix.length ? `${reason} Fix only: ${fix.map((k) => FIX_LABELS[k as keyof typeof FIX_LABELS] ?? k).join(', ')}. Everything else stays.` : `${reason} You can update your details and send them again.`,
    request.id,
  );
  void emailUsers(
    [request.user_id],
    decline ? 'Your barangay sign-up was not approved' : 'Your barangay account needs fixing',
    decline
      ? `Your sign-up was not approved: ${reason}\n\nIf you think this is a mistake, please visit the barangay hall.`
      : `Your details were not approved yet: ${reason}\n\nLog in to update your details and send them again.`,
  );
  await audit(req, 'verification.rejected', { type: 'profile', id: request.user_id }, { request_id: request.id, reason });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Accounts (Barangay Admin views and suspends; Super Admin manages roles)
// ---------------------------------------------------------------------
adminRouter.get('/admin/users', accounts, async (req, res) => {
  const { q, status } = parse(
    z.object({
      q: z.string().trim().max(80).optional(),
      status: z.enum(['pending', 'verified', 'rejected', 'suspended']).optional(),
    }),
    req.query,
  );
  let query = db
    .from('profiles')
    .select('id, full_name, email, status, created_at, puroks(name)')
    .order('full_name')
    .limit(100);
  if (status) query = query.eq('status', status);
  if (q) {
    const safe = q.replace(/[%_,()\\]/g, ' ');
    query = query.or(`full_name.ilike.%${safe}%,email.ilike.%${safe}%`);
  }
  type Row = { puroks: { name: string } | null; [k: string]: unknown };
  const rows = check(await query) as unknown as Row[];
  res.json(rows.map(({ puroks, ...r }) => ({ ...r, purok: puroks?.name ?? null })));
});

adminRouter.get('/admin/users/:id', accounts, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const [profile, roles, memberships, programs] = await Promise.all([
    db.from('profiles').select('*, puroks(name)').eq('id', id).maybeSingle(),
    db.from('user_roles').select('id, expires_at, created_at, roles(name, label)').eq('user_id', id),
    db
      .from('office_members')
      .select('id, office_id, position_title, term_start, term_end, is_active, offices(name)')
      .eq('user_id', id)
      .order('term_start', { ascending: false }),
    db
      .from('assistance_beneficiaries')
      .select('id, program_id, beneficiary_no, status, notes, created_at, assistance_programs(name, slug)')
      .eq('user_id', id),
  ]);
  const p = check(profile) as ({ birthdate: string; puroks: { name: string } | null } & Record<string, unknown>) | null;
  if (!p) throw notFound('Account not found.');
  const { puroks, ...rest } = p;
  res.json({
    profile: { ...rest, purok: puroks?.name ?? null, age: ageOn(p.birthdate) },
    roles: check(roles),
    memberships: check(memberships),
    programs: check(programs),
  });
});

const roleSchema = z.object({
  role: z.enum(['super_admin', 'barangay_admin', 'secretary', 'treasurer', 'sk_admin', 'health_admin', 'tanod_admin', 'vawc_desk']),
  expires_at: isoDate.optional(),
});

adminRouter.post('/admin/users/:id/roles', superAdmin, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(roleSchema, req.body);
  const target = check(await db.from('profiles').select('id, status').eq('id', id).maybeSingle()) as {
    status: string;
  } | null;
  if (!target) throw notFound('Account not found.');
  if (target.status !== 'verified') throw badRequest('Only verified accounts can hold an admin role.');
  const role = check(await db.from('roles').select('id').eq('name', input.role).single()) as { id: string };
  check(
    await db.from('user_roles').upsert(
      {
        user_id: id,
        role_id: role.id,
        granted_by: req.auth!.userId,
        expires_at: input.expires_at ? `${input.expires_at}T23:59:59+08:00` : null,
      },
      { onConflict: 'user_id,role_id' },
    ),
  );
  await audit(req, 'role.granted', { type: 'profile', id }, { role: input.role, expires_at: input.expires_at ?? null });
  res.status(201).json({ ok: true });
});

adminRouter.delete('/admin/users/:id/roles/:role', superAdmin, async (req, res) => {
  const { id, role } = parse(idParam.extend({ role: roleSchema.shape.role }), req.params);
  if (id === req.auth!.userId && role === 'super_admin') {
    throw forbidden('You cannot remove your own Super Admin role. Ask another Super Admin.');
  }
  const roleRow = check(await db.from('roles').select('id').eq('name', role).single()) as { id: string };
  check(await db.from('user_roles').delete().eq('user_id', id).eq('role_id', roleRow.id));
  await audit(req, 'role.revoked', { type: 'profile', id }, { role });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Team and roles: one page to add people by email and tick their roles
// ---------------------------------------------------------------------
const ROLE_NAMES = roleSchema.shape.role.options;
type TeamRow = { user_id: string; expires_at: string | null; roles: { name: string; label: string } | null; profiles: { full_name: string; email: string; status: string } | null };

async function superAdminCount(): Promise<number> {
  const role = check(await db.from('roles').select('id').eq('name', 'super_admin').single()) as { id: string };
  const rows = check(await db.from('user_roles').select('expires_at').eq('role_id', role.id)) as { expires_at: string | null }[];
  return rows.filter((r) => !r.expires_at || Date.parse(r.expires_at) > Date.now()).length;
}

adminRouter.get('/admin/team', superAdmin, async (_req, res) => {
  const [rows, roles] = await Promise.all([
    db.from('user_roles').select('user_id, expires_at, roles(name, label), profiles!user_roles_user_id_fkey(full_name, email, status)'),
    db.from('roles').select('name, label').order('name'),
  ]);
  const people = new Map<string, { id: string; full_name: string; email: string; status: string; roles: { name: string; label: string; expires_at: string | null }[] }>();
  for (const r of check(rows) as unknown as TeamRow[]) {
    if (!r.roles || !r.profiles) continue;
    if (r.expires_at && Date.parse(r.expires_at) <= Date.now()) continue;
    const p = people.get(r.user_id) ?? { id: r.user_id, ...r.profiles, roles: [] };
    p.roles.push({ ...r.roles, expires_at: r.expires_at });
    people.set(r.user_id, p);
  }
  const list = [...people.values()].sort((a, b) => Number(b.roles.some((x) => x.name === 'super_admin')) - Number(a.roles.some((x) => x.name === 'super_admin')) || a.full_name.localeCompare(b.full_name));
  res.json({ members: list, roles: check(roles) });
});

const teamRolesSchema = z.object({
  roles: z.array(z.enum(ROLE_NAMES)).max(ROLE_NAMES.length),
  expires_at: isoDate.optional(),
});

async function setRoles(req: Parameters<typeof audit>[0], userId: string, wanted: string[], expiresAt?: string) {
  const all = check(await db.from('roles').select('id, name')) as { id: string; name: string }[];
  const current = check(await db.from('user_roles').select('role_id').eq('user_id', userId)) as { role_id: string }[];
  const have = new Set(current.map((c) => all.find((r) => r.id === c.role_id)?.name).filter(Boolean) as string[]);
  const want = new Set(wanted);
  if (have.has('super_admin') && !want.has('super_admin')) {
    if (userId === req.auth!.userId) throw forbidden('You cannot remove your own Super Admin role. Ask another Super Admin.');
    if ((await superAdminCount()) <= 1) throw forbidden('There must always be at least one Super Admin.');
  }
  const add = [...want].filter((n) => !have.has(n));
  const remove = [...have].filter((n) => !want.has(n));
  for (const name of add) {
    check(
      await db.from('user_roles').upsert(
        { user_id: userId, role_id: all.find((r) => r.name === name)!.id, granted_by: req.auth!.userId, expires_at: expiresAt ? `${expiresAt}T23:59:59+08:00` : null },
        { onConflict: 'user_id,role_id' },
      ),
    );
  }
  if (remove.length) check(await db.from('user_roles').delete().eq('user_id', userId).in('role_id', remove.map((n) => all.find((r) => r.name === n)!.id)));
  if (add.length || remove.length) await audit(req, 'role.team_changed', { type: 'profile', id: userId }, { added: add, removed: remove, expires_at: expiresAt ?? null });
  return { add, remove };
}

/** Add a person by the email they signed up with, and give them roles. */
adminRouter.post('/admin/team', superAdmin, async (req, res) => {
  const input = parse(teamRolesSchema.extend({ email: z.email('Enter a valid email').transform((v) => v.trim().toLowerCase()) }), req.body);
  if (!input.roles.length) throw badRequest('Tick at least one role.');
  const target = check(await db.from('profiles').select('id, full_name, status').ilike('email', input.email).maybeSingle()) as { id: string; full_name: string; status: string } | null;
  if (!target) throw notFound('No account uses this email yet. Ask the person to sign up and complete their profile first.');
  if (target.status !== 'verified') throw badRequest(`${target.full_name}'s account is not verified yet. Verify it first under Verifications.`);
  const { add } = await setRoles(req, target.id, input.roles, input.expires_at);
  if (add.length) await notify(target.id, 'role', 'You were added to the barangay team', 'New pages are now in your Workspace menu. Please log out and in again if you do not see them.', null);
  res.status(201).json({ ok: true, id: target.id });
});

/** Set exactly these roles (an empty list removes the person from the team). */
adminRouter.put('/admin/team/:id/roles', superAdmin, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(teamRolesSchema, req.body);
  const target = check(await db.from('profiles').select('id, status').eq('id', id).maybeSingle()) as { id: string; status: string } | null;
  if (!target) throw notFound('Account not found.');
  if (input.roles.length && target.status !== 'verified') throw badRequest('Only verified accounts can hold an admin role.');
  await setRoles(req, id, input.roles, input.expires_at);
  res.json({ ok: true });
});

const membershipSchema = z.object({
  office_id: z.uuid(),
  position_title: optionalText(80),
  term_start: isoDate,
  term_end: isoDate.optional(),
});

adminRouter.post('/admin/users/:id/memberships', superAdmin, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(membershipSchema, req.body);
  if (input.term_end && input.term_end < input.term_start) throw badRequest('The term cannot end before it starts.');
  const target = check(await db.from('profiles').select('status').eq('id', id).maybeSingle()) as { status: string } | null;
  if (!target) throw notFound('Account not found.');
  if (target.status !== 'verified') throw badRequest('Only verified accounts can join an office.');
  const { error } = await db.from('office_members').insert({ user_id: id, ...input, term_end: input.term_end ?? null });
  if (error?.code === '23505') throw conflict('This person already has an active membership in that office.');
  if (error) throw error;
  await audit(req, 'membership.added', { type: 'profile', id }, input);
  res.status(201).json({ ok: true });
});

adminRouter.post('/admin/memberships/:id/end', superAdmin, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = check(
    await db
      .from('office_members')
      .update({ is_active: false, term_end: todayIso() })
      .eq('id', id)
      .eq('is_active', true)
      .select('user_id, office_id')
      .maybeSingle(),
  ) as { user_id: string; office_id: string } | null;
  if (!row) throw notFound('Active membership not found.');
  await audit(req, 'membership.ended', { type: 'profile', id: row.user_id }, { membership_id: id, office_id: row.office_id });
  res.json({ ok: true });
});

adminRouter.post('/admin/users/:id/suspend', accounts, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(500) }), req.body);
  if (id === req.auth!.userId) throw forbidden('You cannot suspend your own account.');
  const targetRoles = check(await db.from('user_roles').select('id').eq('user_id', id)) as unknown[];
  if (targetRoles.length && !hasRole(req, 'super_admin')) {
    throw forbidden('Only the Super Admin can suspend an admin account.');
  }
  const row = check(
    await db
      .from('profiles')
      .update({ status: 'suspended', status_reason: reason })
      .eq('id', id)
      .neq('status', 'suspended')
      .select('id')
      .maybeSingle(),
  );
  if (!row) throw conflict('Account not found or already suspended.');
  await audit(req, 'account.suspended', { type: 'profile', id }, { reason });
  res.json({ ok: true });
});

adminRouter.post('/admin/users/:id/reinstate', accounts, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const row = check(
    await db
      .from('profiles')
      .update({ status: 'verified', status_reason: null })
      .eq('id', id)
      .eq('status', 'suspended')
      .select('id')
      .maybeSingle(),
  );
  if (!row) throw conflict('Account not found or not suspended.');
  await notify(id, 'account', 'Your account is active again', 'You can use the barangay system again.');
  await audit(req, 'account.reinstated', { type: 'profile', id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Assistance programs (4Ps and others). Beneficiary status is sensitive:
// Barangay Admin and Super Admin only.
// ---------------------------------------------------------------------
adminRouter.get('/admin/programs', verifier, async (_req, res) => {
  const programs = check(
    await db.from('assistance_programs').select('id, name, slug, agency, description, is_active').order('name'),
  ) as { id: string }[];
  const counts = check(
    await db.from('assistance_beneficiaries').select('program_id').eq('status', 'active'),
  ) as { program_id: string }[];
  res.json(
    programs.map((p) => ({ ...p, active_beneficiaries: counts.filter((c) => c.program_id === p.id).length })),
  );
});

adminRouter.get('/admin/programs/:id/beneficiaries', verifier, async (req, res) => {
  const { id } = parse(idParam, req.params);
  type Row = {
    profiles: { full_name: string; puroks: { name: string } | null } | null;
    [k: string]: unknown;
  };
  const rows = check(
    await db
      .from('assistance_beneficiaries')
      .select(
        'id, user_id, beneficiary_no, status, notes, created_at, profiles!assistance_beneficiaries_user_id_fkey(full_name, puroks(name))',
      )
      .eq('program_id', id)
      .order('status')
      .order('beneficiary_no'),
  ) as unknown as Row[];
  res.json(
    rows.map(({ profiles, ...r }) => ({
      ...r,
      full_name: profiles?.full_name ?? null,
      purok: profiles?.puroks?.name ?? null,
    })),
  );
});

const tagSchema = z.object({
  program_id: z.uuid(),
  beneficiary_no: optionalText(40),
  notes: optionalText(300),
});

adminRouter.post('/admin/users/:id/programs', verifier, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(tagSchema, req.body);
  const target = check(await db.from('profiles').select('status').eq('id', id).maybeSingle()) as { status: string } | null;
  if (!target) throw notFound('Account not found.');
  if (target.status !== 'verified') throw badRequest('Only verified residents can be tagged as beneficiaries.');
  const program = check(
    await db.from('assistance_programs').select('id, slug').eq('id', input.program_id).maybeSingle(),
  ) as { slug: string } | null;
  if (!program) throw notFound('Program not found.');
  check(
    await db.from('assistance_beneficiaries').upsert(
      { user_id: id, ...input, status: 'active', tagged_by: req.auth!.userId },
      { onConflict: 'program_id,user_id' },
    ),
  );
  await audit(req, 'beneficiary.tagged', { type: 'profile', id }, { program: program.slug, beneficiary_no: input.beneficiary_no });
  res.status(201).json({ ok: true });
});

adminRouter.post('/admin/beneficiaries/:id/status', verifier, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { status } = parse(z.object({ status: z.enum(['active', 'inactive']) }), req.body);
  const row = check(
    await db.from('assistance_beneficiaries').update({ status }).eq('id', id).select('user_id, program_id').maybeSingle(),
  ) as { user_id: string; program_id: string } | null;
  if (!row) throw notFound('Beneficiary entry not found.');
  await audit(req, `beneficiary.${status === 'active' ? 'reactivated' : 'deactivated'}`, { type: 'profile', id: row.user_id }, {
    program_id: row.program_id,
  });
  res.json({ ok: true });
});

adminRouter.post('/admin/users/:id/parent', verifier, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { confirmed } = parse(z.object({ confirmed: z.boolean() }), req.body);
  const row = check(
    await db.from('profiles').update({ is_parent_guardian: confirmed }).eq('id', id).eq('status', 'verified').select('id').maybeSingle(),
  );
  if (!row) throw notFound('Verified account not found.');
  if (confirmed) {
    await notify(id, 'account', 'Parent or guardian confirmed', 'You will now get posts for parents and guardians.');
  }
  await audit(req, confirmed ? 'parent.confirmed' : 'parent.unconfirmed', { type: 'profile', id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Audit logs (Super Admin)
// ---------------------------------------------------------------------
adminRouter.get('/admin/audit', superAdmin, async (req, res) => {
  const { action, before } = parse(
    z.object({ action: z.string().trim().max(60).optional(), before: z.iso.datetime({ offset: true }).optional() }),
    req.query,
  );
  let query = db.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(50);
  if (action) query = query.ilike('action', `${action.replace(/[%_\\]/g, '')}%`);
  if (before) query = query.lt('created_at', before);
  type Row = { actor_id: string | null; created_at: string; [k: string]: unknown };
  const rows = check(await query) as Row[];
  const ids = [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => !!x))];
  const people = ids.length ? (check(await db.from('profiles').select('id, full_name').in('id', ids)) as { id: string; full_name: string }[]) : [];
  const name = new Map(people.map((p) => [p.id, p.full_name]));
  res.json({
    entries: rows.map((r) => ({ ...r, actor_name: r.actor_id ? (name.get(r.actor_id) ?? null) : 'System' })),
    next_before: rows.length === 50 ? rows[rows.length - 1]!.created_at : null,
  });
});

// ---------------------------------------------------------------------
// Barangay settings (Super Admin)
// ---------------------------------------------------------------------
const settingsSchema = z.object({
  barangay_name: z.string().trim().min(2).max(120),
  municipality: optionalText(120),
  province: optionalText(120),
  punong_barangay_name: optionalText(120),
  office_hotline: optionalText(60),
  office_hours: optionalText(120),
  min_signup_age: z.number().int().min(10).max(100),
  minor_signup_age: z.number().int().min(10).max(100).nullable(),
  youth_min_age: z.number().int().min(10).max(40),
  youth_max_age: z.number().int().min(10).max(40),
  senior_age: z.number().int().min(50).max(80),
});

adminRouter.put('/admin/settings', superAdmin, async (req, res) => {
  const input = parse(settingsSchema, req.body);
  if (input.minor_signup_age !== null && input.minor_signup_age > input.min_signup_age) {
    throw badRequest('The minor sign-up age must not be higher than the minimum sign-up age.');
  }
  if (input.youth_min_age > input.youth_max_age) throw badRequest('The youth age range is reversed.');
  check(await db.from('barangay_settings').update(input).eq('id', 1));
  await audit(req, 'settings.updated', { type: 'barangay_settings', id: '1' }, input);
  res.json({ ok: true });
});


// Service settings (Super Admin): limits, hotlines, re-verification, pickup slots.
const serviceSettingsSchema = z.object({
  report_daily_limit: z.number().int().min(1).max(50),
  contact_daily_limit: z.number().int().min(1).max(20),
  hotlines: z.array(z.object({ name: z.string().trim().min(2).max(80), number: z.string().trim().min(3).max(40) })).max(20),
  reverify_months: z.number().int().min(3).max(60).nullable(),
  pickup_slot_minutes: z.number().int().min(10).max(240),
  pickup_slot_capacity: z.number().int().min(1).max(200),
});

adminRouter.get('/admin/settings/services', superAdmin, async (_req, res) => {
  res.json(check(await db.from('barangay_settings').select('report_daily_limit, contact_daily_limit, hotlines, reverify_months, pickup_slot_minutes, pickup_slot_capacity').eq('id', 1).single()));
});

adminRouter.put('/admin/settings/services', superAdmin, async (req, res) => {
  const input = parse(serviceSettingsSchema, req.body);
  check(await db.from('barangay_settings').update(input).eq('id', 1));
  await audit(req, 'settings.services_updated', { type: 'barangay_settings', id: '1' }, input);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// System Administrator: make accounts (one at a time or many from a list) and reset passwords.
// Resident accounts get only a sign-in: the person fills in their details at first sign-in
// and the Secretary verifies them, so the System Administrator never sees residents' records.
// ---------------------------------------------------------------------------

const STAFF_ROLES = ['barangay_admin', 'secretary', 'treasurer', 'sk_admin', 'health_admin', 'tanod_admin', 'vawc_desk', 'super_admin'] as const;
const newAccount = z.object({
  full_name: z.string().trim().min(2, 'Enter the name').max(120),
  email: z.email('Enter a valid email').transform((v) => v.trim().toLowerCase()),
  kind: z.enum(['resident', 'staff']),
  roles: z.array(z.enum(STAFF_ROLES)).max(STAFF_ROLES.length).default([]),
});
type NewAccount = z.infer<typeof newAccount>;

async function makeAccount(req: Parameters<typeof audit>[0], a: NewAccount): Promise<{ email: string; full_name: string; password: string }> {
  if (a.kind === 'staff' && !a.roles.length) throw badRequest(`${a.full_name}: pick at least one role for a staff account.`);
  const password = temporaryPassword();
  const created = await db.auth.admin.createUser({
    email: a.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: a.full_name, via: 'system_admin' },
    app_metadata: a.kind === 'staff' ? { office_account: true } : {},
  });
  if (created.error || !created.data.user) {
    const m = created.error?.message ?? 'could not be made';
    throw m.toLowerCase().includes('already') ? conflict(`${a.email} is already used by another account.`) : badRequest(`${a.email}: ${m}`);
  }
  const userId = created.data.user.id;
  if (a.kind === 'staff') {
    // Office logins are not residents: no personal details and not counted in the population.
    const { error } = await db.from('profiles').insert({
      id: userId, email: a.email, full_name: a.full_name, birthdate: '1990-01-01', sex: null, purok_id: null, phone: null,
      address: 'Barangay Hall', status: 'verified', verified_at: new Date().toISOString(),
    });
    if (error) {
      await db.auth.admin.deleteUser(userId);
      throw badRequest(`${a.email}: ${error.message}`);
    }
    await db.from('user_preferences').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
    await setRoles(req, userId, a.roles);
  }
  await audit(req, 'account.created', { type: 'user', id: userId }, { kind: a.kind, roles: a.roles, email: a.email });
  return { email: a.email, full_name: a.full_name, password };
}

adminRouter.post('/admin/accounts', superAdmin, async (req, res) => {
  const a = parse(newAccount, req.body);
  res.status(201).json(await makeAccount(req, a));
});

/** Many accounts at once, for example from a spreadsheet. Each row succeeds or fails on its own. */
adminRouter.post('/admin/accounts/bulk', superAdmin, async (req, res) => {
  const { rows } = parse(z.object({ rows: z.array(z.unknown()).min(1).max(200) }), req.body);
  const results: { row: number; email: string; full_name: string; password?: string; error?: string }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const p = newAccount.safeParse(rows[i]);
    const raw = rows[i] as { email?: string; full_name?: string };
    if (!p.success) {
      results.push({ row: i + 1, email: String(raw?.email ?? ''), full_name: String(raw?.full_name ?? ''), error: p.error.issues[0]?.message ?? 'Check this row' });
      continue;
    }
    try {
      results.push({ row: i + 1, ...(await makeAccount(req, p.data)) });
    } catch (e) {
      results.push({ row: i + 1, email: p.data.email, full_name: p.data.full_name, error: e instanceof Error ? e.message : 'Could not be made' });
    }
  }
  res.json({ results });
});

/** New temporary password for an account found by its sign-in email. Shown once. */
adminRouter.post('/admin/accounts/reset-password', superAdmin, async (req, res) => {
  const { email } = parse(z.object({ email: z.email('Enter a valid email').transform((v) => v.trim().toLowerCase()) }), req.body);
  let userId = (check(await db.from('profiles').select('id').ilike('email', email).maybeSingle()) as { id: string } | null)?.id ?? null;
  if (!userId) {
    for (let page = 1; page <= 20 && !userId; page++) {
      const { data } = await db.auth.admin.listUsers({ page, perPage: 1000 });
      userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
      if (data.users.length < 1000) break;
    }
  }
  if (!userId) throw notFound('No account uses this email.');
  if (userId === req.auth!.userId) throw badRequest('Change your own password in My account.');
  const password = temporaryPassword();
  const { error } = await db.auth.admin.updateUserById(userId, { password });
  if (error) throw badRequest(error.message);
  await audit(req, 'account.password_reset', { type: 'user', id: userId }, { email });
  await notify(userId, 'account', 'Your password was reset', 'The System Administrator gave you a new temporary password. Change it in My account after you sign in.', null);
  res.json({ email, password });
});

/** Session history: who signed in, when and on what device. For checking misuse. */
adminRouter.get('/admin/sessions', superAdmin, async (_req, res) => {
  const { data, error } = await db.from('login_sessions').select('user_id, device, ip, created_at, profiles:user_id(full_name, email)').order('created_at', { ascending: false }).limit(300);
  if (error) {
    // The embed needs a profiles relation; fall back to names looked up separately.
    const rows = check(await db.from('login_sessions').select('user_id, device, ip, created_at').order('created_at', { ascending: false }).limit(300)) as { user_id: string; device: string; ip: string; created_at: string }[];
    const ids = [...new Set(rows.map((r) => r.user_id))];
    const people = ids.length ? (check(await db.from('profiles').select('id, full_name, email').in('id', ids)) as { id: string; full_name: string; email: string }[]) : [];
    res.json(rows.map((r) => ({ ...r, profiles: people.find((p) => p.id === r.user_id) ?? null })));
    return;
  }
  res.json(data);
});
