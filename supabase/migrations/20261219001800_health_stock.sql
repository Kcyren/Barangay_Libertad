-- Health center medicine stock.
--   * medicines: what the health center keeps, who it is for, and when to warn.
--   * medicine_batches: each delivery (from the RHU, DOH, LGU or a donation),
--     with its expiry date and a photo of the delivery slip (RIS).
--   * medicine_movements: every change: stock in, given to a resident, removed
--     (expired, damaged, lost). This replaces the stock card and the logbook.
-- Residents and guests only see In stock / Low / Out (no counts, no names).
-- Only the server (service role) reads and writes these tables.
-- Safe to run more than once.

create table if not exists public.medicines (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  form text not null default 'tablet' check (form in ('tablet', 'capsule', 'syrup', 'suspension', 'drops', 'sachet', 'injection', 'ointment', 'inhaler', 'other')),
  strength text check (char_length(strength) <= 60),
  age_group text not null default 'all' check (age_group in ('all', 'infants', 'children', 'teens', 'adults', 'seniors', 'pregnant')),
  unit text not null default 'pieces' check (char_length(unit) between 1 and 30),
  low_stock_level int not null default 10 check (low_stock_level >= 0),
  notes text check (char_length(notes) <= 300),
  -- Optional, shown to residents: what it is for and how it is used.
  uses text check (char_length(uses) <= 1000),
  how_to_use text check (char_length(how_to_use) <= 1000),
  is_active boolean not null default true,
  -- Last warning sent ('ok', 'low', 'out'), so staff are told once per change.
  alert_state text not null default 'ok' check (alert_state in ('ok', 'low', 'out')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.medicine_batches (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  quantity_received int not null check (quantity_received > 0),
  quantity_left int not null check (quantity_left >= 0),
  expiry_date date,
  source text not null default 'rhu' check (source in ('rhu', 'doh', 'lgu', 'donation', 'other')),
  reference_no text check (char_length(reference_no) <= 60),
  received_on date not null default current_date,
  slip_path text,
  slip_name text,
  expiry_warned boolean not null default false,
  received_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
-- For databases where the table was made before these columns existed.
alter table public.medicines add column if not exists uses text check (char_length(uses) <= 1000);
alter table public.medicines add column if not exists how_to_use text check (char_length(how_to_use) <= 1000);

create index if not exists medicine_batches_medicine_idx on public.medicine_batches (medicine_id, expiry_date);

create table if not exists public.medicine_movements (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references public.medicines (id) on delete cascade,
  batch_id uuid references public.medicine_batches (id) on delete set null,
  kind text not null check (kind in ('in', 'dispensed', 'removed')),
  quantity int not null check (quantity > 0),
  resident_id uuid references public.residents (id) on delete set null,
  recipient_name text check (char_length(recipient_name) <= 120),
  reason text check (reason in ('expired', 'damaged', 'lost', 'returned', 'correction', 'other')),
  note text check (char_length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists medicine_movements_medicine_idx on public.medicine_movements (medicine_id, created_at desc);
create index if not exists medicine_movements_created_idx on public.medicine_movements (created_at);

alter table public.medicines enable row level security;
alter table public.medicine_batches enable row level security;
alter table public.medicine_movements enable row level security;

-- Delivery slips (private).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('health-stock', 'health-stock', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- Residents ask for a medicine (or for one to be stocked). It stays pending
-- until health staff approve it with a pickup date and time, or decline it
-- with a reason. "Given" takes it off the stock automatically.
create table if not exists public.medicine_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  medicine_id uuid references public.medicines (id) on delete set null,
  -- Filled when the medicine is not on the list (a request to stock it).
  medicine_name text check (char_length(medicine_name) <= 120),
  quantity int check (quantity is null or quantity between 1 and 1000),
  patient_name text not null check (char_length(patient_name) between 3 and 120),
  patient_age int check (patient_age is null or patient_age between 0 and 130),
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'given', 'cancelled')),
  pickup_at timestamptz,
  staff_note text check (char_length(staff_note) <= 500),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  given_at timestamptz,
  created_at timestamptz not null default now(),
  check (medicine_id is not null or medicine_name is not null)
);
create index if not exists medicine_requests_user_idx on public.medicine_requests (user_id, created_at desc);
create index if not exists medicine_requests_status_idx on public.medicine_requests (status, created_at);
alter table public.medicine_requests enable row level security;

-- Staff can also send a message about a medicine request.
alter table public.request_messages drop constraint if exists request_messages_item_type_check;
alter table public.request_messages add constraint request_messages_item_type_check
  check (item_type in ('request', 'resident_id', 'verification', 'registration', 'medicine'));
