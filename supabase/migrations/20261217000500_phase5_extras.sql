-- =====================================================================
-- Phase 5: optional extras. Each module can be switched off by the
-- Super Admin (feature_flags) so another barangay can use the system.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Feature toggles
-- ---------------------------------------------------------------------
create table public.feature_flags (
  module_name text primary key,
  label text not null,
  is_enabled boolean not null default true,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger feature_flags_updated_at before update on public.feature_flags
  for each row execute function public.set_updated_at();

insert into public.feature_flags (module_name, label) values
  ('events', 'Events calendar'),
  ('health', 'Health center schedules and appointments'),
  ('polls', 'Polls and surveys'),
  ('volunteers', 'Volunteer sign-up'),
  ('assemblies', 'Assembly attendance'),
  ('feedback', 'Service feedback'),
  ('pets', 'Pet registration'),
  ('transparency', 'Transparency board'),
  ('projects', 'Projects tracker'),
  ('ordinances', 'Ordinances library'),
  ('jobs', 'Jobs and livelihood board'),
  ('households', 'Household tagging'),
  ('pickup_slots', 'Pickup appointment slots'),
  ('purok_leaders', 'Purok leaders'),
  ('read_counts', 'Announcement read counts'),
  ('reverification', 'Residency re-verification prompts');

-- ---------------------------------------------------------------------
-- Settings and profile additions
-- ---------------------------------------------------------------------
alter table public.barangay_settings
  -- Ask residents for new proof of address after this many months (null = off).
  add column reverify_months int check (reverify_months is null or reverify_months between 3 and 60),
  add column pickup_slot_minutes int not null default 30 check (pickup_slot_minutes between 10 and 240),
  add column pickup_slot_capacity int not null default 10 check (pickup_slot_capacity between 1 and 200);

alter table public.profiles
  add column proof_of_address_date date,
  -- New proof uploaded after a re-verification prompt, waiting for the Barangay Admin.
  add column reverify_proof_path text,
  add column reverify_submitted_at timestamptz,
  -- Shown as a QR on the resident's profile for assembly attendance. Not secret, not an ID number.
  add column member_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

update public.profiles set proof_of_address_date = coalesce(verified_at::date, created_at::date) where status = 'verified';

-- ---------------------------------------------------------------------
-- Events calendar
-- ---------------------------------------------------------------------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text not null default '',
  category text not null default 'event' check (category in ('assembly', 'meeting', 'sports', 'cleanup', 'health', 'event', 'facility')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  venue text,
  -- Facility bookings (court, hall) cannot overlap at the same venue.
  is_facility_booking boolean not null default false,
  audience text not null default 'public' check (audience in ('public', 'residents')),
  created_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create trigger events_updated_at before update on public.events
  for each row execute function public.set_updated_at();
create index events_starts_idx on public.events (starts_at) where deleted_at is null;

-- ---------------------------------------------------------------------
-- Health center schedules and appointments
-- ---------------------------------------------------------------------
create table public.health_schedules (
  id uuid primary key default gen_random_uuid(),
  service text not null check (char_length(btrim(service)) between 2 and 120),
  weekday int not null check (weekday between 0 and 6),
  start_time text not null,
  end_time text not null,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.appointment_slots (
  id uuid primary key default gen_random_uuid(),
  service text not null,
  slot_date date not null,
  start_time text not null,
  end_time text not null,
  capacity int not null default 5 check (capacity between 1 and 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index appointment_slots_date_idx on public.appointment_slots (slot_date);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.appointment_slots (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Kept short; health details are discussed at the center, not typed here.
  reason text check (reason is null or char_length(reason) <= 200),
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'attended', 'no_show')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slot_id, user_id)
);
create trigger appointments_updated_at before update on public.appointments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Polls
-- ---------------------------------------------------------------------
create table public.polls (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete restrict,
  question text not null check (char_length(btrim(question)) between 5 and 300),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 10),
  audience text not null default 'residents' check (audience in ('residents', 'youth', 'seniors', 'parents')),
  results_public boolean not null default true,
  closes_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  option_index int not null check (option_index between 0 and 9),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

-- ---------------------------------------------------------------------
-- Volunteers
-- ---------------------------------------------------------------------
create table public.volunteer_needs (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text not null default '',
  need_date date not null,
  start_time text,
  venue text,
  slots int check (slots is null or slots > 0),
  hours numeric(5, 1) not null default 2 check (hours > 0 and hours <= 24),
  status text not null default 'open' check (status in ('open', 'closed', 'done')),
  reminder_sent_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger volunteer_needs_updated_at before update on public.volunteer_needs
  for each row execute function public.set_updated_at();

create table public.volunteer_signups (
  id uuid primary key default gen_random_uuid(),
  need_id uuid not null references public.volunteer_needs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'signed_up' check (status in ('signed_up', 'attended', 'no_show', 'cancelled')),
  hours numeric(5, 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (need_id, user_id)
);
create trigger volunteer_signups_updated_at before update on public.volunteer_signups
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Assemblies and attendance (QR on the resident's profile)
-- ---------------------------------------------------------------------
create table public.assemblies (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 150),
  kind text not null default 'barangay' check (kind in ('barangay', 'kk', 'seminar', 'other')),
  assembly_date date not null,
  venue text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.assembly_attendance (
  assembly_id uuid not null references public.assemblies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  scanned_by uuid references public.profiles (id) on delete set null,
  scanned_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (assembly_id, user_id)
);

-- ---------------------------------------------------------------------
-- Service feedback (after a request or report is closed)
-- ---------------------------------------------------------------------
create table public.service_feedback (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('request', 'report')),
  target_id uuid not null,
  -- The request type or report category, for averages per service.
  service_key text not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (target_type, target_id, user_id)
);

-- ---------------------------------------------------------------------
-- Households
-- ---------------------------------------------------------------------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  head_user_id uuid not null unique references public.profiles (id) on delete cascade,
  purok_id uuid references public.puroks (id) on delete set null,
  address text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger households_updated_at before update on public.households
  for each row execute function public.set_updated_at();

create table public.household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- Null for children and dependents without accounts.
  user_id uuid references public.profiles (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  relationship text not null check (char_length(btrim(relationship)) between 2 and 40),
  birthdate date,
  -- An adult with their own account must accept the link.
  link_status text not null default 'accepted' check (link_status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger household_members_updated_at before update on public.household_members
  for each row execute function public.set_updated_at();
-- One accepted household per account.
create unique index household_members_one_household on public.household_members (user_id) where user_id is not null and link_status = 'accepted';

-- ---------------------------------------------------------------------
-- Pets
-- ---------------------------------------------------------------------
create table public.pets (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.profiles (id) on delete cascade,
  household_id uuid references public.households (id) on delete set null,
  kind text not null check (kind in ('dog', 'cat', 'other')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  color text,
  last_vaccination_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger pets_updated_at before update on public.pets
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Transparency board, projects, ordinances
-- ---------------------------------------------------------------------
create table public.transparency_documents (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 200),
  category text not null default 'report' check (category in ('budget', 'spending', 'projects', 'report', 'other')),
  year int not null check (year between 2000 and 2100),
  quarter int check (quarter is null or quarter between 1 and 4),
  file_path text not null,
  file_name text not null,
  uploaded_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 200),
  description text not null default '',
  location text,
  purok_id uuid references public.puroks (id) on delete set null,
  budget numeric(14, 2),
  in_charge text,
  target_date date,
  status text not null default 'planned' check (status in ('planned', 'ongoing', 'done', 'delayed')),
  completed_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger projects_updated_at before update on public.projects
  for each row execute function public.set_updated_at();

create table public.project_updates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  note text not null check (char_length(btrim(note)) between 1 and 2000),
  photo_path text,
  posted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A resident report about the same place can be linked to a project.
alter table public.resident_reports add column project_id uuid references public.projects (id) on delete set null;

create table public.ordinances (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  title text not null check (char_length(btrim(title)) between 3 and 300),
  kind text not null check (kind in ('ordinance', 'resolution', 'minutes')),
  date_approved date,
  summary text,
  file_path text,
  file_name text,
  uploaded_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, number)
);
create index ordinances_search_idx on public.ordinances using gin (to_tsvector('simple', coalesce(number, '') || ' ' || title || ' ' || coalesce(summary, '')));

-- ---------------------------------------------------------------------
-- Jobs and livelihood board (checked by an admin before it shows)
-- ---------------------------------------------------------------------
create table public.job_posts (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'job' check (kind in ('job', 'training', 'livelihood')),
  title text not null check (char_length(btrim(title)) between 3 and 150),
  employer text not null check (char_length(btrim(employer)) between 2 and 150),
  description text not null default '',
  requirements text,
  how_to_apply text,
  deadline date,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'closed')),
  review_note text,
  posted_by uuid references public.profiles (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger job_posts_updated_at before update on public.job_posts
  for each row execute function public.set_updated_at();

create table public.job_saves (
  job_id uuid not null references public.job_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (job_id, user_id)
);

-- ---------------------------------------------------------------------
-- Purok leaders: see who is pending in their purok, share announcements
-- to their purok. They cannot approve accounts or see ID photos.
-- ---------------------------------------------------------------------
create table public.purok_leaders (
  id uuid primary key default gen_random_uuid(),
  purok_id uuid not null references public.puroks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  term_start date,
  term_end date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (purok_id, user_id)
);

-- ---------------------------------------------------------------------
-- Pickup appointment slots
-- ---------------------------------------------------------------------
create table public.pickup_slots (
  id uuid primary key default gen_random_uuid(),
  slot_date date not null,
  start_time text not null,
  end_time text not null,
  capacity int not null check (capacity between 1 and 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slot_date, start_time)
);

create table public.pickup_bookings (
  request_id uuid primary key references public.document_requests (id) on delete cascade,
  slot_id uuid not null references public.pickup_slots (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pickup_bookings_slot_idx on public.pickup_bookings (slot_id);

-- ---------------------------------------------------------------------
-- Announcement read counts (each person counted once; admins only)
-- ---------------------------------------------------------------------
create table public.post_reads (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- ---------------------------------------------------------------------
-- Barangay ID request type (also used for lost ID replacement)
-- ---------------------------------------------------------------------
insert into public.request_types
  (slug, name, category, description, handled_by_office_id, form_fields, purposes, privacy_level, requires_pickup,
   validity_days, number_prefix, template_title, template_body, checks_blotter, is_active, sort_order)
select 'barangay-id', 'Barangay ID', 'certificate',
       'Photo is taken and signature given at pickup. Choose "Replacement" if you lost your ID.', o.id,
       '[{"key":"request_kind","label":"New or replacement","type":"select","options":["New","Replacement (lost or damaged)"],"required":true},{"key":"blood_type","label":"Blood type","type":"select","options":["A+","A-","B+","B-","AB+","AB-","O+","O-","Unknown"]},{"key":"emergency_name","label":"Emergency contact name","type":"text","required":true},{"key":"emergency_phone","label":"Emergency contact number","type":"text","required":true}]'::jsonb,
       '{}', 'normal', true, 365, 'BID', 'BARANGAY IDENTIFICATION CARD',
       E'Name: {{full_name}}\nAddress: {{address}}, {{purok}}, {{barangay_name}}\nBirthdate: {{birthdate}}\nBlood type: {{blood_type}}\n\nIn case of emergency, contact: {{emergency_name}} ({{emergency_phone}})\n\nID No. {{request_number}} · Valid until {{valid_until}}',
       false, true, 19
from public.offices o where o.slug = 'barangay';

insert into public.request_type_fees (request_type_id, amount, effective_from)
select id, 0, current_date from public.request_types where slug = 'barangay-id';

insert into public.request_type_exemptions (request_type_id, exemption_type_id)
select rt.id, ex.id from public.request_types rt cross join public.fee_exemption_types ex
where rt.slug = 'barangay-id';

insert into public.pickup_requirements (request_type_id, item_text, sort_order)
select rt.id, v.item, v.ord
from public.request_types rt
cross join (values
  ('A valid ID or your birth certificate', 1),
  ('The request number or the QR code on your phone', 2),
  ('Your old ID, if replacing a damaged one', 3),
  ('Come in person: your photo is taken and you sign at pickup', 4)
) as v (item, ord)
where rt.slug = 'barangay-id';

-- ---------------------------------------------------------------------
-- Row Level Security: own rows; staff access goes through the API.
-- ---------------------------------------------------------------------
alter table public.feature_flags enable row level security;
alter table public.events enable row level security;
alter table public.health_schedules enable row level security;
alter table public.appointment_slots enable row level security;
alter table public.appointments enable row level security;
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
alter table public.volunteer_needs enable row level security;
alter table public.volunteer_signups enable row level security;
alter table public.assemblies enable row level security;
alter table public.assembly_attendance enable row level security;
alter table public.service_feedback enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.pets enable row level security;
alter table public.transparency_documents enable row level security;
alter table public.projects enable row level security;
alter table public.project_updates enable row level security;
alter table public.ordinances enable row level security;
alter table public.job_posts enable row level security;
alter table public.job_saves enable row level security;
alter table public.purok_leaders enable row level security;
alter table public.pickup_slots enable row level security;
alter table public.pickup_bookings enable row level security;
alter table public.post_reads enable row level security;

create policy "flags readable" on public.feature_flags for select to anon, authenticated using (true);
create policy "public events readable" on public.events for select to anon, authenticated using (deleted_at is null and audience = 'public');
create policy "health schedules readable" on public.health_schedules for select to anon, authenticated using (is_active);
create policy "own appointments" on public.appointments for select to authenticated using (user_id = auth.uid());
create policy "own votes" on public.poll_votes for select to authenticated using (user_id = auth.uid());
create policy "own signups" on public.volunteer_signups for select to authenticated using (user_id = auth.uid());
create policy "own attendance" on public.assembly_attendance for select to authenticated using (user_id = auth.uid());
create policy "own feedback" on public.service_feedback for select to authenticated using (user_id = auth.uid());
create policy "own household" on public.households for select to authenticated using (head_user_id = auth.uid());
create policy "own pets" on public.pets for select to authenticated using (owner_user_id = auth.uid());
create policy "transparency readable" on public.transparency_documents for select to anon, authenticated using (deleted_at is null);
create policy "projects readable" on public.projects for select to anon, authenticated using (true);
create policy "project updates readable" on public.project_updates for select to anon, authenticated using (true);
create policy "ordinances readable" on public.ordinances for select to anon, authenticated using (deleted_at is null);
create policy "approved jobs readable" on public.job_posts for select to authenticated using (status = 'approved');
create policy "own job saves" on public.job_saves for select to authenticated using (user_id = auth.uid());

-- Public documents (transparency PDFs, ordinances, project photos): anyone may read.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-docs', 'public-docs', true, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
