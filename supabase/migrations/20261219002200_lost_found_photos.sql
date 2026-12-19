-- Lost and found: up to 4 photos per post. Each photo says whether it shows the actual item
-- or only a similar one (for example a picture of the same phone model or bag from online).
-- Stored as [{ "path": "...", "similar": false }]. Safe to run more than once.
alter table public.lost_found_posts add column if not exists photos jsonb not null default '[]'::jsonb;
