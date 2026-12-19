# Barangay Libertad system

Web app for verified residents (kabarangay) to read announcements, see their officials and chat, with admin-only posting. Built in phases from the feature plan. All five phases are built: foundation, announcement feeds, chats and safety, resident services, and the optional extras.

- `client/`: React + Vite + TypeScript + Tailwind CSS
- `server/`: Node.js + Express API. Every write goes through it, and it checks roles on the server.
- `supabase/migrations/`: PostgreSQL schema, Row Level Security policies and storage buckets

## Setup

1. **Database.** In the Supabase dashboard, open SQL Editor and run each file in `supabase/migrations/` in order (or `supabase db push` with the Supabase CLI).
2. **Auth.** In Authentication > URL Configuration, set the Site URL to `http://localhost:5173` and add `http://localhost:5173/**` to Redirect URLs. To use Google sign-in, enable the Google provider under Authentication > Providers.
3. **Environment.** `server/.env` and `client/.env` are already created with blank values (they are git-ignored). Each line has a comment saying where to find the value in Supabase (Project Settings > API). The service role key goes in the server file only. The `.env.example` files are the same template and are committed.
4. **Install and seed.**
   ```sh
   npm install
   # in server/.env: ALLOW_SEED=true and SEED_PASSWORD=<10+ characters>
   npm run seed
   ```
5. **Run.** `npm run dev` starts the API on :4000 and the app on http://localhost:5173.

### Test accounts (from the seed script, all use `SEED_PASSWORD`)

| Email | Role |
| --- | --- |
| superadmin@brgy.test | Super Admin |
| brgyadmin@brgy.test | Barangay Admin, Barangay officials member |
| skadmin@brgy.test | SK Admin, SK member |
| healthadmin@brgy.test | Health Center Admin, Health Center member |
| tanod@brgy.test | Official (Tanod member) |
| resident@brgy.test | Verified resident, tagged 4Ps beneficiary |
| pending@brgy.test | Pending resident (waiting for verification) |

Seed local and staging databases only, never production.

## Phase 1: what's built

- Sign-up (email and password, or Google), log-in, forgot and reset password
- Profile form with an ID photo upload, Data Privacy Act consent, community rules and minimum-age rules (parent's consent for minors)
- Pending, verified, rejected and suspended states. A rejected resident sees the reason and can resend.
- Verification queue for the Barangay Admin. ID photos are kept in a private bucket, opened through 10-minute signed links and deleted after the decision.
- Roles (what you can do) kept separate from offices (which group you belong to), with term dates. Only the Super Admin grants roles and memberships.
- Officials directory: tabs per group, photos (square crop, resized in the browser), positions, committees, sort order and term dates. It shows office contact details only, and each group's admin edits only their own group.
- Accessibility settings (text size, high contrast), saved per account
- Admin dashboard counts, accounts search, suspend and reinstate, and barangay settings
- Audit log entries for approvals, rejections, role and membership changes, directory edits and settings changes
- **4Ps and assistance programs:** the Barangay Admin tags beneficiaries (with their beneficiary number) on each account. The list is private to the person, the Barangay Admin and the Super Admin. This is groundwork for the 4Ps group chat and payout announcements below.

## Phase 2: what's built

- Five feeds: **All-Barangay** (home), **Barangay Office**, **SK**, **Health Center** and **Tanod**. Only the office's admin (or the Super Admin) can post, and the API checks this.
- The home feed shows barangay-wide posts plus office posts marked "also show on All-Barangay". Filter tabs per office and per category, and "Load more" paging.
- Post options: title, message (links become clickable, HTML is never rendered), category (Announcement, Event, Advisory, Emergency), up to 5 photos or PDF files, pin to top, post later, remove from feeds after a date, comments on or off.
- Audiences: Public, Residents only, Officials only, Youth, Parents and guardians, Senior citizens, one purok, or **program beneficiaries (4Ps)**. They are enforced in SQL (`post_visible_to`) for both the API and Row Level Security. Pending and logged-out users see public posts only.
- Attachments sit in a private bucket and are served with 1-hour signed links, so only people who can see the post can open them. Photos are shrunk on the phone before upload.
- Comments: verified residents and officials, rate-limited. Members delete their own; the feed's admin removes any comment, and the removal goes in the audit log.
- Edit history (every earlier version is kept) and soft delete. The Super Admin can see removed posts and restore them.
- "I'm a parent or guardian" in Settings, confirmed by the Barangay Admin under Accounts. The youth and senior age ranges are settings.

## Phase 3: what's built

- **Ten group chats** with automatic membership, worked out live from office terms, verified age, parent status and program tagging, so people join and leave on their own:
  - Kabarangay, Youth, Parents, Senior citizens, **4Ps beneficiaries**
  - All Officials, Punong Barangay and officials, SK, Health Center, Tanod

  Chat admins can also add or remove people by hand, for example officials assigned to the Parents chat.
- **Chat features:** live messages (Supabase Realtime, with a 20-second fallback poll for weak signal), photos and PDFs, @mentions that send notifications, pinned messages, unread counts, and muting a chat's notifications. The Senior citizens chat uses larger text.
- **Moderation:**
  - Members delete their own messages; moderators remove any.
  - The chat can be locked so only admins send, and slow mode can be set (the Kabarangay chat starts at 30 seconds).
  - Moderators can mute a member for a set time or ban them.
  - A bad-word filter masks blocked words. The list is in `barangay_settings.blocked_words`.
  - Every removed message is kept in the audit log, which matters most for the Youth chat.
  - There are no direct messages, and ages are never shown.
- **Report buttons** on posts, comments and chat messages, with a moderators' queue (remove content or leave it up). The reporter gets a notification with the outcome.
- **Notifications:** a bell with a live badge (Realtime) that counts personal notifications plus new announcements since you last opened the home feed. Email goes through Resend if `RESEND_API_KEY` and `MAIL_FROM` are set: verification results and emergency alerts. Residents can turn email off in Settings.
- **Emergency alerts** (Punong Barangay, Barangay Admin, Super Admin): a red banner on every page, a pinned post on the home feed, a notification and an email to everyone. There's an option to start a **calamity check-in**:
  - Residents tap **We're safe** or **Need help**.
  - Officials and Tanod see a live board by purok, with "no answer" listed for follow-up.
  - Staff can check in walk-ins at evacuation centers.
- **Search:** posts (only the ones you're allowed to see), officials, and residents (admins only).
- **Audit log viewer** for the Super Admin.

Run `supabase/migrations/20261217000300_phase3_chats_safety.sql`. If you use a Supabase project created before Realtime was set up, check that `messages` and `notifications` are listed under Database > Publications > supabase_realtime.

## Additions to the plan

**4Ps beneficiaries group chat.** Payout schedules (for example UPLIFT) are often posted publicly with beneficiary names and numbers. Instead:

- Phase 2 (done): the "Program beneficiaries" post audience, so payout notices reach only tagged beneficiaries.
- Phase 3 (done): a private 4Ps chat whose members follow `assistance_beneficiaries` automatically. It is moderated by the Barangay Admin, who can add the 4Ps parent leader or a municipal link officer as a moderator from the Members panel.
- Phase 4: run each payout as a program in Programs and distributions, with the date, venue, what-to-bring checklist (National ID, 3 photocopies with 3 signatures) and claim tracking. Each beneficiary sees only their own listing.

More programs (for example Walang Gutom) are added as rows in `assistance_programs`.

## Migrations (run in this order)

1. `20261217000000_phase1_foundation.sql`
2. `20261217000100_assistance_programs.sql`
3. `20261217000200_phase2_feeds.sql`
4. `20261217000300_phase3_chats_safety.sql`
5. `20261217000400_phase4_services.sql`
6. `20261217000500_phase5_extras.sql`
7. `20261217000600_puroks.sql`
8. `20261217000700_funds_payments.sql`
9. `20261217000800_profile_name_parts.sql`
10. `20261217000900_service_role_grants.sql` (gives the server access to the tables; fixes "permission denied" / "Database error.")
11. `20261217001000_resident_ids.sql` (Barangay Resident ID)
12. `20261217001100_report_categories.sql` (Katarungan pang Barangay and Disaster report types)
13. `20261217001200_kp_cases.sql` (Katarungan pang Barangay case tracking)
14. `20261217001300_more_services.sql` (full list of barangay services, grouped)
15. `20261217001400_residents_population.sql` (residents list, Population page, Resident ID without an account)
16. `20261218001500_request_change_fields.sql` (send a request back to fix only some parts)
17. `20261218001600_content_photos.sql` (pictures on events, volunteer calls, assemblies, projects, jobs and programs)
18. `20261218001700_fix_parts_and_messages.sql` (send a sign-up back to fix only some parts; staff messages on requests)
19. `20261219001800_health_stock.sql` (health center medicine stock, warnings, public medicines page, medicine requests; run after 18)
20. `20261219001900_separate_duties.sql` (Barangay Secretary and Treasurer roles, Punong Barangay-only approval for clearances and certificates; then run the seed again to add the secretary@ and treasurer@ accounts)
21. `20261219002000_push_and_sessions.sql` (phone notifications, sign-in history, "paid at the hall" step for document requests). For phone notifications also add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT to the server environment (Vercel)

## Deploying (Vercel free + Supabase free)

Client and API deploy together as **one Vercel project**. The API runs as a serverless function (`api/index.js`) at the same address, so there is no separate server to host.

1. Vercel > Add New > Project > import the GitHub repo. Leave **Root Directory as the repo root** (not `client`). `vercel.json` already sets the build command and output folder.
2. Settings > Environment Variables, add:
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (from `client/.env`)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (from `server/.env`)
   - `CLIENT_ORIGIN` = your Vercel address, e.g. `https://brgy-libertad.vercel.app`
   - `JOB_SECRET` and `CRON_SECRET`: two long random strings
   - Leave `VITE_API_URL` unset.
3. Deploy. Then in Supabase > Authentication > URL Configuration, set Site URL to the Vercel address and add it to Redirect URLs.
4. **Daily job** runs by itself through Vercel Cron at 6:00 AM Philippine time (`0 22 * * *` UTC in `vercel.json`). The Super Admin can also run it by hand.

Limits on the free plans: Vercel accepts at most about **4.5 MB per upload request**, so very large PDFs will fail (photos are shrunk by the app first). Supabase free projects pause after a week with no activity; open the dashboard to wake one up.

## Phase 4: resident services

- **Request engine.** Barangay clearance plus 18 more types (residency, indigency, first-time jobseeker, permits, blotter copy, Barangay ID, and more) as settings rows: form fields, purposes, fee with history, exemptions with proof, what to bring, validity and print template. Statuses run from submitted to released. The fee is locked on approval. The release checklist (ID, fee and OR number, signature and thumbmark, dry seal) must be complete before release. Every print and reprint is logged. A QR check page at `/verify/:code` confirms a document. Residents can request again, request a replacement (the old one is marked void), and drafts are saved on the device (never for private types).
- **Resident reports.** Sira, garbage, peace and order, blotter, health, requests and suggestions, with up to 3 photos and location. Each goes to the right office, which can assign it, add internal notes, attach an after photo, merge duplicates and flag false reports. Blotters are visible only to Barangay Admins and the assigned official, with a quiet warning when the respondent repeats. Only suggestions can be anonymous. There is a daily limit.
- **Programs and distributions.** Target groups and age rules, slots and a waitlist, upload-before and bring-on-the-day requirements, and claim codes with QR. The claim desk has a camera scan where supported, blocks double claims and enforces one per household. Announcing creates a post, a group chat message and notifications in one step. No-shows expire after the deadline, and there is CSV export.
- **Contact an official.** A small inbox: residents start conversations and officials only reply. Messages from minors go to the office inbox and are audited. Officials can turn Contact off (messages then go to the office admins) and set an auto-reply. There is a daily limit and blocking.
- **Confidential desk (VAWC / protection orders).** Only holders of the `vawc_desk` role see these requests, not even the Super Admin without the role. Every view is audited, the resident's notification says only Received, and the page has a quick exit (Esc).
- **Assisted desk, monthly summary (CSV), daily backups, offline banner.**

## Phase 5: optional extras

The Super Admin turns each module on or off under **Admin > Optional modules**. The same page holds the service settings: daily limits, hotlines, re-verification period and pickup slot size.

Events calendar (facility bookings cannot overlap), health center schedule and appointment slots, polls, volunteer sign-up with hours, assembly attendance by profile QR, service feedback (1–5), pet registration and drive notices, transparency board, projects tracker (linked reports are resolved and their reporters told when a project is done), ordinances library, jobs board (an admin checks each post; it can be shared to the Youth chat), household tagging (used for one-claim-per-household), purok leaders (`/purok`), pickup time slots, announcement read counts, residency re-verification, data-saver mode, and an installable app (PWA).

**SMS** is not built in because it costs money per message. To add it, send texts from the server's `notify`/alert code through a provider such as Semaphore or Twilio, with the key in `server/.env`.
