-- =====================================================================
-- 1300: The full list of barangay services, grouped as the barangay
-- works: Certificates, Permits and clearances, IDs and records,
-- Assistance and referrals, Health, Youth, Peace and order, Property,
-- Disputes. Each one says who handles it.
-- Fees start at zero (free); the Barangay Admin sets them in
-- Payments and funds. Confirm requirements with the Secretary.
-- =====================================================================

alter table public.request_types
  add column if not exists service_group text not null default 'Certificates',
  add column if not exists handled_note text,
  -- When set, the tile opens this page instead of a request form
  -- (for example the Resident ID, or filing a Katarungan pang Barangay case).
  add column if not exists link_to text;

-- ---------------------------------------------------------------- existing types
update public.request_types set service_group = 'Certificates',
  handled_note = 'Secretary prepares, Punong Barangay signs, Treasurer collects fees'
  where slug in ('clearance', 'residency', 'indigency', 'first-time-jobseeker', 'good-moral', 'late-birth-registration', 'cohabitation', 'no-income', 'calamity-victim', 'sector-endorsement');
update public.request_types set name = 'Certificate of Late Birth Registration (support)' where slug = 'late-birth-registration';
update public.request_types set name = 'Certificate of Cohabitation (live-in)' where slug = 'cohabitation';
update public.request_types set name = 'Certificate of Unemployment', description = 'Private. Proof that you have no work at present.' where slug = 'no-income';
update public.request_types set name = 'Certificate of Residency for PWD and Senior Citizen ID', description = 'Residency check for your PWD, senior citizen or solo parent ID application.' where slug = 'sector-endorsement';

update public.request_types set service_group = 'Permits and clearances',
  handled_note = 'Secretary processes, Treasurer collects, Punong Barangay approves'
  where slug in ('business-clearance', 'construction-clearance', 'tree-cutting', 'facility-use', 'utility-connection');
update public.request_types set name = 'Barangay Business Clearance' where slug = 'business-clearance';
update public.request_types set name = 'Building, Fencing or Renovation Clearance' where slug = 'construction-clearance';
update public.request_types set name = 'Use of Barangay Hall or Court',
  form_fields = '[{"key":"facility","label":"Facility","type":"select","options":["Covered court","Barangay hall","Street closure"],"required":true},{"key":"use_date","label":"Date","type":"date","required":true},{"key":"time","label":"Time (for example 8:00 AM to 5:00 PM)","type":"text","required":true},{"key":"activity","label":"Activity","type":"text","required":true}]'::jsonb
  where slug = 'facility-use';

update public.request_types set service_group = 'IDs and records', handled_note = 'Secretary',
  name = 'Copy of a Blotter Entry' where slug = 'blotter-copy';

update public.request_types set service_group = 'Assistance and referrals',
  handled_note = 'Secretary drafts, Punong Barangay or a Kagawad endorses',
  name = 'Endorsement Letter to DSWD, PCSO, PAO or the Municipal Hall',
  form_fields = '[{"key":"agency","label":"Office or agency","type":"select","options":["DSWD","PCSO","PAO","Municipal hall","Other"],"required":true},{"key":"assistance","label":"What it is for","type":"text","required":true},{"key":"details","label":"Details","type":"textarea","required":true}]'::jsonb,
  template_body = E'Respectfully endorsed to the {{agency}}:\n\n{{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, is requesting assistance for {{assistance}}. {{details}}\n\nAny assistance you can extend will be highly appreciated.\n\nIssued this {{issued_date}}.'
  where slug = 'endorsement';

-- The general Tanod request is replaced by the three specific ones below.
update public.request_types set is_active = false, service_group = 'Peace and order' where slug = 'tanod-assistance';

-- ---------------------------------------------------------------- new types
insert into public.request_types
  (slug, name, category, description, handled_by_office_id, form_fields, purposes, privacy_level, requires_pickup,
   validity_days, number_prefix, template_title, template_body, checks_blotter, is_active, sort_order,
   service_group, handled_note, link_to)
select v.slug, v.name, v.category, v.description, o.id, v.fields::jsonb, '{}', v.privacy, v.pickup,
       v.validity, v.prefix, v.ttitle, v.tbody, v.blotter, true, v.sort_order,
       v.grp, v.note, v.link
from (values
  -- Certificates
  ('no-marriage', 'Certificate of No Marriage (single status support)', 'certificate', 'Private. Support document for single status.', 'barangay',
   '[{"key":"purpose","label":"Purpose","type":"text","required":true}]', 'private', true, 180, 'SNG', 'CERTIFICATION',
   E'This is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, is known in this barangay to be single and has not been known to have contracted marriage.\n\nIssued upon request for {{purpose}} this {{issued_date}}.',
   false, 10, 'Certificates', 'Secretary prepares, Punong Barangay signs, Treasurer collects fees', null),
  ('solo-parent', 'Solo Parent Certificate', 'certificate', 'Private. Support for the Solo Parent ID (RA 11861).', 'barangay',
   '[{"key":"children","label":"Names and ages of children","type":"textarea","required":true},{"key":"reason","label":"Reason for being a solo parent","type":"select","options":["Death of spouse","Separated","Annulled","Unmarried","Spouse working abroad or detained","Other"],"required":true}]', 'private', true, 365, 'SP', 'CERTIFICATION',
   E'This is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, is a solo parent ({{reason}}) taking care of: {{children}}.\n\nIssued upon request this {{issued_date}}.',
   false, 11, 'Certificates', 'Secretary prepares, Punong Barangay signs, Treasurer collects fees', null),
  ('low-income', 'Certificate of Low Income', 'certificate', 'Private. For assistance and scholarship applications.', 'barangay',
   '[{"key":"monthly_income","label":"Estimated monthly family income (PHP)","type":"number","required":true},{"key":"purpose","label":"Purpose","type":"text","required":true}]', 'private', true, 180, 'LI', 'CERTIFICATE OF LOW INCOME',
   E'This is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, belongs to a low-income family with an estimated monthly income of PHP {{monthly_income}}.\n\nIssued upon request for {{purpose}} this {{issued_date}}.',
   false, 12, 'Certificates', 'Secretary prepares, Punong Barangay signs, Treasurer collects fees', null),
  ('guardianship', 'Certificate of Guardianship', 'certificate', 'Private. For the person taking care of a minor.', 'barangay',
   '[{"key":"ward_name","label":"Name of the child","type":"text","required":true},{"key":"ward_birthdate","label":"Child''s date of birth","type":"date","required":true},{"key":"relationship","label":"Your relationship to the child","type":"text","required":true},{"key":"purpose","label":"Purpose","type":"text","required":true}]', 'private', true, 180, 'GRD', 'CERTIFICATE OF GUARDIANSHIP',
   E'This is to certify that {{full_name}}, a resident of {{address}}, {{purok}}, {{barangay_name}}, is the guardian ({{relationship}}) of {{ward_name}}, born on {{ward_birthdate}}, who lives under the same roof.\n\nIssued upon request for {{purpose}} this {{issued_date}}.',
   false, 13, 'Certificates', 'Secretary prepares, Punong Barangay signs, Treasurer collects fees', null),
  ('no-pending-case', 'Certificate of No Pending Case', 'certificate', 'Checked against the barangay blotter and Lupon records.', 'barangay',
   '[{"key":"purpose","label":"Purpose","type":"text","required":true}]', 'normal', true, 90, 'NPC', 'CERTIFICATE OF NO PENDING CASE',
   E'This is to certify that {{full_name}}, {{age}} years old, a resident of {{address}}, {{purok}}, {{barangay_name}}, has no pending case filed in this barangay as of this date.\n\nIssued upon request for {{purpose}} this {{issued_date}}.',
   true, 14, 'Certificates', 'Secretary prepares, Punong Barangay signs, Treasurer collects fees', null),
  ('death-burial', 'Certificate of Death (support) / Burial Certification', 'certificate', 'For burial, assistance or record purposes.', 'barangay',
   '[{"key":"deceased_name","label":"Name of the deceased","type":"text","required":true},{"key":"date_of_death","label":"Date of death","type":"date","required":true},{"key":"relationship","label":"Your relationship to the deceased","type":"text","required":true},{"key":"burial_place","label":"Place of burial","type":"text"}]', 'normal', true, null, 'DTH', 'CERTIFICATION',
   E'This is to certify that the late {{deceased_name}}, a resident of {{barangay_name}}, died on {{date_of_death}}. Place of burial: {{burial_place}}.\n\nThis certification is issued upon request of {{full_name}} ({{relationship}}) this {{issued_date}}.',
   false, 15, 'Certificates', 'Secretary prepares, Punong Barangay signs, Treasurer collects fees', null),
  ('ownership', 'Certificate of Ownership (livestock or property)', 'certificate', 'For livestock, a house or other property in the barangay.', 'barangay',
   '[{"key":"property","label":"What you own","type":"select","options":["Livestock","House","Lot","Vehicle","Other"],"required":true},{"key":"description","label":"Description (kind, number, location, marks)","type":"textarea","required":true},{"key":"purpose","label":"Purpose","type":"text","required":true}]', 'normal', true, 180, 'OWN', 'CERTIFICATE OF OWNERSHIP',
   E'This is to certify that {{full_name}}, a resident of {{address}}, {{purok}}, {{barangay_name}}, is known in this barangay as the owner of the following {{property}}: {{description}}.\n\nIssued upon request for {{purpose}} this {{issued_date}}.',
   false, 16, 'Certificates', 'Secretary prepares, Punong Barangay signs, Treasurer collects fees', null),

  -- Permits and clearances
  ('excavation', 'Excavation or Road Digging Permit', 'permit', 'Before digging on roads or public ground (water, drainage, cable lines).', 'barangay',
   '[{"key":"location","label":"Exact location","type":"text","required":true},{"key":"purpose","label":"Purpose of the digging","type":"text","required":true},{"key":"start_date","label":"Start date","type":"date","required":true},{"key":"days","label":"Number of days","type":"number","required":true}]', 'normal', true, 30, 'EXC', 'EXCAVATION PERMIT',
   E'{{full_name}} is permitted to dig at {{location}}, {{barangay_name}}, for {{purpose}}, starting {{start_date}} for {{days}} day(s). The area must be restored and kept safe with warning signs.\n\nIssued this {{issued_date}}.',
   false, 25, 'Permits and clearances', 'Secretary processes, Treasurer collects, Punong Barangay approves', null),
  ('event-permit', 'Event Permit (parties, fiestas, gatherings)', 'permit', 'For events that use the street or may cause noise.', 'barangay',
   '[{"key":"event","label":"Event","type":"text","required":true},{"key":"event_date","label":"Date","type":"date","required":true},{"key":"time","label":"Time (start to end)","type":"text","required":true},{"key":"location","label":"Location","type":"text","required":true},{"key":"guests","label":"Expected number of guests","type":"number","required":true}]', 'normal', true, null, 'EVT', 'EVENT PERMIT',
   E'{{full_name}} is permitted to hold {{event}} on {{event_date}}, {{time}}, at {{location}}, {{barangay_name}}, with about {{guests}} guests. Noise must end at the agreed time.\n\nIssued this {{issued_date}}.',
   false, 26, 'Permits and clearances', 'Secretary processes, Treasurer collects, Punong Barangay approves', null),
  ('transfer-residence', 'Clearance to Transfer Residence', 'permit', 'When moving out of the barangay.', 'barangay',
   '[{"key":"new_address","label":"New address","type":"text","required":true},{"key":"move_date","label":"Moving date","type":"date","required":true},{"key":"members","label":"Family members moving with you","type":"textarea"}]', 'normal', true, 90, 'TRF', 'CLEARANCE TO TRANSFER RESIDENCE',
   E'This is to certify that {{full_name}}, a resident of {{address}}, {{purok}}, {{barangay_name}}, is transferring residence to {{new_address}} on {{move_date}}, and has no pending obligation or case in this barangay.\n\nIssued this {{issued_date}}.',
   true, 27, 'Permits and clearances', 'Secretary processes, Treasurer collects, Punong Barangay approves', null),

  -- IDs and records
  ('barangay-id', 'Barangay ID', 'service', 'Apply online with your photo. Your National ID or Voter''s ID can fill in the form.', 'barangay',
   '[]', 'normal', true, null, 'BID', null, null,
   false, 40, 'IDs and records', 'Secretary', '/services/resident-id'),
  ('replacement', 'Replacement of Lost ID or Document', 'service', 'For a barangay ID or document that was lost or damaged.', 'barangay',
   '[{"key":"document","label":"What was lost or damaged","type":"text","required":true},{"key":"number","label":"Number on the old ID or document (if you know it)","type":"text"},{"key":"what_happened","label":"What happened","type":"textarea","required":true}]', 'normal', true, null, 'RPL', null, null,
   false, 41, 'IDs and records', 'Secretary', null),
  ('settlement-copy', 'Copy of a Settlement Agreement', 'dispute', 'Only for the parties of a Katarungan pang Barangay case.', 'barangay',
   '[{"key":"case_no","label":"Case number (KP-…)","type":"text","required":true}]', 'private', true, null, 'STL', null, null,
   false, 43, 'IDs and records', 'Secretary', null),

  -- Assistance and referrals
  ('medical-referral', 'Medical Assistance Referral', 'service', 'Referral letter for hospital bills, medicine or check-ups.', 'barangay',
   '[{"key":"patient","label":"Name of the patient","type":"text","required":true},{"key":"hospital","label":"Hospital or agency","type":"text","required":true},{"key":"need","label":"What is needed (bill, medicine, procedure)","type":"textarea","required":true}]', 'normal', true, 90, 'MED', 'REFERRAL',
   E'Respectfully referred to {{hospital}}:\n\n{{patient}}, of {{address}}, {{purok}}, {{barangay_name}}, needs medical assistance for: {{need}}.\n\nRequested by {{full_name}}. Any help you can give is highly appreciated.\n\nIssued this {{issued_date}}.',
   false, 50, 'Assistance and referrals', 'Secretary drafts, Punong Barangay or a Kagawad endorses', null),
  ('burial-referral', 'Burial Assistance Referral', 'service', 'Referral letter for funeral and burial costs.', 'barangay',
   '[{"key":"deceased_name","label":"Name of the deceased","type":"text","required":true},{"key":"date_of_death","label":"Date of death","type":"date","required":true},{"key":"agency","label":"Office or agency","type":"text","required":true}]', 'normal', true, 90, 'BUR', 'REFERRAL',
   E'Respectfully referred to {{agency}}:\n\nThe family of the late {{deceased_name}}, who died on {{date_of_death}}, represented by {{full_name}} of {{address}}, {{barangay_name}}, is requesting burial assistance.\n\nAny help you can give is highly appreciated.\n\nIssued this {{issued_date}}.',
   false, 51, 'Assistance and referrals', 'Secretary drafts, Punong Barangay or a Kagawad endorses', null),
  ('financial-referral', 'Financial Assistance Referral', 'service', 'Referral letter for financial help.', 'barangay',
   '[{"key":"agency","label":"Office or agency","type":"text","required":true},{"key":"reason","label":"Why you need help","type":"textarea","required":true}]', 'normal', true, 90, 'FIN', 'REFERRAL',
   E'Respectfully referred to {{agency}}:\n\n{{full_name}}, {{age}} years old, of {{address}}, {{purok}}, {{barangay_name}}, is requesting financial assistance: {{reason}}.\n\nAny help you can give is highly appreciated.\n\nIssued this {{issued_date}}.',
   false, 52, 'Assistance and referrals', 'Secretary drafts, Punong Barangay or a Kagawad endorses', null),
  ('relief', 'Relief Goods or Calamity Assistance', 'service', 'For households affected by a disaster.', 'barangay',
   '[{"key":"calamity","label":"What happened (flood, fire, typhoon…)","type":"text","required":true},{"key":"household","label":"Number of people in the household","type":"number","required":true},{"key":"needs","label":"Most urgent needs","type":"textarea","required":true}]', 'normal', false, null, 'RLF', null, null,
   false, 54, 'Assistance and referrals', 'Secretary lists, Punong Barangay or a Kagawad approves', null),

  -- Health
  ('bp-check', 'Blood Pressure Check', 'service', 'Free at the Health Center.', 'health',
   '[{"key":"preferred_date","label":"Preferred date","type":"date","required":true}]', 'normal', false, null, 'BP', null, null,
   false, 60, 'Health', 'Health Center and BHWs', null),
  ('prenatal', 'Prenatal Checkup Schedule', 'service', 'Book your prenatal checkup.', 'health',
   '[{"key":"months","label":"Months pregnant","type":"number","required":true},{"key":"preferred_date","label":"Preferred date","type":"date","required":true}]', 'normal', false, null, 'PRE', null, null,
   false, 61, 'Health', 'Health Center and BHWs', null),
  ('immunization', 'Immunization Schedule', 'service', 'Vaccines for babies and children, and others the Health Center gives.', 'health',
   '[{"key":"child_name","label":"Name of the child or person","type":"text","required":true},{"key":"child_birthdate","label":"Date of birth","type":"date","required":true},{"key":"vaccine","label":"Vaccine (if you know)","type":"text"}]', 'normal', false, null, 'IMM', null, null,
   false, 62, 'Health', 'Health Center and BHWs', null),
  ('free-medicine', 'Free Medicine or Vitamins', 'service', 'Subject to available supply at the Health Center.', 'health',
   '[{"key":"medicine","label":"Medicine or vitamins needed","type":"text","required":true},{"key":"for_whom","label":"For whom","type":"text","required":true}]', 'normal', true, null, 'MDC', null, null,
   false, 63, 'Health', 'Health Center and BHWs', null),
  ('bhw-visit', 'BHW Home Visit', 'service', 'A Barangay Health Worker visits a sick or bedridden family member.', 'health',
   '[{"key":"patient","label":"Name of the patient","type":"text","required":true},{"key":"concern","label":"Health concern","type":"textarea","required":true},{"key":"preferred_date","label":"Preferred date","type":"date","required":true}]', 'normal', false, null, 'BHW', null, null,
   false, 64, 'Health', 'Health Center and BHWs', null),
  ('family-planning', 'Family Planning Consultation', 'service', 'Private consultation at the Health Center.', 'health',
   '[{"key":"preferred_date","label":"Preferred date","type":"date","required":true}]', 'normal', false, null, 'FP', null, null,
   false, 65, 'Health', 'Health Center and BHWs', null),

  -- Youth
  ('sports-equipment', 'Sports Equipment Borrowing', 'service', 'Balls, nets and other SK equipment.', 'sk',
   '[{"key":"items","label":"Items to borrow","type":"text","required":true},{"key":"borrow_date","label":"Borrow date","type":"date","required":true},{"key":"return_date","label":"Return date","type":"date","required":true}]', 'normal', false, null, 'SPT', null, null,
   false, 70, 'Youth', 'SK Chairperson and SK Kagawads', null),
  ('scholarship', 'Scholarship or Educational Assistance', 'service', 'For students in the barangay.', 'sk',
   '[{"key":"school","label":"School","type":"text","required":true},{"key":"level","label":"Year or grade level","type":"text","required":true},{"key":"need","label":"What help you need","type":"textarea","required":true}]', 'normal', false, null, 'SCH', null, null,
   false, 71, 'Youth', 'SK Chairperson and SK Kagawads', null),
  ('youth-support', 'Youth Program or Event Support', 'service', 'Support for a youth activity or project.', 'sk',
   '[{"key":"activity","label":"Activity or project","type":"text","required":true},{"key":"activity_date","label":"Date","type":"date","required":true},{"key":"need","label":"Support needed","type":"textarea","required":true}]', 'normal', false, null, 'YTH', null, null,
   false, 72, 'Youth', 'SK Chairperson and SK Kagawads', null),

  -- Peace and order
  ('tanod-escort', 'Tanod Escort', 'service', 'An escort for safety (for example, carrying money or late at night). For emergencies, call the hotline.', 'tanod',
   '[{"key":"escort_date","label":"Date and time","type":"text","required":true},{"key":"from_to","label":"From where to where","type":"text","required":true},{"key":"reason","label":"Reason","type":"textarea","required":true}]', 'normal', false, null, 'ESC', null, null,
   false, 80, 'Peace and order', 'Chief Tanod', null),
  ('event-security', 'Event Security', 'service', 'Tanod presence at a gathering.', 'tanod',
   '[{"key":"event","label":"Event","type":"text","required":true},{"key":"event_date","label":"Date","type":"date","required":true},{"key":"time","label":"Time (start to end)","type":"text","required":true},{"key":"location","label":"Location","type":"text","required":true}]', 'normal', false, null, 'SEC', null, null,
   false, 81, 'Peace and order', 'Chief Tanod', null),
  ('extra-patrol', 'Extra Patrol in an Area', 'service', 'Ask the Tanod to patrol a place more often.', 'tanod',
   '[{"key":"location","label":"Area","type":"text","required":true},{"key":"reason","label":"Why (for example, theft, loitering)","type":"textarea","required":true},{"key":"times","label":"Best times for the patrol","type":"text"}]', 'normal', false, null, 'PTR', null, null,
   false, 82, 'Peace and order', 'Chief Tanod', null),

  -- Property
  ('borrow-chairs', 'Borrowing Chairs, Tables or Tents', 'service', 'Return them clean and complete.', 'barangay',
   '[{"key":"items","label":"Items and how many","type":"text","required":true},{"key":"borrow_date","label":"Borrow date","type":"date","required":true},{"key":"return_date","label":"Return date","type":"date","required":true},{"key":"purpose","label":"Purpose","type":"text","required":true}]', 'normal', false, null, 'BRW', null, null,
   false, 90, 'Property', 'Secretary schedules, Punong Barangay approves', null),
  ('borrow-sound', 'Borrowing the Sound System', 'service', 'For community events.', 'barangay',
   '[{"key":"borrow_date","label":"Date","type":"date","required":true},{"key":"time","label":"Time (start to end)","type":"text","required":true},{"key":"purpose","label":"Purpose","type":"text","required":true}]', 'normal', false, null, 'SND', null, null,
   false, 91, 'Property', 'Secretary schedules, Punong Barangay approves', null),
  ('vehicle-use', 'Use of the Barangay Vehicle or Ambulance', 'service', 'For non-emergency trips. In an emergency, call the hotline.', 'barangay',
   '[{"key":"vehicle","label":"Vehicle","type":"select","options":["Barangay vehicle","Ambulance (non-emergency)"],"required":true},{"key":"trip_date","label":"Date and time","type":"text","required":true},{"key":"destination","label":"Destination","type":"text","required":true},{"key":"purpose","label":"Purpose","type":"textarea","required":true}]', 'normal', false, null, 'VEH', null, null,
   false, 92, 'Property', 'Secretary schedules, Punong Barangay approves', null),

  -- Disputes
  ('mediation-hearing', 'Request for a Mediation Hearing', 'dispute', 'File a Katarungan pang Barangay complaint. Check first if your case can be handled here.', 'barangay',
   '[]', 'private', false, null, 'MH', null, null,
   false, 100, 'Disputes', 'Lupon Secretary and Punong Barangay', '/reports/new?category=mediation'),
  ('cfa', 'Certificate to File Action', 'dispute', 'Only when mediation and conciliation did not settle your case.', 'barangay',
   '[{"key":"case_no","label":"Case number (KP-…)","type":"text","required":true}]', 'private', true, null, 'CFA', 'CERTIFICATION TO FILE ACTION',
   E'This is to certify that:\n\n1. There was a personal confrontation between the parties before the Punong Barangay and the Pangkat ng Tagapagkasundo in Case No. {{case_no}}, but no settlement was reached.\n\n2. Therefore, the corresponding complaint may now be filed in court or with the proper government office.\n\nIssued upon request of {{full_name}} this {{issued_date}} at {{barangay_name}}, {{municipality}}, {{province}}.',
   false, 101, 'Disputes', 'Lupon Secretary and Punong Barangay', null)
) as v (slug, name, category, description, office_slug, fields, privacy, pickup, validity, prefix, ttitle, tbody, blotter, sort_order, grp, note, link)
join public.offices o on o.slug = v.office_slug
on conflict (slug) do nothing;

-- Every new service starts free; the Barangay Admin sets fees later.
insert into public.request_type_fees (request_type_id, amount, effective_from)
select rt.id, 0, current_date from public.request_types rt
where not exists (select 1 from public.request_type_fees f where f.request_type_id = rt.id);
