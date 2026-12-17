-- =====================================================================
-- Phase 3: group chats, moderation, reports, notifications support,
-- emergency alerts with calamity check-in, and search.
--
-- Chat membership is computed, not copied: it follows office terms,
-- verified age, parent status and program tagging, so people join and
-- leave automatically (for example when an SK term ends or a youth
-- member passes the age range). chat_members only stores exceptions
-- (added by hand, removed, banned), assigned moderators and each
-- person's read and mute state.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Settings and preferences
-- ---------------------------------------------------------------------
alter table public.barangay_settings
  add column blocked_words text[] not null default array[
    'putangina', 'tangina', 'puta', 'gago', 'gaga', 'bobo', 'tanga', 'ulol', 'tarantado', 'punyeta',
    'leche', 'pakyu', 'fuck', 'shit', 'bitch', 'asshole'
  ];

alter table public.user_preferences
  add column email_notifications boolean not null default true;

-- When the person last looked at the home feed (for the "new announcements" count).
alter table public.profiles add column feed_seen_at timestamptz;

-- ---------------------------------------------------------------------
-- Chats
-- ---------------------------------------------------------------------
create type public.chat_rule as enum (
  'office',        -- active members of rule_office_id
  'all_officials', -- active members of any office
  'residents',     -- every verified resident
  'youth',         -- verified residents in the youth age range
  'parents',       -- confirmed parents and guardians
  'seniors',       -- verified residents in the senior age range
  'program',       -- active beneficiaries of rule_program_id (4Ps)
  'manual'         -- only people added by hand
);

create table public.chats (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  rule public.chat_rule not null,
  rule_office_id uuid references public.offices (id) on delete restrict,
  rule_program_id uuid references public.assistance_programs (id) on delete restrict,
  -- Admins of this office manage the chat (members, settings).
  moderating_office_id uuid not null references public.offices (id) on delete restrict,
  -- When true, every member of the moderating office also moderates (Youth chat: SK officials).
  office_members_moderate boolean not null default false,
  mode text not null default 'open' check (mode in ('open', 'admins_only')),
  slow_mode_seconds int not null default 0 check (slow_mode_seconds between 0 and 3600),
  word_filter boolean not null default false,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (rule <> 'office' or rule_office_id is not null),
  check (rule <> 'program' or rule_program_id is not null)
);
create trigger chats_updated_at before update on public.chats
  for each row execute function public.set_updated_at();

insert into public.chats (name, slug, description, rule, rule_office_id, rule_program_id, moderating_office_id,
                          office_members_moderate, slow_mode_seconds, word_filter, sort_order)
select v.name, v.slug, v.description, v.rule::public.chat_rule, ro.id, rp.id, mo.id, v.members_moderate, v.slow, v.filter, v.sort_order
from (values
  ('Kabarangay', 'kabarangay', 'All verified residents and officials', 'residents', null, null, 'barangay', false, 30, true, 1),
  ('Youth', 'youth', 'Katipunan ng Kabataan members and SK officials', 'youth', null, null, 'sk', true, 10, true, 2),
  ('Parents', 'parents', 'Parents and guardians, with assigned officials', 'parents', null, null, 'barangay', false, 10, true, 3),
  ('Senior citizens', 'seniors', 'Residents aged 60 and above, with assigned officials', 'seniors', null, null, 'barangay', false, 0, true, 4),
  ('4Ps beneficiaries', '4ps', 'Payout schedules and updates for 4Ps households', 'program', null, '4ps', 'barangay', false, 10, true, 5),
  ('All Officials', 'all-officials', 'Everyone in the four groups', 'all_officials', null, null, 'barangay', false, 0, false, 10),
  ('Punong Barangay and officials', 'barangay-officials', 'Barangay council', 'office', 'barangay', null, 'barangay', false, 0, false, 11),
  ('SK', 'sk', 'SK officials', 'office', 'sk', null, 'sk', false, 0, false, 12),
  ('Health Center', 'health', 'Health center staff', 'office', 'health', null, 'health', false, 0, false, 13),
  ('Tanod', 'tanod', 'Chief Tanod and Tanod members', 'office', 'tanod', null, 'tanod', false, 0, false, 14)
) as v (name, slug, description, rule, rule_office_slug, rule_program_slug, mod_office_slug, members_moderate, slow, filter, sort_order)
left join public.offices ro on ro.slug = v.rule_office_slug
left join public.assistance_programs rp on rp.slug = v.rule_program_slug
join public.offices mo on mo.slug = v.mod_office_slug;

create table public.chat_members (
  chat_id uuid not null references public.chats (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  membership text not null default 'auto' check (membership in ('auto', 'added', 'removed', 'banned')),
  is_moderator boolean not null default false,
  -- Set by a moderator: cannot send until this time.
  muted_until timestamptz,
  -- Set by the member: no notifications from this chat.
  notifications_muted boolean not null default false,
  last_read_at timestamptz,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create trigger chat_members_updated_at before update on public.chat_members
  for each row execute function public.set_updated_at();

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  -- Cleared when removed; the original goes to the audit log.
  body text not null default '' check (char_length(body) <= 2000),
  attachment_path text,
  attachment_name text,
  attachment_mime text,
  attachment_size int,
  mentions uuid[] not null default '{}',
  pinned_at timestamptz,
  pinned_by uuid references public.profiles (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger messages_updated_at before update on public.messages
  for each row execute function public.set_updated_at();
create index messages_chat_idx on public.messages (chat_id, created_at desc);
create index messages_sender_idx on public.messages (chat_id, sender_id, created_at desc);

-- ---------------------------------------------------------------------
-- Reports (moderation). Resident reports (sira, blotter) come in Phase 4
-- as resident_reports, so the two don't mix.
-- ---------------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (id) on delete set null,
  target_type text not null check (target_type in ('post', 'comment', 'message')),
  target_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  handled_by uuid references public.profiles (id) on delete set null,
  handled_at timestamptz,
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create trigger reports_updated_at before update on public.reports
  for each row execute function public.set_updated_at();
create index reports_open_idx on public.reports (status, created_at);

-- ---------------------------------------------------------------------
-- Calamity check-in. Per resident for now; switches to households when
-- household tagging (Phase 5) is added.
-- ---------------------------------------------------------------------
create table public.calamity_events (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('typhoon', 'flood', 'fire', 'earthquake', 'other')),
  title text not null,
  alert_post_id uuid references public.posts (id) on delete set null,
  started_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger calamity_events_updated_at before update on public.calamity_events
  for each row execute function public.set_updated_at();
create unique index calamity_events_one_active on public.calamity_events ((true)) where ended_at is null;

create table public.safety_checkins (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.calamity_events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('safe', 'need_help')),
  note text,
  location text,
  evacuation_center text,
  -- Staff member who checked in a walk-in resident, if any.
  checked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, user_id)
);
create trigger safety_checkins_updated_at before update on public.safety_checkins
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Chat membership
-- ---------------------------------------------------------------------
create or replace function public.chat_role(target_chat uuid, viewer uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c public.chats;
  m public.chat_members;
  prof public.profiles;
  s public.barangay_settings;
  viewer_age int;
  matches boolean;
begin
  if viewer is null then
    return null;
  end if;
  select * into c from public.chats where id = target_chat and is_active;
  if c.id is null then
    return null;
  end if;
  select * into prof from public.profiles where id = viewer;
  if prof.id is null or prof.status <> 'verified' then
    return null;
  end if;
  select * into m from public.chat_members where chat_id = target_chat and user_id = viewer;
  if m.membership = 'banned' then
    return null;
  end if;

  if public.user_manages_office(viewer, c.moderating_office_id)
     or coalesce(m.is_moderator, false)
     or (c.office_members_moderate and public.user_in_office(viewer, c.moderating_office_id)) then
    return 'moderator';
  end if;
  if m.membership = 'removed' then
    return null;
  end if;
  if m.membership = 'added' then
    return 'member';
  end if;

  select * into s from public.barangay_settings where id = 1;
  viewer_age := extract(year from age(current_date, prof.birthdate))::int;
  matches := case c.rule
    when 'office' then public.user_in_office(viewer, c.rule_office_id)
    when 'all_officials' then public.user_in_office(viewer, null)
    when 'residents' then true
    when 'youth' then viewer_age between s.youth_min_age and s.youth_max_age
    when 'parents' then prof.is_parent_guardian
    when 'seniors' then viewer_age >= s.senior_age
    when 'program' then exists (
      select 1 from public.assistance_beneficiaries b
      where b.user_id = viewer and b.program_id = c.rule_program_id and b.status = 'active'
    )
    else false
  end;
  return case when matches then 'member' else null end;
end;
$$;

-- The viewer's chats with unread counts.
create or replace function public.chat_list(viewer uuid)
returns table (chat_id uuid, role text, unread bigint, last_message_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select c.id,
         r.role,
         (select count(*) from public.messages msg
            where msg.chat_id = c.id and msg.deleted_at is null
              and msg.sender_id is distinct from viewer
              and msg.created_at > coalesce(cm.last_read_at, '-infinity'::timestamptz)),
         (select max(msg.created_at) from public.messages msg where msg.chat_id = c.id and msg.deleted_at is null)
  from public.chats c
  cross join lateral (select public.chat_role(c.id, viewer) as role) r
  left join public.chat_members cm on cm.chat_id = c.id and cm.user_id = viewer
  where c.is_active and r.role is not null
  order by c.sort_order;
$$;

-- Everyone in a chat (verified accounts only).
create or replace function public.chat_member_list(target_chat uuid)
returns table (user_id uuid, role text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, r.role
  from public.profiles p
  cross join lateral (select public.chat_role(target_chat, p.id) as role) r
  where p.status = 'verified' and r.role is not null;
$$;

create or replace function public.search_posts(viewer uuid, pattern text, max_rows int default 20)
returns setof public.posts
language sql
stable
security definer
set search_path = public
as $$
  select p.*
  from public.posts p
  where p.deleted_at is null
    and p.publish_at <= now()
    and (p.expires_at is null or p.expires_at > now())
    and (p.title ilike pattern or p.body ilike pattern)
    and public.post_visible_to(p, viewer)
  order by p.publish_at desc
  limit least(greatest(max_rows, 1), 50);
$$;

-- Browser-side wrapper (RLS and realtime).
create or replace function public.my_chat_role(target_chat uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.chat_role(target_chat, auth.uid());
$$;

revoke execute on function public.chat_role(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.chat_list(uuid) from public, anon, authenticated;
revoke execute on function public.chat_member_list(uuid) from public, anon, authenticated;
revoke execute on function public.search_posts(uuid, text, int) from public, anon, authenticated;
grant execute on function public.chat_role(uuid, uuid) to service_role;
grant execute on function public.chat_list(uuid) to service_role;
grant execute on function public.chat_member_list(uuid) to service_role;
grant execute on function public.search_posts(uuid, text, int) to service_role;
revoke execute on function public.my_chat_role(uuid) from public, anon;
grant execute on function public.my_chat_role(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.chats enable row level security;
alter table public.chat_members enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.calamity_events enable row level security;
alter table public.safety_checkins enable row level security;

create policy "chats the viewer belongs to" on public.chats
  for select to authenticated using (public.my_chat_role(id) is not null);

create policy "own chat member rows" on public.chat_members
  for select to authenticated using (user_id = auth.uid());

-- Removed messages have their content cleared, so members may still
-- receive the (empty) row: that is how a removal reaches open chats live.
create policy "messages in the viewer's chats" on public.messages
  for select to authenticated using (public.my_chat_role(chat_id) is not null);

create policy "own reports" on public.reports
  for select to authenticated using (reporter_id = auth.uid());

create policy "calamity events readable by everyone" on public.calamity_events
  for select to anon, authenticated using (true);

create policy "own check-in" on public.safety_checkins
  for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Realtime: live chat messages and the notification bell.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages;
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-attachments', 'chat-attachments', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
