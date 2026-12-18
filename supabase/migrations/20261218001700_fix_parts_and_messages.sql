-- 1. Account sign-ups sent back to fix only some parts (name, ID photo, ...).
-- 2. Messages from the office to a resident about one of their requests
--    ("Kindly come tomorrow at 9 AM", "Please wait for the announcement").
-- Safe to run more than once.
alter table public.profiles add column if not exists fix_fields text[] not null default '{}';
comment on column public.profiles.fix_fields is 'When a sign-up is sent back: the only parts the resident must change.';

create table if not exists public.request_messages (
  id uuid primary key default gen_random_uuid(),
  item_type text not null check (item_type in ('request', 'resident_id', 'verification', 'registration')),
  item_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists request_messages_item_idx on public.request_messages (item_type, item_id, created_at);
create index if not exists request_messages_user_idx on public.request_messages (user_id, created_at desc);
-- Only the server (service role) reads and writes this table.
alter table public.request_messages enable row level security;
