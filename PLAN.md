# Calm filters + premium "השיעורים שלי" (plan)

**Goal:** browse filters become calm and progressive (Airbnb pill + stepped sheet, Wolt-style smart chips, Baymard applied-filter chips and live count); my-bookings becomes a premium, easy-to-reach screen.
**Non-goals:** schema, RLS, migrations, seed, new dependencies, new queries (only `photo_url` is added to the existing bookings select), other screens' layouts.

## Acceptance criteria
1. Browse hero has one summary pill (bold "what" line + "where · when" line, e.g. "כל המקצועות" / "כל הארץ · מתי שנוח") that opens the filter sheet, and a round filter button with an applied-filter count badge next to it.
2. Under the hero, one horizontally scrolling row: a domain segmented control (הכל / לימודים / מוזיקה) and at most 4 quick chips (a day chip "היום" + 3 subjects of the chosen domain; a selected subject outside those is shown first). The old multi-row chip walls are gone.
3. Applied filters that are not visible in that row (region, level, mode, price) show as small removable chips, plus "ניקוי הכל" when 2+ filters are applied.
4. Filter sheet is an accordion: תחום, מקצוע/כלי, שלב/רמה, אזור, אופן הלימוד, מתי, מחיר. One section is open at a time; each collapsed row shows its current value.
5. Subjects and levels show only the chosen domain's vocabulary; with no domain they are grouped under "לימודים" / "מוזיקה". Region is a compact 2-column list with "כל הארץ" first; mode and price are segmented controls (price: ללא הגבלה / עד ₪100 / ₪150 / ₪200); מתי is a 7-day strip in the SlotPicker style.
6. Sheet footer: a "ניקוי" text button (one tap clears all) and a primary "הצגת N מורים" with the live count from the same debounced fetch, with a small spinner while counting.
7. Query semantics are unchanged: same `TutorFilters`, `tutorQueryFilters`, `availableOn`, 250 ms debounce, abort and latest-result tagging, and main's domain rule (changing domain clears a subject or level outside it). Music works end to end. `parseMaxPrice` is removed once nothing uses it.
8. My-bookings: hero title area, segmented "קרובים / עברו" (upcoming by default; past includes ended, cancelled and declined), lesson cards with a big date block, time (`formatTimeRange`, Israel time), tutor Avatar and name, lesson type and a status chip coloured from theme tokens.
9. Tapping a card expands it inline (fade-in, reduce motion respected) to show the existing actions: cancel and reschedule within the window, payment link + contact when confirmed, review when allowed. No rule or action is lost.
10. Skeleton loading (role progressbar), a friendly empty state per tab with a CTA to browse tutors, and the existing sign-in prompt.
11. Reachable: "השיעורים שלי" stays in NavMenu, and browse shows a calendar icon button in the top bar for signed-in users. Dashboard and admin reuse the same BookingCard (no new queries).
12. Colours only from theme.ts, no new dependency, no dead or commented-out code, RTL correct. `scripts/screenshots.mjs` is updated so it still runs: browse labels, my-bookings with fixture data, empty and loading.
13. `npx tsc --noEmit`, `npm test`, `npx expo lint` and `npm run build:web` pass.

## Files
New: `src/components/Segmented.tsx`, `src/components/FilterSheet.tsx`. Changed: `src/app/index.tsx`, `src/app/my-bookings.tsx`, `src/components/BookingCard.tsx`, `src/lib/api.ts` (bookings select), `src/lib/domain.ts` + its test (drop `parseMaxPrice`), `scripts/screenshots.mjs`.

## Verify
```bash
npx tsc --noEmit && npm test && npx expo lint && npm run build:web
rg -n "#[0-9A-Fa-f]{6}|rgba\(" src/app src/components   # only theme.ts
```
