# Yedalio v2: tutor calendar booking (plan)

## 1. Goal / non-goals
**Goal:** Tutors publish a real weekly calendar: hours, breaks, days off, lesson types and booking rules. Signed-in students book, cancel and reschedule an open slot themselves. The database makes double booking impossible, and every time is in Asia/Jerusalem.

**Non-goals** (they need Gilad's money approval, so they go under "Before launch" in README):
- WhatsApp/SMS reminders
- in-app card payments
- receipts
- custom SMTP

Also out of scope:
- chat, notifications and emails
- scheduled database jobs (pg_cron)
- native builds
- date libraries
- per-student timezones: the UI always shows Israel time
- editing or deleting reviews
- pushing or merging

**Design in short.**
- **Migration and tutor rules:** Migration `0003_calendar.sql` turns on the `btree_gist` extension. The tutor's rules become new columns on `tutors`:
  - `buffer_min`: 0–60.
  - `horizon_days`: 1–60, default 30.
  - `min_notice_hours`: 0–72, default 12.
  - `cancel_window_hours`: 0–72, default 24.
  - `auto_confirm`: default false.
- **New tables:**
  - `lesson_types`: name, `minutes` (30–180 in steps of 15), `price_ils`.
  - `availability_rules`: weekday 0–6, plus `start_min`/`end_min` between 06:00 and 24:00 on a 15-minute grid. An exclusion constraint stops ranges on the same day from overlapping.
  - `time_off`: `first_day` to `last_day`.
  - Ranges start at 06:00 or later, so they never hit Israel's 02:00 clock change.
- **Bookings and slots:**
  - Bookings gain `lesson_type_id`, `ends_at` and `blocked tstzrange = [starts_at, ends_at + buffer)`.
  - Statuses become `pending|confirmed|declined|cancelled`. v1 rows map requested→pending and accepted→confirmed, with `ends_at = starts_at + 60 min`.
  - `EXCLUDE USING gist (tutor_id WITH =, blocked WITH &&) WHERE status IN ('pending','confirmed')` prevents overlapping bookings.
  - A slot can start every 15 minutes inside a range and must end by the end of that range.
- **Price filter:** a trigger keeps `tutors.price_ils` equal to the cheapest lesson type, so the v1 price filter keeps working.
- **Writes only through RPCs:** students never write to `bookings` directly; insert and update are revoked from `anon`/`authenticated`. All writes go through security definer functions (`search_path=''`, execute revoked from `anon`):
  - `book_slot(lesson_type, starts_at, note)`: checks the slot against `free_slots_at`, then inserts it as `pending`, or `confirmed` when `auto_confirm` is on.
  - `set_booking_status(id, status)`: the tutor or an admin moves pending→confirmed or pending→declined. The tutor or an admin can always cancel a pending or confirmed booking. The student can cancel only while `now() < starts_at - cancel_window`.
  - `reschedule_booking(id, starts_at)`: cancels and rebooks in one transaction.
  - `tutor_busy(tutor, from, to)`: returns only the blocked time ranges, never who booked them.
  - `tutors_available_on(day)`: returns the IDs of approved tutors with at least one free slot that day.
- **Slot generation:**
  - `free_slots_at(tutor, lesson_type, day, now)` is the server's only slot generator. Only `service_role` may call it directly; the RPCs pass it `now()`.
  - The client runs the same algorithm (`computeSlots` in `domain.ts`), so the date strip can show which days have slots from one fetch instead of one call per day.
  - A live parity test checks that the two versions give the same slots.

## 2. Acceptance criteria
1. `npx tsc --noEmit`, `npx expo lint` and `npm test` exit 0.
2. Unit tests in `domain.test.ts`:
   - `computeSlots`: several ranges with a break, the 15-minute grid, a lesson too long to fit before the range ends, the buffer after an existing booking, a day off, the horizon limit, minimum notice, and a cancelled booking freeing its slot.
   - DST: on 26 Mar 2027 and 31 Oct 2027, a 16:00 Jerusalem slot maps to the correct UTC time before and after the change (13:00Z vs 14:00Z, reversed in October).
   - `zonedToUtc`/`jerusalemParts` round-trips.
   - `canStudentCancel` one minute either side of the window edge.
   - `canReview`: true for a confirmed lesson that has ended; false for pending, cancelled, future, or already reviewed.
   - `averageRating` and the new status-transition table.
3. `npm run db:apply` applies `0003`. A second run applies nothing.
4. `npm run test:rls` passes against the live project and checks:
   a. RLS is on for every public table, including `lesson_types`, `availability_rules`, `time_off` and `reviews`.
   b. Anon can read rules, lesson types and reviews only for approved tutors.
   c. Tutor B cannot insert, update or delete tutor A's rules, lesson types, days off or settings columns. A student cannot write any of them.
   d. A direct insert or update on `bookings` by `authenticated` fails with a privilege error.
   e. Concurrency: 10 parallel `book_slot` calls from 2 students on the same slot (`Promise.all`) give exactly 1 success and exactly 1 row. The rest fail with 23P01 or "not available". An overlapping slot that starts 15 minutes later is rejected, and so is a slot that starts inside the previous booking's buffer.
   f. `book_slot` is rejected outside weekly hours, on a day off, off the 15-minute grid, beyond the horizon, inside minimum notice, for a pending tutor, when called by a tutor, and for the caller's own tutor profile.
   g. With manual confirm the booking is `pending`; with `auto_confirm` it is `confirmed`. Only the tutor or an admin can confirm or decline.
   h. Cancellation window:
      - A student's cancel fails inside the window and succeeds outside it.
      - The tutor's cancel succeeds inside it.
      - A cancelled slot can be booked again.
      - `reschedule_booking` is atomic: if the new slot is taken, the old booking stays active.
   i. `tutor_private`: 0 rows while the booking is pending, visible once it is confirmed, 0 rows again after decline or cancel.
   j. Reviews:
      - Insert fails with no booking, with a future confirmed booking, and with a cancelled past booking.
      - Insert succeeds with a confirmed past booking (the fixture is inserted as `service_role`).
      - A second review fails on the unique constraint, and ratings 0 and 6 fail.
      - Anon can read reviews but not the `student_id` column.
   k. `tutors_available_on` returns the tutor on a day with a free slot, and not on a fully booked day or a day off.
   l. Parity: `free_slots_at` (called as service role with a fixed `now`) matches `computeSlots` on the same fixture, on normal days and on the DST days from criterion 2.
   m. Every v1 test still passes, updated to the new statuses. Every throwaway user is deleted in `after()`. Demo tutors are never touched.
5. `npm run seed` run twice leaves 9 demo tutors with the same row counts after the second run. Each has:
   - 2–3 lesson types (45/60/90 minutes, priced in ₪);
   - Sun–Thu afternoon/evening hours with a break;
   - Friday mornings, for some tutors.
6. `npm run build:web` succeeds, and `dist/tutor.html` and `dist/availability.html` exist. Opening `/yedalio/tutor?id=<demo id>` directly on GitHub Pages shows the tutor. The copy-link button copies `https://…/yedalio/tutor?id=…`.
7. `npm run check-secrets` and `bash scripts/check-secrets.sh --self-test` pass.
8. Screenshots at 390x844 are built from fixtures, so no test data appears on the live site. Output in `/workspace/apps/yedalio-screens/`:
   - `v2-tutor-slots.png`: date strip and slots
   - `v2-booking-confirm.png`
   - `v2-tutor-week.png`
   - `v2-availability.png`
   - `v2-search-date.png`

## 3. Files
- `supabase/migrations/0003_calendar.sql`: everything in the design above, plus:
  - A new `reviews` table: `id`, `tutor_id`, `student_id`, `rating` 1–5, `body` up to 300 characters, `created_at`, and `unique(tutor_id, student_id)`. Insert requires a confirmed booking with `ends_at < now()`. Select grants leave out `student_id`. No update or delete.
  - The `tutor_private` policy checks `status='confirmed'`. `note` becomes 0–500 characters.
  - `bookings_guard` gets the new transitions, and lets `service_role` insert past rows (test fixtures only).
  - New tables follow the revoke-all-then-grant-columns pattern. `tutors.price_ils` is removed from the insert and update grants.
- `src/lib/domain.ts`:
  - Updated: `BookingStatus` and `TRANSITIONS`.
  - Added: `zonedToUtc`, `jerusalemParts`, `computeSlots`, `canStudentCancel`, `canReview`, `averageRating`, `tutorShareUrl`, and the settings limits.
  - Removed: `parseDateTime` and the date check in `validateBooking`. The note check stays.
- `src/lib/api.ts`:
  - Added: create/read/update/delete for availability, lesson types, days off and settings; `getBusy`, `bookSlot`, `rescheduleBooking`, `availableOn`, `listReviews`, `addReview`.
  - Changed: `setBookingStatus` now calls the RPC. `listApprovedTutors` takes optional `ids`.
  - Removed: the `createBooking` insert.
- Routes:
  - `src/app/tutor.tsx`: lesson types, `SlotPicker`, reviews with the average, and a copy-link button using `navigator.clipboard` (no new dependency).
  - `src/app/book.tsx`: confirm screen for `?type=&start=[&reschedule=]`, with an optional note and a success state.
  - `src/app/availability.tsx` (new): weekly hours, days off, lesson types, rules.
  - `src/app/dashboard.tsx`: day/week calendar with confirm, decline, cancel and reschedule.
  - `src/app/my-bookings.tsx`: upcoming and past lessons; cancel (disabled with the reason when inside the window), reschedule, and the review form.
  - `src/app/index.tsx`: date chips as a filter.
  - `src/app/become-tutor.tsx`: price field removed; links to availability.
  - `AppHeader.tsx`: link to availability for tutors.
- Components:
  - New: `SlotPicker.tsx` (date strip and slot grid, reused for rescheduling), `WeekCalendar.tsx`, `ReviewList.tsx`.
  - `BookingCard.tsx`: new statuses and actions.
- `scripts/seed-demo.mjs`: for `is_demo` tutors only, upserts settings and replaces their lesson types and hours.
- `scripts/screenshots.mjs`: v2 fixtures for the tables and `rpc/*` calls (slots generated relative to now), and the 5 `v2-*` shots.
- Tests:
  - `tests/unit/domain.test.ts` and `tests/rls/rls.test.mjs` cover criteria 2 and 4.
  - `tests/helpers.mjs` gains `makeApprovedTutor({ rules, settings })`.
- Docs:
  - `AGENTS.md`: the booking rules become "writes only via RPC; pending→confirmed|declined; cancellation window; exclusion constraint".
  - `README.md`: the v2 flow, and the non-goals under "Before launch".
  - `PLAN.md`: replaced by this plan.

## 4. Tests to add
- **Unit:** criterion 2, with `now` passed in and fixed DST dates, so results don't depend on the current date.
- **Live:** criteria 4a–4m in new `describe` blocks: `availability`, `book_slot`, `concurrency`, `cancel/reschedule`, `reveal`, `reviews`, `search`, `parity`. For the parity check, `test:rls` imports `domain.ts` directly (Node strips the types).

## 5. Verify
```bash
npx tsc --noEmit && npx expo lint && npm test
npm run db:apply && npm run db:apply          # 2nd: nothing to apply
npm run seed && npm run seed                  # idempotent
npm run test:rls
npm run build:web && ls dist/tutor.html dist/availability.html dist/404.html
npm run check-secrets && bash scripts/check-secrets.sh --self-test
mkdir -p /tmp/site && rm -rf /tmp/site/yedalio && cp -r dist /tmp/site/yedalio && (npx serve /tmp/site -l 3000 &)
node scripts/screenshots.mjs --url http://localhost:3000/yedalio/ && ls /workspace/apps/yedalio-screens/v2-*.png   # 5 files
```

## 6. Risks / open questions
- **Live v1 bookings:** if two requested or accepted v1 rows overlap for the same tutor, adding the exclusion constraint rolls back the whole migration. Before applying, count them with a read-only query. If any exist, the migration marks the older one `cancelled`.
- **Slot logic exists twice (TypeScript and SQL):** only criterion 4l catches drift between them. Limiting rules to whole 15-minute steps from 06:00 keeps both simple.
- **`tutor_busy` shows when a tutor is busy,** never who booked. Calmark shows the same. If Gilad objects, the UI would need one free-slots RPC call per day instead.
- **Reviews show as "תלמיד/ה" with no name,** because other users' profiles stay private. Gilad decides whether names should show.
- **`tutors_available_on` loops over every approved tutor in SQL.** That is fine for the pilot (about 10 tutors); at scale it needs a cache.
