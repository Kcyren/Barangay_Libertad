import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../supabase.js';
import { requireAuth, requireProfile, requireRole, MONEY_VIEW } from '../middleware/auth.js';
import { badRequest, check, conflict, notFound } from '../lib/errors.js';
import { todayIso } from '../lib/age.js';
import { isoDate, parse } from '../lib/validate.js';
import { audit } from '../lib/audit.js';
import { saveFile } from '../lib/files.js';
import { csv } from '../lib/staff.js';
import { requireFeature } from '../lib/features.js';

/**
 * Payment settings and the public funds report.
 *
 * - Everyone, guests included, can see what is paid and what is free
 *   (GET /fees) and the barangay's money in and out (GET /funds, also CSV).
 * - Only the Barangay Admin records entries and changes payment settings.
 *   Entries are never deleted: a mistake is voided with a reason.
 * - Fees collected on document release are recorded automatically by
 *   recordServiceFee() (service name and OR number only, never a name).
 */
export const fundsRouter = Router();
const PUBLIC = 'public-docs';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
/** Only the Treasurer records or changes money. The Punong Barangay can look but not edit. */
const admin = [requireAuth, requireProfile, requireRole('treasurer')];
const viewer = [requireAuth, requireProfile, requireRole(...MONEY_VIEW)];
const idParam = z.object({ id: z.uuid() });
const blank = (v: unknown) => (v === '' || v === null ? undefined : v);

export const SERVICE_FEE_CATEGORY = 'Service fees (documents)';

type Entry = {
  id: string;
  kind: 'income' | 'expense';
  category: string;
  description: string;
  amount: number;
  entry_date: string;
  reference_no: string | null;
  payee_or_source: string | null;
  receipt_path: string | null;
  request_id: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
};

function publicUrl(path: string | null) {
  return path ? db.storage.from(PUBLIC).getPublicUrl(path).data.publicUrl : null;
}

/** Called when a document with a fee is released. Safe to call twice (request_id is unique). */
export async function recordServiceFee(r: { id: string; fee_charged: number | null; or_number: string | null; released_at: string | null }, typeName: string, userId: string) {
  const amount = Number(r.fee_charged ?? 0);
  if (amount <= 0) return;
  const date = (r.released_at ?? new Date().toISOString()).slice(0, 10);
  const { error } = await db.from('fund_entries').upsert(
    {
      kind: 'income',
      category: SERVICE_FEE_CATEGORY,
      description: typeName,
      amount,
      entry_date: date,
      reference_no: r.or_number,
      payee_or_source: 'Residents (service fees)',
      request_id: r.id,
      created_by: userId,
    },
    { onConflict: 'request_id', ignoreDuplicates: true },
  );
  if (error) console.error('fund entry for request', r.id, error);
}

// ---------------------------------------------------------------------
// Public: what is paid and what is free
// ---------------------------------------------------------------------
fundsRouter.get('/fees', async (_req, res) => {
  const today = todayIso();
  const [types, fees, items] = await Promise.all([
    db.from('request_types').select('id, slug, name, category, sort_order').eq('is_active', true).order('sort_order'),
    db.from('request_type_fees').select('request_type_id, amount, effective_from').lte('effective_from', today).order('effective_from', { ascending: false }),
    db.from('payment_items').select('id, name, description, requires_payment, amount, unit, category').eq('is_active', true).order('sort_order'),
  ]);
  const current = new Map<string, number>();
  for (const f of check(fees) as { request_type_id: string; amount: number }[]) {
    if (!current.has(f.request_type_id)) current.set(f.request_type_id, Number(f.amount));
  }
  const documents = (check(types) as { id: string; slug: string; name: string; category: string | null }[]).map((t) => {
    const amount = current.get(t.id) ?? 0;
    return { id: t.id, slug: t.slug, name: t.name, category: t.category, requires_payment: amount > 0, amount };
  });
  res.json({ documents, items: check(items) });
});

// ---------------------------------------------------------------------
// Public: funds report (JSON or CSV)
// ---------------------------------------------------------------------
const reportQuery = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

fundsRouter.get('/funds', requireFeature('funds'), async (req, res) => {
  const q = parse(reportQuery, req.query);
  const year = q.year ?? Number(todayIso().slice(0, 4));
  const from = q.month ? `${year}-${String(q.month).padStart(2, '0')}-01` : `${year}-01-01`;
  const toDate = q.month ? new Date(Date.UTC(year, q.month, 0)) : new Date(Date.UTC(year, 11, 31));
  const to = toDate.toISOString().slice(0, 10);

  const rows = check(
    await db
      .from('fund_entries')
      .select('id, kind, category, description, amount, entry_date, reference_no, payee_or_source, receipt_path, request_id, voided_at, void_reason, created_at')
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(5000),
  ) as Entry[];

  const active = rows.filter((r) => !r.voided_at);
  const sum = (list: Entry[]) => Math.round(list.reduce((t, r) => t + Number(r.amount), 0) * 100) / 100;
  const income = sum(active.filter((r) => r.kind === 'income'));
  const expense = sum(active.filter((r) => r.kind === 'expense'));
  const byCategory = new Map<string, { kind: string; category: string; total: number; count: number }>();
  for (const r of active) {
    const key = `${r.kind}|${r.category}`;
    const c = byCategory.get(key) ?? { kind: r.kind, category: r.category, total: 0, count: 0 };
    c.total = Math.round((c.total + Number(r.amount)) * 100) / 100;
    c.count += 1;
    byCategory.set(key, c);
  }
  const period = q.month ? `${year}-${String(q.month).padStart(2, '0')}` : String(year);

  if (q.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="barangay-funds-${period}.csv"`);
    res.send(
      csv([
        ['Barangay funds report', period],
        ['Total money in', income],
        ['Total money out', expense],
        ['Difference', Math.round((income - expense) * 100) / 100],
        [],
        ['Date', 'In / Out', 'Category', 'Description', 'Amount', 'Reference no.', 'Paid to / Received from', 'Status', 'Void reason'],
        ...rows.map((r) => [
          r.entry_date,
          r.kind === 'income' ? 'In' : 'Out',
          r.category,
          r.description,
          Number(r.amount).toFixed(2),
          r.reference_no,
          r.payee_or_source,
          r.voided_at ? 'Voided' : 'Recorded',
          r.void_reason,
        ]),
      ]),
    );
    return;
  }

  res.json({
    period,
    from,
    to,
    totals: { income, expense, difference: Math.round((income - expense) * 100) / 100 },
    by_category: [...byCategory.values()].sort((a, b) => b.total - a.total),
    entries: rows.map((r) => ({ ...r, amount: Number(r.amount), receipt_url: publicUrl(r.receipt_path), receipt_path: undefined, automatic: !!r.request_id, request_id: undefined })),
  });
});

fundsRouter.get('/funds/categories', requireFeature('funds'), async (_req, res) => {
  const rows = check(await db.from('fund_entries').select('kind, category').limit(5000)) as { kind: string; category: string }[];
  const income = new Set(['General fund (IRA/NTA share)', 'Real property tax share', 'Donations', 'Grants', SERVICE_FEE_CATEGORY, 'Facility rental']);
  const expense = new Set(['Personnel and honoraria', 'Office supplies', 'Utilities', 'Infrastructure and repairs', 'Health and nutrition', 'Peace and order', 'Disaster response', 'Social services and aid', 'Sports and youth (SK)', 'Events']);
  for (const r of rows) (r.kind === 'income' ? income : expense).add(r.category);
  res.json({ income: [...income].sort(), expense: [...expense].sort() });
});

// ---------------------------------------------------------------------
// Barangay Admin: record and void entries
// ---------------------------------------------------------------------
const entrySchema = z.object({
  kind: z.enum(['income', 'expense']),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().min(2).max(300),
  amount: z.coerce.number().positive().max(100_000_000),
  entry_date: isoDate,
  reference_no: z.preprocess(blank, z.string().trim().max(60).optional()),
  payee_or_source: z.preprocess(blank, z.string().trim().max(120).optional()),
  payment_item_id: z.preprocess(blank, z.uuid().optional()),
});

fundsRouter.post('/manage/funds', ...admin, upload.single('receipt'), async (req, res) => {
  const input = parse(entrySchema, req.body);
  if (input.entry_date > todayIso()) throw badRequest('The date cannot be in the future.');
  if (input.category === SERVICE_FEE_CATEGORY) throw badRequest('Service fees are recorded automatically when a document is released.');
  let receipt_path: string | null = null;
  if (req.file) receipt_path = (await saveFile(PUBLIC, `funds/${input.entry_date.slice(0, 7)}`, req.file, { allowPdf: true, label: 'The receipt' })).path;
  const row = check(
    await db.from('fund_entries').insert({ ...input, receipt_path, created_by: req.auth!.userId }).select('id').single(),
  ) as { id: string };
  await audit(req, 'fund.recorded', { type: 'fund_entry', id: row.id }, { ...input });
  res.status(201).json(row);
});

fundsRouter.post('/manage/funds/:id/void', ...admin, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(300) }), req.body);
  const entry = check(await db.from('fund_entries').select('id, voided_at, amount, description').eq('id', id).maybeSingle()) as Entry | null;
  if (!entry) throw notFound();
  if (entry.voided_at) throw conflict('This entry is already voided.');
  check(await db.from('fund_entries').update({ voided_at: new Date().toISOString(), voided_by: req.auth!.userId, void_reason: reason }).eq('id', id).is('voided_at', null));
  await audit(req, 'fund.voided', { type: 'fund_entry', id }, { reason, amount: entry.amount, description: entry.description });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------
// Barangay Admin: payment settings (other charges)
// ---------------------------------------------------------------------
const itemSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.preprocess(blank, z.string().trim().max(300).optional()),
  requires_payment: z.boolean(),
  amount: z.number().min(0).max(1_000_000),
  unit: z.preprocess(blank, z.string().trim().max(40).optional()),
  category: z.string().trim().min(2).max(60).default('Other fees'),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(1000).default(0),
});

fundsRouter.get('/manage/payment-items', ...viewer, async (_req, res) => {
  res.json(check(await db.from('payment_items').select('*').order('sort_order').order('name')));
});

fundsRouter.post('/manage/payment-items', ...admin, async (req, res) => {
  const input = parse(itemSchema, req.body);
  if (!input.requires_payment) input.amount = 0;
  const row = check(await db.from('payment_items').insert({ ...input, updated_by: req.auth!.userId }).select('id').single()) as { id: string };
  await audit(req, 'payment_item.created', { type: 'payment_item', id: row.id }, input);
  res.status(201).json(row);
});

fundsRouter.put('/manage/payment-items/:id', ...admin, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const input = parse(itemSchema, req.body);
  if (!input.requires_payment) input.amount = 0;
  const rows = check(await db.from('payment_items').update({ ...input, updated_by: req.auth!.userId }).eq('id', id).select('id')) as unknown[];
  if (!rows.length) throw notFound();
  await audit(req, 'payment_item.updated', { type: 'payment_item', id }, input);
  res.json({ ok: true });
});
