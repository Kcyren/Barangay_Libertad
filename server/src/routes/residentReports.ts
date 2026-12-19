import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, hasRole, requireAuth, requireProfile, requireRole, RECORDS } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { audit, notify } from '../lib/audit.js';
import { removeFiles, saveFile, signedUrls } from '../lib/files.js';
import { isStaff, officeMembers, subjectFor } from '../lib/staff.js';

/** One form for sira, garbage, peace and order, blotter, health, requests and suggestions. */
export const residentReportsRouter = Router();
residentReportsRouter.use(['/resident-reports', '/manage/resident-reports'], requireAuth, requireProfile);

const BUCKET = 'report-photos';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 3 } });

type Category = 'repair' | 'garbage' | 'peace_order' | 'blotter' | 'mediation' | 'health' | 'disaster' | 'request' | 'suggestion' | 'other';
/** Blotters and Katarungang Pambarangay complaints name people: only the Barangay office handles them. */
export const PRIVATE_CATEGORIES = ['blotter', 'mediation'];
const isPrivate = (c: string) => PRIVATE_CATEGORIES.includes(c);
const CATEGORY_OFFICE: Record<Category, string> = {
  repair: 'barangay',
  garbage: 'barangay',
  peace_order: 'tanod',
  blotter: 'barangay',
  mediation: 'barangay',
  health: 'health',
  disaster: 'barangay',
  request: 'barangay',
  suggestion: 'barangay',
  other: 'barangay',
};
const STATUS_TEXT: Record<string, string> = {
  received: 'The office has seen your report.',
  assigned: 'Your report was given to an official to handle.',
  in_progress: 'Work on your report has started.',
  resolved: 'Your report was resolved.',
  closed: 'Your report was closed.',
  rejected: 'Your report was turned down.',
};

type Report = {
  id: string;
  report_number: string;
  user_id: string | null;
  category: Category;
  title: string;
  description: string;
  purok_id: string | null;
  landmark: string | null;
  latitude: number | null;
  longitude: number | null;
  occurred_at: string | null;
  urgency: 'normal' | 'urgent';
  is_anonymous: boolean;
  status: string;
  assigned_office_id: string;
  assigned_to: string | null;
  resolved_at: string | null;
  merged_into: string | null;
  flagged_false: boolean;
  assisted_by: string | null;
  created_at: string;
};

/** Blotters: only the Barangay Admins (Secretary, Punong Barangay) and the assigned official. Never public. */
function canHandle(req: Request, r: Report): boolean {
  if (r.assigned_to === req.auth!.userId) return true;
  if (isPrivate(r.category)) return hasRole(req, ...RECORDS);
  return canManageOffice(req, r.assigned_office_id);
}

const blank = (v: unknown) => (v === '' ? undefined : v);
const createSchema = z
  .object({
    category: z.enum(['repair', 'garbage', 'peace_order', 'blotter', 'mediation', 'health', 'disaster', 'request', 'suggestion', 'other']),
    title: z.string().trim().min(3).max(150),
    description: z.string().trim().min(5).max(5000),
    purok_id: z.preprocess(blank, z.uuid().optional()),
    landmark: z.string().trim().max(200).optional(),
    latitude: z.preprocess(blank, z.coerce.number().min(-90).max(90).optional()),
    longitude: z.preprocess(blank, z.coerce.number().min(-180).max(180).optional()),
    occurred_at: z.preprocess(blank, z.iso.datetime({ offset: true }).optional()),
    urgency: z.enum(['normal', 'urgent']).default('normal'),
    is_anonymous: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
    complainant: z.string().trim().max(200).optional(),
    respondent: z.string().trim().max(200).optional(),
    narrative: z.string().trim().max(5000).optional(),
    witnesses: z.string().trim().max(1000).optional(),
    nature: z.preprocess(blank, z.enum(['neighbor', 'debt', 'minor_offense', 'family', 'other']).optional()),
    for_user_id: z.preprocess(blank, z.uuid().optional()),
  })
  .superRefine((v, ctx) => {
    if (v.is_anonymous && v.category !== 'suggestion') ctx.addIssue({ code: 'custom', message: 'Only suggestions can be sent anonymously', path: ['is_anonymous'] });
    if (isPrivate(v.category)) {
      for (const key of ['complainant', 'respondent', 'narrative'] as const) {
        if (!v[key]) ctx.addIssue({ code: 'custom', message: v.category === 'mediation' ? 'is required for a mediation complaint' : 'is required for blotter reports', path: [key] });
      }
    }
  });

function reportNumber(): string {
  const d = new Date();
  return `RPT-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

residentReportsRouter.post('/resident-reports', upload.array('photos', 3), async (req, res) => {
  const input = parse(createSchema, req.body);
  const subject = await subjectFor(req, input.for_user_id);
  if (subject.profile.status !== 'verified') throw forbidden('Reports open once the account is verified.');

  // Daily limit (staff at the assisted desk are not limited).
  if (!subject.assistedBy) {
    const settings = check(await db.from('barangay_settings').select('report_daily_limit').eq('id', 1).single()) as { report_daily_limit: number };
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await db.from('resident_reports').select('id', { count: 'exact', head: true }).eq('user_id', subject.userId).gte('created_at', since);
    if ((count ?? 0) >= settings.report_daily_limit) throw new HttpError(429, `You can send up to ${settings.report_daily_limit} reports a day. For emergencies, call the hotline.`);
  }

  const office = check(await db.from('offices').select('id').eq('slug', CATEGORY_OFFICE[input.category]).single()) as { id: string };
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const stored: string[] = [];
  try {
    for (const f of files) stored.push((await saveFile(BUCKET, `${subject.userId}`, f, { label: 'Each photo' })).path);
    const row = check(
      await db
        .from('resident_reports')
        .insert({
          report_number: reportNumber(),
          user_id: subject.userId,
          category: input.category,
          title: input.title,
          description: input.description,
          purok_id: input.purok_id ?? null,
          landmark: input.landmark || null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          occurred_at: input.occurred_at ?? null,
          urgency: input.category === 'disaster' ? 'urgent' : input.urgency,
          is_anonymous: input.is_anonymous,
          assigned_office_id: office.id,
          assisted_by: subject.assistedBy,
        })
        .select('*')
        .single(),
    ) as Report;
    if (stored.length) check(await db.from('resident_report_photos').insert(stored.map((photo_path) => ({ report_id: row.id, photo_path }))));
    if (isPrivate(input.category)) {
      check(
        await db.from('blotter_details').insert({
          report_id: row.id,
          complainant: input.complainant!,
          respondent: input.respondent!,
          narrative: input.narrative!,
          witnesses: input.witnesses || null,
        }),
      );
    }
    if (input.category === 'mediation') {
      const caseNo = check(await db.rpc('next_kp_case_no')) as string;
      check(await db.from('kp_cases').insert({ report_id: row.id, case_no: caseNo, nature: input.nature ?? null }));
    }
    await db.from('resident_report_updates').insert({ report_id: row.id, actor_id: req.auth!.userId, new_status: 'submitted', message: subject.assistedBy ? 'Filed at the barangay hall (assisted desk).' : null });
    await notify(subject.userId, 'report', 'Report received', `Report ${row.report_number}: ${row.title}`, row.id);
    await audit(req, 'resident_report.submitted', { type: 'resident_report', id: row.id }, { category: input.category, urgency: input.urgency, assisted: !!subject.assistedBy });
    res.status(201).json({ id: row.id, report_number: row.report_number });
  } catch (err) {
    await removeFiles(BUCKET, stored);
    throw err;
  }
});

async function presentList(rows: Report[], staff: boolean) {
  const [offices, puroks] = await Promise.all([db.from('offices').select('id, name'), db.from('puroks').select('id, name')]);
  const officeName = new Map((check(offices) as { id: string; name: string }[]).map((o) => [o.id, o.name]));
  const purokName = new Map((check(puroks) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  let names = new Map<string, string>();
  if (staff) {
    const ids = [...new Set(rows.flatMap((r) => [r.is_anonymous ? null : r.user_id, r.assigned_to]).filter((x): x is string => !!x))];
    if (ids.length) names = new Map((check(await db.from('profiles').select('id, full_name').in('id', ids)) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  }
  return rows.map((r) => ({
    id: r.id,
    report_number: r.report_number,
    category: r.category,
    title: r.title,
    status: r.status,
    urgency: r.urgency,
    purok: r.purok_id ? (purokName.get(r.purok_id) ?? null) : null,
    office: officeName.get(r.assigned_office_id) ?? null,
    created_at: r.created_at,
    merged_into: r.merged_into,
    ...(staff
      ? {
          reporter_name: r.is_anonymous ? 'Anonymous' : r.user_id ? (names.get(r.user_id) ?? null) : null,
          assigned_to_name: r.assigned_to ? (names.get(r.assigned_to) ?? null) : null,
          flagged_false: r.flagged_false,
        }
      : {}),
  }));
}

residentReportsRouter.get('/resident-reports', async (req, res) => {
  const rows = check(await db.from('resident_reports').select('*').eq('user_id', req.auth!.userId).order('created_at', { ascending: false }).limit(100)) as Report[];
  res.json(await presentList(rows, false));
});

residentReportsRouter.get('/resident-reports/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const r = check(await db.from('resident_reports').select('*').eq('id', id).maybeSingle()) as Report | null;
  if (!r) throw notFound('Report not found.');
  const own = r.user_id === req.auth!.userId;
  const staff = canHandle(req, r);
  if (!own && !staff) throw notFound('Report not found.');

  const kp = r.category === 'mediation' ? await loadKp(id, staff) : null;
  const [updates, photos, blotter] = await Promise.all([
    db.from('resident_report_updates').select('*').eq('report_id', id).order('created_at'),
    db.from('resident_report_photos').select('id, photo_path, kind').eq('report_id', id),
    isPrivate(r.category) ? db.from('blotter_details').select('*').eq('report_id', id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  type Update = { actor_id: string | null; is_internal: boolean; [k: string]: unknown };
  let timeline = check(updates) as Update[];
  if (!staff) timeline = timeline.filter((u) => !u.is_internal);
  const photoRows = check(photos) as { id: string; photo_path: string; kind: string }[];
  const urls = await signedUrls(BUCKET, photoRows.map((p) => p.photo_path));
  const [item] = await presentList([r], staff);

  let staffExtra = {};
  if (staff) {
    const actorIds = [...new Set(timeline.map((u) => u.actor_id).filter((x): x is string => !!x))];
    const actors = actorIds.length ? (check(await db.from('profiles').select('id, full_name').in('id', actorIds)) as { id: string; full_name: string }[]) : [];
    const offices = check(await db.from('offices').select('id, name').order('sort_order')) as { id: string; name: string }[];
    const officeIds = [...new Set([r.assigned_office_id, ...offices.map((o) => o.id)])];
    const staffLists = await Promise.all(officeIds.map(async (oid) => ({ office_id: oid, people: await officeMembers(oid) })));
    let reporter = null;
    if (!r.is_anonymous && r.user_id) {
      reporter = check(await db.from('profiles').select('full_name, phone, address').eq('id', r.user_id).maybeSingle());
    }
    // Quiet warning for the Secretary: open blotters naming the same respondent or in the same purok. Never blocks.
    let repeatWarnings: unknown[] = [];
    const b = check(blotter) as { respondent: string } | null;
    if (b) {
      const safe = b.respondent.replace(/[%_\\,()]/g, '');
      const rows = check(
        await db
          .from('blotter_details')
          .select('report_id, respondent, resident_reports!inner(report_number, status, purok_id, created_at)')
          .neq('report_id', id)
          .ilike('respondent', `%${safe}%`)
          .limit(10),
      ) as unknown as { report_id: string; respondent: string; resident_reports: { report_number: string; status: string } }[];
      repeatWarnings = rows
        .filter((x) => !['closed', 'rejected'].includes(x.resident_reports.status))
        .map((x) => ({ report_id: x.report_id, report_number: x.resident_reports.report_number, respondent: x.respondent, status: x.resident_reports.status }));
    }
    staffExtra = {
      actor_names: Object.fromEntries(actors.map((a) => [a.id, a.full_name])),
      offices,
      staff_by_office: staffLists,
      reporter,
      repeat_warnings: repeatWarnings,
      assigned_office_id: r.assigned_office_id,
      assigned_to: r.assigned_to,
    };
  }

  res.json({
    report: {
      ...item,
      description: r.description,
      landmark: r.landmark,
      latitude: r.latitude,
      longitude: r.longitude,
      occurred_at: r.occurred_at,
      is_anonymous: r.is_anonymous,
      resolved_at: r.resolved_at,
      photos: photoRows.map((p) => ({ id: p.id, kind: p.kind, url: urls.get(p.photo_path) ?? null })),
      blotter: check(blotter),
      kp_case: kp,
    },
    timeline,
    can_handle: staff,
    ...staffExtra,
  });
});

// ---------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------
residentReportsRouter.get('/manage/resident-reports', async (req, res) => {
  const { category, status, purok_id, from, to, mine } = parse(
    z.object({
      category: z.string().max(20).optional(),
      status: z.string().max(20).optional(),
      purok_id: z.uuid().optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      mine: z.enum(['true', 'false']).optional(),
    }),
    req.query,
  );
  if (!isStaff(req)) throw forbidden();
  let query = db.from('resident_reports').select('*').order('created_at', { ascending: false }).limit(300);
  if (category) query = query.eq('category', category);
  if (status === 'open' || !status) query = query.in('status', ['submitted', 'received', 'assigned', 'in_progress']);
  else if (status !== 'all') query = query.eq('status', status);
  if (purok_id) query = query.eq('purok_id', purok_id);
  if (from) query = query.gte('created_at', `${from}T00:00:00+08:00`);
  if (to) query = query.lte('created_at', `${to}T23:59:59+08:00`);
  if (mine === 'true') query = query.eq('assigned_to', req.auth!.userId);
  const rows = (check(await query) as Report[]).filter((r) => canHandle(req, r));
  res.json(await presentList(rows, true));
});

const updateSchema = z.object({
  status: z.enum(['received', 'assigned', 'in_progress', 'resolved', 'closed', 'rejected']).optional(),
  message: z.string().trim().max(2000).optional(),
  is_internal: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
  assigned_office_id: z.preprocess(blank, z.uuid().optional()),
  assigned_to: z.preprocess(blank, z.uuid().optional()),
  logbook_entry_no: z.string().trim().max(60).optional(),
});

residentReportsRouter.post('/manage/resident-reports/:id/update', upload.single('resolution_photo'), async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(updateSchema, req.body);
  const r = check(await db.from('resident_reports').select('*').eq('id', id).maybeSingle()) as Report | null;
  if (!r || !canHandle(req, r)) throw notFound('Report not found.');
  if (input.status === 'rejected' && !input.message) throw badRequest('Give the resident a reason.');

  const change: Record<string, unknown> = {};
  if (input.status) change.status = input.status;
  if (input.status === 'resolved') change.resolved_at = new Date().toISOString();
  if (input.assigned_office_id && input.assigned_office_id !== r.assigned_office_id) {
    if (isPrivate(r.category)) throw badRequest('Blotters and mediation complaints stay with the Barangay office.');
    change.assigned_office_id = input.assigned_office_id;
  }
  if (input.assigned_to !== undefined && input.assigned_to !== r.assigned_to) {
    change.assigned_to = input.assigned_to;
    if (!input.status && ['submitted', 'received'].includes(r.status)) change.status = 'assigned';
  }
  if (Object.keys(change).length) check(await db.from('resident_reports').update(change).eq('id', id));

  if (input.logbook_entry_no !== undefined && isPrivate(r.category)) {
    check(await db.from('blotter_details').update({ logbook_entry_no: input.logbook_entry_no || null }).eq('report_id', id));
  }
  if (req.file) {
    const stored = await saveFile(BUCKET, `${r.user_id ?? 'staff'}/resolution`, req.file, { label: 'The proof photo' });
    check(await db.from('resident_report_photos').insert({ report_id: id, photo_path: stored.path, kind: 'resolution' }));
  }

  const newStatus = (change.status as string | undefined) ?? null;
  if (newStatus || input.message || change.assigned_to !== undefined) {
    let message = input.message ?? null;
    if (change.assigned_to) {
      const person = check(await db.from('profiles').select('full_name').eq('id', change.assigned_to as string).maybeSingle()) as { full_name: string } | null;
      message = [message, `Assigned to ${person?.full_name ?? 'an official'}.`].filter(Boolean).join(' ');
    }
    await db.from('resident_report_updates').insert({
      report_id: id,
      actor_id: req.auth!.userId,
      old_status: newStatus ? r.status : null,
      new_status: newStatus,
      message,
      is_internal: input.is_internal,
    });
  }
  // Every change the resident can see notifies them.
  if (r.user_id && !input.is_internal && (newStatus || input.message)) {
    const closing = !!newStatus && ['resolved', 'closed', 'rejected'].includes(newStatus);
    await notify(r.user_id, 'report', `Report ${r.report_number}: ${newStatus ? STATUS_TEXT[newStatus] : 'New reply from the office'}`, `${input.message ?? r.title}${closing ? ' Please rate how we handled it: open the report and tap the stars.' : ''}`, id);
  }
  if (change.assigned_to) {
    await notify(change.assigned_to as string, 'report', 'A report was assigned to you', `${r.report_number}: ${r.title}`, id);
  }
  await audit(req, 'resident_report.updated', { type: 'resident_report', id }, { ...change, internal: input.is_internal });
  res.json({ ok: true });
});

/** Ten reports of the same broken streetlight become one. */
residentReportsRouter.post('/manage/resident-reports/:id/merge', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { into } = parse(z.object({ into: z.string().trim().min(3).max(40) }), req.body);
  const r = check(await db.from('resident_reports').select('*').eq('id', id).maybeSingle()) as Report | null;
  if (!r || !canHandle(req, r)) throw notFound('Report not found.');
  const target = check(await db.from('resident_reports').select('*').eq('report_number', into).maybeSingle()) as Report | null;
  if (!target || !canHandle(req, target)) throw notFound('The report to merge into was not found.');
  if (target.id === id) throw badRequest('A report cannot be merged into itself.');
  if (target.merged_into) throw conflict('That report was itself merged. Use the main report.');
  check(await db.from('resident_reports').update({ merged_into: target.id, status: 'closed' }).eq('id', id));
  await db.from('resident_report_updates').insert({ report_id: id, actor_id: req.auth!.userId, old_status: r.status, new_status: 'closed', message: `Merged into report ${target.report_number}, which tracks the same problem.` });
  if (r.user_id) await notify(r.user_id, 'report', `Report ${r.report_number} merged`, `It is tracked together with report ${target.report_number}.`, id);
  await audit(req, 'resident_report.merged', { type: 'resident_report', id }, { into: target.id });
  res.json({ ok: true });
});

residentReportsRouter.post('/manage/resident-reports/:id/flag', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { flagged } = parse(z.object({ flagged: z.boolean() }), req.body);
  const r = check(await db.from('resident_reports').select('*').eq('id', id).maybeSingle()) as Report | null;
  if (!r || !canHandle(req, r)) throw notFound('Report not found.');
  check(await db.from('resident_reports').update({ flagged_false: flagged }).eq('id', id));
  await audit(req, flagged ? 'resident_report.flagged_false' : 'resident_report.unflagged', { type: 'resident_report', id }, { reporter: r.user_id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Katarungan pang Barangay cases (category 'mediation')
// ---------------------------------------------------------------------
type KpCase = { id: string; report_id: string; case_no: string; stage: string; [k: string]: unknown };

async function loadKp(reportId: string, staff: boolean) {
  const c = check(await db.from('kp_cases').select('*').eq('report_id', reportId).maybeSingle()) as KpCase | null;
  if (!c) return null;
  const hearings = check(await db.from('kp_hearings').select('*').eq('case_id', c.id).order('scheduled_at')) as Record<string, unknown>[];
  return { ...c, hearings: staff ? hearings : hearings.map((h) => ({ ...h, result_note: null })) };
}

const kpStaff = [requireAuth, requireProfile];
async function kpFor(req: Request, caseId: string) {
  if (!hasRole(req, ...RECORDS)) throw forbidden('Only the Barangay office handles Katarungan pang Barangay cases.');
  const c = check(await db.from('kp_cases').select('*').eq('id', caseId).maybeSingle()) as KpCase | null;
  if (!c) throw notFound('Case not found.');
  const r = check(await db.from('resident_reports').select('id, user_id, status, report_number').eq('id', c.report_id).single()) as { id: string; user_id: string | null; status: string; report_number: string };
  return { c, r };
}

async function kpLog(req: Request, r: { id: string; user_id: string | null; status: string }, message: string, newStatus?: string) {
  await db.from('resident_report_updates').insert({ report_id: r.id, actor_id: req.auth!.userId, old_status: newStatus ? r.status : null, new_status: newStatus ?? null, message });
  if (r.user_id) await notify(r.user_id, 'report', 'Update on your Katarungan pang Barangay case', message, r.id);
}

const phDate = (iso: string) => new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'long', timeStyle: 'short' });
const KIND_TEXT: Record<string, string> = { mediation: 'Mediation with the Punong Barangay', conciliation: 'Conciliation with the Pangkat', arbitration: 'Arbitration' };

residentReportsRouter.post('/manage/kp-cases/:id/hearings', ...kpStaff, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(
    z.object({
      kind: z.enum(['mediation', 'conciliation', 'arbitration']),
      scheduled_at: z.iso.datetime({ offset: true }),
      place: z.string().trim().min(2).max(200).default('Barangay hall'),
    }),
    req.body,
  );
  const { c, r } = await kpFor(req, id);
  if (['settled', 'certificate_issued', 'dismissed', 'withdrawn'].includes(c.stage)) throw conflict('This case is already closed.');
  check(await db.from('kp_hearings').insert({ case_id: c.id, ...input, created_by: req.auth!.userId }));
  const stage = input.kind === 'conciliation' ? 'conciliation' : c.stage === 'filed' ? 'mediation' : c.stage;
  if (stage !== c.stage) check(await db.from('kp_cases').update({ stage }).eq('id', c.id));
  if (['submitted', 'received', 'assigned'].includes(r.status)) check(await db.from('resident_reports').update({ status: 'in_progress' }).eq('id', r.id));
  await kpLog(req, r, `Hearing set: ${KIND_TEXT[input.kind]} on ${phDate(input.scheduled_at)} at ${input.place}. Please come on time and bring a valid ID.`, ['submitted', 'received', 'assigned'].includes(r.status) ? 'in_progress' : undefined);
  await audit(req, 'kp.hearing_set', { type: 'kp_case', id: c.id }, { case_no: c.case_no, kind: input.kind, scheduled_at: input.scheduled_at });
  res.status(201).json({ ok: true });
});

residentReportsRouter.post('/manage/kp-hearings/:id', ...kpStaff, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(z.object({ status: z.enum(['scheduled', 'held', 'postponed', 'no_show']), result_note: z.string().trim().max(2000).optional() }), req.body);
  const h = check(await db.from('kp_hearings').select('id, case_id, scheduled_at, kind').eq('id', id).maybeSingle()) as { id: string; case_id: string; scheduled_at: string; kind: string } | null;
  if (!h) throw notFound('Hearing not found.');
  const { c, r } = await kpFor(req, h.case_id);
  check(await db.from('kp_hearings').update({ status: input.status, result_note: input.result_note || null }).eq('id', id));
  if (input.status === 'postponed') await kpLog(req, r, `The hearing on ${phDate(h.scheduled_at)} was postponed. A new date will be set.`);
  await audit(req, 'kp.hearing_updated', { type: 'kp_case', id: c.id }, { hearing: id, status: input.status });
  res.json({ ok: true });
});

const STAGE_TEXT: Record<string, string> = {
  settled: 'The case was settled. Both sides signed an amicable settlement.',
  certificate_issued: 'No settlement was reached. A Certificate to File Action was issued; you can now bring the case to court or the proper office.',
  dismissed: 'The case was dismissed.',
  withdrawn: 'The complaint was withdrawn.',
  mediation: 'The case is under mediation with the Punong Barangay.',
  conciliation: 'The case was referred to the Pangkat ng Tagapagkasundo for conciliation.',
};

residentReportsRouter.post('/manage/kp-cases/:id/stage', ...kpStaff, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(
    z
      .object({
        stage: z.enum(['mediation', 'conciliation', 'settled', 'certificate_issued', 'dismissed', 'withdrawn']),
        settlement_date: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
        settlement_summary: z.string().trim().max(2000).optional(),
        certificate_no: z.string().trim().max(40).optional(),
        certificate_date: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
        note: z.string().trim().max(1000).optional(),
      })
      .superRefine((v, ctx) => {
        if (v.stage === 'settled' && !v.settlement_date) ctx.addIssue({ code: 'custom', message: 'Enter the settlement date', path: ['settlement_date'] });
        if (v.stage === 'certificate_issued' && (!v.certificate_no || !v.certificate_date)) ctx.addIssue({ code: 'custom', message: 'Enter the certificate number and date', path: ['certificate_no'] });
        if ((v.stage === 'dismissed' || v.stage === 'withdrawn') && !v.note) ctx.addIssue({ code: 'custom', message: 'Give a reason', path: ['note'] });
      }),
    req.body,
  );
  const { c, r } = await kpFor(req, id);
  const closing = ['settled', 'certificate_issued', 'dismissed', 'withdrawn'].includes(input.stage);
  check(
    await db
      .from('kp_cases')
      .update({
        stage: input.stage,
        settlement_date: input.stage === 'settled' ? input.settlement_date : c.settlement_date ?? null,
        settlement_summary: input.stage === 'settled' ? input.settlement_summary || null : c.settlement_summary ?? null,
        certificate_no: input.stage === 'certificate_issued' ? input.certificate_no : c.certificate_no ?? null,
        certificate_date: input.stage === 'certificate_issued' ? input.certificate_date : c.certificate_date ?? null,
        closed_at: closing ? new Date().toISOString() : null,
      })
      .eq('id', c.id),
  );
  const newStatus = closing ? (input.stage === 'settled' || input.stage === 'certificate_issued' ? 'resolved' : 'closed') : 'in_progress';
  if (newStatus !== r.status) {
    check(await db.from('resident_reports').update({ status: newStatus, ...(newStatus === 'resolved' ? { resolved_at: new Date().toISOString() } : {}) }).eq('id', r.id));
  }
  await kpLog(req, r, [STAGE_TEXT[input.stage], input.note].filter(Boolean).join(' '), newStatus !== r.status ? newStatus : undefined);
  await audit(req, 'kp.stage', { type: 'kp_case', id: c.id }, { case_no: c.case_no, from: c.stage, to: input.stage });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Settlement schedule (Katarungang Pambarangay): hearings today, scheduled,
// open cases with no hearing yet, and settled cases. Barangay office only.
// ---------------------------------------------------------------------------
residentReportsRouter.get('/manage/settlements', requireAuth, requireProfile, requireRole(...RECORDS), async (_req, res) => {
  const cases = check(
    await db.from('kp_cases').select('id, report_id, case_no, nature, stage, settlement_date, certificate_no, created_at, resident_reports(report_number, title)').order('created_at', { ascending: false }).limit(500),
  ) as unknown as { id: string; report_id: string; case_no: string; nature: string | null; stage: string; settlement_date: string | null; certificate_no: string | null; created_at: string; resident_reports: { report_number: string; title: string } | null }[];
  const ids = cases.map((c) => c.id);
  const hearings = ids.length
    ? (check(await db.from('kp_hearings').select('id, case_id, kind, scheduled_at, place, status').in('case_id', ids).order('scheduled_at')) as { id: string; case_id: string; kind: string; scheduled_at: string; place: string; status: string }[])
    : [];
  const manila = (d: Date) => new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const today = manila(new Date());
  const open = (s: string) => !['settled', 'certificate_issued', 'dismissed', 'withdrawn'].includes(s);
  const caseOf = new Map(cases.map((c) => [c.id, c]));
  const shape = (c: (typeof cases)[number]) => ({ id: c.id, report_id: c.report_id, case_no: c.case_no, nature: c.nature, stage: c.stage, title: c.resident_reports?.title ?? '', report_number: c.resident_reports?.report_number ?? '', settlement_date: c.settlement_date, certificate_no: c.certificate_no, created_at: c.created_at });
  const upcoming = hearings.filter((h) => h.status === 'scheduled' && manila(new Date(h.scheduled_at)) >= today);
  const withHearing = new Set(upcoming.map((h) => h.case_id));
  res.json({
    today: upcoming.filter((h) => manila(new Date(h.scheduled_at)) === today).map((h) => ({ ...h, case: shape(caseOf.get(h.case_id)!) })),
    scheduled: upcoming.filter((h) => manila(new Date(h.scheduled_at)) > today).map((h) => ({ ...h, case: shape(caseOf.get(h.case_id)!) })),
    unscheduled: cases.filter((c) => open(c.stage) && !withHearing.has(c.id)).map(shape),
    settled: cases.filter((c) => c.stage === 'settled' || c.stage === 'certificate_issued').map(shape),
  });
});
