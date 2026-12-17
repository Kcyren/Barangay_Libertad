-- Barangay Libertad has four puroks. The sign-up form lists them in a dropdown.
insert into public.puroks (name, sort_order) values
  ('Purok 1', 1),
  ('Purok 2', 2),
  ('Purok 3', 3),
  ('Purok 4', 4)
on conflict (name) do update set sort_order = excluded.sort_order;

-- Remove the extra sample puroks (5 to 7) from the seed script, but only if
-- nobody uses them yet, so no resident loses their purok.
delete from public.puroks p
where p.name in ('Purok 5', 'Purok 6', 'Purok 7')
  and not exists (select 1 from public.profiles where purok_id = p.id)
  and not exists (select 1 from public.posts where audience_purok_id = p.id);
