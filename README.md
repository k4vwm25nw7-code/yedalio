# Yedalio (ידעליו)

A Hebrew, mobile-first marketplace that connects Israeli students and parents with private tutors.

- Anyone can browse admin-approved tutors and filter by region, level, subject, online/in-person and max hourly price.
- Signed-in students send a booking request (date, time, short note).
- Tutors accept or decline it in their dashboard. After accept, the student sees the tutor's PayBox/Bit payment link and contact details. Payment happens outside the app.
- New tutors stay pending until an admin approves them.

It is an Expo (SDK 58) + expo-router static web export, installable as a PWA, backed by Supabase (auth by email magic link, Postgres with RLS).

Live: https://k4vwm25nw7-code.github.io/yedalio/

## Run locally

```bash
npm install          # also installs the pre-push secret check (.githooks)
npm run web          # expo dev server; open http://localhost:8081/yedalio/
```

Magic links redirect to the URL that requested them. The Supabase auth allow-list contains the GitHub Pages URL and `http://localhost:8081/**`.

## Build and deploy

```bash
npm run build:web    # static export to dist/ (+ 404.html fallback)
```

Pushing to `main` runs `.github/workflows/deploy.yml`, which type-checks, lints, runs unit tests and the secret scan, builds, and deploys `dist/` to GitHub Pages with `upload-pages-artifact` + `deploy-pages`. In the repo settings, Pages source must be "GitHub Actions".

To preview the export under the real base path:

```bash
mkdir -p /tmp/site && rm -rf /tmp/site/yedalio && cp -r dist /tmp/site/yedalio
npx serve /tmp/site -l 3000     # http://localhost:3000/yedalio/
```

## Database

Migrations live in `supabase/migrations/`. Apply new ones to the live project through the Supabase Management API:

```bash
export SUPABASE_ACCESS_TOKEN=...   # personal access token, never commit it
npm run db:apply                   # records each file in supabase_migrations.schema_migrations
```

Re-running applies nothing. Never edit an applied migration; add a new numbered file.

## Seed demo data

```bash
npm run seed    # 9 approved tutors named "... (דמו)" with is_demo=true; idempotent, sends no email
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
npm test                 # unit: filters, booking validation, payment URL allow-list, status transitions
npm run test:rls         # live RLS tests; creates and deletes throwaway users
npm run check-secrets    # scans the git index for secrets
bash scripts/check-secrets.sh --self-test
```

Screenshots (headless Chrome, 390x844 @2x) of browse, tutor profile, booking form, tutor dashboard and admin list:

```bash
node scripts/screenshots.mjs --url http://localhost:3000/yedalio/ [--out DIR]
```

## Before launch

- **Custom SMTP:** the built-in Supabase mailer only delivers to org team addresses and is rate-limited to a few emails per hour. It is enough for the pilot (Gilad is the only pilot user), but before real students and tutors sign in, configure a custom SMTP provider. This may cost money and needs Gilad's approval.
