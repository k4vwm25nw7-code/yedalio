# Mifgash (מפגש)

A Hebrew, mobile-first marketplace that connects Israeli students and parents with private tutors.

- Anyone can browse admin-approved tutors and filter by domain (לימודים or מוזיקה), region, level, subject, online/in-person, max price and "available on <date>" (at least one free slot that day). Music is a second domain (instruments and music levels). A tutor may teach both.
- Each tutor keeps a calendar on the availability screen: weekly hours per weekday (several ranges, so gaps are breaks), days off, lesson types (length and price in ₪), buffer between lessons, booking horizon, minimum notice, cancellation window, and auto-confirm or manual confirm (the default).
- On the tutor page a signed-in student picks a lesson type, a day and a free slot, adds an optional note and books it. The booking is `pending`, or `confirmed` straight away with auto-confirm. The database makes double booking impossible.
- Tutors see a day/week calendar of their bookings and confirm, decline, cancel or reschedule. Students see upcoming and past lessons in "my lessons" and can cancel or reschedule until the tutor's cancellation window starts.
- Tutors can upload one profile photo (cropped to a square in the browser) and add a mobile phone, email and WhatsApp. All are optional and shown publicly on the approved profile.
- After confirm, the student sees the tutor's PayBox/Bit payment link. Payment happens outside the app.
- After a confirmed lesson has ended, the student can rate the tutor once (1-5 and a short text). The tutor page shows reviews and the average.
- Every tutor page has a share link (`/mifgash/tutor?id=...`) with a copy button.
- New tutors stay pending until an admin approves them.

All times are Israel time (Asia/Jerusalem), whatever the device's timezone.

It is an Expo (SDK 58) + expo-router static web export, installable as a PWA, backed by Supabase (auth by email magic link, Postgres with RLS). The look comes from design tokens in `src/components/theme.ts` (brand colours, Heebo type, spacing, radii, shadows) and shared loading/empty/error states in `src/components/States.tsx`.

Live: https://k4vwm25nw7-code.github.io/mifgash/

## Run locally

```bash
npm install          # also installs the pre-push secret check (.githooks)
npm run web          # expo dev server; open http://localhost:8081/mifgash/
```

Magic links redirect to the URL that requested them. The Supabase auth allow-list contains the GitHub Pages URL and `http://localhost:8081/**`.

## Build and deploy

```bash
npm run build:web    # static export to dist/ (+ 404.html fallback)
```

Pushing to `main` runs `.github/workflows/deploy.yml`, which type-checks, lints, runs unit tests and the secret scan, builds, and deploys `dist/` to GitHub Pages with `upload-pages-artifact` + `deploy-pages`. In the repo settings, Pages source must be "GitHub Actions".

To preview the export under the real base path:

```bash
mkdir -p /tmp/site && rm -rf /tmp/site/mifgash && cp -r dist /tmp/site/mifgash
npx serve /tmp/site -l 3000     # http://localhost:3000/mifgash/
```

## Database

Migrations live in `supabase/migrations/`. Apply new ones to the live project through the Supabase Management API:

```bash
export SUPABASE_ACCESS_TOKEN=...   # personal access token, never commit it
npm run db:apply                   # records each file in supabase_migrations.schema_migrations
```

Re-running applies nothing. Never edit an applied migration; add a new numbered file.

`tutors.subjects` and `tutors.levels` are limited to the vocabulary in `src/lib/domain.ts` (academic subjects and levels, plus music instruments and levels) by `tutors_subjects_check` and `tutors_levels_check`.

## Seed demo data

```bash
npm run seed    # 13 approved tutors named "... (דמו)" (9 academic, 4 music) with is_demo=true, lesson types and weekly hours; idempotent, sends no email
```

Scripts that need the service role key read it at runtime from `~/.config/supabase-yedalio/service-role-key`. Set `SUPABASE_SERVICE_ROLE_KEY_FILE` to use another path.

## Make an admin

```bash
node scripts/make-admin.mjs someone@example.com
```

This creates the user if missing (confirmed, so no email is sent) and sets `role = 'admin'`.

## Tests

```bash
npx tsc --noEmit && npx expo lint
npm test                 # unit: filters, slot computation (incl. DST), cancel window, review eligibility, status transitions
npm run test:rls         # live RLS/booking tests (double booking, rules, reveal, reviews, slot parity, public contact, avatars bucket); creates and deletes throwaway users and their avatars
npm run check-secrets    # scans the git index for secrets
bash scripts/check-secrets.sh --self-test
```

Screenshots (headless Chrome, 390x844 @2x; `v2-tutor-week` is grown to the full page so the pending strip and the week grid both show) of browse, tutor profile and admin list, plus the v2 shots `v2-tutor-slots`, `v2-booking-confirm`, `v2-tutor-week`, `v2-availability` and `v2-search-date`, `v3-tutor-edit` (the tutor form with photo, contact and the instrument groups, full page) and `v4-browse-music` (browse with מוזיקה selected, music demo cards only). The tutor profile shows a demo photo and contact; avatar images are served from `scripts/assets`. Signed-in sessions, role lookups and every table and RPC response come from local fixtures, so no users are created and nothing is written to the live database:

```bash
node scripts/screenshots.mjs --url http://localhost:3000/mifgash/ [--out DIR]
```

## Before launch

These need Gilad's approval because they cost money:

- **WhatsApp/SMS reminders** before lessons.
- **In-app card payments:** payment stays outside the app (PayBox/Bit link).
- **Receipts** for lessons.
- **Custom SMTP:** the built-in Supabase mailer only delivers to org team addresses and is rate-limited to a few emails per hour. It is enough for the pilot (Gilad is the only pilot user), but before real students and tutors sign in, configure a custom SMTP provider. This may cost money and needs Gilad's approval.
