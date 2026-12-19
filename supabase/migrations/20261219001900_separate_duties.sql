-- Separate duties for office accounts.
--   * New roles: Barangay Secretary (records, IDs, documents) and Barangay
--     Treasurer (fees, payments, funds board).
--   * The System Administrator does technical work only (enforced by the server).
--   * Request types can need the Punong Barangay's own approval: the Secretary
--     prepares them, only the Punong Barangay approves.
-- Safe to run more than once.

insert into public.roles (name, label, office_id)
select 'secretary', 'Barangay Secretary', o.id from public.offices o where o.slug = 'barangay'
on conflict (name) do nothing;

insert into public.roles (name, label, office_id)
values ('treasurer', 'Barangay Treasurer', null)
on conflict (name) do nothing;

update public.roles set label = 'Punong Barangay' where name = 'barangay_admin';
update public.roles set label = 'System Administrator' where name = 'super_admin';

alter table public.request_types add column if not exists needs_pb_approval boolean not null default false;
comment on column public.request_types.needs_pb_approval is 'Only the Punong Barangay can approve or deny; the Secretary prepares and marks it reviewed.';

-- Clearances and certificates carry the Punong Barangay's signature.
update public.request_types
set needs_pb_approval = true
where needs_pb_approval = false
  and (slug ilike '%clearance%' or slug ilike '%certif%' or slug ilike '%indigency%' or slug ilike '%residency%' or name ilike '%clearance%' or name ilike '%certificate%');
