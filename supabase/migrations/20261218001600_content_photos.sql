-- Pictures for events, volunteer calls, assemblies, projects, job posts and
-- programs (announcements and emergency alerts use post_attachments).
-- Safe to run more than once.
create table if not exists public.content_photos (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('event', 'volunteer', 'assembly', 'project', 'job', 'program')),
  owner_id uuid not null,
  path text not null,
  sort_order int not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists content_photos_owner_idx on public.content_photos (owner_type, owner_id, sort_order);
-- Only the server (service role) reads and writes this table.
alter table public.content_photos enable row level security;
