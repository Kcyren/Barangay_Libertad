-- =====================================================================
-- Government assistance programs (4Ps first) and their beneficiaries.
--
-- Why: payouts such as UPLIFT for 4Ps households are announced often, and
-- posting beneficiary names and numbers publicly exposes them. Tagging
-- beneficiaries lets the system send the payout schedule only to them
-- (4Ps group chat and a "4Ps beneficiaries" feed audience in Phase 2/3),
-- and each beneficiary sees only their own listing.
--
-- Being a beneficiary is sensitive personal information: only the person,
-- the Barangay Admin and the Super Admin can see it.
-- =====================================================================

create table public.assistance_programs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  agency text,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger assistance_programs_updated_at before update on public.assistance_programs
  for each row execute function public.set_updated_at();

insert into public.assistance_programs (name, slug, agency, description) values
  ('Pantawid Pamilyang Pilipino Program (4Ps)', '4ps', 'DSWD',
   'Conditional cash transfer. Payout schedules and requirements go only to tagged beneficiaries.');

create table public.assistance_beneficiaries (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.assistance_programs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- The program's own household or beneficiary number, used on payout lists.
  beneficiary_no text,
  status text not null default 'active' check (status in ('active', 'inactive')),
  tagged_by uuid references public.profiles (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (program_id, user_id)
);
create trigger assistance_beneficiaries_updated_at before update on public.assistance_beneficiaries
  for each row execute function public.set_updated_at();
create index assistance_beneficiaries_user_idx on public.assistance_beneficiaries (user_id);

-- For chat auto-join and feed audiences later.
create or replace function public.is_beneficiary(program_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.assistance_beneficiaries b
    join public.assistance_programs p on p.id = b.program_id
    join public.profiles pr on pr.id = b.user_id
    where b.user_id = auth.uid()
      and p.slug = program_slug
      and p.is_active
      and b.status = 'active'
      and pr.status = 'verified'
  );
$$;

alter table public.assistance_programs enable row level security;
alter table public.assistance_beneficiaries enable row level security;

create policy "programs readable by signed-in users" on public.assistance_programs
  for select to authenticated using (true);

create policy "own or verifier beneficiary rows" on public.assistance_beneficiaries
  for select to authenticated
  using (user_id = auth.uid() or public.has_role('barangay_admin') or public.is_super_admin());
