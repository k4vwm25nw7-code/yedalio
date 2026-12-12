# Tutor photo + public contact (plan)

## 1. Goal / non-goals
**Goal:** Tutors can upload one profile photo and add email, phone and WhatsApp. All are optional and **public** on approved profiles, including to signed-out visitors. One source of truth: `tutors.photo_url` holds the uploaded avatar, and `tutors.phone/email/whatsapp` replace `tutor_private.phone/email`. `tutor_private` keeps only `payment_url`, still visible only to students with a confirmed booking.
**Non-goals:** no music category, no chat, no cropping UI, no multiple photos, no landline numbers, no new dependency, no native builds.

## 2. Acceptance criteria
1. Migration `0007_tutor_photo_contact.sql` runs in one transaction. db-apply already wraps each file in `begin … commit`, and `postgres` can write `storage.buckets` and create policies on `storage.objects`. A second `db:apply` applies nothing.
2. `tutors` gets 3 nullable columns. `phone` and `whatsapp` must match `^\+9725[0-9]{8}$` (Israeli mobile only). `email` must be at most 254 chars and match `^[^\s@]+@[^\s@]+\.[^\s@]+$`. They are added to the anon/authenticated select grant and the authenticated insert/update grants. Existing policies already limit the public to approved tutors and writes to the owner with `is_tutor()`. `status`, `is_demo` and `price_ils` stay ungranted.
3. Backfill without data loss: the migration copies `tutor_private` phone/email into `tutors` using SQL normalisation that mirrors `normalizeIsraeliPhone`. Before it drops anything, it runs `raise exception` if any non-null old value fails to normalise or fails the new checks. Any bad value aborts the whole migration, so nothing has been dropped yet. Only after that does it drop the `phone or email` check, the columns and their grants, then re-grant `tutor_private (tutor_id, payment_url)`. `whatsapp` is not backfilled because nobody confirmed those numbers.
4. `photo_url` replaces the `^https://` check with `photo_url ~ ('^https://splafkvueovbfavyllfd\.supabase\.co/storage/v1/object/public/avatars/' || id || '/avatar\.jpg\?v=[0-9a-z]+$')`. Any row that breaks this is set to null first. The pre-check query in §5 shows how many rows that is (expected 0, since the demo seed uses null).
5. The 0002 approval guard still works. It needs a `tutor_private` row, and `payment_url` is still `not null`. Contact details are no longer needed for approval. Update its error text in the same migration.
6. Bucket `avatars`: public, `file_size_limit 307200`, `allowed_mime_types {image/jpeg,image/png,image/webp}`, created with insert … on conflict update. Policies on `storage.objects` with `bucket_id='avatars'`:
   - Owner select, insert, update and delete only where `name = auth.uid()::text || '/avatar.jpg'` and `public.is_tutor()`. The select policy is needed because `upsert` needs select + insert + update.
   - Admin delete with `is_admin()`.
   - Nothing for anon. Public reads use the public URL.
7. Photo pipeline is web-only. The SDK 58 image-picker docs say `quality` and editing are native-only on web, so it can't resize there and adds nothing; we use `<input type=file accept=jpeg,png,webp>` created in the click handler. The type is checked, the image is decoded with `createImageBitmap`, cover-cropped to a **512×512 square**, and encoded with canvas `toBlob('image/jpeg')` at quality 0.85, stepping down to 0.5 until the file is under 300 KB.
   - It is always uploaded to `<uid>/avatar.jpg` with `upsert` and `cacheControl 3600`. One fixed name means no orphans.
   - `photo_url = publicUrl + '?v=' + Date.now().toString(36)` busts caches.
   - Remove: set `photo_url = null` first, then delete the object.
8. `domain.ts` (still import-free) adds `normalizeIsraeliPhone`, `formatIsraeliPhone`, `normalizeEmail`, `whatsappLink`, `isAllowedImageType` and `coverCrop`. The phone normaliser accepts `05X-XXXXXXX`, spaces and dashes, `+9725…` and `9725…`, returns `+9725XXXXXXXX`, and otherwise returns `{error}` in Hebrew. `whatsappLink` returns `https://wa.me/9725XXXXXXXX`. `coverCrop` returns `{sx,sy,size}`.
9. Edit form (`become-tutor.tsx`; the dashboard only links to it):
   - Photo: preview with initial fallback, plus "החלפת תמונה" and "הסרה" buttons.
   - "פרטי קשר (מוצגים לכולם)": phone, email, and the checkbox "זה גם מספר הוואטסאפ שלי". It starts checked when `whatsapp === phone`, which includes both being null, so a new form defaults to ON. When unchecked, a WhatsApp field appears.
   - Each field shows its own validation message.
   - "פרטים פרטיים": payment only. The free-text URL field is removed.
10. A shared `Avatar` component (expo-image with an `onError` fallback to the initial) is used in TutorCard (56) and tutor.tsx (120).
11. `tutor.tsx` gets a contact block with `tel:` (formatted LTR), `mailto:` and the "שלחו הודעה בוואטסאפ" button. Only fields that exist are shown, and the block is hidden when there are none. Its copy changes to "פרטי התשלום יוצגו לאחר אישור השיעור".
12. `my-bookings` shows the joined `tutors(phone,email,whatsapp)` plus the private payment link. `TutorPrivate`, `getTutorPrivate`, `listTutorPrivate` and `saveTutor` in api.ts drop phone/email.
13. Seed: 2 demo tutors get a committed abstract avatar from `scripts/assets/demo-avatar-{1,2}.jpg` (geometric shapes, 512px, under 50 KB, made once from an SVG). The `v` is a hash of the file, so reruns don't change rows. All 9 get phone `+97250000000n` and email `demo-tutor-n@example.com`, and the same 2 get WhatsApp. Screenshot fixtures get the new columns, and the CDP fetch handler serves the avatar file for `/storage/v1/object/public/avatars/*`.
14. AGENTS.md (DB rules, avatars bucket, photo_url constraint, contact is public) and README are updated.

## 3. Files
**New:** `supabase/migrations/0007_tutor_photo_contact.sql`, `src/components/Avatar.tsx`, `src/components/ContactBlock.tsx` (tutor.tsx and my-bookings), `src/lib/avatar.ts` (file picker, canvas, upload/remove through api.ts), `scripts/assets/demo-avatar-{1,2}.jpg`.
**Changed:** `src/lib/domain.ts` (Tutor type + helpers), `src/lib/api.ts`, `src/app/become-tutor.tsx`, `tutor.tsx`, `my-bookings.tsx`, `src/components/TutorCard.tsx`, `tests/helpers.mjs` (`TUTOR_PRIVATE` is payment only; `cleanup()` removes `avatars/<id>/avatar.jpg` for every created user before `deleteUser`), `tests/rls/rls.test.mjs`, `tests/unit/domain.test.ts`, `scripts/seed-demo.mjs`, `scripts/screenshots.mjs`, `AGENTS.md`, `README.md`.

## 4. Tests
- **Unit:** phone normalisation (each accepted form; rejects landlines, 9 or 11 digits, letters, `+1…`), `formatIsraeliPhone`, `whatsappLink`, `normalizeEmail` (good and bad), `isAllowedImageType`, `coverCrop` (landscape, portrait, square).
- **RLS, contact:** anon reads phone/email/whatsapp of an approved tutor but not a pending one. The owner can update its own contact and photo_url; another user's update changes nothing. A demoted tutor can't. Bad phone, email, whatsapp and a foreign or third-party photo_url are rejected with 23514. `tutor_private` has no phone/email (select fails); 4i works with payment_url only.
- **RLS, storage:**
  - The owner uploads `<own>/avatar.jpg`, and a public GET returns 200 with `image/jpeg`.
  - The owner cannot upload `<other>/avatar.jpg` or `<own>/x.jpg`.
  - Anon and students cannot upload, update or delete.
  - Over 300 KB and `image/gif` are rejected.
  - An admin can delete.
  - `after()` checks with `list` that no test objects are left.

## 5. Verification
```bash
# pre-check (read-only, before applying): bad photo_url rows, phones/emails that won't normalise
npx tsc --noEmit && npx expo lint && npm test
npm run db:apply && npm run db:apply   # second: "Nothing to apply"
npm run seed && npm run seed           # second run: same rows
npm run test:rls
npm run build:web
npm run check-secrets && bash scripts/check-secrets.sh --self-test
npx serve dist -l 3000 & node scripts/screenshots.mjs --url http://localhost:3000/mifgash/
```

## 6. Risks / open questions
1. **Privacy (needs Gilad's yes before db:apply):** the backfill makes phone numbers and emails public that tutors entered under "יוצגו רק לתלמיד/ה שבקשתו/ה אושרה". Alternative: backfill only `is_demo` rows and drop real tutors' old values after emailing them, which loses data. Or keep them private until the tutor re-saves, which means a second source of truth for a while.
2. Students lose a tutor's contact when the tutor is no longer approved, because the `tutors` join comes back null. Before, a confirmed booking still revealed it. The payment link stays visible.
3. Mobile-only phones: landline tutors can't list a phone. Chosen so phone and WhatsApp share one format.
4. The project ref is hardcoded in the photo_url check. A staging project would need a new migration.
5. Replacing a photo leaves the old `?v` URL cached on the CDN for up to an hour. That's harmless because the new URL is different.
