-- Phone notifications (Web Push), sign-in history, and "paid" step for document requests.
-- Only the server (service role) reads or writes these tables. Safe to run more than once.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
-- No policies: browsers never touch this table directly.

-- Sign-in history (My account > Recent sign-ins; System Administrator > Session history).
create table if not exists public.login_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device text,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists login_sessions_user_idx on public.login_sessions (user_id, created_at desc);
create index if not exists login_sessions_time_idx on public.login_sessions (created_at desc);
alter table public.login_sessions enable row level security;

-- Pay at the hall: the Secretary or Treasurer marks a request as paid (with the OR number)
-- before the paper is released, so "Not paid yet" requests are easy to find.
alter table public.document_requests add column if not exists paid_at timestamptz;
alter table public.document_requests add column if not exists paid_by uuid references public.profiles (id);
