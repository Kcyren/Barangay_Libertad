-- Document requests: "Return for changes" can name only the parts to fix
-- (for example a blurred proof picture or the weight and height), so the
-- resident edits just those instead of filling in the whole form again.
-- Safe to run more than once.

alter table public.document_requests
  add column if not exists change_fields text[] not null default '{}';

comment on column public.document_requests.change_fields is
  'Parts staff asked the resident to fix: form field keys, purposes, pickup_date, exemption. Empty means the whole form.';
