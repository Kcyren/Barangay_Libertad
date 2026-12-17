-- =====================================================================
-- Phase 2: announcement feeds
-- Feeds per office plus the All-Barangay home feed, admin-only posting,
-- audiences (public, residents, officials, youth, parents, seniors, a
-- purok, or an assistance program such as 4Ps), pinning, expiry,
-- scheduling, attachments, comments, edit history and soft delete.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Settings and profile fields that audiences need
-- ---------------------------------------------------------------------
alter table public.barangay_settings
  add column youth_min_age int not null default 15 check (youth_min_age between 10 and 40),
  add column youth_max_age int not null default 30 check (youth_max_age between 10 and 40),
  add column senior_age int not null default 60 check (senior_age between 50 and 80);

alter table public.profiles
  -- The resident ticks "I'm a parent or guardian"...
  add column parent_claimed boolean not null default false,
  -- ...and the Barangay Admin confirms it.
  add column is_parent_guardian boolean not null default false;

alter table public.assistance_programs add column short_name text;
update public.assistance_programs set short_name = '4Ps' where slug = '4ps';

-- ---------------------------------------------------------------------
-- Helpers that take the viewer as an argument, so the API (which uses
-- the service role, where auth.uid() is null) can ask on a user's
-- behalf. Clients must not call these with someone else's id, so
-- EXECUTE is revoked from anon and authenticated below; the auth.uid()
-- wrappers stay callable.
-- ---------------------------------------------------------------------
create or replace function public.user_has_role(viewer uuid, role_name text)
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
    where ur.user_id = viewer
      and r.name = role_name
      and (ur.expires_at is null or ur.expires_at > now())
      and p.status <> 'suspended'
  );
$$;

create or replace function public.user_is_admin(viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = viewer
      and (ur.expires_at is null or ur.expires_at > now())
      and p.status <> 'suspended'
  );
$$;

create or replace function public.user_manages_office(viewer uuid, target_office uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_has_role(viewer, 'super_admin') or exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = viewer
      and r.office_id = target_office
      and (ur.expires_at is null or ur.expires_at > now())
      and p.status <> 'suspended'
  );
$$;

create or replace function public.user_in_office(viewer uuid, target_office uuid)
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
    where m.user_id = viewer
      and (target_office is null or m.office_id = target_office)
      and m.is_active
      and m.term_start <= current_date
      and (m.term_end is null or m.term_end >= current_date)
      and p.status = 'verified'
  );
$$;

-- Re-point the auth.uid() helpers from Phase 1 at the shared versions.
create or replace function public.has_role(role_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_has_role(auth.uid(), role_name);
$$;

create or replace function public.can_manage_office(target_office uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_manages_office(auth.uid(), target_office);
$$;

create or replace function public.is_office_member(target_office uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.user_in_office(auth.uid(), target_office);
$$;

-- ---------------------------------------------------------------------
-- Feeds. Each feed is run by one office; whoever manages that office
-- posts there. The All-Barangay feed is run by the Barangay office.
-- ---------------------------------------------------------------------
create table public.feeds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  office_id uuid not null references public.offices (id) on delete restrict,
  is_barangay_wide boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger feeds_updated_at before update on public.feeds
  for each row execute function public.set_updated_at();

insert into public.feeds (name, slug, description, office_id, is_barangay_wide, sort_order)
select v.name, v.slug, v.description, o.id, v.wide, v.sort_order
from (values
  ('All-Barangay', 'all', 'Barangay-wide news, assemblies and emergencies', 'barangay', true, 0),
  ('Barangay Office', 'barangay', 'Council news, ordinances, office hours and services', 'barangay', false, 1),
  ('SK', 'sk', 'Youth programs, sports leagues, scholarships and KK assemblies', 'sk', false, 2),
  ('Health Center', 'health', 'Vaccination days, check-ups and health advisories', 'health', false, 3),
  ('Tanod / Peace and order', 'tanod', 'Curfew reminders, road closures and safety tips', 'tanod', false, 4)
) as v (name, slug, description, office_slug, wide, sort_order)
join public.offices o on o.slug = v.office_slug;

-- ---------------------------------------------------------------------
-- Posts
-- ---------------------------------------------------------------------
create type public.post_category as enum ('announcement', 'event', 'advisory', 'emergency');
create type public.post_audience as enum (
  'public', 'residents', 'officials', 'youth', 'parents', 'seniors', 'purok', 'program'
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  feed_id uuid not null references public.feeds (id) on delete restrict,
  author_id uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 3 and 150),
  body text not null check (char_length(body) between 1 and 10000),
  category public.post_category not null default 'announcement',
  audience public.post_audience not null default 'public',
  audience_purok_id uuid references public.puroks (id) on delete restrict,
  audience_program_id uuid references public.assistance_programs (id) on delete restrict,
  -- An office post that should also appear on the All-Barangay home feed.
  for_all_barangay boolean not null default false,
  is_pinned boolean not null default false,
  -- Set by emergency alerts in Phase 3.
  is_emergency boolean not null default false,
  comments_enabled boolean not null default true,
  publish_at timestamptz not null default now(),
  -- After this time the post leaves the feeds (admins still see it).
  expires_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  delete_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (audience <> 'purok' or audience_purok_id is not null),
  check (audience <> 'program' or audience_program_id is not null),
  check (expires_at is null or expires_at > publish_at)
);
create trigger posts_updated_at before update on public.posts
  for each row execute function public.set_updated_at();
create index posts_feed_idx on public.posts (feed_id, publish_at desc) where deleted_at is null;
create index posts_home_idx on public.posts (for_all_barangay, publish_at desc) where deleted_at is null;

create table public.post_attachments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  file_path text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes int not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger post_attachments_updated_at before update on public.post_attachments
  for each row execute function public.set_updated_at();
create index post_attachments_post_idx on public.post_attachments (post_id, sort_order);

-- Edit history: a copy of the post as it was before each edit.
create table public.post_revisions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  editor_id uuid references public.profiles (id) on delete set null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index post_revisions_post_idx on public.post_revisions (post_id, created_at desc);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger comments_updated_at before update on public.comments
  for each row execute function public.set_updated_at();
create index comments_post_idx on public.comments (post_id, created_at) where deleted_at is null;

-- ---------------------------------------------------------------------
-- Who may see a post. Rules, in order:
--   removed      -> Super Admin only
--   feed manager -> always (including scheduled and expired)
--   scheduled or expired -> nobody else
--   public       -> everyone, including logged-out and Pending users
--   everything else needs a verified account:
--   residents    -> any verified resident
--   officials    -> active office members and admins
--   targeted groups (youth, parents, seniors, purok, program)
--                -> members of that group, plus the posting office's members
-- ---------------------------------------------------------------------
create or replace function public.post_visible_to(p public.posts, viewer uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  feed_office uuid;
  prof public.profiles;
  s public.barangay_settings;
  viewer_age int;
begin
  if p.deleted_at is not null then
    return viewer is not null and public.user_has_role(viewer, 'super_admin');
  end if;

  select office_id into feed_office from public.feeds where id = p.feed_id;
  if viewer is not null and public.user_manages_office(viewer, feed_office) then
    return true;
  end if;

  if p.publish_at > now() or (p.expires_at is not null and p.expires_at <= now()) then
    return false;
  end if;
  if p.audience = 'public' then
    return true;
  end if;
  if viewer is null then
    return false;
  end if;

  select * into prof from public.profiles where id = viewer;
  if prof.id is null or prof.status <> 'verified' then
    return false;
  end if;
  if p.audience = 'residents' then
    return true;
  end if;
  if p.audience = 'officials' then
    return public.user_in_office(viewer, null) or public.user_is_admin(viewer);
  end if;

  if public.user_in_office(viewer, feed_office) then
    return true;
  end if;

  select * into s from public.barangay_settings where id = 1;
  viewer_age := extract(year from age(current_date, prof.birthdate))::int;

  return case p.audience
    when 'youth' then viewer_age between s.youth_min_age and s.youth_max_age
    when 'seniors' then viewer_age >= s.senior_age
    when 'parents' then prof.is_parent_guardian
    when 'purok' then prof.purok_id is not distinct from p.audience_purok_id
    when 'program' then exists (
      select 1 from public.assistance_beneficiaries b
      where b.user_id = viewer and b.program_id = p.audience_program_id and b.status = 'active'
    )
    else false
  end;
end;
$$;

create or replace function public.post_visible_by_id(target_post uuid, viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select public.post_visible_to(p, viewer) from public.posts p where p.id = target_post), false);
$$;

-- One page of a feed for a viewer. scope is 'home' or a feed slug.
-- Pinned posts are asked for separately (pinned => true) so they stay on top.
create or replace function public.feed_posts(
  viewer uuid,
  scope text,
  category_filter text default null,
  before_ts timestamptz default null,
  max_rows int default 20,
  pinned boolean default false
)
returns setof public.posts
language sql
stable
security definer
set search_path = public
as $$
  select p.*
  from public.posts p
  join public.feeds f on f.id = p.feed_id
  where p.deleted_at is null
    and p.publish_at <= now()
    and (p.expires_at is null or p.expires_at > now())
    and (case when scope = 'home' then (f.is_barangay_wide or p.for_all_barangay) else f.slug = scope end)
    and (category_filter is null or p.category::text = category_filter)
    and p.is_pinned = pinned
    and (before_ts is null or p.publish_at < before_ts)
    and public.post_visible_to(p, viewer)
  order by p.publish_at desc, p.id desc
  limit least(greatest(max_rows, 1), 50);
$$;

-- Browser-side wrapper (for RLS and, later, realtime).
create or replace function public.can_view_post(p public.posts)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.post_visible_to(p, auth.uid());
$$;

revoke execute on function public.user_has_role(uuid, text) from public, anon, authenticated;
revoke execute on function public.user_is_admin(uuid) from public, anon, authenticated;
revoke execute on function public.user_manages_office(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.user_in_office(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.post_visible_to(public.posts, uuid) from public, anon, authenticated;
revoke execute on function public.post_visible_by_id(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.feed_posts(uuid, text, text, timestamptz, int, boolean) from public, anon, authenticated;
grant execute on function public.user_has_role(uuid, text) to service_role;
grant execute on function public.user_is_admin(uuid) to service_role;
grant execute on function public.user_manages_office(uuid, uuid) to service_role;
grant execute on function public.user_in_office(uuid, uuid) to service_role;
grant execute on function public.post_visible_to(public.posts, uuid) to service_role;
grant execute on function public.post_visible_by_id(uuid, uuid) to service_role;
grant execute on function public.feed_posts(uuid, text, text, timestamptz, int, boolean) to service_role;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.feeds enable row level security;
alter table public.posts enable row level security;
alter table public.post_attachments enable row level security;
alter table public.post_revisions enable row level security;
alter table public.comments enable row level security;

create policy "feeds readable by everyone" on public.feeds
  for select to anon, authenticated using (true);

create policy "posts by audience" on public.posts
  for select to anon, authenticated using (public.can_view_post(posts));

create policy "attachments follow their post" on public.post_attachments
  for select to anon, authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_view_post(p)));

create policy "comments follow their post" on public.comments
  for select to authenticated
  using (deleted_at is null and exists (select 1 from public.posts p where p.id = post_id and public.can_view_post(p)));

-- post_revisions: no client policy (API only, for feed managers and the Super Admin).

-- Attachments are private; the API hands out signed links to people who can see the post.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-attachments', 'post-attachments', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
