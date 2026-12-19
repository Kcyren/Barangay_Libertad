-- More tools: appointments for every office, lost and found, feedback per
-- office, session minutes, equipment log, disaster preparedness flags,
-- project tracker details and budget versus actual spending.
-- Safe to run more than once.

-- ---------------------------------------------------------------------
-- 1. Appointments for any office (health center, barangay hall, Lupon, treasurer, SK)
-- ---------------------------------------------------------------------
alter table public.appointment_slots add column if not exists office text not null default 'health';
alter table public.appointment_slots drop constraint if exists appointment_slots_office_check;
alter table public.appointment_slots add constraint appointment_slots_office_check check (office in ('health', 'barangay', 'lupon', 'treasurer', 'sk'));
alter table public.appointment_slots add column if not exists location text check (location is null or char_length(location) <= 120);
create index if not exists appointment_slots_office_idx on public.appointment_slots (office, slot_date);

-- ---------------------------------------------------------------------
-- 2. Lost and found board (staff approve each post before it shows)
-- ---------------------------------------------------------------------
create table if not exists public.lost_found_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('lost', 'found')),
  category text not null default 'item' check (category in ('item', 'pet', 'id_card', 'document', 'other')),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 1500),
  location text check (location is null or char_length(location) <= 160),
  happened_on date,
  photo_path text,
  contact_note text check (contact_note is null or char_length(contact_note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'resolved')),
  review_note text check (review_note is null or char_length(review_note) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lost_found_status_idx on public.lost_found_posts (status, created_at desc);
alter table public.lost_found_posts enable row level security;

-- ---------------------------------------------------------------------
-- 3. Feedback remembers which office handled the service
-- ---------------------------------------------------------------------
alter table public.service_feedback add column if not exists office_id uuid references public.offices (id) on delete set null;

-- ---------------------------------------------------------------------
-- 4. Session and assembly minutes
-- ---------------------------------------------------------------------
alter table public.assemblies drop constraint if exists assemblies_kind_check;
alter table public.assemblies add constraint assemblies_kind_check check (kind in ('barangay', 'kk', 'seminar', 'session', 'other'));
alter table public.assemblies add column if not exists agenda text check (agenda is null or char_length(agenda) <= 5000);
alter table public.assemblies add column if not exists minutes text check (minutes is null or char_length(minutes) <= 20000);
alter table public.assemblies add column if not exists officials_present text[] not null default '{}';
alter table public.assemblies add column if not exists officials_absent text[] not null default '{}';
alter table public.assemblies add column if not exists resolutions jsonb not null default '[]'::jsonb;
alter table public.assemblies add column if not exists minutes_status text not null default 'draft';
alter table public.assemblies drop constraint if exists assemblies_minutes_status_check;
alter table public.assemblies add constraint assemblies_minutes_status_check check (minutes_status in ('draft', 'approved'));
alter table public.assemblies add column if not exists approved_by uuid references public.profiles (id) on delete set null;
alter table public.assemblies add column if not exists approved_at timestamptz;
alter table public.assemblies add column if not exists published boolean not null default false;

-- ---------------------------------------------------------------------
-- 5. Equipment and vehicle log
-- ---------------------------------------------------------------------
create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  category text not null default 'equipment' check (category in ('equipment', 'vehicle', 'furniture', 'tool', 'other')),
  quantity int not null default 1 check (quantity between 1 and 10000),
  payment_item_id uuid references public.payment_items (id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 500),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.equipment enable row level security;

create table if not exists public.equipment_loans (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment (id) on delete cascade,
  quantity int not null default 1 check (quantity between 1 and 10000),
  borrower_name text not null check (char_length(btrim(borrower_name)) between 2 and 120),
  borrower_phone text check (borrower_phone is null or char_length(borrower_phone) <= 30),
  purpose text check (purpose is null or char_length(purpose) <= 300),
  borrowed_at timestamptz not null default now(),
  due_at timestamptz not null,
  returned_at timestamptz,
  return_condition text check (return_condition is null or return_condition in ('good', 'damaged', 'lost')),
  return_note text check (return_note is null or char_length(return_note) <= 500),
  released_by uuid references public.profiles (id) on delete set null,
  received_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists equipment_loans_open_idx on public.equipment_loans (equipment_id) where returned_at is null;
alter table public.equipment_loans enable row level security;

-- ---------------------------------------------------------------------
-- 6. Disaster preparedness: who needs extra help in an evacuation
-- ---------------------------------------------------------------------
alter table public.residents add column if not exists is_pregnant boolean not null default false;
alter table public.residents add column if not exists needs_evacuation_help boolean not null default false;

-- ---------------------------------------------------------------------
-- 7. Project tracker details and resident comments
-- ---------------------------------------------------------------------
alter table public.projects add column if not exists contractor text check (contractor is null or char_length(contractor) <= 200);
alter table public.projects add column if not exists start_date date;
alter table public.projects add column if not exists progress int not null default 0;
alter table public.projects drop constraint if exists projects_progress_check;
alter table public.projects add constraint projects_progress_check check (progress between 0 and 100);
alter table public.projects add column if not exists amount_spent numeric(14, 2);
alter table public.project_updates add column if not exists stage text not null default 'during';
alter table public.project_updates drop constraint if exists project_updates_stage_check;
alter table public.project_updates add constraint project_updates_stage_check check (stage in ('before', 'during', 'after'));

create table if not exists public.project_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 2 and 1000),
  is_problem boolean not null default false,
  hidden_at timestamptz,
  hidden_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists project_comments_project_idx on public.project_comments (project_id, created_at desc);
alter table public.project_comments enable row level security;

-- ---------------------------------------------------------------------
-- 8. Approved yearly budget, shown next to actual spending
-- ---------------------------------------------------------------------
create table if not exists public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  fiscal_year int not null check (fiscal_year between 2000 and 2100),
  kind text not null default 'expense' check (kind in ('income', 'expense')),
  category text not null check (char_length(btrim(category)) between 2 and 120),
  amount numeric(14, 2) not null check (amount >= 0),
  note text check (note is null or char_length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fiscal_year, kind, category)
);
alter table public.budget_lines enable row level security;

-- New parts the Super Admin can switch off.
insert into public.feature_flags (module_name, label) values
  ('appointments', 'Appointment booking for every office'),
  ('lost_found', 'Lost and found board'),
  ('equipment', 'Equipment and vehicle log')
on conflict (module_name) do nothing;
