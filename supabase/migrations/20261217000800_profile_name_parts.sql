-- Sign-up form: separate name parts and a few details that barangay
-- certificates usually ask for. full_name stays (built from the parts) so
-- every existing screen, search and certificate keeps working.
alter table public.profiles
  add column if not exists last_name text check (last_name is null or char_length(btrim(last_name)) between 1 and 60),
  add column if not exists first_name text check (first_name is null or char_length(btrim(first_name)) between 1 and 60),
  add column if not exists middle_name text check (middle_name is null or char_length(btrim(middle_name)) <= 60),
  add column if not exists suffix text check (suffix is null or suffix in ('Jr.', 'Sr.', 'II', 'III', 'IV', 'V')),
  add column if not exists civil_status text check (civil_status is null or civil_status in ('single', 'married', 'widowed', 'separated', 'annulled', 'live_in')),
  add column if not exists place_of_birth text check (place_of_birth is null or char_length(place_of_birth) <= 120),
  add column if not exists resident_since int check (resident_since is null or resident_since between 1900 and 2100);
