import { randomInt } from 'node:crypto';
import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, requireAuth, requireProfile } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, notFound } from '../lib/errors.js';
import { ageOn } from '../lib/age.js';
import { parse } from '../lib/validate.js';
import { audit, notify, notifyMany } from '../lib/audit.js';
import { removeFiles, saveFile, signedUrls } from '../lib/files.js';
import { csv, subjectFor } from '../lib/staff.js';
import { householdOf } from './extras.js';

/** Programs and distributions: school supplies, relief packs, vaccination, 4Ps payouts. */
export const programsRouter = Router();
programsRouter.use(['/programs', '/manage/programs', '/manage/registrations'], requireAuth, requireProfile);

const BUCKET = 'request-files';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 10 } });

type Program = {
  id: string;
  office_id: string;
  title: string;
  description: string;
  event_date: string | null;
  start_time: string | null;
  venue: string | null;
  target_group: 'residents' | 'youth' | 'parents' | 'seniors' | 'purok' | 'program';
  min_age: number | null;
  max_age: number | null;
  purok_id: string | null;
  assistance_program_id: string | null;
  total_slots: number | null;
  claim_limit: 'person' | 'household';
  claim_deadline: string | null;
  status: 'draft' | 'open' | 'closed' | 'completed';
  post_id: string | null;
  reminder_sent_at: string | null;
  created_at: string;
};
type Requirement = { id: string; program_id: string; item_text: string; when_needed: 'upload_before' | 'bring_on_day'; sort_order: number };
type Registration = {
  id: string;
  program_id: string;
  user_id: string;
  status: 'registered' | 'approved' | 'returned' | 'claimed' | 'waitlisted' | 'expired' | 'cancelled';
  return_reason: string | null;
  claim_code: string;
  claimed_at: string | null;
  claimed_by: string | null;
  bring_checks: string[];
  assisted_by: string | null;
  created_at: string;
};
const HOLDS_SLOT = ['registered', 'approved', 'returned', 'claimed'];

// No look-alike characters (0/O, 1/I) so codes read well over the phone.
function claimCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 8 }, () => chars[randomInt(chars.length)]).join('');
}

async function getProgram(id: string): Promise<Program> {
  const p = check(await db.from('programs').select('*').eq('id', id).maybeSingle()) as Program | null;
  if (!p) throw notFound('Program not found.');
  return p;
}

async function eligible(programId: string, userId: string): Promise<boolean> {
  const { data, error } = await db.rpc('program_eligible', { target_program: programId, viewer: userId });
  if (error) throw error;
  return data === true;
}

/** Everyone who qualifies, worked out in one pass (for announcements and reminders). */
export async function eligibleUsers(p: Program): Promise<string[]> {
  const settings = check(await db.from('barangay_settings').select('youth_min_age, youth_max_age, senior_age').eq('id', 1).single()) as {
    youth_min_age: number;
    youth_max_age: number;
    senior_age: number;
  };
  type P = { id: string; birthdate: string; purok_id: string | null; is_parent_guardian: boolean };
  const people: P[] = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await db.from('profiles').select('id, birthdate, purok_id, is_parent_guardian').eq('status', 'verified').range(from, from + 999)) as P[];
    people.push(...page);
    if (page.length < 1000) break;
  }
  let members = new Set<string>();
  if (p.target_group === 'program' && p.assistance_program_id) {
    const rows = check(await db.from('assistance_beneficiaries').select('user_id').eq('program_id', p.assistance_program_id).eq('status', 'active')) as { user_id: string }[];
    members = new Set(rows.map((r) => r.user_id));
  }
  return people
    .filter((x) => {
      const age = ageOn(x.birthdate);
      if (p.min_age !== null && age < p.min_age) return false;
      if (p.max_age !== null && age > p.max_age) return false;
      switch (p.target_group) {
        case 'residents':
          return true;
        case 'youth':
          return age >= settings.youth_min_age && age <= settings.youth_max_age;
        case 'parents':
          return x.is_parent_guardian;
        case 'seniors':
          return age >= settings.senior_age;
        case 'purok':
          return x.purok_id === p.purok_id;
        case 'program':
          return members.has(x.id);
      }
    })
    .map((x) => x.id);
}

async function slotsTaken(programId: string): Promise<number> {
  const { count } = await db.from('program_registrations').select('id', { count: 'exact', head: true }).eq('program_id', programId).in('status', HOLDS_SLOT);
  return count ?? 0;
}

function deadlinePassed(p: Program) {
  return !!p.claim_deadline && Date.parse(p.claim_deadline) < Date.now();
}

// ---------------------------------------------------------------------
// Residents
// ---------------------------------------------------------------------
programsRouter.get('/programs', async (req, res) => {
  const me = req.auth!.userId;
  const rows = check(await db.from('programs').select('*').in('status', ['open', 'closed']).order('event_date', { ascending: true, nullsFirst: false }).limit(100)) as Program[];
  const mine = check(await db.from('program_registrations').select('program_id, status, claim_code').eq('user_id', me)) as Pick<Registration, 'program_id' | 'status' | 'claim_code'>[];
  const regBy = new Map(mine.map((r) => [r.program_id, r]));
  const verified = req.auth!.profile!.status === 'verified';
  const list = [];
  for (const p of rows) {
    const reg = regBy.get(p.id);
    const ok = verified && (reg ? true : await eligible(p.id, me));
    if (!ok) continue;
    list.push({ ...pickPublic(p), my_status: reg?.status ?? null, claim_code: reg?.claim_code ?? null });
  }
  res.json(list);
});

function pickPublic(p: Program) {
  return {
    id: p.id,
    office_id: p.office_id,
    title: p.title,
    description: p.description,
    event_date: p.event_date,
    start_time: p.start_time,
    venue: p.venue,
    target_group: p.target_group,
    total_slots: p.total_slots,
    claim_limit: p.claim_limit,
    claim_deadline: p.claim_deadline,
    status: p.status,
    post_id: p.post_id,
  };
}

programsRouter.get('/programs/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const p = await getProgram(id);
  const me = req.auth!.userId;
  const reg = check(await db.from('program_registrations').select('*').eq('program_id', id).eq('user_id', me).maybeSingle()) as Registration | null;
  const staff = canManageOffice(req, p.office_id);
  if (!staff && (p.status === 'draft' || (!reg && !(await eligible(id, me))))) throw notFound('Program not found.');
  const reqs = check(await db.from('program_requirements').select('*').eq('program_id', id).order('sort_order')) as Requirement[];
  const taken = await slotsTaken(id);
  let files: { requirement_id: string; id: string }[] = [];
  if (reg) files = check(await db.from('program_registration_files').select('id, requirement_id').eq('registration_id', reg.id)) as typeof files;
  res.json({
    program: pickPublic(p),
    requirements: reqs,
    slots_left: p.total_slots === null ? null : Math.max(0, p.total_slots - taken),
    deadline_passed: deadlinePassed(p),
    registration: reg ? { ...reg, uploaded: files.map((f) => f.requirement_id) } : null,
    can_manage: staff,
  });
});

programsRouter.post('/programs/:id/register', upload.any(), async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { for_user_id } = parse(z.object({ for_user_id: z.preprocess((v) => (v === '' ? undefined : v), z.uuid().optional()) }), req.body);
  const p = await getProgram(id);
  if (p.status !== 'open') throw conflict('Registration is closed for this program.');
  if (deadlinePassed(p)) throw conflict('The deadline for this program has passed.');
  const subject = await subjectFor(req, for_user_id);
  if (subject.assistedBy && !canManageOffice(req, p.office_id)) throw forbidden('Only this office can register walk-ins for its programs.');
  if (!(await eligible(id, subject.userId))) throw forbidden('This program is not open to this resident.');

  const existing = check(await db.from('program_registrations').select('*').eq('program_id', id).eq('user_id', subject.userId).maybeSingle()) as Registration | null;
  if (existing && existing.status !== 'cancelled') throw conflict('Already registered for this program.');

  const reqs = check(await db.from('program_requirements').select('*').eq('program_id', id)) as Requirement[];
  const uploadReqs = reqs.filter((r) => r.when_needed === 'upload_before');
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const byField = new Map(files.map((f) => [f.fieldname, f]));
  for (const r of uploadReqs) if (!byField.has(`req_${r.id}`)) throw badRequest(`Please upload: ${r.item_text}`);

  const full = p.total_slots !== null && (await slotsTaken(id)) >= p.total_slots;
  const status: Registration['status'] = full ? 'waitlisted' : uploadReqs.length ? 'registered' : 'approved';
  const stored: { requirement_id: string; file_path: string }[] = [];
  try {
    for (const r of uploadReqs) {
      const s = await saveFile(BUCKET, `programs/${id}/${subject.userId}`, byField.get(`req_${r.id}`)!, { allowPdf: true, label: r.item_text });
      stored.push({ requirement_id: r.id, file_path: s.path });
    }
    let reg: Registration;
    if (existing) {
      const old = check(await db.from('program_registration_files').select('file_path').eq('registration_id', existing.id)) as { file_path: string }[];
      await db.from('program_registration_files').delete().eq('registration_id', existing.id);
      await removeFiles(BUCKET, old.map((o) => o.file_path));
      reg = check(
        await db
          .from('program_registrations')
          .update({ status, return_reason: null, assisted_by: subject.assistedBy, bring_checks: [] })
          .eq('id', existing.id)
          .select('*')
          .single(),
      ) as Registration;
    } else {
      reg = check(
        await db
          .from('program_registrations')
          .insert({ program_id: id, user_id: subject.userId, status, claim_code: claimCode(), assisted_by: subject.assistedBy })
          .select('*')
          .single(),
      ) as Registration;
    }
    if (stored.length) check(await db.from('program_registration_files').insert(stored.map((s) => ({ ...s, registration_id: reg.id }))));
    const msg =
      status === 'waitlisted'
        ? 'All slots are taken. You are on the waitlist and will be told if a slot opens.'
        : status === 'approved'
          ? `You are registered. Show claim code ${reg.claim_code} on the day.`
          : 'Your registration was received. The office will check your files.';
    await notify(subject.userId, 'program', p.title, msg, p.id);
    await audit(req, 'program.registered', { type: 'program_registration', id: reg.id }, { program: id, status, assisted: !!subject.assistedBy });
    res.status(201).json({ status, claim_code: reg.claim_code });
  } catch (err) {
    await removeFiles(BUCKET, stored.map((s) => s.file_path));
    throw err;
  }
});

/** Opens the first waitlisted slot when someone leaves. */
async function promoteWaitlist(p: Program) {
  if (p.total_slots === null || p.status !== 'open' || deadlinePassed(p)) return;
  if ((await slotsTaken(p.id)) >= p.total_slots) return;
  const next = check(
    await db.from('program_registrations').select('*').eq('program_id', p.id).eq('status', 'waitlisted').order('created_at').limit(1).maybeSingle(),
  ) as Registration | null;
  if (!next) return;
  const { count } = await db.from('program_requirements').select('id', { count: 'exact', head: true }).eq('program_id', p.id).eq('when_needed', 'upload_before');
  const files = await db.from('program_registration_files').select('id', { count: 'exact', head: true }).eq('registration_id', next.id);
  // Waitlisted people already uploaded when they registered.
  const status = (count ?? 0) > (files.count ?? 0) ? 'returned' : (count ?? 0) ? 'registered' : 'approved';
  await db.from('program_registrations').update({ status, return_reason: status === 'returned' ? 'A slot opened. Please upload the required files.' : null }).eq('id', next.id);
  await notify(next.user_id, 'program', p.title, `A slot opened for you. Claim code: ${next.claim_code}.`, p.id);
}

programsRouter.post('/programs/:id/cancel', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const p = await getProgram(id);
  const reg = check(await db.from('program_registrations').select('*').eq('program_id', id).eq('user_id', req.auth!.userId).maybeSingle()) as Registration | null;
  if (!reg || ['cancelled', 'claimed', 'expired'].includes(reg.status)) throw conflict('Nothing to cancel.');
  check(await db.from('program_registrations').update({ status: 'cancelled' }).eq('id', reg.id));
  await audit(req, 'program.cancelled', { type: 'program_registration', id: reg.id }, { program: id });
  await promoteWaitlist(p);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Office staff
// ---------------------------------------------------------------------
const programSchema = z
  .object({
    office_id: z.uuid(),
    title: z.string().trim().min(3).max(150),
    description: z.string().trim().max(5000).default(''),
    event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    start_time: z.string().trim().max(40).nullable().default(null),
    venue: z.string().trim().max(200).nullable().default(null),
    target_group: z.enum(['residents', 'youth', 'parents', 'seniors', 'purok', 'program']),
    min_age: z.number().int().min(0).max(120).nullable().default(null),
    max_age: z.number().int().min(0).max(120).nullable().default(null),
    purok_id: z.uuid().nullable().default(null),
    assistance_program_id: z.uuid().nullable().default(null),
    total_slots: z.number().int().min(1).max(100000).nullable().default(null),
    claim_limit: z.enum(['person', 'household']).default('person'),
    claim_deadline: z.iso.datetime({ offset: true }).nullable().default(null),
    status: z.enum(['draft', 'open', 'closed', 'completed']).default('open'),
    requirements: z
      .array(z.object({ item_text: z.string().trim().min(2).max(200), when_needed: z.enum(['upload_before', 'bring_on_day']) }))
      .max(20)
      .default([]),
  })
  .refine((v) => v.target_group !== 'purok' || v.purok_id, { message: 'Pick the purok', path: ['purok_id'] })
  .refine((v) => v.target_group !== 'program' || v.assistance_program_id, { message: 'Pick the assistance program', path: ['assistance_program_id'] })
  .refine((v) => v.min_age === null || v.max_age === null || v.min_age <= v.max_age, { message: 'Minimum age is above the maximum', path: ['min_age'] });

programsRouter.get('/manage/programs', async (req, res) => {
  const offices = req.auth!.managedOfficeIds;
  if (!offices.length) throw forbidden();
  const rows = check(await db.from('programs').select('*').in('office_id', offices).order('created_at', { ascending: false }).limit(200)) as Program[];
  const ids = rows.map((r) => r.id);
  const regs = ids.length ? (check(await db.from('program_registrations').select('program_id, status').in('program_id', ids)) as { program_id: string; status: string }[]) : [];
  res.json(
    rows.map((p) => {
      const mine = regs.filter((r) => r.program_id === p.id);
      const counts: Record<string, number> = {};
      for (const r of mine) counts[r.status] = (counts[r.status] ?? 0) + 1;
      return { ...p, counts };
    }),
  );
});

programsRouter.get('/manage/programs/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const p = await getProgram(id);
  if (!canManageOffice(req, p.office_id)) throw notFound('Program not found.');
  const reqs = check(await db.from('program_requirements').select('*').eq('program_id', id).order('sort_order')) as Requirement[];
  res.json({ program: p, requirements: reqs });
});

async function saveRequirements(programId: string, list: { item_text: string; when_needed: string }[]) {
  const current = check(await db.from('program_requirements').select('id, item_text, when_needed').eq('program_id', programId)) as Requirement[];
  // Keep rows that did not change so uploaded files stay linked.
  const keep = new Set<string>();
  const inserts: Record<string, unknown>[] = [];
  for (const [i, r] of list.entries()) {
    const match = current.find((c) => !keep.has(c.id) && c.item_text === r.item_text && c.when_needed === r.when_needed);
    if (match) {
      keep.add(match.id);
      await db.from('program_requirements').update({ sort_order: i }).eq('id', match.id);
    } else inserts.push({ program_id: programId, item_text: r.item_text, when_needed: r.when_needed, sort_order: i });
  }
  const drop = current.filter((c) => !keep.has(c.id)).map((c) => c.id);
  if (drop.length) check(await db.from('program_requirements').delete().in('id', drop));
  if (inserts.length) check(await db.from('program_requirements').insert(inserts));
}

programsRouter.post('/manage/programs', async (req, res) => {
  const { requirements, ...input } = parse(programSchema, req.body);
  if (!canManageOffice(req, input.office_id)) throw forbidden('You can only add programs for your office.');
  const row = check(await db.from('programs').insert({ ...input, created_by: req.auth!.userId }).select('*').single()) as Program;
  await saveRequirements(row.id, requirements);
  await audit(req, 'program.created', { type: 'program', id: row.id }, { title: row.title });
  res.status(201).json({ id: row.id });
});

programsRouter.put('/manage/programs/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { requirements, ...input } = parse(programSchema, req.body);
  const p = await getProgram(id);
  if (!canManageOffice(req, p.office_id) || !canManageOffice(req, input.office_id)) throw forbidden();
  check(await db.from('programs').update(input).eq('id', id));
  await saveRequirements(id, requirements);
  await audit(req, 'program.updated', { type: 'program', id }, { status: input.status });
  if (input.total_slots !== p.total_slots) await promoteWaitlist({ ...p, ...input });
  res.json({ ok: true });
});

/** One step: a post with the right audience, a message in the group chat, and a notification to everyone who qualifies. */
programsRouter.post('/manage/programs/:id/announce', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { post, chat, notify: doNotify } = parse(z.object({ post: z.boolean().default(true), chat: z.boolean().default(true), notify: z.boolean().default(true) }), req.body);
  const p = await getProgram(id);
  if (!canManageOffice(req, p.office_id)) throw forbidden();
  if (p.status !== 'open') throw conflict('Open the program before announcing it.');

  const when = [p.event_date, p.start_time].filter(Boolean).join(', ');
  const text = [p.description, when && `When: ${when}`, p.venue && `Where: ${p.venue}`, p.claim_deadline && `Register by: ${new Date(p.claim_deadline).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}`, 'Register in the app under Programs.']
    .filter(Boolean)
    .join('\n\n');
  const done: string[] = [];

  if (post && !p.post_id) {
    const feed = check(await db.from('feeds').select('id').eq('office_id', p.office_id).order('is_barangay_wide', { ascending: false }).limit(1).single()) as { id: string };
    const audience = p.target_group === 'program' ? 'program' : p.target_group === 'purok' ? 'purok' : p.target_group;
    const created = check(
      await db
        .from('posts')
        .insert({
          feed_id: feed.id,
          author_id: req.auth!.userId,
          title: p.title,
          body: text,
          category: 'event',
          audience,
          audience_purok_id: p.target_group === 'purok' ? p.purok_id : null,
          audience_program_id: p.target_group === 'program' ? p.assistance_program_id : null,
          for_all_barangay: true,
        })
        .select('id')
        .single(),
    ) as { id: string };
    await db.from('programs').update({ post_id: created.id }).eq('id', id);
    done.push('post');
  }

  if (chat) {
    let chatRow: { id: string } | null = null;
    if (p.target_group === 'program') {
      chatRow = check(await db.from('chats').select('id').eq('rule', 'program').eq('rule_program_id', p.assistance_program_id!).limit(1).maybeSingle()) as { id: string } | null;
    } else if (p.target_group !== 'purok') {
      const slug = { residents: 'kabarangay', youth: 'youth', parents: 'parents', seniors: 'seniors' }[p.target_group];
      chatRow = check(await db.from('chats').select('id').eq('slug', slug).maybeSingle()) as { id: string } | null;
    }
    if (chatRow) {
      await db.from('messages').insert({ chat_id: chatRow.id, sender_id: req.auth!.userId, body: `${p.title}\n\n${text}`.slice(0, 2000) });
      done.push('chat');
    }
  }

  if (doNotify) {
    const users = await eligibleUsers(p);
    await notifyMany(users, 'program', `New: ${p.title}`, when ? `${when}${p.venue ? ` at ${p.venue}` : ''}` : 'Open the app to register.', p.id);
    done.push(`notified ${users.length}`);
  }
  await audit(req, 'program.announced', { type: 'program', id }, { done });
  res.json({ ok: true, done });
});

async function namesFor(ids: string[]) {
  if (!ids.length) return new Map<string, { full_name: string; address: string; purok_id: string | null; birthdate: string }>();
  const rows = check(await db.from('profiles').select('id, full_name, address, purok_id, birthdate').in('id', ids)) as {
    id: string;
    full_name: string;
    address: string;
    purok_id: string | null;
    birthdate: string;
  }[];
  return new Map(rows.map((r) => [r.id, r]));
}

programsRouter.get('/manage/programs/:id/registrations', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { q } = parse(z.object({ q: z.string().trim().max(80).optional() }), req.query);
  const p = await getProgram(id);
  if (!canManageOffice(req, p.office_id)) throw forbidden();
  const regs = check(await db.from('program_registrations').select('*').eq('program_id', id).order('created_at')) as Registration[];
  const people = await namesFor(regs.map((r) => r.user_id));
  const files = regs.length
    ? (check(await db.from('program_registration_files').select('registration_id, requirement_id, file_path').in('registration_id', regs.map((r) => r.id))) as {
        registration_id: string;
        requirement_id: string;
        file_path: string;
      }[])
    : [];
  const urls = await signedUrls(BUCKET, files.map((f) => f.file_path), 1800);
  const needle = q?.toLowerCase();
  res.json(
    regs
      .map((r) => {
        const person = people.get(r.user_id);
        return {
          ...r,
          full_name: person?.full_name ?? '(removed)',
          address: person?.address ?? '',
          files: files.filter((f) => f.registration_id === r.id).map((f) => ({ requirement_id: f.requirement_id, url: urls.get(f.file_path) ?? null })),
        };
      })
      .filter((r) => !needle || r.full_name.toLowerCase().includes(needle) || r.claim_code.toLowerCase() === needle),
  );
});

async function getRegistration(req: Request, id: string) {
  const reg = check(await db.from('program_registrations').select('*').eq('id', id).maybeSingle()) as Registration | null;
  if (!reg) throw notFound('Registration not found.');
  const p = await getProgram(reg.program_id);
  if (!canManageOffice(req, p.office_id)) throw notFound('Registration not found.');
  return { reg, p };
}

programsRouter.post('/manage/registrations/:id/review', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { action, reason } = parse(z.object({ action: z.enum(['approve', 'return', 'cancel']), reason: z.string().trim().max(500).optional() }), req.body);
  const { reg, p } = await getRegistration(req, id);
  if (reg.status === 'claimed') throw conflict('Already claimed.');
  if (action === 'return' && !reason) throw badRequest('Say what needs fixing.');
  const status = action === 'approve' ? 'approved' : action === 'return' ? 'returned' : 'cancelled';
  check(await db.from('program_registrations').update({ status, return_reason: action === 'return' ? reason : null }).eq('id', id));
  const msg =
    action === 'approve'
      ? `You are approved. Show claim code ${reg.claim_code} on the day.`
      : action === 'return'
        ? `Please fix your registration: ${reason}`
        : `Your registration was cancelled.${reason ? ` ${reason}` : ''}`;
  await notify(reg.user_id, 'program', p.title, msg, p.id);
  await audit(req, `program.registration_${action}`, { type: 'program_registration', id }, { reason });
  if (action === 'cancel') await promoteWaitlist(p);
  res.json({ ok: true });
});

/** Claim desk lookup: by QR / claim code, or by name. */
programsRouter.get('/manage/programs/:id/lookup', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { code } = parse(z.object({ code: z.string().trim().min(2).max(80) }), req.query);
  const p = await getProgram(id);
  if (!canManageOffice(req, p.office_id)) throw forbidden();
  const upper = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let regs = check(await db.from('program_registrations').select('*').eq('program_id', id).eq('claim_code', upper)) as Registration[];
  if (!regs.length) {
    const safe = code.replace(/[%_\\,()]/g, '');
    const people = check(await db.from('profiles').select('id').ilike('full_name', `%${safe}%`).limit(20)) as { id: string }[];
    if (people.length) regs = check(await db.from('program_registrations').select('*').eq('program_id', id).in('user_id', people.map((x) => x.id))) as Registration[];
  }
  const people = await namesFor(regs.map((r) => r.user_id));
  const reqs = check(await db.from('program_requirements').select('*').eq('program_id', id).eq('when_needed', 'bring_on_day').order('sort_order')) as Requirement[];
  res.json({
    matches: regs.map((r) => {
      const person = people.get(r.user_id);
      return { ...r, full_name: person?.full_name ?? '(removed)', address: person?.address ?? '', age: person ? ageOn(person.birthdate) : null };
    }),
    bring_on_day: reqs,
  });
});

programsRouter.post('/manage/registrations/:id/claim', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { bring_checks } = parse(z.object({ bring_checks: z.array(z.uuid()).max(30).default([]) }), req.body);
  const { reg, p } = await getRegistration(req, id);
  if (reg.status === 'claimed') throw conflict(`Already claimed on ${new Date(reg.claimed_at!).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}.`);
  if (reg.status !== 'approved') throw conflict(`This registration is "${reg.status}", not approved.`);
  const needed = check(await db.from('program_requirements').select('id, item_text').eq('program_id', p.id).eq('when_needed', 'bring_on_day')) as Requirement[];
  const missing = needed.filter((n) => !bring_checks.includes(n.id));
  if (missing.length) throw badRequest(`Check first: ${missing.map((m) => m.item_text).join(', ')}`);

  if (p.claim_limit === 'household') {
    // Tagged households first; otherwise the same address in the same purok.
    const claimed = check(await db.from('program_registrations').select('user_id').eq('program_id', p.id).eq('status', 'claimed')) as { user_id: string }[];
    const myHouse = await householdOf(reg.user_id);
    if (myHouse) {
      for (const c of claimed) {
        if ((await householdOf(c.user_id)) === myHouse) throw conflict('This household already claimed.');
      }
    }
    const person = (await namesFor([reg.user_id])).get(reg.user_id)!;
    const others = await namesFor(claimed.map((c) => c.user_id));
    const key = (x: { address: string; purok_id: string | null }) => `${x.purok_id}|${x.address.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const hit = [...others.values()].find((o) => key(o) === key(person));
    if (hit) throw conflict(`This household already claimed (${hit.full_name}).`);
  }

  // Conditional update: two desks scanning the same code cannot both release.
  const { data, error } = await db
    .from('program_registrations')
    .update({ status: 'claimed', claimed_at: new Date().toISOString(), claimed_by: req.auth!.userId, bring_checks })
    .eq('id', id)
    .eq('status', 'approved')
    .select('id');
  if (error) throw error;
  if (!data?.length) throw conflict('Already claimed.');
  await notify(reg.user_id, 'program', p.title, 'Claimed. Thank you.', p.id);
  await audit(req, 'program.claimed', { type: 'program_registration', id }, { program: p.id });
  res.json({ ok: true });
});

programsRouter.get('/manage/programs/:id/export', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const p = await getProgram(id);
  if (!canManageOffice(req, p.office_id)) throw forbidden();
  const regs = check(await db.from('program_registrations').select('*').eq('program_id', id).order('created_at')) as Registration[];
  const people = await namesFor([...regs.map((r) => r.user_id), ...regs.map((r) => r.claimed_by).filter((x): x is string => !!x)]);
  const puroks = new Map((check(await db.from('puroks').select('id, name')) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const rows = [
    ['Name', 'Purok', 'Address', 'Status', 'Claim code', 'Registered', 'Claimed at', 'Released by'],
    ...regs.map((r) => {
      const person = people.get(r.user_id);
      return [
        person?.full_name,
        person?.purok_id ? puroks.get(person.purok_id) : '',
        person?.address,
        r.status,
        r.claim_code,
        r.created_at.slice(0, 10),
        r.claimed_at ? new Date(r.claimed_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) : '',
        r.claimed_by ? people.get(r.claimed_by)?.full_name : '',
      ];
    }),
  ];
  await audit(req, 'program.exported', { type: 'program', id }, { rows: regs.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="program-${id.slice(0, 8)}.csv"`);
  res.send(csv(rows));
});

/** After the claim deadline: no-shows expire and waitlisted people are told. Run by the daily job. */
export async function expireNoShows(): Promise<number> {
  const now = new Date().toISOString();
  const due = check(await db.from('programs').select('*').lt('claim_deadline', now).in('status', ['open', 'closed'])) as Program[];
  let total = 0;
  for (const p of due) {
    const stale = check(await db.from('program_registrations').select('id, user_id, status').eq('program_id', p.id).in('status', ['registered', 'returned', 'waitlisted'])) as Registration[];
    if (!stale.length) continue;
    await db.from('program_registrations').update({ status: 'expired' }).in('id', stale.map((s) => s.id));
    await notifyMany(stale.map((s) => s.user_id), 'program', p.title, 'The deadline passed, so this registration has expired.', p.id);
    total += stale.length;
  }
  return total;
}

/** The day before: reminder to everyone approved. */
export async function programReminders(): Promise<number> {
  const tomorrow = new Date(Date.now() + 8 * 3600 * 1000 + 24 * 3600 * 1000).toISOString().slice(0, 10);
  const due = check(await db.from('programs').select('*').eq('event_date', tomorrow).is('reminder_sent_at', null).in('status', ['open', 'closed'])) as Program[];
  let total = 0;
  for (const p of due) {
    const regs = check(await db.from('program_registrations').select('user_id, claim_code').eq('program_id', p.id).eq('status', 'approved')) as Registration[];
    await notifyMany(regs.map((r) => r.user_id), 'program', `Tomorrow: ${p.title}`, `${p.start_time ?? ''}${p.venue ? ` at ${p.venue}` : ''}. Bring your claim code.`.trim(), p.id);
    await db.from('programs').update({ reminder_sent_at: new Date().toISOString() }).eq('id', p.id);
    total += regs.length;
  }
  return total;
}
