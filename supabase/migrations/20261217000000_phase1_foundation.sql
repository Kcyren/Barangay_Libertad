-- =====================================================================
-- Phase 1: foundation
-- Accounts and verification, roles and groups, officials directory,
-- accessibility preferences, consents, notifications and audit logs.
--
-- Security model
--   * All writes go through the Express API, which uses the service role
--     key and checks roles first. No insert/update/delete policies are
--     granted to client roles except where noted (own preferences, own
--     notifications read flag).
--   * Read policies below let the browser read what each user is allowed
--     to see, and act as a second wall if the anon key is used directly.
-- =====================================================================

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.user_status as enum ('pending', 'verified', 'rejected', 'suspended');
create type public.verification_status as enum ('pending', 'approved', 'rejected');

-- ---------------------------------------------------------------------
-- Barangay settings (single row)
-- ---------------------------------------------------------------------
create table public.barangay_settings (
  id smallint primary key default 1 check (id = 1),
  barangay_name text not null default 'Barangay',
  municipality text,
  province text,
  logo_url text,
  punong_barangay_name text,
  office_hotline text,
  office_hours text,
  -- Residents this age or older can sign up on their own.
  min_signup_age int not null default 18 check (min_signup_age between 10 and 100),
  -- Residents from this age up to min_signup_age need a parent's or
  -- guardian's consent. NULL means minors cannot sign up.
  minor_signup_age int default 15 check (minor_signup_age is null or minor_signup_age between 10 and 100),
  privacy_notice_version text not null default '2026-12-17',
  community_rules_version text not null default '2026-12-17',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger barangay_settings_updated_at before update on public.barangay_settings
  for each row execute function public.set_updated_at();
insert into public.barangay_settings (id) values (1);

-- ---------------------------------------------------------------------
-- Puroks
-- ---------------------------------------------------------------------
create table public.puroks (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger puroks_updated_at before update on public.puroks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Offices (the four official groups)
-- ---------------------------------------------------------------------
create table public.offices (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  hotline text,
  office_hours text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger offices_updated_at before update on public.offices
  for each row execute function public.set_updated_at();

insert into public.offices (name, slug, description, sort_order) values
  ('Barangay Officials', 'barangay', 'Punong Barangay, Kagawad, Secretary and Treasurer', 1),
  ('Sangguniang Kabataan', 'sk', 'SK Chairperson, SK Kagawad, SK Secretary and SK Treasurer', 2),
  ('Barangay Tanod', 'tanod', 'Peace and order', 3),
  ('Barangay Health Center', 'health', 'Health advisories and schedules', 4);

-- ---------------------------------------------------------------------
-- Roles: what a person may do. An admin role with office_id set lets the
-- holder manage that office (directory, and later its feed and chat).
-- "Resident" is a verified profile; "Official" is an active office member.
-- ---------------------------------------------------------------------
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  label text not null,
  office_id uuid references public.offices (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger roles_updated_at before update on public.roles
  for each row execute function public.set_updated_at();

insert into public.roles (name, label, office_id)
select v.name, v.label, o.id
from (values
  ('super_admin', 'Super Admin', null),
  ('barangay_admin', 'Barangay Admin', 'barangay'),
  ('sk_admin', 'SK Admin', 'sk'),
  ('health_admin', 'Health Center Admin', 'health'),
  ('tanod_admin', 'Tanod Admin', 'tanod')
) as v (name, label, office_slug)
left join public.offices o on o.slug = v.office_slug;

-- ---------------------------------------------------------------------
-- Profiles (one per auth user). The password lives in auth.users.
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  birthdate date not null,
  sex text check (sex in ('male', 'female')),
  purok_id uuid references public.puroks (id) on delete set null,
  address text not null,
  phone text,
  photo_path text,
  status public.user_status not null default 'pending',
  status_reason text,
  guardian_name text,
  verified_at timestamptz,
  verified_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
-- One account per person: full name + birthdate.
create unique index profiles_identity_key on public.profiles (lower(btrim(full_name)), birthdate);
create index profiles_status_idx on public.profiles (status);
create index profiles_purok_idx on public.profiles (purok_id);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  role_id uuid not null references public.roles (id) on delete cascade,
  granted_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, role_id)
);
create trigger user_roles_updated_at before update on public.user_roles
  for each row execute function public.set_updated_at();

-- Group membership with term dates. Private chats (Phase 3) follow this.
create table public.office_members (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  position_title text,
  term_start date not null default current_date,
  term_end date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (term_end is null or term_end >= term_start)
);
create trigger office_members_updated_at before update on public.office_members
  for each row execute function public.set_updated_at();
create unique index office_members_one_active on public.office_members (office_id, user_id) where is_active;

-- Officials directory entries. user_id is optional (linked account).
create table public.official_positions (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 120),
  position_title text not null check (char_length(btrim(position_title)) between 2 and 80),
  committee text,
  photo_path text,
  sort_order int not null default 100,
  term_start date,
  term_end date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (term_end is null or term_start is null or term_end >= term_start)
);
create trigger official_positions_updated_at before update on public.official_positions
  for each row execute function public.set_updated_at();
create index official_positions_office_idx on public.official_positions (office_id, sort_order);

-- ---------------------------------------------------------------------
-- Verification, consent, preferences, notifications, audit
-- ---------------------------------------------------------------------
create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  id_type text not null,
  -- Path in the private id-documents bucket. Cleared once the request is
  -- decided, when the file is deleted (Data Privacy Act: keep only what
  -- you need).
  id_photo_path text,
  status public.verification_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger verification_requests_updated_at before update on public.verification_requests
  for each row execute function public.set_updated_at();
create unique index verification_requests_one_pending on public.verification_requests (user_id) where status = 'pending';
create index verification_requests_status_idx on public.verification_requests (status, created_at);

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  privacy_notice_version text not null,
  community_rules_version text not null,
  guardian_name text,
  ip_address text,
  agreed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger consents_updated_at before update on public.consents
  for each row execute function public.set_updated_at();

create table public.user_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  text_size text not null default 'normal' check (text_size in ('normal', 'large', 'xlarge')),
  high_contrast boolean not null default false,
  data_saver boolean not null default false,
  language text not null default 'en' check (language in ('en', 'fil')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger user_preferences_updated_at before update on public.user_preferences
  for each row execute function public.set_updated_at();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  reference_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger notifications_updated_at before update on public.notifications
  for each row execute function public.set_updated_at();
create index notifications_user_idx on public.notifications (user_id, is_read, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  ip_address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_target_idx on public.audit_logs (target_type, target_id);

-- ---------------------------------------------------------------------
-- Access helpers (used by RLS now, and by feed/chat policies later)
-- ---------------------------------------------------------------------
create or replace function public.has_role(role_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid()
      and r.name = role_name
      and (ur.expires_at is null or ur.expires_at > now())
      and p.status <> 'suspended'
  );
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('super_admin');
$$;

create or replace function public.is_verified()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and status = 'verified'
  );
$$;

create or replace function public.can_manage_office(target_office uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin() or exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid()
      and r.office_id = target_office
      and (ur.expires_at is null or ur.expires_at > now())
      and p.status <> 'suspended'
  );
$$;

create or replace function public.is_office_member(target_office uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.office_members m
    join public.profiles p on p.id = m.user_id
    where m.user_id = auth.uid()
      and m.office_id = target_office
      and m.is_active
      and m.term_start <= current_date
      and (m.term_end is null or m.term_end >= current_date)
      and p.status = 'verified'
  );
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.barangay_settings enable row level security;
alter table public.puroks enable row level security;
alter table public.offices enable row level security;
alter table public.roles enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.office_members enable row level security;
alter table public.official_positions enable row level security;
alter table public.verification_requests enable row level security;
alter table public.consents enable row level security;
alter table public.user_preferences enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- Public reference data: everyone, including logged-out visitors.
create policy "settings readable by everyone" on public.barangay_settings
  for select to anon, authenticated using (true);
create policy "puroks readable by everyone" on public.puroks
  for select to anon, authenticated using (true);
create policy "offices readable by everyone" on public.offices
  for select to anon, authenticated using (true);
create policy "officials directory readable by everyone" on public.official_positions
  for select to anon, authenticated using (true);
create policy "roles readable by signed-in users" on public.roles
  for select to authenticated using (true);

-- Profiles: your own, or verifiers and the Super Admin. Residents never
-- see each other's address, phone or birthdate.
create policy "own profile" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "verifiers read profiles" on public.profiles
  for select to authenticated using (public.has_role('barangay_admin') or public.is_super_admin());

create policy "own roles" on public.user_roles
  for select to authenticated using (user_id = auth.uid() or public.is_super_admin());

create policy "own or managed memberships" on public.office_members
  for select to authenticated
  using (user_id = auth.uid() or public.can_manage_office(office_id));

create policy "own or verifier verification requests" on public.verification_requests
  for select to authenticated
  using (user_id = auth.uid() or public.has_role('barangay_admin') or public.is_super_admin());

create policy "own consents" on public.consents
  for select to authenticated using (user_id = auth.uid() or public.is_super_admin());

create policy "own preferences read" on public.user_preferences
  for select to authenticated using (user_id = auth.uid());
create policy "own preferences insert" on public.user_preferences
  for insert to authenticated with check (user_id = auth.uid());
create policy "own preferences update" on public.user_preferences
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own notifications read" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "own notifications mark read" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "super admin reads audit logs" on public.audit_logs
  for select to authenticated using (public.is_super_admin());

-- ---------------------------------------------------------------------
-- Storage buckets. No storage.objects policies are added for client
-- roles: the API uploads with the service role and hands out short-lived
-- signed links to ID photos. Official photos are in a public bucket.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('id-documents', 'id-documents', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('official-photos', 'official-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
