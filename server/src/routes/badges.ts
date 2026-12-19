import { Router } from 'express';
import { db } from '../supabase.js';
import { ADMIN_ROLES, RECORDS, hasRole, holdsRole, requireAuth, requireProfile, requireRole } from '../middleware/auth.js';

/**
 * Sidebar numbers: how many things are waiting in each office tool, keyed by
 * the tool's page. Only counts, never names, and only for tools the caller
 * can open. A table that does not exist yet (migration not run) counts as 0.
 */
export const badgesRouter = Router();

type CountQuery = PromiseLike<{ count: number | null; error: unknown }>;
const head = { count: 'exact' as const, head: true };

async function count(q: CountQuery): Promise<number> {
  try {
    const r = await q;
    return r.error ? 0 : (r.count ?? 0);
  } catch {
    return 0;
  }
}

badgesRouter.get('/admin/badges', requireAuth, requireProfile, requireRole(...ADMIN_ROLES, 'vawc_desk'), async (req, res) => {
  const offices = req.auth!.managedOfficeIds;
  const brgy = hasRole(req, ...RECORDS);
  const jobs: Promise<[string, number]>[] = [];
  const add = (path: string, q: CountQuery) => jobs.push(count(q).then((n) => [path, n]));

  if (brgy) {
    add('/admin/verifications', db.from('verification_requests').select('id', head).eq('status', 'pending'));
    add('/admin/resident-ids', db.from('resident_id_applications').select('id', head).eq('status', 'pending'));
    add('/admin/reverify', db.from('profiles').select('id', head).not('reverify_submitted_at', 'is', null));
    add('/admin/reports', db.from('reports').select('id', head).eq('status', 'open'));
    // Settlement hearings set for today (Manila time).
    const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    add('/admin/settlements', db.from('kp_hearings').select('id', head).eq('status', 'scheduled').gte('scheduled_at', `${day}T00:00:00+08:00`).lte('scheduled_at', `${day}T23:59:59+08:00`));
  }
  if (brgy || hasRole(req, 'sk_admin')) add('/admin/community', db.from('job_posts').select('id', head).eq('status', 'pending'));
  if (hasRole(req, 'health_admin', 'barangay_admin')) {
    add('/admin/medicines', db.from('medicine_requests').select('id', head).eq('status', 'pending'));
  }
  if (holdsRole(req, 'vawc_desk')) add('/admin/protection', db.from('protection_requests').select('id', head).eq('status', 'received'));

  if (offices.length) {
    const types = ((await db.from('request_types').select('*')).data ?? []) as { id: string; handled_by_office_id: string; privacy_level: string }[];
    const mine = types.filter((t) => (t.privacy_level === 'private' ? brgy : offices.includes(t.handled_by_office_id))).map((t) => t.id);
    if (mine.length) add('/admin/requests', db.from('document_requests').select('id', head).in('request_type_id', mine).eq('status', 'submitted'));
    // The Punong Barangay also counts what the Secretary reviewed and left for their approval.
    if (hasRole(req, 'barangay_admin')) {
      const pb = types.filter((t) => (t as { needs_pb_approval?: boolean }).needs_pb_approval).map((t) => t.id);
      if (pb.length) add('/admin/requests#pb', db.from('document_requests').select('id', head).in('request_type_id', pb).eq('status', 'under_review'));
    }
    add('/admin/resident-reports', db.from('resident_reports').select('id', head).in('assigned_office_id', offices).eq('status', 'submitted'));
    add('/admin/inbox', db.from('contact_threads').select('id', head).in('office_id', offices).eq('status', 'open'));
    const programs = ((await db.from('programs').select('id').in('office_id', offices)).data ?? []) as { id: string }[];
    if (programs.length) add('/admin/distributions', db.from('program_registrations').select('id', head).in('program_id', programs.map((p) => p.id)).eq('status', 'registered'));
  }

  const counts: Record<string, number> = {};
  for (const [p, n] of await Promise.all(jobs)) {
    const key = p.split('#')[0]!;
    if (n > 0) counts[key] = (counts[key] ?? 0) + n;
  }
  res.set('Cache-Control', 'no-store').json(counts);
});
