-- =====================================================================
-- 1400: Residents list (Records of Barangay Inhabitants) and population
--
-- One row per person living in the barangay, with or without an account.
--   * A verified account adds or links its person automatically.
--   * An approved Resident ID fills in the full details (civil status,
--     blood type, emergency contact, ID number ...).
--   * Staff add people without accounts (children, elderly) by hand and
--     mark people who moved out or died, so the counts stay true.
-- The Population page counts only "active" residents.
-- Guests can apply for a Resident ID without an account: the form makes
-- one (pending). On approval the account is verified and they sign in with
-- their Resident ID number (or, before that, the application reference).
-- Safe to run again.
-- =====================================================================

alter table public.resident_id_applications
  add column if not exists reference_no text unique,
  add column if not exists created_via text not null default 'account' check (created_via in ('account', 'guest'));

create table if not exists public.residents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles (id) on delete set null,

  last_name text not null check (char_length(btrim(last_name)) between 1 and 80),
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  middle_name text check (char_length(middle_name) <= 80),
  suffix text check (char_length(suffix) <= 10),
  birthdate date not null,
  sex text check (sex in ('male', 'female')),
  civil_status text check (civil_status in ('single', 'married', 'widowed', 'separated', 'annulled', 'live_in')),
  place_of_birth text check (char_length(place_of_birth) <= 120),

  purok_id uuid references public.puroks (id) on delete set null,
  address text check (char_length(address) <= 200),
  household_no text check (char_length(household_no) <= 30),
  phone text check (char_length(phone) <= 30),
  occupation text check (char_length(occupation) <= 80),
  tin text check (char_length(tin) <= 20),
  blood_type text check (blood_type in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  weight text check (char_length(weight) <= 20),
  height text check (char_length(height) <= 20),

  is_voter boolean not null default false,
  is_pwd boolean not null default false,
  is_solo_parent boolean not null default false,

  emergency_name text check (char_length(emergency_name) <= 120),
  emergency_address text check (char_length(emergency_address) <= 200),
  emergency_tel text check (char_length(emergency_tel) <= 30),
  emergency_relationship text check (char_length(emergency_relationship) <= 40),

  resident_id_number text,
  resident_id_issued_at date,
  resident_id_application_id uuid references public.resident_id_applications (id) on delete set null,

  source text not null default 'manual' check (source in ('account', 'resident_id', 'manual')),
  status text not null default 'active' check (status in ('active', 'moved_out', 'deceased')),
  status_date date,
  status_note text check (char_length(status_note) <= 300),
  notes text check (char_length(notes) <= 1000),

  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace trigger residents_updated_at before update on public.residents
  for each row execute function public.set_updated_at();
-- The same person is not listed twice (name + birthdate).
create unique index if not exists residents_identity_key on public.residents
  (lower(btrim(last_name)), lower(btrim(first_name)), lower(btrim(coalesce(middle_name, ''))), birthdate);
create index if not exists residents_status_idx on public.residents (status);
create index if not exists residents_purok_idx on public.residents (purok_id);
create index if not exists residents_name_idx on public.residents (lower(last_name), lower(first_name));

-- Personal data: only the server (service role) reads this table.
alter table public.residents enable row level security;

-- ---------------------------------------------------------------- fill from what exists
-- Every verified account becomes a resident.
insert into public.residents (profile_id, last_name, first_name, middle_name, suffix, birthdate, sex, civil_status,
                              place_of_birth, purok_id, address, phone, source)
select p.id,
       coalesce(nullif(btrim(p.last_name), ''), regexp_replace(btrim(p.full_name), '^.*\s', '')),
       coalesce(nullif(btrim(p.first_name), ''), nullif(regexp_replace(btrim(p.full_name), '\s+\S+$', ''), ''), btrim(p.full_name)),
       nullif(btrim(p.middle_name), ''), p.suffix, p.birthdate, p.sex, p.civil_status,
       p.place_of_birth, p.purok_id, p.address, p.phone, 'account'
from public.profiles p
where p.status = 'verified'
  and not exists (select 1 from public.residents r where r.profile_id = p.id)
on conflict do nothing;

-- Approved Resident IDs fill in the details (latest approval wins).
update public.residents r set
  last_name = a.last_name, first_name = a.first_name, middle_name = a.middle_name, suffix = a.suffix,
  birthdate = a.birthdate, sex = coalesce(a.sex, r.sex),
  civil_status = coalesce(case when a.civil_status in ('single', 'married', 'widowed', 'separated', 'annulled', 'live_in') then a.civil_status end, r.civil_status),
  address = a.address, purok_id = coalesce(a.purok_id, r.purok_id), phone = coalesce(a.tel_no, r.phone),
  tin = a.tin, blood_type = a.blood_type, weight = a.weight, height = a.height,
  emergency_name = a.emergency_name, emergency_address = a.emergency_address,
  emergency_tel = a.emergency_tel, emergency_relationship = a.emergency_relationship,
  resident_id_number = a.id_number, resident_id_issued_at = a.issued_at, resident_id_application_id = a.id,
  source = 'resident_id'
from (
  select distinct on (user_id) * from public.resident_id_applications
  where status in ('for_printing', 'printed', 'released') and id_number is not null
  order by user_id, issued_at desc nulls last, created_at desc
) a
where r.profile_id = a.user_id;

-- ---------------------------------------------------------------- population summary
-- Counts only, no names. Age is counted on today's date in the Philippines.
create or replace function public.population_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  with today as (select (now() at time zone 'Asia/Manila')::date as d),
  r as (
    select x.*, extract(year from age((select d from today), x.birthdate))::int as age
    from public.residents x where x.status = 'active'
  )
  select jsonb_build_object(
    'as_of', (select d from today),
    'total', (select count(*) from r),
    'male', (select count(*) from r where sex = 'male'),
    'female', (select count(*) from r where sex = 'female'),
    'sex_unknown', (select count(*) from r where sex is null),
    'households', (select count(distinct lower(btrim(household_no))) from r where nullif(btrim(household_no), '') is not null),
    'average_age', (select round(avg(age)::numeric, 1) from r),
    'median_age', (select percentile_cont(0.5) within group (order by age) from r),
    'voters', (select count(*) from r where is_voter),
    'pwd', (select count(*) from r where is_pwd),
    'solo_parents', (select count(*) from r where is_solo_parent),
    'with_resident_id', (select count(*) from r where resident_id_number is not null),
    'with_account', (select count(*) from r where profile_id is not null),
    'moved_out', (select count(*) from public.residents where status = 'moved_out'),
    'deceased', (select count(*) from public.residents where status = 'deceased'),
    'added_this_year', (select count(*) from r where created_at >= date_trunc('year', (select d from today))),
    'sectors', jsonb_build_object(
      'under_1', (select count(*) from r where age < 1),
      'under_5', (select count(*) from r where age < 5),
      'children', (select count(*) from r where age < 18),
      'school_age', (select count(*) from r where age between 5 and 17),
      'youth', (select count(*) from r where age between 15 and 30),
      'working_age', (select count(*) from r where age between 15 and 64),
      'voting_age', (select count(*) from r where age >= 18),
      'seniors', (select count(*) from r where age >= 60)
    ),
    'pyramid', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'label', case when g.lo = 80 then '80+' else g.lo || '–' || (g.lo + 4) end,
               'male', g.male, 'female', g.female, 'unknown', g.unknown) order by g.lo), '[]'::jsonb)
      from (
        select s.lo,
               count(r.id) filter (where r.sex = 'male') as male,
               count(r.id) filter (where r.sex = 'female') as female,
               count(r.id) filter (where r.sex is null) as unknown
        from generate_series(0, 80, 5) as s(lo)
        left join r on (case when s.lo = 80 then r.age >= 80 else r.age between s.lo and s.lo + 4 end)
        group by s.lo
      ) g
    ),
    'by_purok', (
      select coalesce(jsonb_agg(jsonb_build_object('name', q.name, 'total', q.total, 'male', q.male, 'female', q.female, 'seniors', q.seniors, 'children', q.children) order by q.sort, q.name), '[]'::jsonb)
      from (
        select p.name, p.sort_order as sort,
               count(r.id) as total,
               count(r.id) filter (where r.sex = 'male') as male,
               count(r.id) filter (where r.sex = 'female') as female,
               count(r.id) filter (where r.age >= 60) as seniors,
               count(r.id) filter (where r.age < 18) as children
        from public.puroks p left join r on r.purok_id = p.id
        group by p.id, p.name, p.sort_order
        union all
        select 'No purok recorded', 9999, count(*), count(*) filter (where sex = 'male'), count(*) filter (where sex = 'female'),
               count(*) filter (where age >= 60), count(*) filter (where age < 18)
        from r where purok_id is null
        having count(*) > 0
      ) q
    ),
    'civil_status', (
      select coalesce(jsonb_agg(jsonb_build_object('status', c.status, 'count', c.n) order by c.n desc), '[]'::jsonb)
      from (select coalesce(civil_status, 'not_recorded') as status, count(*) as n from r group by 1) c
    )
  );
$$;
revoke all on function public.population_stats() from public, anon, authenticated;

grant all privileges on public.residents to service_role;
grant execute on function public.population_stats() to service_role;
