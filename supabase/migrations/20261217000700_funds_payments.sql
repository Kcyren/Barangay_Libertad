-- =====================================================================
-- Payments and public funds report
--
-- 1. payment_items: one settings list of every other thing the barangay
--    charges for (facility rental, permits paid at the hall, ...). Request
--    types keep their own fee history (request_type_fees); together they
--    answer "what needs payment and what is free".
-- 2. fund_entries: the barangay's money in and out. Anyone, guests
--    included, can read and download it. Entries are never deleted: a
--    mistake is voided with a reason and stays visible.
--    Fees collected when a document is released are added automatically
--    (no resident names, only the service and the OR number).
-- =====================================================================

insert into public.feature_flags (module_name, label) values ('funds', 'Barangay funds report')
on conflict (module_name) do nothing;

create table public.payment_items (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  requires_payment boolean not null default true,
  amount numeric(10, 2) not null default 0 check (amount >= 0),
  unit text,                                   -- e.g. 'per hour', 'per day', 'each'
  category text not null default 'Other fees',
  is_active boolean not null default true,
  sort_order int not null default 0,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger payment_items_updated_at before update on public.payment_items
  for each row execute function public.set_updated_at();

insert into public.payment_items (name, description, requires_payment, amount, unit, category, sort_order) values
  ('Covered court rental', 'Use of the barangay covered court', true, 0, 'per hour', 'Facility use', 1),
  ('Barangay hall rental', 'Use of the hall for private events', true, 0, 'per day', 'Facility use', 2),
  ('Tent and chairs', 'Borrowing barangay tents and chairs', false, 0, 'per set', 'Facility use', 3),
  ('Barangay ambulance (emergency)', 'Emergency transport for residents', false, 0, null, 'Services', 4)
on conflict (name) do nothing;

create table public.fund_entries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('income', 'expense')),
  category text not null,
  description text not null,
  amount numeric(12, 2) not null check (amount > 0),
  entry_date date not null default current_date,
  reference_no text,                             -- OR, voucher or check number
  payee_or_source text,                          -- supplier, agency or 'Residents (service fees)'
  receipt_path text,                             -- public-docs bucket
  request_id uuid unique references public.document_requests (id) on delete set null,
  payment_item_id uuid references public.payment_items (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references public.profiles (id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now()
);
create index fund_entries_date_idx on public.fund_entries (entry_date desc);
create index fund_entries_kind_idx on public.fund_entries (kind, category);

alter table public.payment_items enable row level security;
alter table public.fund_entries enable row level security;

-- Public by design: transparency for residents and guests.
create policy "payment items readable" on public.payment_items for select to anon, authenticated using (is_active);
create policy "fund entries readable" on public.fund_entries for select to anon, authenticated using (true);
