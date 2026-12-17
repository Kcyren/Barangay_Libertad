-- 1100: More resident report types
--   mediation - complaint for mediation (Katarungang Pambarangay), settled by the Lupon.
--               Names people, so it is handled like a blotter: Barangay office only.
--   disaster  - flooding, landslide, fire, fallen trees and power lines, evacuation needs.
-- VAWC and child protection are not report types: they go to the private help desk.

alter table public.resident_reports drop constraint if exists resident_reports_category_check;
alter table public.resident_reports add constraint resident_reports_category_check
  check (category in ('repair', 'garbage', 'peace_order', 'blotter', 'mediation', 'health', 'disaster', 'request', 'suggestion', 'other'));
