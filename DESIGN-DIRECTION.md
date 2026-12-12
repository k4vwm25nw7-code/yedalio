# Mifgash design direction: "calm, tactile, premium"

Phase 1 spec (Dec 12, 2026). Applies to the Expo app on web now and iOS/Android later, so everything here is built with
react-native-reanimated 4 + react-native-gesture-handler (both already installed), not web-only CSS.

## What the best apps do now (research summary)

| Source | What we take | What we skip |
| --- | --- | --- |
| Airbnb (2025 app redesign: Homes/Experiences/Services) | Listing card that grows into its detail page; big rounded media; sticky bottom CTA with price; bottom sheets for filters and dates | 3D isometric icons (needs an illustrator) |
| Apple iOS 26 "Liquid Glass" and Linear's own glass (Oct 2025) | Translucent, blurred bars that float over content; depth from layered light, not heavy shadows; Linear's "ProKit" restraint: glass only on chrome, never on content | Shader-driven specular highlights (GPU heavy, iOS-only) |
| Revolut / Stripe | One rich brand gradient used as a stage (hero), everything else quiet white; big confident numbers (prices) | Animated WebGL gradient meshes |
| Duolingo / Headspace | Micro-interactions with personality: springy press, small celebration on success; friendly illustrated empty states | Rive characters (new dependency + art pipeline; later, maybe) |
| Superhuman / Linear / Vercel | Speed as a feature: skeletons that match the final layout, 150-250 ms UI responses, nothing waits on an animation | Keyboard-first UI (mobile app) |
| 2026 web trends (thanor.ai, Awwwards winners) | Scroll is the clock for scroll-linked motion; long decelerating entrances, cubic-bezier(0.22, 1, 0.36, 1); one signature moment per screen, quiet around it; avoid the generic AI look | Viewport-sized display type, 3D, generated video |
| Reanimated 4.8 (Nov 19, 2026) | Shared Element Transitions are now stable (SharedTransitionBoundary) | Upgrading now: Expo SDK 58 pins 4.7.1; we build an equivalent "expand from card" with layout math today and can switch when Expo bumps Reanimated |

## Motion principles

1. Motion explains where things came from. A tutor profile grows out of the card you tapped; a sheet rises from the button that opened it.
2. Springs for anything the finger touches, timing curves for things that just appear. Scroll-linked motion has no easing: the scroll is the clock.
3. One signature moment per screen (browse: the collapsing hero; profile: the expand), quiet everywhere else.
4. Never block. Every animation is interruptible and the next tap works immediately.
5. Only transform and opacity animate. No animated layout, shadows, or blur radius.

### Tokens (src/components/motion.ts)

| Token | Value | Used for |
| --- | --- | --- |
| press | spring damping 18, stiffness 320; scale 0.97 | cards, buttons, chips |
| expand | spring damping 24, stiffness 210, mass 1 (~450 ms) | card -> profile, sheet open |
| sheet | spring damping 26, stiffness 260; dismiss when dragged > 30% or velocity > 900 | bottom sheets |
| enter | 420 ms, Easing.bezier(0.22, 1, 0.36, 1); fade + 16 px rise; 45 ms stagger, max 8 staggered items | lists, sections |
| quick | 180 ms, Easing.bezier(0.33, 1, 0.68, 1) | color/opacity changes, content fade inside the expand |
| shimmer | 1200 ms linear loop | skeletons |
| collapse | scroll-linked over 0-160 px: hero height 260 -> compact bar, title scale 1 -> 0.62, parallax 0.5x | browse hero |

## Top changes, ranked by impact vs effort

| # | Change | Impact | Effort |
| --- | --- | --- | --- |
| 1 | Browse hero: brand gradient stage with soft amber glow, big headline, search pill; collapses on scroll into a glass bar | Very high | M |
| 2 | Filters move from a wall of 5 chip rows into a "סינון" bottom sheet; a single quick subject row stays visible, active-filter count on the button | Very high (first screen becomes clean) | M |
| 3 | Tutor card redesign: gradient monogram avatar (or photo), name, subjects, price as a large number, rating/mode badges; press-scale and haptic; staggered entrance | High | S |
| 4 | Card expands into the profile (shared-element style): avatar and name fly to the profile hero, rest fades in | High (the "wow") | M |
| 5 | Profile: collapsing hero with parallax, subjects as hero chips, remaining facts (levels, regions, mode) as one tidy "פרטים" card of label/value rows, sticky bottom CTA with price that opens a booking sheet (lesson type + day + slot) | High | M |
| 6 | Skeleton shimmer cards that match the real card instead of the spinner | Medium | S |
| 7 | Depth system: indigo-tinted layered shadows, 1 px light inner border, glass only on floating chrome (header, CTA, sheet) | Medium | S |
| 8 | Empty/error states with the book-and-sparkle mark gently floating, one clear action | Medium | S |

## Which screens get what

- Browse (index): 1, 2, 3, 6, 8.
- Tutor profile: 4, 5, 7, booking sheet.
- Book / my bookings / dashboard / availability (phase 2): cards (3, 7), skeletons (6), enter stagger, success micro-celebration (sparkle burst + success haptic) on booking confirmed.
- Global header: gone. Every screen draws its own hero (browse and profile their collapsing ones, the rest the compact `ScreenShell` hero) with the `NavMenu` button, whose sheet lists every destination for the viewer's role.

## Typography

Heebo stays. Display 34/40 bold with -0.5 tracking for heroes, title 24/30, prices 22 bold with tabular numbers.
Fewer muted grey lines: group facts into chips and badges. Hebrew RTL everywhere; time ranges keep formatTimeRange (LTR isolate).

## Accessibility

- useReducedMotion() (Reanimated, iOS/Android/web) and ReduceMotion.System on every animation: when reduce-motion is on, springs and expands become 150 ms crossfades, parallax and shimmer stop, nothing moves by more than a few px.
- Sheets: focus moves into the sheet, a visible close button (drag is never the only way), backdrop tap closes, accessibilityViewIsModal on iOS.
- Contrast stays checked by the existing theme contrast test; white text only on the deep part of the gradient.
- Touch targets >= 44 pt; haptics are a bonus, never the only feedback (no-op on web).

## Performance on mid-range Android

- Animate transform/opacity only, on the UI thread (useAnimatedStyle / useAnimatedScrollHandler); no setState per scroll frame.
- Blur: expo-blur on iOS; on Android and web fallback a 92% opaque surface (Android blur is expensive and inconsistent).
- Stagger only the first 8 items; lists over ~20 items use FlatList.
- Shadows static; gradients static (no animated gradients).
- Target 60 fps on a Pixel 6a-class phone; verify with the perf monitor before rollout.

## New dependencies (each justified)

- expo-haptics: tactile feedback on press/select/success; tiny, first-party, no-op on web.
- expo-blur: native blur for glass chrome on iOS; first-party. Not used on Android.
- expo-linear-gradient: native gradients (the current gradient is a web-only CSS string, so native builds would show a flat colour). First-party.
- No Moti, no bottom-sheet library: Reanimated + Gesture Handler cover it in ~150 lines we control, and they work on web.
