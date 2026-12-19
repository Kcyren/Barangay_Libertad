/**
 * Seed script: one test account per role plus sample puroks and officials.
 * For local and staging databases ONLY, never production.
 *
 *   ALLOW_SEED=true SEED_PASSWORD=... npm run seed
 *
 * Safe to run more than once: existing accounts and rows are reused.
 *
 * Gmail: set SEED_GMAIL=yourname@gmail.com and each test account becomes
 * yourname+brgy-<role>@gmail.com. Gmail delivers all of them to your one
 * inbox, so password resets and notices for every role reach you.
 */
import { db, BUCKET_ID_DOCS } from '../src/supabase.js';
import { residentFromProfile } from '../src/lib/residents.js';

if (process.env.ALLOW_SEED !== 'true' || process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed. Set ALLOW_SEED=true in server/.env, and never run this against production.');
  process.exit(1);
}
const password = process.env.SEED_PASSWORD ?? '';
if (password.length < 10) {
  console.error('Set SEED_PASSWORD (at least 10 characters) in server/.env. All test accounts use it.');
  process.exit(1);
}

function fail(step: string, error: { message: string } | null): never {
  throw new Error(`${step}: ${error?.message ?? 'unknown error'}`);
}

const PUROKS = ['Purok 1', 'Purok 2', 'Purok 3', 'Purok 4'];

const gmail = (process.env.SEED_GMAIL ?? '').trim().toLowerCase().match(/^([a-z0-9.]+)@(gmail\.com|googlemail\.com)$/);
if (process.env.SEED_GMAIL && !gmail) {
  console.error('SEED_GMAIL must be a plain Gmail address like yourname@gmail.com (no + part).');
  process.exit(1);
}
/** Official accounts sign in as <handle>@barangaylibertad.local (a name only: it cannot receive mail). */
export const OFFICIAL_DOMAIN = 'barangaylibertad.local';
/** punongbarangay -> yourname+brgy-punongbarangay@gmail.com with SEED_GMAIL, else punongbarangay@barangaylibertad.local. */
function seedEmail(tag: string): string {
  return gmail ? `${gmail[1]}+brgy-${tag}@gmail.com` : `${tag}@${OFFICIAL_DOMAIN}`;
}
/** Addresses an account may have had before, so it is renamed instead of duplicated. */
const legacyEmails = (a: SeedAccount) =>
  [a.tag, ...(a.old ?? [])].flatMap((t) => [`${t}@brgy.test`, `${t}@${OFFICIAL_DOMAIN}`, ...(gmail ? [`${gmail[1]}+brgy-${t}@gmail.com`] : [])]);

type SeedAccount = {
  key: string;
  email: string;
  tag: string;
  old?: string[];
  full_name: string;
  birthdate: string;
  sex: 'male' | 'female';
  status: 'verified' | 'pending';
  roles: string[];
  office?: { slug: string; position: string };
};

const account = (a: Omit<SeedAccount, 'email'>): SeedAccount => ({ ...a, email: seedEmail(a.tag) });
const ACCOUNTS: SeedAccount[] = [
  account({ key: 'super', tag: 'admin', old: ['superadmin'], full_name: 'System Administrator', birthdate: '1990-01-15', sex: 'female', status: 'verified', roles: ['super_admin'] }),
  account({ key: 'brgy', tag: 'punongbarangay', old: ['brgyadmin'], full_name: 'Punong Barangay', birthdate: '1975-04-02', sex: 'male', status: 'verified', roles: ['barangay_admin'], office: { slug: 'barangay', position: 'Punong Barangay' } }),
  account({ key: 'secretary', tag: 'secretary', full_name: 'Barangay Secretary', birthdate: '1988-07-19', sex: 'female', status: 'verified', roles: ['secretary'], office: { slug: 'barangay', position: 'Barangay Secretary' } }),
  account({ key: 'treasurer', tag: 'treasurer', full_name: 'Barangay Treasurer', birthdate: '1984-01-25', sex: 'male', status: 'verified', roles: ['treasurer'], office: { slug: 'barangay', position: 'Barangay Treasurer' } }),
  account({ key: 'sk', tag: 'skchair', old: ['skadmin'], full_name: 'SK Chairperson', birthdate: '2003-08-21', sex: 'female', status: 'verified', roles: ['sk_admin'], office: { slug: 'sk', position: 'SK Chairperson' } }),
  account({ key: 'health', tag: 'midwife', old: ['healthadmin'], full_name: 'Barangay Midwife', birthdate: '1985-11-30', sex: 'female', status: 'verified', roles: ['health_admin'], office: { slug: 'health', position: 'Midwife' } }),
  account({ key: 'tanod', tag: 'chieftanod', old: ['tanod'], full_name: 'Chief Tanod', birthdate: '1980-06-10', sex: 'male', status: 'verified', roles: ['tanod_admin'], office: { slug: 'tanod', position: 'Chief Tanod' } }),
  account({ key: 'resident', tag: 'resident', full_name: 'Sample Resident', birthdate: '1995-03-12', sex: 'male', status: 'verified', roles: [] }),
  account({ key: 'vawc', tag: 'vawcdesk', full_name: 'VAWC Desk Officer', birthdate: '1988-02-14', sex: 'female', status: 'verified', roles: ['vawc_desk'] }),
  account({ key: 'pending', tag: 'pending', full_name: 'Sample Pending Resident', birthdate: '1998-09-05', sex: 'female', status: 'pending', roles: [] }),
];
const emailOf = (key: string) => ACCOUNTS.find((a) => a.key === key)!.email;

// Sample directory entries (names are placeholders: replace with your barangay's officials).
const DIRECTORY: Record<string, { name: string; title: string; committee?: string; order: number }[]> = {
  barangay: [
    { name: 'Juan Dela Cruz', title: 'Punong Barangay', order: 1 },
    { name: 'Maria Santos', title: 'Barangay Kagawad', committee: 'Committee on Health', order: 10 },
    { name: 'Pedro Reyes', title: 'Barangay Kagawad', committee: 'Committee on Infrastructure', order: 11 },
    { name: 'Ana Garcia', title: 'Barangay Kagawad', committee: 'Committee on Peace and Order', order: 12 },
    { name: 'Rosa Mendoza', title: 'Barangay Secretary', order: 50 },
    { name: 'Jose Ramos', title: 'Barangay Treasurer', order: 51 },
  ],
  sk: [
    { name: 'Carla Villanueva', title: 'SK Chairperson', order: 1 },
    { name: 'Mark Bautista', title: 'SK Kagawad', committee: 'Committee on Sports', order: 10 },
    { name: 'Liza Torres', title: 'SK Secretary', order: 50 },
    { name: 'Ramon Cruz', title: 'SK Treasurer', order: 51 },
  ],
  tanod: [
    { name: 'Ernesto Aquino', title: 'Chief Tanod', order: 1 },
    { name: 'Danilo Flores', title: 'Barangay Tanod', order: 10 },
  ],
  health: [
    { name: 'Gloria Navarro', title: 'Midwife', order: 1 },
    { name: 'Teresa Lim', title: 'Barangay Health Worker', order: 10 },
    { name: 'Joy Castillo', title: 'Barangay Nutrition Scholar', order: 20 },
  ],
};

// 1x1 PNG used as the pending resident's "ID photo".
const PLACEHOLDER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function findAuthUserByEmail(email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) fail('listUsers', error);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function main() {
  // Settings
  // Settings: only fill what is still empty or a placeholder, never overwrite real values.
  const { data: current } = await db.from('barangay_settings').select('*').eq('id', 1).single();
  const defaults: Record<string, string> = {
    barangay_name: 'Barangay Libertad',
    municipality: 'Bulan',
    province: 'Sorsogon',
    office_hours: 'Monday to Friday, 8:00 AM to 5:00 PM',
  };
  const fill: Record<string, string> = {};
  for (const [k, v] of Object.entries(defaults)) {
    const cur = (current as Record<string, unknown> | null)?.[k];
    if (!cur || cur === 'Barangay' || String(cur).startsWith('Sample ')) fill[k] = v;
  }
  if (Object.keys(fill).length) {
    const { error: settingsError } = await db.from('barangay_settings').update(fill).eq('id', 1);
    if (settingsError) fail('settings', settingsError);
  }

  // Puroks
  const { error: purokError } = await db
    .from('puroks')
    .upsert(PUROKS.map((name, i) => ({ name, sort_order: i + 1 })), { onConflict: 'name' });
  if (purokError) fail('puroks', purokError);
  const { data: puroks } = await db.from('puroks').select('id, name').order('sort_order');
  const purokId = puroks?.[0]?.id ?? null;

  const { data: offices, error: officeError } = await db.from('offices').select('id, slug');
  if (officeError || !offices) fail('offices', officeError);
  const officeId = (slug: string) => {
    const id = offices.find((o) => o.slug === slug)?.id;
    if (!id) throw new Error(`Office ${slug} missing: run the migration first.`);
    return id;
  };
  const { data: roles, error: roleError } = await db.from('roles').select('id, name');
  if (roleError || !roles) fail('roles', roleError);

  const superId = { value: null as string | null };

  for (const account of ACCOUNTS) {
    let userId = await findAuthUserByEmail(account.email);
    for (const legacy of userId ? [] : legacyEmails(account)) {
      // Rename an earlier account (old @brgy.test or Gmail address) instead of making a duplicate.
      const old = await findAuthUserByEmail(legacy);
      if (!old) continue;
      const { error } = await db.auth.admin.updateUserById(old, { email: account.email, email_confirm: true });
      if (error) fail(`move ${legacy}`, error);
      userId = old;
      console.log(`  moved ${legacy} -> ${account.email}`);
      break;
    }
    if (!userId) {
      const { data, error } = await db.auth.admin.createUser({
        email: account.email,
        password,
        email_confirm: true,
      });
      if (error || !data.user) fail(`create ${account.email}`, error);
      userId = data.user.id;
    }
    if (account.key === 'super') superId.value = userId;

    // Accounts with a role are office logins, not residents: no personal details, not in the population.
    const office = account.roles.length > 0;
    const { error: metaError } = await db.auth.admin.updateUserById(userId, { app_metadata: { office_account: office } });
    if (metaError) fail(`mark ${account.email}`, metaError);
    const { error: profileError } = await db.from('profiles').upsert({
      id: userId,
      email: account.email,
      full_name: account.full_name,
      birthdate: account.birthdate,
      sex: office ? null : account.sex,
      purok_id: office ? null : purokId,
      phone: null,
      address: office ? 'Barangay Hall' : 'Sample Street, Barangay Libertad',
      status: account.status,
      verified_at: account.status === 'verified' ? new Date().toISOString() : null,
    });
    if (profileError) fail(`profile ${account.email}`, profileError);

    await db.from('user_preferences').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });

    for (const roleName of account.roles) {
      const roleId = roles.find((r) => r.name === roleName)?.id;
      const { error } = await db
        .from('user_roles')
        .upsert({ user_id: userId, role_id: roleId, granted_by: superId.value }, { onConflict: 'user_id,role_id' });
      if (error) fail(`role ${roleName}`, error);
    }

    if (account.office) {
      const office_id = officeId(account.office.slug);
      const { data: existing } = await db
        .from('office_members')
        .select('id')
        .eq('user_id', userId)
        .eq('office_id', office_id)
        .eq('is_active', true)
        .maybeSingle();
      if (!existing) {
        const { error } = await db.from('office_members').insert({
          user_id: userId,
          office_id,
          position_title: account.office.position,
          term_start: '2026-01-01',
          term_end: '2028-12-31',
        });
        if (error) fail(`membership ${account.email}`, error);
      }
    }

    if (account.status === 'pending') {
      const { data: pending } = await db
        .from('verification_requests')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .maybeSingle();
      if (!pending) {
        const path = `${userId}/seed-placeholder.png`;
        await db.storage.from(BUCKET_ID_DOCS).upload(path, PLACEHOLDER_PNG, { contentType: 'image/png', upsert: true });
        const { error } = await db
          .from('verification_requests')
          .insert({ user_id: userId, id_type: 'PhilSys National ID', id_photo_path: path });
        if (error) fail('verification request', error);
      }
    }
    if (office) await db.from('residents').delete().eq('profile_id', userId).eq('source', 'account');
    else if (account.status === 'verified') await residentFromProfile(userId, null);
    console.log(`  account ready: ${account.email} (${account.roles.join(', ') || account.status})`);
  }

  // The verified test resident is a 4Ps beneficiary, for testing the 4Ps audience and chat.
  const { data: fourPs } = await db.from('assistance_programs').select('id').eq('slug', '4ps').maybeSingle();
  const residentId = await findAuthUserByEmail(emailOf('resident'));
  if (fourPs && residentId) {
    const { error } = await db.from('assistance_beneficiaries').upsert(
      { program_id: fourPs.id, user_id: residentId, beneficiary_no: '0037', tagged_by: superId.value },
      { onConflict: 'program_id,user_id' },
    );
    if (error) fail('4Ps beneficiary', error);
    console.log(`  4Ps beneficiary tagged: ${emailOf('resident')}`);
  }

  // Directory: only add sample entries to offices that have none yet.
  for (const [slug, entries] of Object.entries(DIRECTORY)) {
    const office_id = officeId(slug);
    const { count } = await db
      .from('official_positions')
      .select('id', { count: 'exact', head: true })
      .eq('office_id', office_id);
    if (count) continue;
    const { error } = await db.from('official_positions').insert(
      entries.map((e) => ({
        office_id,
        display_name: e.name,
        position_title: e.title,
        committee: e.committee ?? null,
        sort_order: e.order,
        term_start: '2026-01-01',
        term_end: '2028-12-31',
        created_by: superId.value,
      })),
    );
    if (error) fail(`directory ${slug}`, error);
    console.log(`  directory filled: ${slug}`);
  }

  // Sample posts, only when there are none yet.
  const { count: postCount } = await db.from('posts').select('id', { count: 'exact', head: true });
  if (!postCount) {
    const { data: feeds } = await db.from('feeds').select('id, slug');
    const feedId = (slug: string) => feeds?.find((f) => f.slug === slug)?.id;
    const brgyAdmin = await findAuthUserByEmail(emailOf('brgy'));
    const skAdmin = await findAuthUserByEmail(emailOf('sk'));
    const healthAdmin = await findAuthUserByEmail(emailOf('health'));
    const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
    const posts = [
      {
        feed_id: feedId('all'), author_id: brgyAdmin, category: 'announcement', audience: 'public', is_pinned: true,
        title: 'Barangay assembly this Saturday',
        body: 'All residents are invited to the barangay assembly at the covered court, 8:00 AM. Agenda: budget report, clean-up drive and peace and order updates.',
      },
      {
        feed_id: feedId('barangay'), author_id: brgyAdmin, category: 'advisory', audience: 'residents', for_all_barangay: true,
        title: 'New barangay hall office hours',
        body: 'Starting next week, the barangay hall is open Monday to Friday, 8:00 AM to 5:00 PM, and Saturday 8:00 AM to 12:00 NN.',
      },
      {
        feed_id: feedId('sk'), author_id: skAdmin, category: 'event', audience: 'youth',
        title: 'SK basketball league registration',
        body: 'Registration for the SK inter-purok basketball league is open until the end of the month. Bring a copy of your birth certificate.',
      },
      {
        feed_id: feedId('health'), author_id: healthAdmin, category: 'event', audience: 'public', for_all_barangay: true,
        title: 'Free vaccination day',
        body: 'Routine immunization for infants and children at the health center, Wednesday, 8:00 AM to 12:00 NN. Bring the child\'s baby book.',
        expires_at: inDays(14),
      },
      {
        feed_id: feedId('barangay'), author_id: brgyAdmin, category: 'announcement', audience: 'program', audience_program_id: fourPs?.id,
        title: '4Ps payout schedule',
        body: 'Payout for 4Ps beneficiaries: Saturday, 8:00 AM, at the gymnasium.\n\nWhat to bring:\n1. National ID\n2. 3 photocopies of your National ID, each with 3 signatures\n\nPlease come early and bring complete documents. Check your beneficiary number under Settings.',
      },
    ].filter((p) => p.feed_id && p.author_id && (p.audience !== 'program' || p.audience_program_id));
    const { error } = await db.from('posts').insert(posts, { defaultToNull: false });
    if (error) fail('posts', error);
    console.log(`  sample posts added: ${posts.length}`);
  }

  // A welcome message in a few chats, only when they are empty.
  const { count: messageCount } = await db.from('messages').select('id', { count: 'exact', head: true });
  if (!messageCount) {
    const { data: chats } = await db.from('chats').select('id, slug');
    const chatId = (slug: string) => chats?.find((c) => c.slug === slug)?.id;
    const brgyAdmin = await findAuthUserByEmail(emailOf('brgy'));
    const skAdmin = await findAuthUserByEmail(emailOf('sk'));
    const messages = [
      { chat_id: chatId('kabarangay'), sender_id: brgyAdmin, body: 'Welcome to the Kabarangay chat! Please be respectful and follow the community rules. For emergencies, call the hotline.' },
      { chat_id: chatId('4ps'), sender_id: brgyAdmin, body: 'Welcome, 4Ps beneficiaries. Payout schedules and requirements will be posted here.' },
      { chat_id: chatId('youth'), sender_id: skAdmin, body: 'Hello, kabataan! SK announcements and activities will be shared here.' },
      { chat_id: chatId('all-officials'), sender_id: brgyAdmin, body: 'Coordination chat for all barangay officials, SK, Tanod and Health Center staff.' },
    ].filter((m) => m.chat_id && m.sender_id);
    const { error } = await db.from('messages').insert(messages, { defaultToNull: false });
    if (error) fail('messages', error);
    console.log(`  welcome messages added: ${messages.length}`);
  }

  // Demo content for the newer modules. Everything is labeled SAMPLE so nobody mistakes it for real records.
  const { count: eventCount } = await db.from('events').select('id', { count: 'exact', head: true });
  if (!eventCount) {
    const day = (n: number, h: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10) + `T${String(h).padStart(2, '0')}:00:00+08:00`;
    const { error } = await db.from('events').insert([
      { office_id: officeId('barangay'), title: 'SAMPLE: Community clean-up drive', description: 'Sample event for the demo.', category: 'cleanup', starts_at: day(5, 7), venue: 'Barangay hall', created_by: superId.value },
      { office_id: officeId('barangay'), title: 'SAMPLE: Barangay assembly', description: 'Sample event for the demo.', category: 'assembly', starts_at: day(12, 14), venue: 'Covered court', created_by: superId.value },
      { office_id: officeId('sk'), title: 'SAMPLE: Youth sports day', description: 'Sample SK event for the demo.', category: 'sports', starts_at: day(19, 8), venue: 'Covered court', created_by: superId.value },
    ]);
    if (error) console.warn('  events skipped:', error.message);
    else console.log('  sample events added: 3');
  }
  const { count: fundCount } = await db.from('fund_entries').select('id', { count: 'exact', head: true });
  if (!fundCount) {
    const y = new Date().getFullYear();
    const d = (m: number, day: number) => `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const today = new Date().toISOString().slice(0, 10);
    const rows = [
      { kind: 'income', category: 'General fund (IRA/NTA share)', description: '[SAMPLE] NTA share, first quarter', amount: 850000, entry_date: d(1, 15), payee_or_source: 'National government' },
      { kind: 'income', category: 'Real property tax share', description: '[SAMPLE] RPT share', amount: 42000, entry_date: d(3, 10), payee_or_source: 'Municipal treasurer' },
      { kind: 'income', category: 'Donations', description: '[SAMPLE] Donation for feeding program', amount: 15000, entry_date: d(4, 2), payee_or_source: 'Private donor' },
      { kind: 'expense', category: 'Personnel and honoraria', description: '[SAMPLE] Honoraria of barangay workers', amount: 310000, entry_date: d(3, 30), payee_or_source: 'Barangay workers' },
      { kind: 'expense', category: 'Infrastructure and repairs', description: '[SAMPLE] Drainage repair, Purok 2', amount: 185000, entry_date: d(4, 20), payee_or_source: 'Local supplier', reference_no: 'SAMPLE-0001' },
      { kind: 'expense', category: 'Health and nutrition', description: '[SAMPLE] Supplemental feeding supplies', amount: 38000, entry_date: d(5, 5), payee_or_source: 'Local supplier' },
      { kind: 'expense', category: 'Sports and youth (SK)', description: '[SAMPLE] SK basketball league equipment', amount: 22500, entry_date: d(5, 18), payee_or_source: 'Sports shop' },
      { kind: 'expense', category: 'Office supplies', description: '[SAMPLE] Paper and printer ink', amount: 6400, entry_date: d(6, 3), payee_or_source: 'Bookstore' },
    ].filter((r) => r.entry_date <= today);
    const { error } = await db.from('fund_entries').insert(rows.map((r) => ({ ...r, created_by: superId.value })));
    if (error) console.warn('  fund entries skipped (run migration 0700 first):', error.message);
    else console.log(`  sample fund entries added: ${rows.length}`);
  }

  console.log('\nSeed complete. All test accounts use SEED_PASSWORD.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
