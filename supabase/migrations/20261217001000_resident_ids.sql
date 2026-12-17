-- =====================================================================
-- 1000: Barangay Resident ID
--
-- A verified resident fills in one form (it can be filled from their
-- National ID / Voter's ID on their own phone), adds a front-facing photo
-- on a white background and, if they like, their signature.
--
--   pending -> for_printing -> printed -> released
--      \-> needs_changes (staff tick what to fix, e.g. "photo is blurry";
--           the resident can edit only those items, then it is pending again)
--      \-> rejected / declined (with a reason; they can apply again)
--      \-> cancelled (by the resident before approval)
--
-- On approval the system assigns the ID number, the issue date and the
-- Punong Barangay's name, and the card is built automatically from the
-- barangay's template. Staff only print it, take the right thumbmark
-- and hand it over: nobody retypes anything.
-- =====================================================================

-- Safe to run again: everything below skips what already exists.

insert into public.feature_flags (module_name, label) values ('resident_id', 'Barangay Resident ID')
on conflict (module_name) do nothing;

-- The Punong Barangay's name is already a setting. The signature is optional:
-- without it the card has a blank line for a wet signature.
alter table public.barangay_settings
  add column if not exists punong_barangay_signature_path text;

create sequence if not exists public.resident_id_seq;

create table if not exists public.resident_id_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'needs_changes', 'for_printing', 'printed', 'released', 'rejected', 'cancelled')),

  -- Front of the card
  last_name text not null check (char_length(last_name) between 1 and 80),
  first_name text not null check (char_length(first_name) between 1 and 80),
  middle_name text check (char_length(middle_name) <= 80),
  suffix text check (char_length(suffix) <= 10),
  photo_path text not null,
  signature_path text,

  -- Back of the card
  birthdate date not null,
  sex text check (sex in ('male', 'female')),
  civil_status text,
  address text not null check (char_length(address) between 3 and 200),
  purok_id uuid references public.puroks (id) on delete set null,
  tel_no text check (char_length(tel_no) <= 30),
  tin text check (char_length(tin) <= 20),
  weight text check (char_length(weight) <= 20),
  height text check (char_length(height) <= 20),
  blood_type text check (blood_type in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),

  emergency_name text not null check (char_length(emergency_name) between 2 and 120),
  emergency_address text not null check (char_length(emergency_address) between 3 and 200),
  emergency_tel text not null check (char_length(emergency_tel) between 5 and 30),
  emergency_relationship text not null check (char_length(emergency_relationship) between 2 and 40),

  -- Where the details came from (for the reviewer only)
  filled_from text not null default 'manual' check (filled_from in ('manual', 'national_id', 'voters_id', 'other_id')),

  -- Set by the barangay
  id_number text unique,
  issued_at date,
  punong_barangay_name text,          -- the Punong Barangay when the ID was approved
  reject_reason text,
  change_fields text[] not null default '{}',   -- what the resident may edit (needs_changes)
  change_note text,
  resubmit_count int not null default 0,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  printed_at timestamptz,
  printed_by uuid references public.profiles (id) on delete set null,
  print_count int not null default 0,
  released_at timestamptz,
  released_by uuid references public.profiles (id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace trigger resident_id_applications_updated_at before update on public.resident_id_applications
  for each row execute function public.set_updated_at();
create index if not exists resident_id_applications_status_idx on public.resident_id_applications (status, created_at);
create index if not exists resident_id_applications_user_idx on public.resident_id_applications (user_id, created_at desc);
-- One open application per resident.
create unique index if not exists resident_id_applications_one_open
  on public.resident_id_applications (user_id)
  where status in ('pending', 'needs_changes', 'for_printing', 'printed');

alter table public.resident_id_applications enable row level security;
drop policy if exists "residents read their own ID applications" on public.resident_id_applications;
create policy "residents read their own ID applications" on public.resident_id_applications
  for select using (auth.uid() = user_id);

-- ID numbers: YEAR-00001, never reused.
create or replace function public.next_resident_id_number()
returns text language sql volatile security definer set search_path = public as $$
  select to_char(now() at time zone 'Asia/Manila', 'YYYY') || '-' || lpad(nextval('public.resident_id_seq')::text, 5, '0');
$$;
revoke all on function public.next_resident_id_number() from public, anon, authenticated;

-- Photos and signatures: private, read through short-lived links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resident-ids', 'resident-ids', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- The server works with these (see 0900).
grant all privileges on public.resident_id_applications to service_role;
grant usage, select on sequence public.resident_id_seq to service_role;
grant execute on function public.next_resident_id_number() to service_role;
