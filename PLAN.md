# Motion prototype: browse + tutor profile (plan)

**Goal:** browse and tutor profile set the premium bar from DESIGN-DIRECTION.md: a collapsing hero, a filter sheet, new cards, skeletons, and a card that expands into the profile. Built on Reanimated 4.7.1 + Gesture Handler 3 so it works on web and native.
**Non-goals:** other screens (they keep AppHeader), `src/lib/*` behaviour, SQL, RLS, routes and query params, booking flow after `/book`, dark mode, expo-linear-gradient (RN 0.88 `backgroundImage` gradients render on web and native).

## Acceptance criteria
1. Browse: a gradient hero with the logo mark, display headline and amber glow; it moves at 0.5x while scrolling and a compact glass bar (logo, filter button, menu) fades in over 0-160 px.
2. Browse: a quick subject chip row plus a "סינון" button with an active-filter count. It opens a bottom sheet with region, level, subject, mode, date and max price. Filters, debounce, abort and latest-result logic behave as before.
3. TutorCard: a gradient monogram (deterministic per id, brand palette) or the photo, price as a big tabular number, mode/region badges, press scale + haptic (no-op on web), and the first 8 items enter staggered.
4. While loading, browse shows skeleton cards matching the card layout with a shimmer (static when reduce motion is on).
5. Tapping a card: the avatar and name travel from the card's rect into the profile hero, and the rest fades in. The profile's back button reverses it. A deep link to `/tutor?id=` renders with no animation, and the first client render matches the static HTML.
6. Profile: a collapsing parallax hero, facts as chips, reviews, and a sticky bottom CTA with the starting price. The CTA opens a booking sheet with lesson type chips + SlotPicker; picking a slot pushes `/book?type=&start=` as today. BookingHint, CopyLink, the pending notice and not-found are kept.
7. BottomSheet: drag to dismiss (>30% or velocity >900), backdrop tap, a visible close button, Escape on web, accessibilityViewIsModal, and focus moves into the sheet.
8. Reduce motion: every animation uses ReduceMotion.System / useReducedMotion. Movement becomes a crossfade, and parallax and shimmer stop.
9. Navigation (login, my bookings, tutor links, sign out) stays reachable from browse and profile through a menu sheet. Other screens keep AppHeader.
10. Colours come only from theme.ts (theme stays import-free: `rg -n "#[0-9A-Fa-f]{6}|rgba\(" src/app src/components` matches only theme.ts). Only expo-haptics and expo-blur are added.
11. `npx tsc --noEmit`, `npm test`, `npx expo lint` and `npm run build:web` pass.

## Files
- New `src/components/`: `motion.ts` (tokens), `PressableScale.tsx` (+ `haptic`), `Skeleton.tsx`, `BottomSheet.tsx`, `Avatar.tsx` (monogram/photo), `GlassBar.tsx`, `NavSheet.tsx`, `expand.ts` (card -> profile origin store).
- Changed: `theme.ts` (glass, scrim, glow, avatar palette, display/price type, depth shadows), `TutorCard.tsx`, `States.tsx` (floating mark), `AppHeader.tsx` (shared nav items), `src/app/index.tsx`, `src/app/tutor.tsx`, `src/app/_layout.tsx` (GestureHandlerRootView, headerless browse/profile), `package.json`.

## Verify
```bash
npx tsc --noEmit && npm test && npx expo lint && npm run build:web
rg -n "#[0-9A-Fa-f]{6}|rgba\(" src/app src/components
```
Manual: `npx expo start --web` at 390x844: scroll browse, open filters, tap a card, go back, open the booking sheet, repeat with reduce motion on.
