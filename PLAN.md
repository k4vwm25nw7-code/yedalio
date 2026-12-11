# Yedalio MVP — PLAN

## 1. Goal / non-goals
**Goal:** Ship a Hebrew RTL, mobile-first Expo web PWA on GitHub Pages (`/yedalio/`) where anyone can browse admin-approved tutors, signed-in students can send booking requests, tutors accept/decline them, and the tutor's payment link/contact are revealed only after accept. All of this is enforced by Supabase RLS on the live project.
**Non-goals:** native iOS/Android builds, in-app payment, chat, reviews, notifications/emails beyond the magic link, photo upload (photo is an optional https URL), editing email templates, student cancel flow, booking reschedule, i18n beyond Hebrew, pushing or merging (coordinator does that), custom SMTP (decided non-goal for the pilot: Gilad is the only pilot user; the built-in mailer is enough for him and a custom SMTP needs his approval later).

## 2. Acceptance criteria
1. `npx tsc --noEmit` and `npx expo lint` exit 0.
2. `npm test` passes (node --test). It covers filter logic (region, level, subject, online/in-person, max price), future-date check, note length (1–500), payment URL allow-list (https + PayBox/Bit hosts, rejects http and lookalike hosts), and the transition table (requested→accepted/declined only).
3. `npx expo export -p web` (via `npm run build:web`) succeeds. `dist/` has one HTML file per route plus `404.html`, `manifest.webmanifest`, icons, and every asset URL is prefixed with `/yedalio/`.
4. The served `<html>` has `dir="rtl" lang="he"`, a theme-color meta, an apple-touch-icon and a manifest link (checked with grep on `dist/index.html`).
5. `scripts/db-apply.sh` applies all migrations to live and records rows in `supabase_migrations.schema_migrations`. Re-running it applies nothing and exits 0.
6. `node scripts/seed-demo.mjs` run twice leaves exactly 9 approved tutors with `is_demo=true`, names ending in " (דמו)", covering all 8 regions and 4 levels, and sends no email.
7. `npm run test:rls` passes against live and asserts:
   a. RLS is enabled on every public table (query `pg_tables.rowsecurity`).
   b. Anon sees only approved tutors. A pending tutor is not visible to anon or to another student. It is visible to itself and to admin.
   c. Anon and students cannot read `tutor_private` or `profiles` of others.
   d. A tutor cannot set its own `status='approved'` or `is_demo` (column privilege error). A user cannot set its own `role` (tutor→admin, student→admin).
   e. A non-admin calling `admin_set_tutor_status` or `admin_set_role` gets an error.
   f. Bookings are invisible to a second student and to a second tutor.
   g. A student cannot insert a booking for another student_id, for a pending tutor, or with a past date.
   h. A student cannot accept their own booking. The tutor cannot move accepted→declined or requested→cancelled. A third party cannot update the booking.
   i. Before accept, the student gets 0 `tutor_private` rows for the tutor. After the tutor accepts, the student gets the payment_url and contact.
   j. An insert with `payment_url='http://…'` fails the DB check.
   k. A `profiles` row (role student) exists right after admin.createUser.
   l. Admin can approve a pending tutor via RPC and sees all bookings.
   m. Every throwaway user is deleted in `after()`, even when a test fails.
8. `npm run check-secrets` exits 0 on the repo and exits non-zero on a temp file containing an `sbp_` string or a service_role JWT (self-test). It is installed as the pre-push hook by `npm install` (`prepare`).
9. `node scripts/screenshots.mjs --url http://localhost:3000/yedalio/` writes 5 PNGs at 780x1688 to `/workspace/apps/yedalio-screens/`: browse (filters visible), tutor profile, booking form, tutor dashboard with a request, and admin pending list.
10. `.github/workflows/deploy.yml` builds and deploys with upload-pages-artifact + deploy-pages on push to main (checked by reading the file).
11. `git grep` finds no scaffold demo files, and the only key in source is the anon key.

## 3. Files
- **Delete:** `src/app/explore.tsx`, `src/components/*` (app-tabs*, animated-icon*, web-badge, hint-row, external-link, themed-*, ui/collapsible), `src/hooks/*`, `src/constants/theme.ts`, `src/global.css`, `scripts/reset-project.js`, unused images in `assets/images` (react-logo*, expo-*, logo-glow, tutorial-web, tabIcons). Remove the deps used only by demo code (`@expo/ui`, `expo-glass-effect`, `expo-symbols`, `expo-device`, `expo-web-browser`).
- **Add:** `@supabase/supabase-js` (via `npx expo install`; required by spec). No other dependency: screenshots use raw CDP over Node 24's built-in WebSocket.
- `app.json`: name "Yedalio", slug/scheme `yedalio`, `web.output: "static"`, `experiments.baseUrl: "/yedalio"`, theme color, web favicon. Remove the splash plugin config that belongs to the demo.
- `package.json`: name `yedalio`. Scripts: `build:web` (export, then copy index.html→404.html), `test` (`node --test tests/unit/`), `test:rls`, `check-secrets`, `db:apply`, `seed`, `prepare` (`git config core.hooksPath .githooks`).
- `src/app/+html.tsx`: `<html dir="rtl" lang="he">`, viewport, theme-color, manifest and apple-touch-icon links (base-path aware).
- `src/app/_layout.tsx`: Stack with a Hebrew header (login/logout and role-based links). Wraps an `AuthProvider`.
- Routes: `index.tsx` (browse + filters), `tutor.tsx` (`?id=`), `book.tsx` (`?id=`), `login.tsx` (magic link; shows "שלחנו לך קישור התחברות למייל"), `become-tutor.tsx` (create/edit tutor + private data; shows pending notice), `dashboard.tsx` (tutor: status + requests, accept/decline), `my-bookings.tsx` (student: status; shows payment link and contact when accepted), `admin.tsx` (pending tutors approve/reject, all bookings). Query params are used instead of `[id]` so the static export needs no generateStaticParams.
- `src/lib/domain.ts`: the single import-free source of truth for REGIONS, LEVELS, SUBJECTS, PAYMENT_HOSTS, `filterTutors`, `validateBooking`, `validatePaymentUrl`, `canTransition`. Being import-free lets node strip types and test it directly.
- `src/lib/supabase.ts`: client with anon key and `detectSessionInUrl: true`, guarded against `window` being undefined during static render. `src/lib/auth.tsx`: session + profile role context. `src/lib/api.ts`: typed queries/RPC calls.
- `src/components/` (new, small): `Chip.tsx`, `Button.tsx`, `Field.tsx`, `TutorCard.tsx`. Use StyleSheet only.
- `public/manifest.webmanifest`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png` (generated from `assets/images/icon.png`).
- `supabase/migrations/0001_init.sql`:
  - Tables: profiles(id→auth.users, role, full_name), tutors(id→profiles, display_name, photo_url, bio, subjects[], levels[], regions[], online, in_person, price_ils>0, status pending/approved/rejected, is_demo), tutor_private(tutor_id, payment_url CHECK `^https://`, phone, email), bookings(id, student_id, tutor_id, starts_at, note CHECK len 1–500, status CHECK, created_at).
  - RLS on all tables. Helper `is_admin()` (security definer, `search_path=''`).
  - Column grants: revoke all from anon/authenticated, then grant only the needed columns. `tutors` update excludes status/is_demo; `profiles` update only full_name; `bookings` update only status.
  - Trigger: force `status='pending'` and `is_demo=false` on tutor insert by non-admins.
  - Booking trigger: `starts_at>now()` on insert, and on update allow only requested→accepted/declined by the tutor or an admin.
  - `handle_new_user` trigger. `admin_set_tutor_status` and `admin_set_role` RPCs (security definer, `search_path=''`, check is_admin; execute revoked from anon).
- `scripts/db-apply.sh` (curl + jq; token never echoed), `scripts/seed-demo.mjs`, `scripts/make-admin.mjs`, `scripts/check-secrets.sh`, `.githooks/pre-push`, `scripts/screenshots.mjs`, `tests/helpers.mjs` (admin client from the key file, `makeUser(role)` via generateLink→verifyOtp, cleanup registry).
- `.github/workflows/deploy.yml`. `.gitignore`: add `.env*`, keep `dist/`. `AGENTS.md`: add stack, commands, RLS rules, secrets rule, conventions. `CLAUDE.md` stays `@AGENTS.md`. `README.md` rewritten.

## 4. Tests
- `tests/unit/domain.test.ts`: filters (each dimension plus combined), booking validation (past/now/future, empty or 501-char note), payment URL (valid PayBox/Bit hosts; http, `evilpaybox.com`, `bit.co.il.evil.com` rejected), transitions table.
- `tests/rls/rls.test.mjs`: criteria 7a–7m, using node --test with `after()` cleanup.
- `scripts/check-secrets.sh --self-test` (criterion 8).

## 5. Verify
```bash
npx tsc --noEmit && npx expo lint && npm test
npm run db:apply && npm run db:apply           # 2nd run: "nothing to apply"
npm run seed && npm run seed                   # idempotent, 9 demo tutors
npm run test:rls
npm run build:web && grep -E 'dir="rtl"|apple-touch-icon|manifest|/yedalio/_expo' dist/index.html && ls dist/404.html dist/tutor.html
npm run check-secrets && bash scripts/check-secrets.sh --self-test
npx serve dist -l 3000 &   # serve so /yedalio/ maps to dist (copy to tmp/yedalio/ and serve tmp)
node scripts/screenshots.mjs --url http://localhost:3000/yedalio/ && ls /workspace/apps/yedalio-screens/*.png | wc -l   # 5
```

## 6. Risks / open questions
- **Magic link and hash routing:** the default implicit flow returns `#access_token` to the site root. If expo-router strips the hash before supabase-js reads it, call `getSession()` in the root layout before the router mounts. Verify once manually; the automated tests cannot cover email.
- **Static render:** the supabase client must not touch `localStorage` during export, so create it lazily on the client.
- **Payment host list** (`payboxapp.com`, `*.payboxapp.com`, `bitpay.co.il`, `*.bit.co.il`, `bit.co.il`) is my best guess. Gilad should confirm the real shapes of shared PayBox/Bit links; the list lives only in `domain.ts`.
- **Tutor dashboard:** the tutor sees the date and note but not the student's contact. The student initiates contact after accept, per spec. Say so if Gilad wants otherwise.
- **`npx serve` dependency:** `npx serve` is downloaded ad hoc, not added as a dependency. If it is unavailable, use a 20-line Node static server inside screenshots.mjs.
