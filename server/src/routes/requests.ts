import { Router, type Request } from 'express';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db } from '../supabase.js';
import { canManageOffice, hasRole, requireAuth, requireProfile, requireRole, RECORDS } from '../middleware/auth.js';
import { badRequest, check, conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { ageOn, todayIso } from '../lib/age.js';
import { isoDate, parse } from '../lib/validate.js';
import { audit, notify } from '../lib/audit.js';
import { emailUsers } from '../lib/mailer.js';
import { removeFiles, saveFile, signedUrls } from '../lib/files.js';
import { subjectFor } from '../lib/staff.js';
import { recordServiceFee } from './funds.js';

/**
 * Request engine: barangay clearance first, then every other certificate,
 * permit and service as a request type with its own form fields, fee,
 * exemptions, what-to-bring list, template and handling office.
 */
export const requestsRouter = Router();
const BUCKET = 'request-files';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

type FormField = { key: string; label: string; type: 'text' | 'textarea' | 'number' | 'date' | 'select'; options?: string[]; required?: boolean };
type RequestType = {
  id: string;
  slug: string;
  name: string;
  category: string;
  description: string | null;
  handled_by_office_id: string;
  form_fields: FormField[];
  purposes: string[];
  privacy_level: 'normal' | 'private';
  requires_pickup: boolean;
  validity_days: number | null;
  number_prefix: string;
  template_title: string | null;
  template_body: string | null;
  /** Only the Punong Barangay approves or denies (migration 1900). */
  needs_pb_approval?: boolean;
  checks_blotter: boolean;
  is_active: boolean;
  sort_order: number;
  service_group?: string | null;
  handled_note?: string | null;
  link_to?: string | null;
};
type DocRequest = {
  id: string;
  request_number: string;
  request_type_id: string;
  user_id: string;
  assisted_by: string | null;
  status: 'submitted' | 'under_review' | 'returned' | 'approved' | 'denied' | 'ready' | 'released' | 'cancelled';
  form_data: Record<string, string>;
  purposes: string[];
  other_purpose: string | null;
  preferred_pickup_date: string | null;
  exemption_type_id: string | null;
  exemption_proof_path: string | null;
  exemption_status: 'none' | 'claimed' | 'approved' | 'rejected';
  fee_shown: number | null;
  fee_charged: number | null;
  paid_at?: string | null;
  or_number: string | null;
  review_note: string | null;
  internal_note: string | null;
  approved_at: string | null;
  issued_date: string | null;
  valid_until: string | null;
  verification_code: string | null;
  ready_at: string | null;
  released_at: string | null;
  released_by: string | null;
  replaces_request_id: string | null;
  is_void: boolean;
  void_reason: string | null;
  created_at: string;
  /** Parts to fix after a return (missing until migration 1500 is run). */
  change_fields?: string[];
};

const STATUS_TEXT: Record<string, string> = {
  submitted: 'Your request was received.',
  under_review: 'The office is checking your details.',
  returned: 'Your request needs fixing.',
  approved: 'Your request was approved.',
  denied: 'Your request was denied.',
  ready: 'Your document is ready for pickup.',
  released: 'Your document was released.',
  cancelled: 'Your request was cancelled.',
};

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------
async function loadTypes(): Promise<RequestType[]> {
  return check(await db.from('request_types').select('*').order('sort_order')) as RequestType[];
}

async function currentFees(): Promise<Map<string, number>> {
  const rows = check(
    await db.from('request_type_fees').select('request_type_id, amount, effective_from').lte('effective_from', todayIso()).order('effective_from', { ascending: false }),
  ) as { request_type_id: string; amount: number }[];
  const map = new Map<string, number>();
  for (const r of rows) if (!map.has(r.request_type_id)) map.set(r.request_type_id, Number(r.amount));
  return map;
}

function displayStatus(r: Pick<DocRequest, 'status' | 'valid_until' | 'is_void'>): string {
  if (r.is_void) return 'void';
  if (r.status === 'released' && r.valid_until && r.valid_until < todayIso()) return 'expired';
  return r.status;
}

/** Barangay Admins handle private types; otherwise admins of the handling office. */
function canHandle(req: Request, type: RequestType): boolean {
  if (type.privacy_level === 'private') return hasRole(req, ...RECORDS);
  return canManageOffice(req, type.handled_by_office_id);
}

async function event(requestId: string, actorId: string | null, from: string | null, to: string | null, message: string | null, internal = false) {
  await db.from('document_request_events').insert({ request_id: requestId, actor_id: actorId, from_status: from, to_status: to, message, is_internal: internal });
}

async function tellResident(r: DocRequest, type: RequestType, status: string, extra = '') {
  const title = `${type.name}: ${STATUS_TEXT[status] ?? status}`;
  const body = `Request ${r.request_number}. ${extra}`.trim();
  await notify(r.user_id, 'request', title, body, r.id);
  void emailUsers([r.user_id], title, `${body}\n\nOpen the barangay app to see the details.`);
}

function validateForm(type: RequestType, data: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of type.form_fields) {
    const raw = data[f.key];
    const value = raw === undefined || raw === null ? '' : String(raw).trim();
    if (!value) {
      if (f.required) throw badRequest(`${f.label} is required.`);
      continue;
    }
    if (value.length > 2000) throw badRequest(`${f.label} is too long.`);
    if (f.type === 'number' && !/^\d+(\.\d+)?$/.test(value)) throw badRequest(`${f.label} must be a number.`);
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw badRequest(`${f.label} must be a date.`);
    if (f.type === 'select' && f.options && !f.options.includes(value)) throw badRequest(`Choose a valid option for ${f.label}.`);
    out[f.key] = value;
  }
  return out;
}

async function present(req: Request, rows: DocRequest[], opts: { staff?: boolean } = {}) {
  if (!rows.length) return [];
  const [types, exemptions] = await Promise.all([loadTypes(), db.from('fee_exemption_types').select('id, name')]);
  const exName = new Map((check(exemptions) as { id: string; name: string }[]).map((e) => [e.id, e.name]));
  const userIds = [...new Set(rows.map((r) => r.user_id))];
  const people = opts.staff
    ? new Map(
        (check(await db.from('profiles').select('id, full_name, purok_id, puroks(name)').in('id', userIds)) as unknown as { id: string; full_name: string; puroks: { name: string } | null }[]).map((p) => [
          p.id,
          p,
        ]),
      )
    : new Map();
  return rows.map((r) => {
    const type = types.find((t) => t.id === r.request_type_id);
    const person = people.get(r.user_id);
    return {
      id: r.id,
      request_number: r.request_number,
      type: type ? { id: type.id, slug: type.slug, name: type.name, requires_pickup: type.requires_pickup } : null,
      status: displayStatus(r),
      raw_status: r.status,
      purposes: r.purposes,
      other_purpose: r.other_purpose,
      form_data: r.form_data,
      preferred_pickup_date: r.preferred_pickup_date,
      exemption: r.exemption_type_id ? { name: exName.get(r.exemption_type_id) ?? 'Exemption', status: r.exemption_status } : null,
      fee: r.fee_charged ?? r.fee_shown,
      fee_locked: r.fee_charged !== null,
      or_number: r.or_number,
      paid_at: r.paid_at ?? null,
      review_note: r.review_note,
      change_fields: r.change_fields ?? [],
      issued_date: r.issued_date,
      valid_until: r.valid_until,
      verification_code: r.status === 'ready' || r.status === 'released' ? r.verification_code : null,
      released_at: r.released_at,
      created_at: r.created_at,
      is_void: r.is_void,
      assisted: !!r.assisted_by,
      ...(opts.staff
        ? { resident_name: person?.full_name ?? null, purok: person?.puroks?.name ?? null, internal_note: r.internal_note, can_handle: type ? canHandle(req, type) : false }
        : {}),
    };
  });
}

// ---------------------------------------------------------------------
// Public: request types and the QR check page
// ---------------------------------------------------------------------
requestsRouter.get('/request-types', async (_req, res) => {
  const [types, fees, exLinks, exTypes, pickup] = await Promise.all([
    loadTypes(),
    currentFees(),
    db.from('request_type_exemptions').select('*'),
    db.from('fee_exemption_types').select('id, name, proof_required, proof_hint').eq('is_active', true),
    db.from('pickup_requirements').select('request_type_id, item_text, sort_order').eq('is_active', true).order('sort_order'),
  ]);
  const links = check(exLinks) as { request_type_id: string; exemption_type_id: string }[];
  const ex = check(exTypes) as { id: string }[];
  const items = check(pickup) as { request_type_id: string; item_text: string }[];
  res.json(
    types
      .filter((t) => t.is_active)
      .map((t) => ({
        id: t.id,
        slug: t.slug,
        name: t.name,
        category: t.category,
        service_group: t.service_group ?? null,
        handled_note: t.handled_note ?? null,
        link_to: t.link_to ?? null,
        description: t.description,
        form_fields: t.form_fields,
        purposes: t.purposes,
        requires_pickup: t.requires_pickup,
        validity_days: t.validity_days,
        is_private: t.privacy_level === 'private',
        fee: fees.get(t.id) ?? 0,
        exemptions: ex.filter((e) => links.some((l) => l.request_type_id === t.id && l.exemption_type_id === e.id)),
        what_to_bring: items.filter((i) => i.request_type_id === t.id).map((i) => i.item_text),
      })),
  );
});

/** QR check page: only the name, document, issued date and whether it is still valid. */
requestsRouter.get('/verify/:code', async (req, res) => {
  const { code } = parse(z.object({ code: z.string().regex(/^[A-Za-z0-9]{8,40}$/) }), req.params);
  const r = check(await db.from('document_requests').select('*').eq('verification_code', code).maybeSingle()) as DocRequest | null;
  if (!r || !['ready', 'released'].includes(r.status)) throw notFound('No document matches this code.');
  const [type, person, replacement] = await Promise.all([
    db.from('request_types').select('name').eq('id', r.request_type_id).single(),
    db.from('profiles').select('full_name').eq('id', r.user_id).single(),
    db.from('document_requests').select('request_number').eq('replaces_request_id', r.id).in('status', ['ready', 'released']).maybeSingle(),
  ]);
  const replaced = !!check(replacement);
  res.json({
    request_number: r.request_number,
    document: (check(type) as { name: string }).name,
    name: (check(person) as { full_name: string }).full_name,
    issued_date: r.issued_date,
    valid_until: r.valid_until,
    state: r.is_void || replaced ? 'void' : r.status !== 'released' ? 'not_released' : r.valid_until && r.valid_until < todayIso() ? 'expired' : 'valid',
  });
});

// ---------------------------------------------------------------------
// Residents
// ---------------------------------------------------------------------
requestsRouter.use(['/requests', '/manage/requests', '/manage/request-types', '/manage/exemption-types'], requireAuth, requireProfile);

requestsRouter.get('/requests', async (req, res) => {
  const rows = check(
    await db.from('document_requests').select('*').eq('user_id', req.auth!.userId).order('created_at', { ascending: false }).limit(100),
  ) as DocRequest[];
  res.json(await present(req, rows));
});

const createSchema = z.object({
  request_type_id: z.uuid(),
  form_data: z.string().max(20000).default('{}'),
  purposes: z.string().max(2000).default('[]'),
  other_purpose: z.string().trim().max(200).optional(),
  preferred_pickup_date: z.preprocess((v) => (v === '' ? undefined : v), isoDate.optional()),
  exemption_type_id: z.preprocess((v) => (v === '' ? undefined : v), z.uuid().optional()),
  for_user_id: z.preprocess((v) => (v === '' ? undefined : v), z.uuid().optional()),
  replaces_request_id: z.preprocess((v) => (v === '' ? undefined : v), z.uuid().optional()),
});

function parseJson<T>(text: string, label: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw badRequest(`${label} could not be read.`);
  }
}

async function buildRequestFields(type: RequestType, input: z.infer<typeof createSchema>, file: Express.Multer.File | undefined, userId: string) {
  const formData = validateForm(type, parseJson<Record<string, unknown>>(input.form_data, 'The form'));
  const purposes = parseJson<unknown[]>(input.purposes, 'Purposes').map(String).filter((p) => type.purposes.includes(p));
  const other = input.other_purpose?.trim() || null;
  if (type.purposes.length && !purposes.length && !other) throw badRequest('Choose at least one purpose.');

  let exemptionId: string | null = null;
  let proofPath: string | null = null;
  if (input.exemption_type_id) {
    const allowed = check(
      await db.from('request_type_exemptions').select('exemption_type_id').eq('request_type_id', type.id).eq('exemption_type_id', input.exemption_type_id).maybeSingle(),
    );
    const ex = check(await db.from('fee_exemption_types').select('id, proof_required, is_active').eq('id', input.exemption_type_id).maybeSingle()) as
      | { proof_required: boolean; is_active: boolean }
      | null;
    if (!allowed || !ex?.is_active) throw badRequest('That exemption does not apply to this request.');
    if (ex.proof_required && !file) throw badRequest('Upload proof for the exemption (for students: school ID or certificate of registration).');
    exemptionId = input.exemption_type_id;
    if (file) proofPath = (await saveFile(BUCKET, `${userId}/proof`, file, { allowPdf: true, label: 'Proof of exemption' })).path;
  }
  return { formData, purposes, other, exemptionId, proofPath };
}

requestsRouter.post('/requests', upload.single('exemption_proof'), async (req, res) => {
  const input = parse(createSchema, req.body);
  const subject = await subjectFor(req, input.for_user_id);
  if (subject.profile.status !== 'verified') throw forbidden('Requests open once the account is verified.');
  const type = (await loadTypes()).find((t) => t.id === input.request_type_id && t.is_active);
  if (!type) throw badRequest('Choose a request type.');
  if (type.link_to) throw badRequest('This service has its own page.');
  if (type.slug === 'cfa' || type.slug === 'settlement-copy') {
    // Only a party to the case, and only at the right stage.
    const caseNo = parseJson<Record<string, string>>(input.form_data, 'The form').case_no?.trim().toUpperCase();
    const kp = caseNo
      ? (check(await db.from('kp_cases').select('stage, resident_reports!inner(user_id)').eq('case_no', caseNo).maybeSingle()) as unknown as { stage: string; resident_reports: { user_id: string | null } } | null)
      : null;
    if (!kp || kp.resident_reports.user_id !== subject.userId) throw forbidden('Enter the case number of your own Katarungan pang Barangay case.');
    if (type.slug === 'cfa' && kp.stage !== 'certificate_issued') throw badRequest('The Certificate to File Action is given only after mediation and conciliation fail. Your case is not at that stage.');
    if (type.slug === 'settlement-copy' && kp.stage !== 'settled') throw badRequest('There is no settlement agreement for this case yet.');
  }
  if (type.slug === 'blotter-copy') {
    // A certified true copy goes only to the people involved: the reporter.
    const reportNo = parseJson<Record<string, string>>(input.form_data, 'The form').report_number?.trim();
    const own = reportNo
      ? check(await db.from('resident_reports').select('id').eq('report_number', reportNo).eq('user_id', subject.userId).eq('category', 'blotter').maybeSingle())
      : null;
    if (!own) throw forbidden('A certified copy can only be requested by the person who filed the blotter report.');
  }
  if (input.replaces_request_id) {
    const old = check(await db.from('document_requests').select('user_id').eq('id', input.replaces_request_id).maybeSingle()) as { user_id: string } | null;
    if (!old || old.user_id !== subject.userId) throw badRequest('The earlier request was not found.');
  }

  const fields = await buildRequestFields(type, input, req.file, subject.userId);
  const fee = (await currentFees()).get(type.id) ?? 0;
  const { data: number, error: numError } = await db.rpc('next_request_number', { prefix: type.number_prefix });
  if (numError || !number) throw new HttpError(500, 'Could not create the request number.');

  try {
    const row = check(
      await db
        .from('document_requests')
        .insert({
          request_number: number as string,
          request_type_id: type.id,
          user_id: subject.userId,
          assisted_by: subject.assistedBy,
          form_data: fields.formData,
          purposes: fields.purposes,
          other_purpose: fields.other,
          preferred_pickup_date: input.preferred_pickup_date ?? null,
          exemption_type_id: fields.exemptionId,
          exemption_proof_path: fields.proofPath,
          exemption_status: fields.exemptionId ? 'claimed' : 'none',
          fee_shown: fee,
          replaces_request_id: input.replaces_request_id ?? null,
          verification_code: randomBytes(12).toString('hex'),
        })
        .select('*')
        .single(),
    ) as DocRequest;
    await event(row.id, req.auth!.userId, null, 'submitted', subject.assistedBy ? 'Submitted at the barangay hall (assisted desk).' : null);
    await tellResident(row, type, 'submitted', 'Keep this number for tracking.');
    await audit(req, 'request.submitted', { type: 'document_request', id: row.id }, { type: type.slug, assisted: !!subject.assistedBy });
    const [presented] = await present(req, [row]);
    res.status(201).json(presented);
  } catch (err) {
    await removeFiles(BUCKET, [fields.proofPath]);
    throw err;
  }
});

async function loadRequestFor(req: Request, id: string) {
  const r = check(await db.from('document_requests').select('*').eq('id', id).maybeSingle()) as DocRequest | null;
  if (!r) throw notFound('Request not found.');
  const type = (await loadTypes()).find((t) => t.id === r.request_type_id)!;
  const own = r.user_id === req.auth!.userId;
  const staff = canHandle(req, type);
  if (!own && !staff) throw notFound('Request not found.');
  return { r, type, own, staff };
}

requestsRouter.get('/requests/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { r, type, staff } = await loadRequestFor(req, id);
  let events = check(await db.from('document_request_events').select('*').eq('request_id', id).order('created_at')) as {
    actor_id: string | null;
    is_internal: boolean;
    [k: string]: unknown;
  }[];
  if (!staff) events = events.filter((e) => !e.is_internal);
  const pickup = check(
    await db.from('pickup_requirements').select('item_text').eq('request_type_id', type.id).eq('is_active', true).order('sort_order'),
  ) as { item_text: string }[];
  const [presented] = await present(req, [r], { staff });

  let staffExtra = {};
  if (staff) {
    const person = check(await db.from('profiles').select('full_name, birthdate, sex, address, phone, status, puroks(name)').eq('id', r.user_id).single()) as unknown as {
      full_name: string;
      birthdate: string;
      sex: string | null;
      address: string;
      phone: string | null;
      status: string;
      puroks: { name: string } | null;
    };
    const urls = await signedUrls(BUCKET, [r.exemption_proof_path], 600);
    // Open blotter cases where this resident is named as respondent. The decision stays with the official.
    let blotterMatches: unknown[] = [];
    if (type.checks_blotter) {
      const safe = person.full_name.replace(/[%_\\]/g, '');
      const rows = check(
        await db
          .from('blotter_details')
          .select('report_id, respondent, resident_reports!inner(report_number, status, created_at)')
          .ilike('respondent', `%${safe}%`)
          .limit(10),
      ) as unknown as { report_id: string; respondent: string; resident_reports: { report_number: string; status: string; created_at: string } }[];
      blotterMatches = rows
        .filter((b) => !['resolved', 'closed', 'rejected'].includes(b.resident_reports.status))
        .map((b) => ({ report_id: b.report_id, report_number: b.resident_reports.report_number, respondent: b.respondent, status: b.resident_reports.status }));
    }
    const actorIds = [...new Set(events.map((e) => e.actor_id).filter((x): x is string => !!x))];
    const actors = actorIds.length ? (check(await db.from('profiles').select('id, full_name').in('id', actorIds)) as { id: string; full_name: string }[]) : [];
    const checklist = check(await db.from('release_checklists').select('*').eq('request_id', id).maybeSingle());
    const prints = check(await db.from('document_prints').select('created_at, is_reprint, printed_by').eq('request_id', id).order('created_at'));
    staffExtra = {
      resident: { ...person, purok: person.puroks?.name ?? null, age: ageOn(person.birthdate), puroks: undefined },
      exemption_proof_url: r.exemption_proof_path ? (urls.get(r.exemption_proof_path) ?? null) : null,
      blotter_matches: blotterMatches,
      actor_names: Object.fromEntries(actors.map((a) => [a.id, a.full_name])),
      release_checklist: checklist,
      prints,
    };
  }
  res.json({ request: presented, events, what_to_bring: pickup.map((p) => p.item_text), type: { name: type.name, form_fields: type.form_fields, purposes: type.purposes, needs_pb_approval: !!type.needs_pb_approval }, ...staffExtra });
});

requestsRouter.post('/requests/:id/cancel', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { r, own } = await loadRequestFor(req, id);
  if (!own) throw forbidden();
  if (!['submitted', 'under_review', 'returned'].includes(r.status)) throw conflict('Only requests not yet approved can be cancelled.');
  check(await db.from('document_requests').update({ status: 'cancelled' }).eq('id', id));
  await event(id, req.auth!.userId, r.status, 'cancelled', 'Cancelled by the resident.');
  res.json({ ok: true });
});

/**
 * After "Returned": the resident fixes the details and sends again. When staff
 * named the parts to fix, only those are taken from the form; the rest stays.
 */
requestsRouter.post('/requests/:id/resubmit', upload.single('exemption_proof'), async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { r, type, own } = await loadRequestFor(req, id);
  if (!own) throw forbidden();
  if (r.status !== 'returned') throw conflict('Only returned requests can be sent again.');
  const only = new Set(r.change_fields ?? []);
  const partial = only.size > 0;
  const body = { ...req.body } as Record<string, unknown>;
  if (partial) {
    // Keep what was not asked about.
    const sent = parseJson<Record<string, unknown>>(String(body.form_data ?? '{}'), 'The form');
    const merged: Record<string, unknown> = { ...r.form_data };
    for (const k of Object.keys(sent)) if (only.has(k)) merged[k] = sent[k];
    body.form_data = JSON.stringify(merged);
    if (!only.has('purposes')) {
      body.purposes = JSON.stringify(r.purposes);
      body.other_purpose = r.other_purpose ?? '';
    }
    if (!only.has('pickup_date')) body.preferred_pickup_date = r.preferred_pickup_date ?? '';
    if (!only.has('exemption')) body.exemption_type_id = '';
    else if (!body.exemption_type_id) body.exemption_type_id = r.exemption_type_id ?? ''; // new proof for the same exemption
  }
  const input = parse(createSchema, { ...body, request_type_id: type.id });
  const fields = await buildRequestFields(type, input, req.file, r.user_id);
  const keepExemption = partial && !only.has('exemption');
  const exemptionId = keepExemption ? r.exemption_type_id : fields.exemptionId;
  const proofPath = keepExemption ? r.exemption_proof_path : (fields.proofPath ?? (fields.exemptionId === r.exemption_type_id ? r.exemption_proof_path : null));
  check(
    await db
      .from('document_requests')
      .update({
        form_data: fields.formData,
        purposes: fields.purposes,
        other_purpose: fields.other,
        preferred_pickup_date: input.preferred_pickup_date ?? null,
        exemption_type_id: exemptionId,
        exemption_proof_path: proofPath,
        exemption_status: exemptionId ? 'claimed' : 'none',
        status: 'submitted',
        review_note: null,
        ...(r.change_fields !== undefined ? { change_fields: [] } : {}),
      })
      .eq('id', id),
  );
  if (!keepExemption && fields.proofPath && r.exemption_proof_path) await removeFiles(BUCKET, [r.exemption_proof_path]);
  await event(id, req.auth!.userId, 'returned', 'submitted', partial ? 'Fixed and sent again by the resident.' : 'Sent again by the resident.');
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Staff queue and actions
// ---------------------------------------------------------------------
requestsRouter.get('/manage/requests', async (req, res) => {
  const { status, type_id, q, from, to } = parse(
    z.object({
      status: z.string().max(30).optional(),
      type_id: z.uuid().optional(),
      q: z.string().trim().max(80).optional(),
      from: isoDate.optional(),
      to: isoDate.optional(),
    }),
    req.query,
  );
  const types = (await loadTypes()).filter((t) => canHandle(req, t));
  if (!types.length) throw forbidden();
  let query = db
    .from('document_requests')
    .select('*')
    .in('request_type_id', type_id ? types.filter((t) => t.id === type_id).map((t) => t.id) : types.map((t) => t.id))
    .order('created_at', { ascending: status === 'active' || !status })
    .limit(200);
  if (status === 'active' || !status) query = query.in('status', ['submitted', 'under_review', 'approved', 'ready']);
  else if (status !== 'all') query = query.eq('status', status);
  if (from) query = query.gte('created_at', `${from}T00:00:00+08:00`);
  if (to) query = query.lte('created_at', `${to}T23:59:59+08:00`);
  if (q) {
    const safe = q.replace(/[%_,()\\]/g, ' ');
    const people = check(await db.from('profiles').select('id').ilike('full_name', `%${safe}%`).limit(200)) as { id: string }[];
    const ids = people.map((p) => p.id);
    query = ids.length ? query.or(`request_number.ilike.%${safe}%,user_id.in.(${ids.join(',')})`) : query.ilike('request_number', `%${safe}%`);
  }
  const rows = check(await query) as DocRequest[];
  res.json({ requests: await present(req, rows, { staff: true }), types: types.map((t) => ({ id: t.id, name: t.name })) });
});

const actionSchema = z.object({
  action: z.enum(['review', 'approve', 'return', 'deny', 'ready', 'note']),
  message: z.string().trim().max(1000).optional(),
  exemption: z.enum(['approve', 'reject']).optional(),
  /** With return: only these parts are opened for the resident to fix. */
  fields: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
});

requestsRouter.post('/manage/requests/:id/action', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { action, message, exemption, fields } = parse(actionSchema, req.body);
  const { r, type, staff } = await loadRequestFor(req, id);
  if (!staff) throw forbidden();
  const me = req.auth!.userId;

  if (action === 'note') {
    if (!message) throw badRequest('Write the note.');
    await event(id, me, null, null, message, true);
    res.json({ ok: true });
    return;
  }

  const allowed: Record<string, string[]> = {
    review: ['submitted'],
    approve: ['submitted', 'under_review'],
    return: ['submitted', 'under_review'],
    deny: ['submitted', 'under_review'],
    ready: ['approved'],
  };
  if (!allowed[action]!.includes(r.status)) throw conflict(`This request is ${r.status.replace('_', ' ')}; it cannot be moved that way.`);
  if ((action === 'return' || action === 'deny') && !message) throw badRequest('Give the resident a reason.');
  if ((action === 'approve' || action === 'deny') && type.needs_pb_approval && !hasRole(req, 'barangay_admin')) {
    throw forbidden('Only the Punong Barangay can approve or deny this. Check it, then tap "Mark as reviewed" and the Punong Barangay will decide.');
  }

  const next = { review: 'under_review', approve: 'approved', return: 'returned', deny: 'denied', ready: type.requires_pickup ? 'ready' : 'released' }[action];
  const update: Record<string, unknown> = { status: next, reviewed_by: me, reviewed_at: new Date().toISOString() };
  if (action === 'return' || action === 'deny') update.review_note = message;
  if (action === 'return' && r.change_fields !== undefined) {
    const known = new Set([...type.form_fields.map((f) => f.key), 'purposes', 'pickup_date', 'exemption']);
    update.change_fields = [...new Set((fields ?? []).filter((k) => known.has(k)))];
  }

  if (action === 'approve') {
    let exemptionStatus = r.exemption_status;
    if (r.exemption_status === 'claimed') {
      if (!exemption) throw badRequest('Approve or reject the fee exemption first.');
      exemptionStatus = exemption === 'approve' ? 'approved' : 'rejected';
    }
    const currentFee = (await currentFees()).get(type.id) ?? 0;
    // Fee locked on approval.
    update.fee_charged = exemptionStatus === 'approved' ? 0 : currentFee;
    update.exemption_status = exemptionStatus;
    update.approved_at = new Date().toISOString();
    if (exemption) await audit(req, `request.exemption_${exemption}d`, { type: 'document_request', id }, { exemption_type_id: r.exemption_type_id });
  }
  if (next === 'ready' || next === 'released') {
    const issued = todayIso();
    update.issued_date = issued;
    if (type.validity_days) {
      const d = new Date(`${issued}T00:00:00`);
      d.setDate(d.getDate() + type.validity_days);
      update.valid_until = d.toISOString().slice(0, 10);
    }
    update.ready_at = new Date().toISOString();
    if (next === 'released') update.released_at = new Date().toISOString();
  }

  const updated = check(await db.from('document_requests').update(update).eq('id', id).eq('status', r.status).select('*').maybeSingle()) as DocRequest | null;
  if (!updated) throw conflict('Someone else changed this request. Reload and try again.');
  await event(id, me, r.status, next, message ?? null);

  let extra = message ?? '';
  if (next === 'ready') {
    const items = check(await db.from('pickup_requirements').select('item_text').eq('request_type_id', type.id).eq('is_active', true).order('sort_order')) as { item_text: string }[];
    const fee = Number(updated.fee_charged ?? 0);
    extra = `${fee > 0 ? `Fee: ₱${fee.toFixed(2)}, paid at the hall.` : 'No fee is due.'} What to bring: ${items.map((i) => i.item_text).join('; ')}.`;
  }
  await tellResident(updated, type, next, extra);
  await audit(req, `request.${action}`, { type: 'document_request', id }, { request_number: r.request_number, message: message ?? null });
  res.json({ ok: true });
});

const releaseSchema = z.object({
  id_checked: z.literal(true),
  fee_recorded: z.literal(true),
  signed_and_thumbmarked: z.literal(true),
  dry_seal_applied: z.literal(true),
  or_number: z.string().trim().max(40).optional(),
});

/** The Released button works only after every item on the release checklist is ticked. */
requestsRouter.post('/manage/requests/:id/release', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(releaseSchema, req.body);
  const { r, type, staff } = await loadRequestFor(req, id);
  if (!staff) throw forbidden();
  if (r.status !== 'ready') throw conflict('Only documents that are ready for pickup can be released.');
  if (Number(r.fee_charged ?? 0) > 0 && !input.or_number && !r.paid_at) throw badRequest('Enter the official receipt number for the fee.');
  const now = new Date().toISOString();
  check(
    await db.from('release_checklists').upsert({
      request_id: id,
      id_checked: true,
      fee_recorded: true,
      signed_and_thumbmarked: true,
      dry_seal_applied: true,
      released_by: req.auth!.userId,
      released_at: now,
    }),
  );
  const updated = check(
    await db.from('document_requests').update({ status: 'released', released_at: now, released_by: req.auth!.userId, or_number: input.or_number || r.or_number || null, ...(r.paid_at ? {} : { paid_at: Number(r.fee_charged ?? 0) > 0 ? now : null, paid_by: Number(r.fee_charged ?? 0) > 0 ? req.auth!.userId : null }) }).eq('id', id).eq('status', 'ready').select('*').single(),
  ) as DocRequest;
  await event(id, req.auth!.userId, 'ready', 'released', null);
  await recordServiceFee(updated, type.name, req.auth!.userId);
  await tellResident(updated, type, 'released', updated.valid_until ? `Valid until ${updated.valid_until}.` : '');
  await audit(req, 'request.released', { type: 'document_request', id }, { checklist: input, request_number: r.request_number });
  res.json({ ok: true });
});

/** Pay at the hall: the Secretary (or the Treasurer) takes the money, writes the OR number and marks it paid. */
requestsRouter.post('/manage/requests/:id/paid', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { or_number } = parse(z.object({ or_number: z.string().trim().min(1, 'Enter the official receipt (OR) number.').max(40) }), req.body);
  const r = check(await db.from('document_requests').select('*').eq('id', id).maybeSingle()) as DocRequest | null;
  if (!r) throw notFound('Request not found.');
  const type = (await loadTypes()).find((t) => t.id === r.request_type_id)!;
  if (!canHandle(req, type) && !hasRole(req, 'treasurer')) throw forbidden();
  if (!(Number(r.fee_charged ?? r.fee_shown ?? 0) > 0)) throw badRequest('This request has no fee.');
  if (r.paid_at) throw conflict('This request is already marked paid.');
  if (!['approved', 'ready'].includes(r.status)) throw conflict('Mark it paid after it is approved.');
  const now = new Date().toISOString();
  const updated = check(await db.from('document_requests').update({ paid_at: now, paid_by: req.auth!.userId, or_number }).eq('id', id).select('*').single()) as DocRequest;
  await event(id, req.auth!.userId, null, null, `Paid at the hall. OR ${or_number}.`, true);
  await recordServiceFee({ ...updated, released_at: now }, type.name, req.auth!.userId);
  await audit(req, 'request.paid', { type: 'document_request', id }, { or_number, request_number: r.request_number });
  res.json({ ok: true });
});

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, key: string) => values[key] ?? '');
}

function longDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Printable document. Every print and reprint is logged. */
requestsRouter.post('/manage/requests/:id/print', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { r, type, staff } = await loadRequestFor(req, id);
  if (!staff) throw forbidden();
  if (!['ready', 'released'].includes(r.status)) throw conflict('Approve the request and mark it ready before printing.');
  if (!type.template_body) throw badRequest('This request type has no printable template. Add one under Request types.');
  const [settings, person, prior] = await Promise.all([
    db.from('barangay_settings').select('barangay_name, municipality, province, punong_barangay_name, logo_url').eq('id', 1).single(),
    db.from('profiles').select('*, puroks(name)').eq('id', r.user_id).single(),
    db.from('document_prints').select('id', { count: 'exact', head: true }).eq('request_id', id),
  ]);
  const s = check(settings) as { barangay_name: string; municipality: string | null; province: string | null; punong_barangay_name: string | null; logo_url: string | null };
  const p = check(person) as unknown as { full_name: string; birthdate: string; sex: string | null; address: string; civil_status?: string | null; place_of_birth?: string | null; resident_since?: number | null; puroks: { name: string } | null };
  const purposes = [...r.purposes, ...(r.other_purpose ? [r.other_purpose] : [])].join(', ');
  const values: Record<string, string> = {
    ...r.form_data,
    full_name: p.full_name.toUpperCase(),
    age: String(ageOn(p.birthdate)),
    sex: p.sex === 'female' ? 'female' : p.sex === 'male' ? 'male' : '',
    birthdate: longDate(p.birthdate),
    address: p.address,
    purok: p.puroks?.name ?? '',
    civil_status: p.civil_status ? p.civil_status.replace('_', '-') : '',
    place_of_birth: p.place_of_birth ?? '',
    resident_since: p.resident_since ? String(p.resident_since) : '',
    years_of_residency: p.resident_since ? String(Math.max(0, new Date().getFullYear() - p.resident_since)) : '',
    purposes: purposes || 'whatever legal purpose it may serve',
    issued_date: longDate(r.issued_date),
    valid_until: longDate(r.valid_until),
    barangay_name: s.barangay_name,
    municipality: s.municipality ?? '',
    province: s.province ?? '',
    punong_barangay: s.punong_barangay_name ?? '',
    request_number: r.request_number,
  };
  const reprint = (prior.count ?? 0) > 0;
  check(await db.from('document_prints').insert({ request_id: id, printed_by: req.auth!.userId, is_reprint: reprint }));
  await audit(req, reprint ? 'request.reprinted' : 'request.printed', { type: 'document_request', id }, { request_number: r.request_number });
  res.json({
    settings: s,
    title: type.template_title ?? type.name.toUpperCase(),
    body: fill(type.template_body, values),
    request_number: r.request_number,
    verification_code: r.verification_code,
    fee: Number(r.fee_charged ?? 0),
    or_number: r.or_number,
    exempt: r.exemption_status === 'approved',
    issued_date: r.issued_date,
    valid_until: r.valid_until,
    reprint,
  });
});

/**
 * The filled-in paper (for example the Barangay Clearance form).
 * The resident can print an advance copy any time before it is denied or
 * cancelled: it has no signature and says it needs signing and the dry seal.
 * The official copy, with the Punong Barangay's signature, is only for staff
 * and only once the request is approved and ready. Official prints are logged.
 */
requestsRouter.get('/requests/:id/paper', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const wantsPrint = req.query.print === '1';
  const { r, type, staff } = await loadRequestFor(req, id);
  if (['denied', 'cancelled'].includes(r.status) || r.is_void) throw conflict('This request has no paper to print.');
  const official = staff && ['ready', 'released'].includes(r.status);
  const [settingsRes, personRes] = await Promise.all([
    db.from('barangay_settings').select('barangay_name, municipality, province, punong_barangay_name, punong_barangay_signature_path').eq('id', 1).single(),
    db.from('profiles').select('full_name, first_name, middle_name, last_name, suffix, birthdate, sex, address, civil_status, puroks(name)').eq('id', r.user_id).single(),
  ]);
  const st = check(settingsRes) as { barangay_name: string; municipality: string | null; province: string | null; punong_barangay_name: string | null; punong_barangay_signature_path: string | null };
  const p = check(personRes) as unknown as { full_name: string; first_name: string | null; middle_name: string | null; last_name: string | null; suffix: string | null; birthdate: string; sex: string | null; address: string; civil_status: string | null; puroks: { name: string } | null };
  // CYRENE JANE C. TEODOCIO style: middle name as an initial.
  const name = (p.first_name && p.last_name
    ? [p.first_name, p.middle_name ? `${p.middle_name.trim()[0]}.` : '', p.last_name, p.suffix ?? ''].filter(Boolean).join(' ')
    : p.full_name
  ).toUpperCase();
  let signatureUrl: string | null = null;
  if (official && st.punong_barangay_signature_path) {
    signatureUrl = (await signedUrls('resident-ids', [st.punong_barangay_signature_path], 300)).get(st.punong_barangay_signature_path) ?? null;
  }
  if (official && wantsPrint) {
    const prior = await db.from('document_prints').select('id', { count: 'exact', head: true }).eq('request_id', id);
    const reprint = (prior.count ?? 0) > 0;
    check(await db.from('document_prints').insert({ request_id: id, printed_by: req.auth!.userId, is_reprint: reprint }));
    await audit(req, reprint ? 'request.reprinted' : 'request.printed', { type: 'document_request', id }, { request_number: r.request_number });
  }
  const purposes = [...r.purposes, ...(r.other_purpose ? [r.other_purpose] : [])].join(', ');
  const values: Record<string, string> = {
    ...r.form_data,
    full_name: name,
    age: String(ageOn(p.birthdate)),
    sex: p.sex ?? '',
    birthdate: longDate(p.birthdate),
    address: p.address,
    purok: p.puroks?.name ?? '',
    civil_status: p.civil_status ? p.civil_status.replace('_', '-') : '',
    purposes: purposes || 'whatever legal purpose it may serve',
    issued_date: official ? longDate(r.issued_date) : '',
    valid_until: official ? longDate(r.valid_until) : '',
    barangay_name: st.barangay_name,
    municipality: st.municipality ?? '',
    province: st.province ?? '',
    punong_barangay: st.punong_barangay_name ?? '',
    request_number: r.request_number,
  };
  res.json({
    layout: type.slug === 'clearance' ? 'clearance' : 'letter',
    official,
    status: r.status,
    title: type.template_title ?? type.name.toUpperCase(),
    body: type.template_body ? fill(type.template_body, values) : null,
    settings: { barangay_name: st.barangay_name, municipality: st.municipality, province: st.province, punong_barangay_name: st.punong_barangay_name },
    pb_signature_url: signatureUrl,
    person: { name, age: ageOn(p.birthdate), sex: p.sex, birthdate: p.birthdate },
    form_data: r.form_data,
    purposes: r.purposes,
    other_purpose: r.other_purpose,
    purpose_options: type.purposes,
    issued_date: official ? r.issued_date : null,
    valid_until: official ? r.valid_until : null,
    validity_days: type.validity_days,
    request_number: r.request_number,
    verification_code: official ? r.verification_code : null,
  });
});

/** Lost document: mark the old one void so the QR check page shows it as replaced. */
requestsRouter.post('/manage/requests/:id/void', async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }), req.body);
  const { r, staff } = await loadRequestFor(req, id);
  if (!staff) throw forbidden();
  check(await db.from('document_requests').update({ is_void: true, void_reason: reason }).eq('id', id));
  await event(id, req.auth!.userId, r.status, r.status, `Marked void: ${reason}`, true);
  await audit(req, 'request.voided', { type: 'document_request', id }, { reason });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Request type settings (Barangay Admin): fees, exemptions, what to bring
// ---------------------------------------------------------------------
const settingsAdmin = requireRole(...RECORDS);
/** Fee amounts are money: only the Treasurer sets them. Everyone in the office can read the list. */
const feeAdmin = requireRole('treasurer');
const typesViewer = requireRole(...RECORDS, 'treasurer');

requestsRouter.get('/manage/request-types', typesViewer, async (_req, res) => {
  const [types, fees, exLinks, exTypes, pickup] = await Promise.all([
    loadTypes(),
    db.from('request_type_fees').select('*').order('effective_from', { ascending: false }),
    db.from('request_type_exemptions').select('*'),
    db.from('fee_exemption_types').select('*').order('name'),
    db.from('pickup_requirements').select('*').eq('is_active', true).order('sort_order'),
  ]);
  const feeRows = check(fees) as { request_type_id: string; amount: number; effective_from: string }[];
  const links = check(exLinks) as { request_type_id: string; exemption_type_id: string }[];
  const items = check(pickup) as { request_type_id: string; item_text: string }[];
  const today = todayIso();
  res.json({
    types: types.map((t) => {
      const history = feeRows.filter((f) => f.request_type_id === t.id);
      return {
        ...t,
        current_fee: Number(history.find((f) => f.effective_from <= today)?.amount ?? 0),
        fee_history: history,
        exemption_ids: links.filter((l) => l.request_type_id === t.id).map((l) => l.exemption_type_id),
        what_to_bring: items.filter((i) => i.request_type_id === t.id).map((i) => i.item_text),
      };
    }),
    exemption_types: check(exTypes),
  });
});

const typeUpdate = z.object({
  is_active: z.boolean().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  requires_pickup: z.boolean().optional(),
  needs_pb_approval: z.boolean().optional(),
  validity_days: z.number().int().min(1).max(3650).nullable().optional(),
  template_title: z.string().trim().max(200).nullable().optional(),
  template_body: z.string().max(10000).nullable().optional(),
  checks_blotter: z.boolean().optional(),
});

requestsRouter.put('/manage/request-types/:id', settingsAdmin, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(typeUpdate, req.body);
  check(await db.from('request_types').update(input).eq('id', id));
  await audit(req, 'request_type.updated', { type: 'request_type', id }, { ...input, template_body: input.template_body ? '(changed)' : undefined });
  res.json({ ok: true });
});

requestsRouter.post('/manage/request-types/:id/fee', feeAdmin, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { amount, effective_from } = parse(z.object({ amount: z.number().min(0).max(100000), effective_from: isoDate }), req.body);
  check(await db.from('request_type_fees').insert({ request_type_id: id, amount, effective_from, set_by: req.auth!.userId }));
  await audit(req, 'fee.changed', { type: 'request_type', id }, { amount, effective_from });
  res.status(201).json({ ok: true });
});

requestsRouter.put('/manage/request-types/:id/what-to-bring', settingsAdmin, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { items } = parse(z.object({ items: z.array(z.string().trim().min(2).max(300)).max(20) }), req.body);
  check(await db.from('pickup_requirements').update({ is_active: false }).eq('request_type_id', id));
  if (items.length) check(await db.from('pickup_requirements').insert(items.map((item_text, i) => ({ request_type_id: id, item_text, sort_order: i }))));
  await audit(req, 'what_to_bring.updated', { type: 'request_type', id }, { items });
  res.json({ ok: true });
});

requestsRouter.put('/manage/request-types/:id/exemptions', settingsAdmin, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const { exemption_type_ids } = parse(z.object({ exemption_type_ids: z.array(z.uuid()).max(30) }), req.body);
  check(await db.from('request_type_exemptions').delete().eq('request_type_id', id));
  if (exemption_type_ids.length) {
    check(await db.from('request_type_exemptions').insert(exemption_type_ids.map((e) => ({ request_type_id: id, exemption_type_id: e }))));
  }
  await audit(req, 'exemptions.updated', { type: 'request_type', id }, { exemption_type_ids });
  res.json({ ok: true });
});

requestsRouter.post('/manage/exemption-types', settingsAdmin, async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(80), proof_required: z.boolean(), proof_hint: z.string().trim().max(200).optional() }), req.body);
  const { error } = await db.from('fee_exemption_types').insert(input);
  if (error?.code === '23505') throw conflict('That exemption already exists.');
  if (error) throw new HttpError(500, 'Could not save.');
  await audit(req, 'exemption_type.created', { type: 'fee_exemption_type', id: null }, input);
  res.status(201).json({ ok: true });
});

requestsRouter.put('/manage/exemption-types/:id', settingsAdmin, async (req, res) => {
  const { id } = parse(z.object({ id: z.uuid() }), req.params);
  const input = parse(z.object({ is_active: z.boolean() }), req.body);
  check(await db.from('fee_exemption_types').update(input).eq('id', id));
  await audit(req, 'exemption_type.updated', { type: 'fee_exemption_type', id }, input);
  res.json({ ok: true });
});
