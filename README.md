# Barangay Libertad system

Web app for verified residents (kabarangay) to read announcements, see their officials and chat, with admin-only posting. Built in phases from the feature plan. **Phase 1 (foundation)**, **Phase 2 (announcement feeds)** and **Phase 3 (chats and safety)** are done.

- `client/`: React + Vite + TypeScript + Tailwind CSS
- `server/`: Node.js + Express API. Every write goes through it, and it checks roles on the server.
- `supabase/migrations/`: PostgreSQL schema, Row Level Security policies and storage buckets

## Setup

1. **Database.** In the Supabase dashboard, open SQL Editor and run each file in `supabase/migrations/` in order (or `supabase db push` with the Supabase CLI).
2. **Auth.** In Authentication > URL Configuration, set the Site URL to `http://localhost:5173` and add `http://localhost:5173/**` to Redirect URLs. To use Google sign-in, enable the Google provider under Authentication > Providers.
3. **Environment.** Copy `server/.env.example` to `server/.env` and `client/.env.example` to `client/.env`, then fill in the values from Project Settings > API. The service role key goes in the server file only.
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
