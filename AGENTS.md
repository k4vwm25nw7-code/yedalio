This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Project: Mifgash (מפגש)

Marketplace connecting Israeli students/parents with private tutors. Hebrew-first RTL, mobile-first web PWA served from GitHub Pages at `/mifgash/`. Since v2 each tutor has a calendar (weekly hours, days off, lesson types, booking rules) and students book open slots themselves.

- **Stack:** Expo SDK 58 + expo-router, web target only (static export, `experiments.baseUrl: "/mifgash"`), `@supabase/supabase-js` against project `splafkvueovbfavyllfd`. Plain RN components + `StyleSheet`; no UI kit.
- **Layout:** routes in `src/app/` (query params like `tutor?id=`, no dynamic segments); UI pieces in `src/components/`, styled only with the tokens in `theme.ts` (colors, gradient, space, radius, fonts/type with Heebo 400/500/700, shadow; the only file with hex colours, import-free so the contrast test can load it) and using `States.tsx` (`LoadingState`, `EmptyState`, `ErrorState`) for loading, empty and load-error UI; `src/lib/domain.ts` is the only home for regions/levels/subjects (academic plus music; `tutors_subjects_check` and `tutors_levels_check` restrict both columns to that vocabulary), the payment host allow-list and pure rules, including Israel-time helpers and `computeSlots` (keep it import-free so `node --test` and `test:rls` can load it); `src/lib/format.ts` formats Hebrew dates and times; `src/lib/api.ts` holds every Supabase query; SQL in `supabase/migrations/NNNN_name.sql`.
- **Language:** code, comments and commits in English; all UI copy in Hebrew.
- **Time:** every time is Asia/Jerusalem (`Intl`, no date library). Days are `YYYY-MM-DD` strings, times of day are minutes from local midnight. Weekly ranges are 06:00-24:00 on a 15-minute grid, so they never touch the 02:00 clock change. Wrap time ranges shown in Hebrew text in `formatTimeRange` (LTR isolate), or bidi swaps the two times.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Project scripts (npm, no bun here):

```bash
npm test                 # unit tests (node --test, tests/unit/*.test.ts)
npm run test:rls         # RLS tests against the LIVE project (needs key file + SUPABASE_ACCESS_TOKEN)
npm run build:web        # expo export -p web, then dist/index.html -> dist/404.html
npm run db:apply         # apply new supabase/migrations/*.sql via the Management API
npm run seed             # idempotent: 13 approved demo tutors (9 academic, 4 music) with lesson types and weekly hours (no email sent)
npm run check-secrets    # secret scan of the git index; also the pre-push hook
bash scripts/check-secrets.sh --self-test
node scripts/make-admin.mjs <email>
node scripts/screenshots.mjs --url http://localhost:3000/mifgash/   # 13 PNGs (3 v1 names + 5 v2-* + v3-tutor-edit + v4-browse-music + v5-my-bookings + states-empty/-loading) to /workspace/apps/mifgash-screens/
```

Run lint and typecheck before declaring any task done.

## Database and RLS rules

- RLS is enabled on **every** table. A new table ships with RLS on, policies, and explicit column grants in the same migration.
- `anon`/`authenticated` get `revoke all` first, then only the columns they need. Never grant update on `profiles.role`, `tutors.status`, `tutors.is_demo` or `tutors.price_ils` (a trigger keeps it equal to the cheapest lesson type).
- Roles and tutor status change only through `admin_set_role` / `admin_set_tutor_status` (security definer, `set search_path = ''`, checks `is_admin()`, execute revoked from `anon`).
- Every `security definer` function sets `search_path = ''` and uses schema-qualified names.
- A tutor's contact (`tutors.phone`, `email`, `whatsapp`, all optional) is **public** on approved profiles, like the rest of the row. Phones are Israeli mobiles stored as `+9725XXXXXXXX` (`normalizeIsraeliPhone` in `domain.ts`); check constraints enforce the phone and email formats.
- The tutor payment link lives in `tutor_private` (only `tutor_id`, `payment_url`), readable only by the tutor, admins, and students with a **confirmed** booking with that tutor. Approval needs that row.
- Photos live in the public `avatars` bucket (300 KB, JPEG/PNG/WebP) at exactly `<uid>/avatar.jpg`: the owner with the `tutor` role may select/insert/update/delete only that object, admins may select and delete, anon has no policy (public URL only). `tutors.photo_url` must be that tutor's own public avatar URL plus `?v=<[0-9a-z]+>` (check constraint, project ref hardcoded); it is written only by `uploadAvatar`/`removeAvatar` in `api.ts`. Test cleanup removes each throwaway user's avatar before deleting the user.
- Bookings are written **only via RPC**: `book_slot`, `set_booking_status`, `reschedule_booking` (security definer, execute revoked from `anon`). `authenticated` has no insert or update grant on `bookings`.
- Status moves `pending -> confirmed | declined | cancelled` and `confirmed -> cancelled` (trigger `bookings_guard`). Only the booking's tutor or an admin confirms or declines; they can always cancel. The student cancels or reschedules only while `now() < starts_at - bookings.cancel_window_hours` (copied from the tutor by `bookings_guard` when the booking is created or rescheduled, so students see it even when the tutor is unlisted; the UI reads it from the booking, never from the joined tutor).
- `bookings_no_overlap` (btree_gist exclusion on `tutor_id` and `blocked = [starts_at, ends_at + buffer)`, for pending and confirmed rows) makes double booking impossible. `create_booking` locks the tutor row (`for no key update`) before its free-slot check, so concurrent losers get `slot not available` (22023), never a deadlock; the constraint (`23P01`) is the backstop.
- Lock order is always tutor row, then lesson type row, then booking rows. `reschedule_booking` locks the tutor before the booking; the statement trigger `lesson_types_lock_tutor` locks the caller's tutor row before any lesson type write. Any new code path that locks more than one of these follows the same order; `test:rls` races booking and rescheduling against lesson type edits and deletes.
- Calendar and booking-settings writes need ownership **and** the current `tutor` role (`is_tutor()`), so a demoted tutor is read-only. A lesson type used by an upcoming pending/confirmed booking cannot be deleted (edit it in place); the seed updates demo lesson types in place to keep their ids.
- `free_slots_at` is the only server slot generator (service_role only; RPCs pass `now()`); `computeSlots` in `domain.ts` must stay identical. Change both together; the parity tests in `test:rls` catch drift.
- `tutor_busy` returns blocked ranges only, never who booked. `reviews.student_id` is never granted for select; students learn what they reviewed through `my_reviewed_tutors()`.
- Never edit an applied migration; add a new numbered file and run `npm run db:apply`. Every policy change needs a matching case in `tests/rls/rls.test.mjs`.

## Secrets

- Only the Supabase URL and the **anon** key may appear in the repo (`src/lib/config.ts`).
- The service role key, db password and `SUPABASE_ACCESS_TOKEN` live outside the repo (`~/.config/supabase-yedalio/`, env). Never print, log, echo or commit them; scripts read them at runtime and pass the token to curl without putting it in argv.
- `npm install` sets `core.hooksPath=.githooks`, so `scripts/check-secrets.sh` runs before every push. Do not bypass it.
- Test users are throwaway (`test-*@example.com`) and must be deleted in `after()`/`finally`, even on failure. Tests never touch demo tutors (the suite asserts their rows are unchanged); only the seed writes them. Screenshots create no users: their signed-in sessions, role lookups, tables and `rpc/*` calls all come from local fixtures (browser auth calls are blocked), so the runner writes nothing to the live database. Use admin `createUser({ email_confirm: true })` and `generateLink` + `verifyOtp` so no email is sent.

## Conventions

- No new dependency without a stated reason; install with `npx expo install`.
- No speculative features, unused code or commented-out code.
- Static rendering runs in Node: no `window`/`localStorage` during render; fetch data in effects. The first client render must match the static HTML (query params are not known at build time).
- Small focused commits on a feature branch. Do not push or merge; the coordinator does.

## Definition of done

All of these pass, and their output is reported:

```bash
npx tsc --noEmit && npx expo lint && npm test
npm run test:rls
npx expo export -p web           # or npm run build:web
npm run check-secrets && bash scripts/check-secrets.sh --self-test
```

Plus, when relevant: migrations applied with `npm run db:apply` (a second run applies nothing), seed re-run, and screenshots regenerated.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
