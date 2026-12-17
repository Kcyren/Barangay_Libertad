import { db } from '../supabase.js';

/**
 * Keeps the residents list (Records of Barangay Inhabitants) in step with
 * accounts and Resident IDs. A person is matched by their account first,
 * then by name and birthdate (someone staff already listed by hand who
 * later signs up), so nobody is listed twice.
 *
 * These never block the action that called them: a failure is logged and
 * staff can still fix the record by hand.
 */

const CIVIL = ['single', 'married', 'widowed', 'separated', 'annulled', 'live_in'];
const civil = (v: unknown) => (typeof v === 'string' && CIVIL.includes(v) ? v : null);
const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

type Fields = Record<string, unknown> & { last_name: string; first_name: string; middle_name: string | null; birthdate: string };

/** Office logins (System Administrator, Punong Barangay account...) are marked in the account's app metadata. */
export async function isOfficeAccount(userId: string): Promise<boolean> {
  const { data } = await db.auth.admin.getUserById(userId);
  return data.user?.app_metadata?.office_account === true;
}

async function findMatch(profileId: string, f: Fields): Promise<{ id: string; profile_id: string | null } | null> {
  const byAccount = await db.from('residents').select('id, profile_id').eq('profile_id', profileId).maybeSingle();
  if (byAccount.data) return byAccount.data;
  const { data } = await db
    .from('residents')
    .select('id, profile_id, last_name, first_name, middle_name')
    .eq('birthdate', f.birthdate)
    .ilike('last_name', f.last_name.trim())
    .is('profile_id', null)
    .limit(20);
  const hit = (data ?? []).find(
    (r) => norm(r.first_name) === norm(f.first_name) && norm(r.middle_name) === norm(f.middle_name),
  );
  return hit ? { id: hit.id, profile_id: hit.profile_id } : null;
}

async function upsert(profileId: string, f: Fields, source: 'account' | 'resident_id', actor: string | null) {
  const match = await findMatch(profileId, f);
  if (match) {
    const { error } = await db
      .from('residents')
      .update({ ...f, profile_id: profileId, status: 'active', status_date: null, status_note: null, ...(source === 'resident_id' ? { source } : {}), updated_by: actor })
      .eq('id', match.id);
    if (error) throw error;
    return match.id;
  }
  const { data, error } = await db
    .from('residents')
    .insert({ ...f, profile_id: profileId, source, created_by: actor, updated_by: actor })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}

/** A newly verified account: add the person, or link them to the record staff already made. */
export async function residentFromProfile(profileId: string, actor: string | null) {
  try {
    const { data: p } = await db.from('profiles').select('*').eq('id', profileId).maybeSingle();
    if (!p) return;
    if (await isOfficeAccount(profileId)) return; // office logins are not residents
    const full = String(p.full_name ?? '').trim();
    const last = (p.last_name as string | null)?.trim() || full.split(/\s+/).pop() || full;
    const first = (p.first_name as string | null)?.trim() || full.replace(/\s+\S+$/, '') || full;
    const fields: Fields = {
      last_name: last,
      first_name: first,
      middle_name: (p.middle_name as string | null)?.trim() || null,
      suffix: p.suffix ?? null,
      birthdate: p.birthdate,
      sex: p.sex ?? null,
      civil_status: civil(p.civil_status),
      place_of_birth: p.place_of_birth ?? null,
      purok_id: p.purok_id ?? null,
      address: p.address ?? null,
      phone: p.phone ?? null,
    };
    // Do not wipe out details a Resident ID already filled in with blanks.
    for (const k of Object.keys(fields)) if (fields[k] === null && !['middle_name', 'suffix'].includes(k)) delete fields[k];
    await upsert(profileId, fields, 'account', actor);
  } catch (e) {
    console.error('residents: could not add verified account', profileId, e);
  }
}

/** An approved Resident ID: its details become the person's record. */
export async function residentFromIdApplication(applicationId: string, actor: string | null) {
  try {
    const { data: a } = await db.from('resident_id_applications').select('*').eq('id', applicationId).maybeSingle();
    if (!a || !a.id_number) return;
    const fields: Fields = {
      last_name: a.last_name,
      first_name: a.first_name,
      middle_name: a.middle_name ?? null,
      suffix: a.suffix ?? null,
      birthdate: a.birthdate,
      address: a.address,
      tin: a.tin ?? null,
      blood_type: a.blood_type ?? null,
      weight: a.weight ?? null,
      height: a.height ?? null,
      emergency_name: a.emergency_name,
      emergency_address: a.emergency_address,
      emergency_tel: a.emergency_tel,
      emergency_relationship: a.emergency_relationship,
      resident_id_number: a.id_number,
      resident_id_issued_at: a.issued_at,
      resident_id_application_id: a.id,
    };
    if (a.sex) fields.sex = a.sex;
    if (civil(a.civil_status)) fields.civil_status = civil(a.civil_status);
    if (a.purok_id) fields.purok_id = a.purok_id;
    if (a.tel_no) fields.phone = a.tel_no;
    await upsert(a.user_id, fields, 'resident_id', actor);
  } catch (e) {
    console.error('residents: could not save Resident ID details', applicationId, e);
  }
}
