-- =====================================================================
-- Phase 4: resident services
--   * Request engine (barangay clearance first; every other certificate,
--     permit and service is a request type row with its own settings)
--   * Fees with history, exemptions, what-to-bring lists, release
--     checklist, print and release log, QR check page
--   * Resident reports (sira, garbage, peace and order, blotter, health,
--     requests, suggestions)
--   * Programs and distributions (school supplies, relief, 4Ps payouts)
--   * Contact an official (small inbox, not an open chat)
--   * Barangay Protection Order requests (special, restricted handling)
--   * Assisted desk (staff submit for walk-in residents: assisted_by)
-- =====================================================================

-- Assigned staff for protection order (VAWC) requests. The Punong
-- Barangay usually holds it too. Nobody else sees those requests.
-- No office_id: holding it must not make anyone an office manager.
insert into public.roles (name, label, office_id) values ('vawc_desk', 'VAWC desk (protection orders)', null);

alter table public.barangay_settings
  add column report_daily_limit int not null default 5 check (report_daily_limit between 1 and 50),
  add column contact_daily_limit int not null default 3 check (contact_daily_limit between 1 and 20),
  add column hotlines jsonb not null default '[
    {"name": "National Emergency Hotline", "number": "911"},
    {"name": "PNP", "number": "117"},
    {"name": "Bureau of Fire Protection", "number": "160"},
    {"name": "VAWC / Women and Children Protection Desk", "number": "1343"}
  ]'::jsonb;

-- =====================================================================
-- Request engine
-- =====================================================================
create table public.request_types (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  category text not null check (category in ('certificate', 'permit', 'dispute', 'service')),
  description text,
  handled_by_office_id uuid not null references public.offices (id) on delete restrict,
  -- Extra fields: [{"key","label","type": text|textarea|number|date|select,"options":[...],"required":bool}]
  form_fields jsonb not null default '[]'::jsonb,
  -- Checkbox purposes (the clearance lists Loan, Scholarship, ...). Empty means no purpose step.
  purposes text[] not null default '{}',
  -- private: only Barangay Admins (Secretary, Punong Barangay) and the Super Admin see these requests.
  privacy_level text not null default 'normal' check (privacy_level in ('normal', 'private')),
  requires_pickup boolean not null default true,
  validity_days int check (validity_days is null or validity_days between 1 and 3650),
  number_prefix text not null default 'REQ',
  template_title text,
  -- Body with placeholders such as {{full_name}}, {{age}}, {{purposes}}; see the README.
  template_body text,
  -- The Secretary is shown open blotter cases that name the resident as respondent.
  checks_blotter boolean not null default false,
  is_active boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger request_types_updated_at before update on public.request_types
  for each row execute function public.set_updated_at();

-- Fee history: the current fee is the latest row with effective_from <= today.
create table public.request_type_fees (
  id uuid primary key default gen_random_uuid(),
  request_type_id uuid not null references public.request_types (id) on delete cascade,
  amount numeric(10, 2) not null check (amount >= 0),
  effective_from date not null default current_date,
  set_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index request_type_fees_idx on public.request_type_fees (request_type_id, effective_from desc);

create table public.fee_exemption_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  proof_required boolean not null default true,
  proof_hint text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.fee_exemption_types (name, proof_hint)
values ('Student', 'School ID or certificate of registration');

create table public.request_type_exemptions (
  request_type_id uuid not null references public.request_types (id) on delete cascade,
  exemption_type_id uuid not null references public.fee_exemption_types (id) on delete cascade,
  primary key (request_type_id, exemption_type_id)
);

create table public.pickup_requirements (
  id uuid primary key default gen_random_uuid(),
  request_type_id uuid not null references public.request_types (id) on delete cascade,
  item_text text not null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create sequence public.document_request_seq;

create table public.document_requests (
  id uuid primary key default gen_random_uuid(),
  request_number text not null unique,
  request_type_id uuid not null references public.request_types (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  assisted_by uuid references public.profiles (id) on delete set null,
  status text not null default 'submitted' check (status in (
    'submitted', 'under_review', 'returned', 'approved', 'denied', 'ready', 'released', 'cancelled'
  )),
  form_data jsonb not null default '{}'::jsonb,
  purposes text[] not null default '{}',
  other_purpose text,
  preferred_pickup_date date,
  exemption_type_id uuid references public.fee_exemption_types (id) on delete set null,
  exemption_proof_path text,
  exemption_status text not null default 'none' check (exemption_status in ('none', 'claimed', 'approved', 'rejected')),
  fee_shown numeric(10, 2),
  -- Locked on approval: later fee changes do not touch approved requests.
  fee_charged numeric(10, 2),
  or_number text,
  review_note text,
  internal_note text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  approved_at timestamptz,
  issued_date date,
  valid_until date,
  verification_code text unique,
  ready_at timestamptz,
  released_at timestamptz,
  released_by uuid references public.profiles (id) on delete set null,
  replaces_request_id uuid references public.document_requests (id) on delete set null,
  is_void boolean not null default false,
  void_reason text,
  expiry_reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger document_requests_updated_at before update on public.document_requests
  for each row execute function public.set_updated_at();
create index document_requests_user_idx on public.document_requests (user_id, created_at desc);
create index document_requests_queue_idx on public.document_requests (status, created_at);

-- Timeline: every status change, reply and internal note.
create table public.document_request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.document_requests (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  from_status text,
  to_status text,
  message text,
  is_internal boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index document_request_events_idx on public.document_request_events (request_id, created_at);

create table public.release_checklists (
  request_id uuid primary key references public.document_requests (id) on delete cascade,
  id_checked boolean not null,
  fee_recorded boolean not null,
  signed_and_thumbmarked boolean not null,
  dry_seal_applied boolean not null,
  released_by uuid references public.profiles (id) on delete set null,
  released_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Print log: first print and every reprint.
create table public.document_prints (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.document_requests (id) on delete cascade,
  printed_by uuid references public.profiles (id) on delete set null,
  is_reprint boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.next_request_number(prefix text)
returns text
language sql
volatile
security definer
set search_path = public
as $$
  select prefix || '-' || to_char(now() at time zone 'Asia/Manila', 'YYYY') || '-' || lpad(nextval('public.document_request_seq')::text, 6, '0');
$$;
revoke execute on function public.next_request_number(text) from public, anon, authenticated;
grant execute on function public.next_request_number(text) to service_role;

-- ---------------------------------------------------------------------
-- Request types. Fees start at zero: the Barangay Admin sets them.
-- Confirm each type's requirements with the barangay secretary.
-- ---------------------------------------------------------------------
insert into public.request_types
  (slug, name, category, description, handled_by_office_id, form_fields, purposes, privacy_level, requires_pickup,
   validity_days, number_prefix, template_title, template_body, checks_blotter, is_active, sort_order)
select v.slug, v.name, v.category, v.description, o.id, v.fields::jsonb, v.purposes, v.privacy, v.pickup,
       v.validity, v.prefix, v.ttitle, v.tbody, v.blotter, v.active, v.sort_order
from (values
  ('clearance', 'Barangay Clearance', 'certificate', 'For employment, loans, scholarships, IDs and other requirements.', 'barangay',
   '[{"key":"weight","label":"Weight (kg)","type":"number","required":true},{"key":"height","label":"Height (cm)","type":"number","required":true}]',
   array['Loan','Scholarship','Employment','Membership','Postal ID','Bank requirements','Renewal of license'],
   'normal', true, 180, 'BC', 'BARANGAY CLEARANCE',
   E'TO WHOM IT MAY CONCERN:\n\nThis is to certify that {{full_name}}, {{age}} years old, {{sex}}, born on {{birthdate}}, with weight of {{weight}} kg and height of {{height}} cm, is a bona fide resident of {{address}}, {{purok}}, {{barangay_name}}, {{municipality}}, {{province}}.\n\nThis further certifies that the above-named person has no derogatory record on file in this barangay as of this date.\n\nThis clearance is issued upon the request of the above-named person for the purpose of: {{purposes}}.\n\nIssued this {{issued_date}} at {{barangay_name}}, {{municipality}}, {{province}}. Valid until {{valid_until}}.',
   true, true, 1),
  ('residency', 'Certificate of Residency', 'certificate', 'Proof that you live in the barangay.', 'barangay',
   '[{"key":"years_resident","label":"Years living in the barangay","type":"number","required":true},{"key":"purpose","label":"Purpose","type":"text","required":true}]',
   '{}', 'normal', true, 180, 'CR', 'CERTIFICATE OF RESIDENCY',
   E'TO WHOM IT MAY CONCERN:\n\nThis is to certify that {{full_name}}, {{age}} years old, is a bona fide resident of {{address}}, {{purok}}, {{barangay_name}}, {{municipality}}, {{province}}, and has been residing here for {{years_resident}} year(s).\n\nThis certification is issued upon request for {{purpose}}.\n\nIssued this {{issued_date}}.',
   false, true, 2),
  ('indigency', 'Certificate of Indigency', 'certificate', 'For scholarship, medical or legal assistance.', 'barangay',
   '[{"key":"purpose","label":"Purpose","type":"select","options":["Scholarship","Medical assistance","Legal assistance","Burial assistance","Other"],"required":true},{"key":"details","label":"Details (optional)","type":"text"}]',
   '{}', 'normal', true, 180, 'CI', 'CERTIFICATE OF INDIGENCY',
   E'TO WHOM IT MAY CONCERN:\n\nThis is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, belongs to an indigent family in this barangay.\n\nThis certification is issued upon request for {{purpose}}. {{details}}\n\nIssued this {{issued_date}}.',
   false, true, 3),
  ('first-time-jobseeker', 'First-Time Jobseeker Certificate', 'certificate', 'Under RA 11261. Comes with an Oath of Undertaking signed at the hall.', 'barangay',
   '[{"key":"years_resident","label":"Years living in the barangay","type":"number","required":true}]',
   '{}', 'normal', true, 365, 'FTJ', 'CERTIFICATION (First-Time Jobseekers Assistance Act - RA 11261)',
   E'This is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}} for {{years_resident}} year(s), is a qualified availee of RA 11261 or the First-Time Jobseekers Assistance Act of 2019.\n\nThe holder has signed the Oath of Undertaking in the presence of the barangay official.\n\nIssued this {{issued_date}}. Valid for one (1) year until {{valid_until}}.',
   false, true, 4),
  ('good-moral', 'Certificate of Good Moral Character', 'certificate', 'Same review as the clearance.', 'barangay',
   '[{"key":"purpose","label":"Purpose","type":"text","required":true}]',
   '{}', 'normal', true, 180, 'GM', 'CERTIFICATE OF GOOD MORAL CHARACTER',
   E'TO WHOM IT MAY CONCERN:\n\nThis is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, is known to be of good moral character and has no derogatory record on file in this barangay.\n\nIssued upon request for {{purpose}} this {{issued_date}}.',
   true, true, 5),
  ('late-birth-registration', 'Certificate for Late Birth Registration', 'certificate', 'Private: only the Secretary and Punong Barangay see it.', 'barangay',
   '[{"key":"child_name","label":"Name of the person to be registered","type":"text","required":true},{"key":"child_birthdate","label":"Date of birth","type":"date","required":true},{"key":"birthplace","label":"Place of birth","type":"text","required":true}]',
   '{}', 'private', true, null, 'LBR', 'CERTIFICATION',
   E'This is to certify that {{child_name}}, born on {{child_birthdate}} at {{birthplace}}, is known to this office as a resident of {{barangay_name}}.\n\nThis certification is issued for late registration of birth upon request of {{full_name}} this {{issued_date}}.',
   false, true, 6),
  ('cohabitation', 'Certificate of Cohabitation', 'certificate', 'Private. Both partners confirm at the hall.', 'barangay',
   '[{"key":"partner_name","label":"Partner''s full name","type":"text","required":true},{"key":"since","label":"Living together since (year)","type":"number","required":true}]',
   '{}', 'private', true, 180, 'COH', 'CERTIFICATE OF COHABITATION',
   E'This is to certify that {{full_name}} and {{partner_name}}, residents of {{address}}, {{barangay_name}}, have been living together as husband and wife since {{since}}.\n\nIssued upon their request this {{issued_date}}.',
   false, true, 7),
  ('no-income', 'Certificate of No Income / Unemployment', 'certificate', 'Private.', 'barangay',
   '[{"key":"purpose","label":"Purpose","type":"text","required":true}]',
   '{}', 'private', true, 180, 'NI', 'CERTIFICATE OF NO INCOME',
   E'This is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{barangay_name}}, has no regular source of income as of this date.\n\nIssued upon request for {{purpose}} this {{issued_date}}.',
   false, true, 8),
  ('calamity-victim', 'Certificate of Calamity / Fire Victim', 'certificate', 'For households affected by a disaster.', 'barangay',
   '[{"key":"calamity","label":"Calamity (for example: fire, flood)","type":"text","required":true},{"key":"calamity_date","label":"Date it happened","type":"date","required":true}]',
   '{}', 'normal', true, null, 'CV', 'CERTIFICATION',
   E'This is to certify that {{full_name}}, a resident of {{address}}, {{purok}}, {{barangay_name}}, is one of the victims of the {{calamity}} that occurred on {{calamity_date}}.\n\nIssued upon request this {{issued_date}}.',
   false, true, 9),
  ('business-clearance', 'Business Clearance / Permit', 'permit', 'For new businesses or renewals in the barangay.', 'barangay',
   '[{"key":"business_name","label":"Business name","type":"text","required":true},{"key":"business_address","label":"Business address","type":"text","required":true},{"key":"business_type","label":"Type of business","type":"text","required":true},{"key":"application","label":"Application","type":"select","options":["New","Renewal"],"required":true}]',
   '{}', 'normal', true, 365, 'BUS', 'BARANGAY BUSINESS CLEARANCE',
   E'This is to certify that {{business_name}}, a {{business_type}} located at {{business_address}}, {{barangay_name}}, owned by {{full_name}}, is granted this barangay business clearance ({{application}}).\n\nIssued this {{issued_date}}. Valid until {{valid_until}}.',
   false, true, 20),
  ('construction-clearance', 'Building, Construction or Fencing Clearance', 'permit', 'Before building, renovating or fencing.', 'barangay',
   '[{"key":"property_location","label":"Property location","type":"text","required":true},{"key":"work_type","label":"Type of work","type":"select","options":["New construction","Renovation","Fencing","Demolition"],"required":true},{"key":"details","label":"Short description of the work","type":"textarea","required":true}]',
   '{}', 'normal', true, 180, 'BLD', 'BARANGAY CONSTRUCTION CLEARANCE',
   E'This is to certify that {{full_name}} is granted clearance for {{work_type}} at {{property_location}}, {{barangay_name}}.\n\nDetails: {{details}}\n\nIssued this {{issued_date}}.',
   false, true, 21),
  ('tree-cutting', 'Tree Cutting Clearance', 'permit', 'Before cutting trees.', 'barangay',
   '[{"key":"location","label":"Location","type":"text","required":true},{"key":"trees","label":"Number and kind of trees","type":"text","required":true},{"key":"reason","label":"Reason","type":"textarea","required":true}]',
   '{}', 'normal', true, 90, 'TC', 'TREE CUTTING CLEARANCE',
   E'This is to certify that {{full_name}} is granted clearance to cut {{trees}} located at {{location}}, {{barangay_name}}, for the reason: {{reason}}.\n\nIssued this {{issued_date}}.',
   false, true, 22),
  ('facility-use', 'Facility Use Permit (street, covered court, hall)', 'permit', 'Book a barangay facility. Two bookings cannot overlap.', 'barangay',
   '[{"key":"facility","label":"Facility","type":"select","options":["Covered court","Barangay hall","Street closure","Chairs and tables","Tents"],"required":true},{"key":"use_date","label":"Date","type":"date","required":true},{"key":"time","label":"Time (for example 8:00 AM to 5:00 PM)","type":"text","required":true},{"key":"activity","label":"Activity","type":"text","required":true}]',
   '{}', 'normal', false, null, 'FAC', 'FACILITY USE PERMIT',
   E'{{full_name}} is permitted to use the {{facility}} on {{use_date}}, {{time}}, for {{activity}}.\n\nIssued this {{issued_date}}.',
   false, true, 23),
  ('utility-connection', 'Electrical or Water Connection Clearance', 'permit', 'For a new electric or water connection.', 'barangay',
   '[{"key":"address","label":"Address to connect","type":"text","required":true},{"key":"provider","label":"Utility provider","type":"text","required":true}]',
   '{}', 'normal', true, 90, 'UTL', 'BARANGAY CLEARANCE FOR UTILITY CONNECTION',
   E'This is to certify that {{full_name}} has no objection from this barangay to apply for a utility connection with {{provider}} at {{address}}, {{barangay_name}}.\n\nIssued this {{issued_date}}.',
   false, true, 24),
  ('blotter-copy', 'Certified True Copy of Blotter', 'dispute', 'Only for the people involved in the case.', 'barangay',
   '[{"key":"report_number","label":"Report number (from My reports)","type":"text","required":true}]',
   '{}', 'private', true, null, 'BLT', null, null, false, true, 30),
  ('tanod-assistance', 'Tanod or Security Assistance', 'service', 'For events or disturbances. For emergencies, call the hotline.', 'tanod',
   '[{"key":"event_date","label":"Date","type":"date","required":true},{"key":"location","label":"Location","type":"text","required":true},{"key":"details","label":"What help is needed","type":"textarea","required":true}]',
   '{}', 'normal', false, null, 'TAN', null, null, false, true, 31),
  ('endorsement', 'Referral or Endorsement (financial, medical, burial assistance)', 'service', 'Printable endorsement letter.', 'barangay',
   '[{"key":"assistance","label":"Assistance needed","type":"select","options":["Financial","Medical","Burial","Educational"],"required":true},{"key":"agency","label":"Office or agency (for example DSWD, PCSO, hospital)","type":"text","required":true},{"key":"details","label":"Details","type":"textarea","required":true}]',
   '{}', 'normal', true, 90, 'END', 'ENDORSEMENT',
   E'Respectfully endorsed to {{agency}}:\n\n{{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, is requesting {{assistance}} assistance. {{details}}\n\nAny assistance you can extend will be highly appreciated.\n\nIssued this {{issued_date}}.',
   false, true, 32),
  ('sector-endorsement', 'Senior Citizen, PWD or Solo Parent Endorsement', 'service', 'Residency check for your ID application.', 'barangay',
   '[{"key":"sector","label":"For","type":"select","options":["Senior Citizen ID","PWD ID","Solo Parent ID"],"required":true}]',
   '{}', 'normal', true, 90, 'SEC', 'CERTIFICATION',
   E'This is to certify that {{full_name}}, {{age}} years old, is a bona fide resident of {{address}}, {{purok}}, {{barangay_name}}.\n\nThis certification is issued in support of the application for {{sector}}.\n\nIssued this {{issued_date}}.',
   false, true, 33)
) as v (slug, name, category, description, office_slug, fields, purposes, privacy, pickup, validity, prefix, ttitle, tbody, blotter, active, sort_order)
join public.offices o on o.slug = v.office_slug;

insert into public.request_type_fees (request_type_id, amount, effective_from)
select id, 0, current_date from public.request_types;

insert into public.request_type_exemptions (request_type_id, exemption_type_id)
select rt.id, e.id from public.request_types rt cross join public.fee_exemption_types e
where rt.slug in ('clearance', 'residency', 'good-moral', 'indigency');

insert into public.pickup_requirements (request_type_id, item_text, sort_order)
select rt.id, v.item, v.ord
from public.request_types rt
cross join (values
  ('A valid ID (a school ID for students)', 1),
  ('The request number or the QR code on your phone', 2),
  ('The fee, unless your request was marked fee-exempt', 3),
  ('Proof of exemption if you claimed one (for students: school ID or certificate of registration)', 4),
  ('Come in person: you will sign and give a right thumbmark at pickup', 5)
) as v (item, ord)
where rt.requires_pickup;

-- =====================================================================
-- Resident reports
-- =====================================================================
create table public.resident_reports (
  id uuid primary key default gen_random_uuid(),
  report_number text not null unique,
  -- Kept even for anonymous suggestions (for daily limits); hidden from handlers.
  user_id uuid references public.profiles (id) on delete set null,
  category text not null check (category in ('repair', 'garbage', 'peace_order', 'blotter', 'health', 'request', 'suggestion', 'other')),
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text not null check (char_length(description) between 5 and 5000),
  purok_id uuid references public.puroks (id) on delete set null,
  landmark text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  occurred_at timestamptz,
  urgency text not null default 'normal' check (urgency in ('normal', 'urgent')),
  is_anonymous boolean not null default false,
  status text not null default 'submitted' check (status in ('submitted', 'received', 'assigned', 'in_progress', 'resolved', 'closed', 'rejected')),
  assigned_office_id uuid not null references public.offices (id) on delete restrict,
  assigned_to uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  merged_into uuid references public.resident_reports (id) on delete set null,
  flagged_false boolean not null default false,
  assisted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not is_anonymous or category = 'suggestion')
);
create trigger resident_reports_updated_at before update on public.resident_reports
  for each row execute function public.set_updated_at();
create index resident_reports_queue_idx on public.resident_reports (status, created_at desc);
create index resident_reports_user_idx on public.resident_reports (user_id, created_at desc);

create table public.resident_report_photos (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.resident_reports (id) on delete cascade,
  photo_path text not null,
  kind text not null default 'report' check (kind in ('report', 'resolution')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.resident_report_updates (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.resident_reports (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  old_status text,
  new_status text,
  message text,
  is_internal boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index resident_report_updates_idx on public.resident_report_updates (report_id, created_at);

create table public.blotter_details (
  report_id uuid primary key references public.resident_reports (id) on delete cascade,
  complainant text not null,
  respondent text not null,
  narrative text not null,
  witnesses text,
  logbook_entry_no text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger blotter_details_updated_at before update on public.blotter_details
  for each row execute function public.set_updated_at();

-- =====================================================================
-- Programs and distributions
-- =====================================================================
create table public.programs (
  id uuid primary key default gen_random_uuid(),
  office_id uuid not null references public.offices (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text not null default '',
  event_date date,
  start_time text,
  venue text,
  -- Who qualifies (same groups as post audiences).
  target_group text not null default 'residents' check (target_group in ('residents', 'youth', 'parents', 'seniors', 'purok', 'program')),
  min_age int check (min_age is null or min_age between 0 and 120),
  max_age int check (max_age is null or max_age between 0 and 120),
  purok_id uuid references public.puroks (id) on delete set null,
  assistance_program_id uuid references public.assistance_programs (id) on delete set null,
  total_slots int check (total_slots is null or total_slots > 0),
  claim_limit text not null default 'person' check (claim_limit in ('person', 'household')),
  claim_deadline timestamptz,
  status text not null default 'open' check (status in ('draft', 'open', 'closed', 'completed')),
  post_id uuid references public.posts (id) on delete set null,
  reminder_sent_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (target_group <> 'purok' or purok_id is not null),
  check (target_group <> 'program' or assistance_program_id is not null)
);
create trigger programs_updated_at before update on public.programs
  for each row execute function public.set_updated_at();

create table public.program_requirements (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete cascade,
  item_text text not null,
  when_needed text not null check (when_needed in ('upload_before', 'bring_on_day')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.program_registrations (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'registered' check (status in ('registered', 'approved', 'returned', 'claimed', 'waitlisted', 'expired', 'cancelled')),
  return_reason text,
  claim_code text not null unique,
  claimed_at timestamptz,
  claimed_by uuid references public.profiles (id) on delete set null,
  bring_checks jsonb not null default '[]'::jsonb,
  assisted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (program_id, user_id)
);
create trigger program_registrations_updated_at before update on public.program_registrations
  for each row execute function public.set_updated_at();

create table public.program_registration_files (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.program_registrations (id) on delete cascade,
  requirement_id uuid not null references public.program_requirements (id) on delete cascade,
  file_path text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Does a person qualify for a program?
create or replace function public.program_eligible(target_program uuid, viewer uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  pr public.programs;
  prof public.profiles;
  s public.barangay_settings;
  viewer_age int;
begin
  select * into pr from public.programs where id = target_program;
  select * into prof from public.profiles where id = viewer;
  if pr.id is null or prof.id is null or prof.status <> 'verified' then
    return false;
  end if;
  select * into s from public.barangay_settings where id = 1;
  viewer_age := extract(year from age(current_date, prof.birthdate))::int;
  if pr.min_age is not null and viewer_age < pr.min_age then return false; end if;
  if pr.max_age is not null and viewer_age > pr.max_age then return false; end if;
  return case pr.target_group
    when 'residents' then true
    when 'youth' then viewer_age between s.youth_min_age and s.youth_max_age
    when 'parents' then prof.is_parent_guardian
    when 'seniors' then viewer_age >= s.senior_age
    when 'purok' then prof.purok_id is not distinct from pr.purok_id
    when 'program' then exists (
      select 1 from public.assistance_beneficiaries b
      where b.user_id = viewer and b.program_id = pr.assistance_program_id and b.status = 'active'
    )
    else false
  end;
end;
$$;
revoke execute on function public.program_eligible(uuid, uuid) from public, anon, authenticated;
grant execute on function public.program_eligible(uuid, uuid) to service_role;

-- =====================================================================
-- Contact an official
-- =====================================================================
alter table public.official_positions add column contact_enabled boolean not null default true;

create table public.official_availability (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  office_hours text,
  contact_enabled boolean not null default true,
  auto_reply_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger official_availability_updated_at before update on public.official_availability
  for each row execute function public.set_updated_at();

create table public.contact_threads (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references public.profiles (id) on delete cascade,
  -- Set when written to one official; null for the office inbox.
  official_user_id uuid references public.profiles (id) on delete set null,
  office_id uuid not null references public.offices (id) on delete restrict,
  -- Only the office's admins see it (the official turned Contact off).
  admins_only boolean not null default false,
  subject text not null check (char_length(btrim(subject)) between 3 and 150),
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  is_minor_sender boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger contact_threads_updated_at before update on public.contact_threads
  for each row execute function public.set_updated_at();
create index contact_threads_office_idx on public.contact_threads (office_id, status, last_message_at desc);

create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.contact_threads (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  photo_path text,
  is_auto_reply boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index contact_messages_thread_idx on public.contact_messages (thread_id, created_at);

create table public.contact_blocks (
  office_id uuid not null references public.offices (id) on delete cascade,
  resident_id uuid not null references public.profiles (id) on delete cascade,
  blocked_by uuid references public.profiles (id) on delete set null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (office_id, resident_id)
);

-- =====================================================================
-- Barangay Protection Order (VAWC) requests: special handling.
-- Never in queues, dashboards or counts other admins see.
-- =====================================================================
create table public.protection_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 3 and 3000),
  safe_contact text,
  safe_time text,
  status text not null default 'received' check (status in ('received', 'in_progress', 'closed')),
  handled_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger protection_requests_updated_at before update on public.protection_requests
  for each row execute function public.set_updated_at();

create table public.protection_request_notes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.protection_requests (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Row Level Security: own rows only. Staff access goes through the API.
-- =====================================================================
alter table public.request_types enable row level security;
alter table public.request_type_fees enable row level security;
alter table public.fee_exemption_types enable row level security;
alter table public.request_type_exemptions enable row level security;
alter table public.pickup_requirements enable row level security;
alter table public.document_requests enable row level security;
alter table public.document_request_events enable row level security;
alter table public.release_checklists enable row level security;
alter table public.document_prints enable row level security;
alter table public.resident_reports enable row level security;
alter table public.resident_report_photos enable row level security;
alter table public.resident_report_updates enable row level security;
alter table public.blotter_details enable row level security;
alter table public.programs enable row level security;
alter table public.program_requirements enable row level security;
alter table public.program_registrations enable row level security;
alter table public.program_registration_files enable row level security;
alter table public.official_availability enable row level security;
alter table public.contact_threads enable row level security;
alter table public.contact_messages enable row level security;
alter table public.contact_blocks enable row level security;
alter table public.protection_requests enable row level security;
alter table public.protection_request_notes enable row level security;

create policy "request types readable" on public.request_types for select to anon, authenticated using (is_active);
create policy "fees readable" on public.request_type_fees for select to anon, authenticated using (true);
create policy "exemptions readable" on public.fee_exemption_types for select to anon, authenticated using (is_active);
create policy "type exemptions readable" on public.request_type_exemptions for select to anon, authenticated using (true);
create policy "pickup requirements readable" on public.pickup_requirements for select to anon, authenticated using (is_active);
create policy "own requests" on public.document_requests for select to authenticated using (user_id = auth.uid());
create policy "own request timeline" on public.document_request_events for select to authenticated
  using (not is_internal and exists (select 1 from public.document_requests r where r.id = request_id and r.user_id = auth.uid()));
create policy "own reports" on public.resident_reports for select to authenticated using (user_id = auth.uid());
create policy "own report timeline" on public.resident_report_updates for select to authenticated
  using (not is_internal and exists (select 1 from public.resident_reports r where r.id = report_id and r.user_id = auth.uid()));
create policy "programs readable by signed-in users" on public.programs for select to authenticated using (status <> 'draft');
create policy "program requirements readable" on public.program_requirements for select to authenticated using (true);
create policy "own registrations" on public.program_registrations for select to authenticated using (user_id = auth.uid());
create policy "own contact threads" on public.contact_threads for select to authenticated using (resident_id = auth.uid());
create policy "own contact messages" on public.contact_messages for select to authenticated
  using (exists (select 1 from public.contact_threads t where t.id = thread_id and t.resident_id = auth.uid()));
create policy "own protection requests" on public.protection_requests for select to authenticated using (user_id = auth.uid());

-- Private buckets: report photos, request proofs, program uploads, contact photos, exports.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('report-photos', 'report-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('request-files', 'request-files', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('exports', 'exports', false, 52428800, array['text/csv'])
on conflict (id) do nothing;
