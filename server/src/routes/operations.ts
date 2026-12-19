import { timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db } from '../supabase.js';
import { env } from '../env.js';
import { hasRole, optionalAuth, requireAuth, requireProfile, requireRole, RECORDS } from '../middleware/auth.js';
import { check, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { todayIso } from '../lib/age.js';
import { parse } from '../lib/validate.js';
import { audit, notifyMany } from '../lib/audit.js';
import { csv, isStaff } from '../lib/staff.js';
import { expireNoShows, programReminders } from './programs.js';
import { medicineExpiryWarnings } from './stock.js';
import { reverifyReminders } from './extras.js';

/** Assisted desk search, monthly summary, the daily job and CSV backups. */
export const operationsRouter = Router();
operationsRouter.use(['/manage/desk', '/manage/stats', '/manage/exports'], requireAuth, requireProfile);

const EXPORTS = 'exports';

// ---------------------------------------------------------------------
// Assisted desk: find the walk-in resident
// ---------------------------------------------------------------------
operationsRouter.get('/manage/desk/residents', async (req, res) => {
  if (!isStaff(req)) throw forbidden();
  const { q } = parse(z.object({ q: z.string().trim().min(2).max(80) }), req.query);
  const safe = q.replace(/[%_\\,()]/g, '');
  const rows = check(
    await db.from('profiles').select('id, full_name, birthdate, address, purok_id, status').ilike('full_name', `%${safe}%`).order('full_name').limit(20),
  ) as { status: string }[];
  await audit(req, 'desk.resident_search', { type: 'profile', id: null }, { results: rows.length });
  res.json(rows.filter((r) => r.status !== 'rejected'));
});

// ---------------------------------------------------------------------
// Monthly summary
// ---------------------------------------------------------------------
const monthParam = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(), format: z.enum(['json', 'csv']).default('json') });

function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: `${month}-01T00:00:00+08:00`, to: `${next}-01T00:00:00+08:00` };
}

async function buildStats(req: Request, month: string) {
  const { from, to } = monthRange(month);
  const all = hasRole(req, ...RECORDS, 'treasurer');
  const offices = req.auth!.managedOfficeIds;

  const types = check(await db.from('request_types').select('id, name, handled_by_office_id, privacy_level')) as {
    id: string;
    name: string;
    handled_by_office_id: string;
    privacy_level: string;
  }[];
  const myTypes = types.filter((t) => (t.privacy_level === 'private' ? all : all || offices.includes(t.handled_by_office_id)));
  const typeIds = myTypes.map((t) => t.id);

  const requests = typeIds.length
    ? (check(
        await db.from('document_requests').select('request_type_id, status, fee_charged, created_at, released_at, is_void').in('request_type_id', typeIds).gte('created_at', from).lt('created_at', to),
      ) as { request_type_id: string; status: string; fee_charged: number | null; released_at: string | null; is_void: boolean }[])
    : [];
  const released = typeIds.length
    ? (check(
        await db.from('document_requests').select('request_type_id, fee_charged, is_void').in('request_type_id', typeIds).gte('released_at', from).lt('released_at', to),
      ) as { request_type_id: string; fee_charged: number | null; is_void: boolean }[])
    : [];

  let reportQuery = db.from('resident_reports').select('category, status, created_at, resolved_at, assigned_office_id').gte('created_at', from).lt('created_at', to);
  if (!all) reportQuery = reportQuery.in('assigned_office_id', offices.length ? offices : ['00000000-0000-0000-0000-000000000000']).not('category', 'in', '(blotter,mediation)');
  const reports = check(await reportQuery) as { category: string; status: string; created_at: string; resolved_at: string | null }[];

  let programQuery = db.from('programs').select('id, title, office_id');
  if (!all) programQuery = programQuery.in('office_id', offices.length ? offices : ['00000000-0000-0000-0000-000000000000']);
  const programs = check(await programQuery) as { id: string; title: string }[];
  const claims = programs.length
    ? (check(await db.from('program_registrations').select('program_id').eq('status', 'claimed').gte('claimed_at', from).lt('claimed_at', to).in('program_id', programs.map((p) => p.id))) as {
        program_id: string;
      }[])
    : [];

  const { count: newResidents } = await db.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'verified').gte('verified_at', from).lt('verified_at', to);

  const byType = myTypes
    .map((t) => {
      const mine = requests.filter((r) => r.request_type_id === t.id);
      const rel = released.filter((r) => r.request_type_id === t.id && !r.is_void);
      return {
        name: t.name,
        submitted: mine.length,
        released: rel.length,
        denied: mine.filter((r) => r.status === 'denied').length,
        fees: rel.reduce((s, r) => s + Number(r.fee_charged ?? 0), 0),
      };
    })
    .filter((r) => r.submitted || r.released);

  const categories = [...new Set(reports.map((r) => r.category))];
  const resolvedTimes = reports.filter((r) => r.resolved_at).map((r) => (Date.parse(r.resolved_at!) - Date.parse(r.created_at)) / 86400000);
  return {
    month,
    scope: all ? 'All offices' : 'Your offices',
    requests: { by_type: byType, total_submitted: requests.length, total_released: released.filter((r) => !r.is_void).length, fees_collected: byType.reduce((s, r) => s + r.fees, 0) },
    reports: {
      total: reports.length,
      resolved: reports.filter((r) => ['resolved', 'closed'].includes(r.status)).length,
      avg_days_to_resolve: resolvedTimes.length ? Math.round((resolvedTimes.reduce((a, b) => a + b, 0) / resolvedTimes.length) * 10) / 10 : null,
      by_category: categories.map((c) => ({ category: c, count: reports.filter((r) => r.category === c).length })),
    },
    programs: programs
      .map((p) => ({ title: p.title, claimed: claims.filter((c) => c.program_id === p.id).length }))
      .filter((p) => p.claimed > 0),
    new_verified_residents: all ? (newResidents ?? 0) : null,
  };
}

operationsRouter.get('/manage/stats', async (req, res) => {
  if (!req.auth!.managedOfficeIds.length && !hasRole(req, 'treasurer')) throw forbidden();
  const { month, format } = parse(monthParam, req.query);
  const m = month ?? todayIso().slice(0, 7);
  const stats = await buildStats(req, m);
  if (format === 'json') {
    res.json(stats);
    return;
  }
  const rows: (string | number | null)[][] = [
    [`Monthly summary ${m}`, stats.scope],
    [],
    ['Requests by type', 'Submitted', 'Released', 'Denied', 'Fees collected (PHP)'],
    ...stats.requests.by_type.map((r) => [r.name, r.submitted, r.released, r.denied, r.fees.toFixed(2)]),
    ['Total', stats.requests.total_submitted, stats.requests.total_released, '', stats.requests.fees_collected.toFixed(2)],
    [],
    ['Reports by category', 'Count'],
    ...stats.reports.by_category.map((c) => [c.category, c.count]),
    ['Total', stats.reports.total],
    ['Resolved or closed', stats.reports.resolved],
    ['Average days to resolve', stats.reports.avg_days_to_resolve],
    [],
    ['Program', 'Claimed this month'],
    ...stats.programs.map((p) => [p.title, p.claimed]),
  ];
  if (stats.new_verified_residents !== null) rows.push([], ['New verified residents', stats.new_verified_residents]);
  await audit(req, 'stats.exported', { type: 'stats', id: null }, { month: m });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="summary-${m}.csv"`);
  res.send(csv(rows));
});

// ---------------------------------------------------------------------
// Daily job: reminders, no-show expiry, CSV backups
// ---------------------------------------------------------------------
function safeEqual(given: string | undefined, expected: string | undefined) {
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function secretMatches(given: string | undefined) {
  return safeEqual(given, env.jobSecret);
}

async function expiryReminders(): Promise<number> {
  const today = todayIso();
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + 14 * 86400000).toISOString().slice(0, 10);
  const rows = check(
    await db
      .from('document_requests')
      .select('id, user_id, request_number, valid_until, request_types(name)')
      .eq('status', 'released')
      .eq('is_void', false)
      .is('expiry_reminded_at', null)
      .gte('valid_until', today)
      .lte('valid_until', soon)
      .limit(1000),
  ) as unknown as { id: string; user_id: string; request_number: string; valid_until: string; request_types: { name: string } | null }[];
  for (const r of rows) {
    await notifyMany([r.user_id], 'request', `${r.request_types?.name ?? 'Your document'} expires soon`, `Valid until ${r.valid_until}. You can request a new one in the app.`, r.id);
  }
  if (rows.length) await db.from('document_requests').update({ expiry_reminded_at: new Date().toISOString() }).in('id', rows.map((r) => r.id));
  return rows.length;
}

async function pageAll<T>(fetch: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await fetch(from, from + 999)) as T[];
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

async function writeExports(): Promise<string[]> {
  const day = todayIso();
  const puroks = new Map((check(await db.from('puroks').select('id, name')) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const residents = await pageAll<{ full_name: string; birthdate: string; sex: string | null; purok_id: string | null; address: string; phone: string | null; verified_at: string | null }>((a, b) =>
    db.from('profiles').select('full_name, birthdate, sex, purok_id, address, phone, verified_at').eq('status', 'verified').order('full_name').range(a, b),
  );
  const docs = await pageAll<{ request_number: string; released_at: string; fee_charged: number | null; or_number: string | null; valid_until: string | null; is_void: boolean; request_types: { name: string } | null; profiles: { full_name: string } | null }>((a, b) =>
    db
      .from('document_requests')
      .select('request_number, released_at, fee_charged, or_number, valid_until, is_void, request_types(name), profiles!document_requests_user_id_fkey(full_name)')
      .eq('status', 'released')
      .order('released_at')
      .range(a, b) as never,
  );
  const since = new Date(Date.now() - 31 * 86400000).toISOString();
  const logs = await pageAll<{ created_at: string; actor_id: string | null; action: string; target_type: string | null; target_id: string | null }>((a, b) =>
    db.from('audit_logs').select('created_at, actor_id, action, target_type, target_id').gte('created_at', since).order('created_at').range(a, b),
  );
  const files: [string, string][] = [
    [
      `${day}/verified-residents.csv`,
      csv([['Name', 'Birthdate', 'Sex', 'Purok', 'Address', 'Phone', 'Verified'], ...residents.map((r) => [r.full_name, r.birthdate, r.sex, r.purok_id ? puroks.get(r.purok_id) : '', r.address, r.phone, r.verified_at?.slice(0, 10)])]),
    ],
    [
      `${day}/released-documents.csv`,
      csv([
        ['Request no.', 'Document', 'Resident', 'Released', 'Fee', 'OR no.', 'Valid until', 'Void'],
        ...docs.map((d) => [d.request_number, d.request_types?.name, d.profiles?.full_name, d.released_at?.slice(0, 10), d.fee_charged, d.or_number, d.valid_until, d.is_void ? 'yes' : '']),
      ]),
    ],
    [`${day}/audit-log-last-31-days.csv`, csv([['When', 'Actor id', 'Action', 'Target type', 'Target id'], ...logs.map((l) => [l.created_at, l.actor_id, l.action, l.target_type, l.target_id])])],
  ];
  for (const [path, body] of files) {
    await db.storage.from(EXPORTS).upload(path, Buffer.from(body, 'utf8'), { contentType: 'text/csv', upsert: true });
  }
  // Keep about 30 days of backups.
  const { data: folders } = await db.storage.from(EXPORTS).list('', { limit: 1000 });
  const cutoff = new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 10);
  for (const f of folders ?? []) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.name) && f.name < cutoff) {
      const { data: inside } = await db.storage.from(EXPORTS).list(f.name);
      if (inside?.length) await db.storage.from(EXPORTS).remove(inside.map((i) => `${f.name}/${i.name}`));
    }
  }
  return files.map(([p]) => p);
}

operationsRouter.post('/jobs/daily', async (req, res, next) => {
  if (secretMatches(req.header('x-job-secret'))) {
    next();
    return;
  }
  await optionalAuth(req, res, () => {
    if (!req.auth) throw unauthorized();
    if (!hasRole(req, 'super_admin')) throw forbidden();
    next();
  });
}, runDaily);

// Vercel Cron calls GET with 'Authorization: Bearer <CRON_SECRET>' (set CRON_SECRET in Vercel).
operationsRouter.get('/jobs/daily', (req, _res, next) => {
  const bearer = req.header('authorization')?.replace(/^Bearer /, '');
  if (safeEqual(bearer, process.env.CRON_SECRET) || secretMatches(bearer)) {
    next();
    return;
  }
  throw unauthorized();
}, runDaily);

async function runDaily(req: Request, res: Response) {
  const result = {
    expiry_reminders: await expiryReminders(),
    program_reminders: await programReminders(),
    expired_registrations: await expireNoShows(),
    reverify_reminders: await reverifyReminders(),
    medicine_expiry_warnings: await medicineExpiryWarnings(),
    exports: await writeExports(),
  };
  await audit(req, 'job.daily', { type: 'job', id: null }, result);
  res.json(result);
}

// ---------------------------------------------------------------------
// Backups list
// ---------------------------------------------------------------------
operationsRouter.get('/manage/exports', requireRole('barangay_admin', 'super_admin'), async (_req, res) => {
  const { data: folders } = await db.storage.from(EXPORTS).list('', { limit: 100, sortBy: { column: 'name', order: 'desc' } });
  const days = (folders ?? []).map((f) => f.name).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).slice(0, 31);
  const out = [];
  for (const day of days) {
    const { data } = await db.storage.from(EXPORTS).list(day);
    out.push({ day, files: (data ?? []).map((f) => ({ name: f.name, path: `${day}/${f.name}`, size: (f.metadata as { size?: number } | null)?.size ?? null })) });
  }
  res.json(out);
});

operationsRouter.post('/manage/exports/link', requireRole('barangay_admin', 'super_admin'), async (req, res) => {
  const { path } = parse(z.object({ path: z.string().regex(/^\d{4}-\d{2}-\d{2}\/[a-z0-9-]+\.csv$/) }), req.body);
  if (path.includes('audit-log') && !hasRole(req, 'super_admin')) throw forbidden('Only the Super Admin can download the audit log.');
  const { data, error } = await db.storage.from(EXPORTS).createSignedUrl(path, 120, { download: true });
  if (error || !data) throw notFound('File not found.');
  await audit(req, 'export.downloaded', { type: 'export', id: null }, { path });
  res.json({ url: data.signedUrl });
});

// ---------------------------------------------------------------------------
// Barangay overview for the Punong Barangay, Secretary and Treasurer:
// population, blotter, income and requests for one year. Counts only, no names.
// ---------------------------------------------------------------------------
operationsRouter.get('/manage/overview', requireAuth, requireProfile, requireRole(...RECORDS, 'treasurer'), async (req, res) => {
  const { year } = parse(z.object({ year: z.coerce.number().int().min(2020).max(2100).optional() }), req.query);
  const y = year ?? Number(todayIso().slice(0, 4));
  const from = `${y}-01-01`;
  const to = `${y + 1}-01-01`;
  const months = Array.from({ length: 12 }, (_, i) => i);
  const monthOf = (d: string) => Number(d.slice(5, 7)) - 1;
  const seeRecords = hasRole(req, ...RECORDS);
  const seeMoney = hasRole(req, 'barangay_admin', 'treasurer');

  const [pop, changes, added, cases, money, reqs] = await Promise.all([
    seeRecords ? db.rpc('population_stats') : Promise.resolve({ data: null, error: null }),
    seeRecords ? db.from('residents').select('status, status_date').in('status', ['deceased', 'moved_out']).gte('status_date', from).lt('status_date', to) : Promise.resolve({ data: [], error: null }),
    seeRecords ? db.from('residents').select('created_at').gte('created_at', from).lt('created_at', to) : Promise.resolve({ data: [], error: null }),
    seeRecords ? db.from('resident_reports').select('category, status, created_at').in('category', ['blotter', 'mediation']).gte('created_at', from).lt('created_at', to) : Promise.resolve({ data: [], error: null }),
    seeMoney ? db.from('fund_entries').select('kind, amount, entry_date, voided_at').gte('entry_date', from).lt('entry_date', to).limit(10000) : Promise.resolve({ data: [], error: null }),
    db.from('document_requests').select('status, created_at, is_void').gte('created_at', from).lt('created_at', to).limit(10000),
  ]);

  const ch = (check(changes) ?? []) as { status: string; status_date: string }[];
  const ad = (check(added) ?? []) as { created_at: string }[];
  const cs = (check(cases) ?? []) as { category: string; status: string; created_at: string }[];
  const mo = ((check(money) ?? []) as { kind: string; amount: number; entry_date: string; voided_at: string | null }[]).filter((m) => !m.voided_at);
  const rq = ((check(reqs) ?? []) as { status: string; created_at: string; is_void: boolean }[]).filter((r) => !r.is_void);
  const closed = (s: string) => ['resolved', 'closed', 'settled', 'rejected'].includes(s);

  res.json({
    year: y,
    population: seeRecords
      ? {
          stats: check(pop),
          by_month: months.map((m) => ({
            added: ad.filter((r) => monthOf(r.created_at) === m).length,
            deceased: ch.filter((r) => r.status === 'deceased' && monthOf(r.status_date) === m).length,
            moved_out: ch.filter((r) => r.status === 'moved_out' && monthOf(r.status_date) === m).length,
          })),
        }
      : null,
    blotter: seeRecords
      ? {
          total: cs.length,
          open: cs.filter((c) => !closed(c.status)).length,
          resolved: cs.filter((c) => closed(c.status)).length,
          blotter: cs.filter((c) => c.category === 'blotter').length,
          mediation: cs.filter((c) => c.category === 'mediation').length,
          by_month: months.map((m) => cs.filter((c) => monthOf(c.created_at) === m).length),
        }
      : null,
    money: seeMoney
      ? {
          income: mo.filter((m) => m.kind === 'income').reduce((s, m) => s + Number(m.amount), 0),
          expense: mo.filter((m) => m.kind === 'expense').reduce((s, m) => s + Number(m.amount), 0),
          by_month: months.map((m) => ({
            income: mo.filter((x) => x.kind === 'income' && monthOf(x.entry_date) === m).reduce((s, x) => s + Number(x.amount), 0),
            expense: mo.filter((x) => x.kind === 'expense' && monthOf(x.entry_date) === m).reduce((s, x) => s + Number(x.amount), 0),
          })),
        }
      : null,
    requests: {
      total: rq.length,
      released: rq.filter((r) => ['released', 'completed'].includes(r.status)).length,
      waiting: rq.filter((r) => ['submitted', 'under_review', 'approved', 'ready'].includes(r.status)).length,
      denied: rq.filter((r) => r.status === 'denied').length,
      by_month: months.map((m) => rq.filter((r) => monthOf(r.created_at) === m).length),
    },
  });
});
