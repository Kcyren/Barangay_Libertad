-- =====================================================================
-- 1200: Katarungan pang Barangay case tracking
--
-- A "Katarungan pang Barangay" report (category 'mediation') becomes a case:
--   filed -> mediation (Punong Barangay) -> conciliation (Pangkat)
--         -> settled | certificate_issued (Certificate to File Action)
--         | dismissed | withdrawn
-- Each hearing has a date, place and result. Only the Barangay office
-- (Secretary, Punong Barangay, Lupon) and the complainant see the case.
-- =====================================================================

-- Safe to run again: everything below skips what already exists.

create sequence if not exists public.kp_case_seq;

create table if not exists public.kp_cases (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.resident_reports (id) on delete cascade,
  case_no text not null unique,
  nature text check (nature in ('neighbor', 'debt', 'minor_offense', 'family', 'other')),
  stage text not null default 'filed'
    check (stage in ('filed', 'mediation', 'conciliation', 'settled', 'certificate_issued', 'dismissed', 'withdrawn')),
  settlement_date date,
  settlement_summary text check (char_length(settlement_summary) <= 2000),
  certificate_no text check (char_length(certificate_no) <= 40),
  certificate_date date,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace trigger kp_cases_updated_at before update on public.kp_cases
  for each row execute function public.set_updated_at();
create index if not exists kp_cases_stage_idx on public.kp_cases (stage);

create table if not exists public.kp_hearings (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.kp_cases (id) on delete cascade,
  kind text not null default 'mediation' check (kind in ('mediation', 'conciliation', 'arbitration')),
  scheduled_at timestamptz not null,
  place text not null default 'Barangay hall' check (char_length(place) <= 200),
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'postponed', 'no_show')),
  result_note text check (char_length(result_note) <= 2000),   -- staff only
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace trigger kp_hearings_updated_at before update on public.kp_hearings
  for each row execute function public.set_updated_at();
create index if not exists kp_hearings_case_idx on public.kp_hearings (case_id, scheduled_at);

alter table public.kp_cases enable row level security;
alter table public.kp_hearings enable row level security;

create or replace function public.next_kp_case_no()
returns text language sql volatile security definer set search_path = public as $$
  select 'KP-' || to_char(now() at time zone 'Asia/Manila', 'YYYY') || '-' || lpad(nextval('public.kp_case_seq')::text, 4, '0');
$$;
revoke all on function public.next_kp_case_no() from public, anon, authenticated;

grant all privileges on public.kp_cases, public.kp_hearings to service_role;
grant usage, select on sequence public.kp_case_seq to service_role;
grant execute on function public.next_kp_case_no() to service_role;
