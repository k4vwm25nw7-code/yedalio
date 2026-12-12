# Mifgash (מפגש) rebrand + premium UI (plan)

## 1. Goal / non-goals
**Goal:** Rebrand Yedalio as Mifgash (מפגש): logo-derived icons, PWA manifest and splash; Heebo font; design tokens; polished components; shared loading/empty/error states. Base path changes to `/mifgash/`.
**Non-goals:** no changes to `src/lib/*`, auth, SQL or migrations, RLS tests, routes, query params, fetch conditions or Hebrew copy (the brand name is the only copy change). No skeletons, animations, dark mode, native builds or expo-linear-gradient. `~/.config/supabase-yedalio` and the `$yedalio_migration$` tag stay as they are.

## 2. Acceptance criteria
1. `rg -n "#[0-9A-Fa-f]{6}" src/app src/components` matches only `src/components/theme.ts`.
2. `rg -n "ידעליו|Yedalio" src public app.json` prints nothing. `rg -n "yedalio" src public app.json package.json scripts/screenshots.mjs tests/unit` matches only the config-dir lines.
3. `npm test` passes, including the new `tests/unit/theme.test.ts`: WCAG contrast is at least 4.5 for text/muted/primary/success/warning/danger/info on white and on surface, and for white on primary, brandDeep and every semantic color.
4. After `npm run build:web`, `dist/manifest.webmanifest` has name `מפגש – מורים פרטיים`, short_name `מפגש`, start_url/scope `/mifgash/`, theme_color `#1E1A6B`, and icons 192, 512 and maskable 512, all present in `dist/`. `dist/index.html` has `<title>מפגש – מורים פרטיים</title>`, theme-color `#1E1A6B`, `/mifgash/` manifest and apple-touch-icon links, and an `@font-face` for Heebo with `font-display: swap`.
5. `python3 -I -c` with PIL reports these sizes: icon 1024, favicon 48, 192, 512, maskable 512, apple-touch 180, Android fg/bg/mono 1024 (fg and mono transparent), splash-icon, logo 256.
6. `npx tsc --noEmit`, `npx expo lint`, `npm test`, `npm run test:rls`, `npm run build:web`, `npm run check-secrets` and `--self-test` all pass. `git diff --stat main -- src/lib supabase tests/rls` is empty.
7. Screenshots (10 PNGs at 390x844: the 8 named screens plus the state shots `states-empty` and `states-loading`; in `/workspace/apps/mifgash-screens/after`) show the gradient header with the logo and "מפגש", Heebo text, brand chips/slots, status pills and the new loading/empty states. Same copy and layout order as before.

## 3. Files
- **Assets** (generated once with Pillow from `/workspace/apps/yedalio-work/brand/mifgash-logo-book-1024.jpg`, see risks): `assets/images/{icon.png 1024, favicon.png 48, logo.png 256, splash-icon.png 1024 (transparent mark), android-icon-foreground.png (mark only, inside the 66% safe zone), android-icon-background.png (indigo→violet gradient), android-icon-monochrome.png (white mark)}`; `public/{icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png 180}`. Delete `assets/expo.icon`. The source (a white open book with an amber 4-point sparkle, no letters) has rounded corners with black pixels outside them, so it is never used full-bleed. The mark is cut out instead: the source gradient is fitted as a plane per channel, and alpha is unmixed against it near the mark (green channel for the white book, red for the sparkle, whose colour is spread over its rim so edges get no dark halo). Every icon with a background (icon, favicon, logo, 192, 512, maskable, apple-touch) composites the mark onto our own full-bleed square diagonal gradient `#1E1A6B` (top-left) → `#6D28D9` (bottom-right). `logo.png` keeps transparent rounded corners. The mark is centred; its farthest point is 37% of the side from the centre (inside the 40% maskable safe circle), and 43% on the tiny favicon and logo so they stay legible at 48 and 32 px.
- `app.json`: name Mifgash, slug/scheme mifgash, `ios.icon` → `./assets/images/icon.png`, adaptiveIcon backgroundColor `#1E1A6B`, web.themeColor `#1E1A6B`, `expo-splash-screen` plugin `{image: splash-icon.png, backgroundColor: "#1E1A6B", imageWidth: 200}` (check the keys in the v58 docs), `baseUrl: "/mifgash"`.
- `package.json` (+lock): name `mifgash`, and add `@expo-google-fonts/heebo` via `npx expo install`. **Why the dependency:** it ships the licensed (OFL) Heebo TTFs as Metro assets. The alternative is checking in TTFs by hand, which needs no package but adds a license file. Import only the 400/500/700 subpaths, so only those files are bundled.
- `public/manifest.webmanifest`: names, `/mifgash/`, theme `#1E1A6B`, background `#1E1A6B` (a branded launch screen, matching the native splash), and the new maskable icon.
- `src/components/theme.ts`: becomes import-free (only `import type`), so node can load it in tests. Exports `colors` (brandDeep #1E1A6B, primary #6D28D9, primaryTint #EDE9FE, accent #F5A43A (fills only, never text), text #1A1730, muted #5B5876, border #E4E2EE, surface #F7F6FB, background #FFF, onPrimary #FFF, success #15803D/#DCFCE7, warning #B45309/#FEF3C7, danger #B91C1C/#FEE2E2, info #1D4ED8/#DBEAFE), `gradient` (CSS `linear-gradient(135deg, #1E1A6B, #6D28D9)`), `space`, `radius`, `fonts`/`type` (stack `Heebo, system-ui, sans-serif`, weights 400/500/700 only), `shadow` (CSS `boxShadow` strings). `ui` becomes a plain object, `satisfies Record<string, ViewStyle | TextStyle>`.
- `src/app/_layout.tsx`: `useFonts([{fontFamily:'Heebo', fontDefinitions:[400,500,700 with display: SWAP]}])`. The return value is ignored, so nothing waits for the font and the system font shows until it loads (static render uses `useStaticFonts`). Title becomes `מפגש`.
- `src/app/+html.tsx`: title, apple-mobile-web-app-title `מפגש`, theme-color from `colors.brandDeep`.
- Components: `AppHeader` gets a gradient bar (`backgroundImage: gradient` on top of a `backgroundColor: brandDeep` fallback; RN 0.88 types it as a string and react-native-web passes it through), a 32px `logo.png` and the "מפגש" wordmark, with white nav links. `Button` gains a `ghost` variant and pressed/disabled/busy styles. `Chip`: selected uses primary. `Field`: focus ring via `onFocus`/`onBlur` state, calling the caller's handlers too. `TutorCard`: initial on primaryTint, price in primary 700, shadow. `BookingCard`: status pill using the semantic colour on its tint (`STATUS_COLOR` keeps its shape). Plus `SlotPicker`, `WeekCalendar`, `ReviewList`, `SignInPrompt` (Button-styled link). All of them use tokens only.
- New `src/components/States.tsx`: `LoadingState` (brand ActivityIndicator), `EmptyState({title, hint?})` (logo mark at low opacity plus text), `ErrorState({message, onRetry?})` (retry is a secondary Button labelled `נסו שוב`).
- Screens: swap the existing spinner/empty/error JSX for the State components, keeping the conditions and copy: `index`, `tutor`, `book`, `my-bookings`, `dashboard`, `admin`, `availability`, `become-tutor` (also the `#FFF8C5`/`#DAFBE1` pills → tint tokens), `login` (font/tokens only). Retry is wired only where a fetch function already exists outside an effect: `my-bookings` (`setError(null); reload()`) and `admin` (`setError(null); fetchAdminData().then(apply, …)`). Every `fontWeight: '600'` becomes 500 or 700.
- `scripts/screenshots.mjs`: default URL `/mifgash/`, out `/workspace/apps/mifgash-screens`, readiness marker `מפגש`, temp prefix `mifgash-chrome-`.
- `tests/unit/domain.test.ts`: only the `'/yedalio'` literals → `'/mifgash'`. New `tests/unit/theme.test.ts`.
- `README.md`, `AGENTS.md` (project section, path, screenshots line): rename to Mifgash/`/mifgash/` and mention theme tokens and States. Config-dir references stay.

## 4. Tests
- New `tests/unit/theme.test.ts`: computes WCAG relative luminance inside the test and checks the pairs from criterion 3. No app helper is added.
- `domain.test.ts`: path literal only. `test:rls` is unchanged.

## 5. Verify
```bash
npx tsc --noEmit && npx expo lint && npm test
npm run test:rls
npm run build:web && node -e "console.log(require('./dist/manifest.webmanifest'))" && rg -o "font-display:\s*swap|<title>[^<]*" dist/index.html
rg -n "#[0-9A-Fa-f]{6}" src/app src/components; rg -n "ידעליו|Yedalio" src public app.json
npm run check-secrets && bash scripts/check-secrets.sh --self-test
mkdir -p /tmp/site && rm -rf /tmp/site/mifgash && cp -r dist /tmp/site/mifgash && (npx serve /tmp/site -l 3000 &)
node scripts/screenshots.mjs --url http://localhost:3000/mifgash/ --out /workspace/apps/mifgash-screens/after
```

## 6. Risks / open questions
- **ImageMagick is not on the box** (`convert`/`magick` are missing); Pillow 13 is. The icons are generated with a one-off `python3 -I` script kept in `/workspace/apps/mifgash-work/` (not committed). The output is the same as with ImageMagick.
- **Supabase auth redirect allow-list** has only `…/yedalio/`. Magic links from `…/mifgash/` will fail until the coordinator adds `https://k4vwm25nw7-code.github.io/mifgash/**`. GitHub Pages does not redirect the old path after the rename.
- Need to confirm that static `useFonts` emits `font-display: swap` (criterion 4). If it doesn't, add a `<style>` @font-face in `+html.tsx` that points at the bundled TTFs.
