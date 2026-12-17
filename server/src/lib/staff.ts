import type { Request } from 'express';
import { db } from '../supabase.js';
import { check, forbidden, notFound } from './errors.js';
import type { Profile } from '../middleware/auth.js';

/** Officials (active office members) and admins: they can use the assisted desk. */
export function isStaff(req: Request): boolean {
  return (req.auth?.memberOfficeIds.length ?? 0) > 0 || (req.auth?.roles.length ?? 0) > 0;
}

/**
 * Who a request, report or registration is for. Staff at the hall can act
 * for a walk-in resident (for_user_id); the record stays the resident's and
 * assisted_by saves which staff member helped.
 */
export async function subjectFor(req: Request, forUserId: string | undefined | null) {
  if (!forUserId || forUserId === req.auth!.userId) {
    return { userId: req.auth!.userId, assistedBy: null as string | null, profile: req.auth!.profile! };
  }
  if (!isStaff(req)) throw forbidden('Only barangay staff can submit for another resident.');
  const profile = check(await db.from('profiles').select('*').eq('id', forUserId).maybeSingle()) as Profile | null;
  if (!profile) throw notFound('Resident not found.');
  return { userId: forUserId, assistedBy: req.auth!.userId, profile };
}

export async function officeMembers(officeId: string): Promise<{ id: string; name: string }[]> {
  const today = new Date().toISOString().slice(0, 10);
  type Row = { user_id: string; term_start: string; term_end: string | null; profiles: { full_name: string; status: string } | null };
  const rows = check(
    await db.from('office_members').select('user_id, term_start, term_end, profiles!office_members_user_id_fkey(full_name, status)').eq('office_id', officeId).eq('is_active', true),
  ) as unknown as Row[];
  return rows
    .filter((r) => r.term_start <= today && (!r.term_end || r.term_end >= today) && r.profiles?.status === 'verified')
    .map((r) => ({ id: r.user_id, name: r.profiles!.full_name }));
}

/** Users holding a role (for example the VAWC desk). */
export async function usersWithRole(role: string): Promise<string[]> {
  const roleRow = check(await db.from('roles').select('id').eq('name', role).maybeSingle()) as { id: string } | null;
  if (!roleRow) return [];
  const rows = check(await db.from('user_roles').select('user_id, expires_at').eq('role_id', roleRow.id)) as { user_id: string; expires_at: string | null }[];
  return rows.filter((r) => !r.expires_at || Date.parse(r.expires_at) > Date.now()).map((r) => r.user_id);
}

export function csv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Quote, and neutralize spreadsheet formulas.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
