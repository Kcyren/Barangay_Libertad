import type { NextFunction, Request, Response } from 'express';
import { db } from '../supabase.js';
import { check, forbidden, unauthorized } from '../lib/errors.js';
import { todayIso } from '../lib/age.js';

export type RoleName = 'super_admin' | 'barangay_admin' | 'secretary' | 'treasurer' | 'sk_admin' | 'health_admin' | 'tanod_admin' | 'vawc_desk';
export const ADMIN_ROLES: RoleName[] = ['super_admin', 'barangay_admin', 'secretary', 'treasurer', 'sk_admin', 'health_admin', 'tanod_admin'];

/**
 * Who does what. barangay_admin is the Punong Barangay. The System
 * Administrator (super_admin) does technical work only and passes no other
 * check: it must be listed by name.
 */
/** Residents, IDs, verification, households, documents. */
export const RECORDS: RoleName[] = ['barangay_admin', 'secretary'];
/** Can look at fees, payments and funds. Only the Treasurer changes them. */
export const MONEY_VIEW: RoleName[] = ['barangay_admin', 'treasurer'];
/** Can send emergency alerts and run the calamity check-in. */
export const EMERGENCY: RoleName[] = ['barangay_admin', 'tanod_admin'];

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  birthdate: string;
  sex: string | null;
  purok_id: string | null;
  address: string;
  phone: string | null;
  photo_path: string | null;
  status: 'pending' | 'verified' | 'rejected' | 'suspended';
  status_reason: string | null;
  guardian_name: string | null;
  verified_at: string | null;
  feed_seen_at: string | null;
}

export interface AuthContext {
  userId: string;
  email: string;
  profile: Profile | null;
  /** Active roles. Empty while the account is suspended. */
  roles: RoleName[];
  /** Offices this user may manage (from admin roles; every office for Super Admin). */
  managedOfficeIds: string[];
  /** Offices this user is an active member of (term in force). */
  memberOfficeIds: string[];
  /** An office login (System Administrator, Punong Barangay account...): not a resident, no personal details. */
  officeAccount: boolean;
}

// Global form works with both npm and pnpm installs (pnpm does not expose express-serve-static-core).
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export async function loadContext(userId: string, email: string, officeAccount = false): Promise<AuthContext> {
  const [profileRes, rolesRes, membersRes] = await Promise.all([
    db.from('profiles').select('*').eq('id', userId).maybeSingle(),
    db.from('user_roles').select('expires_at, roles(name, office_id)').eq('user_id', userId),
    db
      .from('office_members')
      .select('office_id, term_start, term_end')
      .eq('user_id', userId)
      .eq('is_active', true),
  ]);
  const profile = check(profileRes) as Profile | null;
  const suspended = profile?.status === 'suspended';
  const now = Date.now();
  const today = todayIso();

  type RoleRow = { expires_at: string | null; roles: { name: RoleName; office_id: string | null } | null };
  const activeRoles = (check(rolesRes) as unknown as RoleRow[]).filter(
    (r) => r.roles && (!r.expires_at || Date.parse(r.expires_at) > now),
  );
  const roles = suspended || !profile ? [] : activeRoles.map((r) => r.roles!.name);

  let managedOfficeIds: string[] = [];
  // The System Administrator manages no office: technical work only.
  if (!suspended) {
    managedOfficeIds = activeRoles.map((r) => r.roles!.office_id).filter((id): id is string => !!id);
  }

  type MemberRow = { office_id: string; term_start: string; term_end: string | null };
  const memberOfficeIds =
    profile?.status === 'verified'
      ? (check(membersRes) as MemberRow[])
          .filter((m) => m.term_start <= today && (!m.term_end || m.term_end >= today))
          .map((m) => m.office_id)
      : [];

  return { userId, email, profile, roles, managedOfficeIds, memberOfficeIds, officeAccount };
}

/** Verifies the Supabase access token and loads the caller's profile and roles. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw unauthorized();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw unauthorized('Your session has expired. Please log in again.');
  req.auth = await loadContext(data.user.id, data.user.email ?? '', data.user.app_metadata?.office_account === true);
  next();
}

/** Blocks accounts without a profile and suspended accounts. */
export function requireProfile(req: Request, _res: Response, next: NextFunction) {
  const profile = req.auth?.profile;
  if (!profile) throw forbidden('Please complete your profile first.');
  if (profile.status === 'suspended') throw forbidden('This account is suspended. Please visit the barangay hall.');
  next();
}

export function hasRole(req: Request, ...roles: RoleName[]): boolean {
  const mine = req.auth?.roles ?? [];
  return roles.some((r) => mine.includes(r));
}

/** Strict: only people who actually hold the role (no Super Admin pass). Used for the VAWC desk. */
export function holdsRole(req: Request, role: RoleName): boolean {
  return req.auth?.roles.includes(role) ?? false;
}

/** Allows only the listed roles. */
export function requireRole(...roles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!hasRole(req, ...roles)) throw forbidden();
    next();
  };
}

export function canManageOffice(req: Request, officeId: string): boolean {
  return req.auth?.managedOfficeIds.includes(officeId) ?? false;
}

/** Loads the caller if a token is sent; logged-out visitors continue as anonymous. */
export async function optionalAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.headers.authorization) {
    next();
    return;
  }
  await requireAuth(req, res, next);
}
