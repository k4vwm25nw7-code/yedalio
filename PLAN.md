# Music teachers category (plan)

## 1. Goal / non-goals
**Goal:** Tutors can teach music next to academic subjects. Music is a second *domain*: 10 instruments as subjects and 3 music levels. Students can filter browse by domain (all / academic / music) and by instrument. A tutor may mix domains (e.g. math + guitar).
**Non-goals:** no new tables or columns (domain is derived from `subjects`), no per-instrument pricing, no changes to booking/calendar/contact/photo code, no new dependency, no redesign (a parallel design branch exists: keep UI diffs small and local).

## 2. Acceptance criteria
1. `domain.ts` (stays import-free) adds `MUSIC_SUBJECTS` = גיטרה, פסנתר, שירה, תופים, כינור, גיטרה בס, יוקולילי, סקסופון, חליל, תאוריה מוזיקלית; `MUSIC_LEVELS` = מתחילים, ממשיכים, מתקדמים; `DOMAINS` (academic: "לימודים", music: "מוזיקה"); type `Domain`. Existing `SUBJECTS` and `LEVELS` stay academic only.
2. Pure helpers in `domain.ts`: `subjectsOf(domain)`, `levelsOf(domain)`, `tutorDomains(subjects)`, and `subjectLevelError(subjects, levels)` returning a Hebrew message or null. Rules: at least one subject; every subject and level is from the known vocabulary; each domain that has a selected subject needs at least one level of that domain; a selected level whose domain has no selected subject is an error.
3. `TutorFilters` gets `domain?`. `tutorQueryFilters` maps domain to a PostgREST overlap filter on `subjects` with the domain's subject list (`ov`; add `'ov'` to `QueryFilter.operator`, make sure `api.ts` still type-checks and the array literal is quoted with `pgArrayLiteral`). A mixed tutor shows under both domains.
4. Migration `0009_subject_level_vocabulary.sql`: check constraints `tutors_subjects_check` (`subjects <@ array[all 25 subjects]`) and `tutors_levels_check` (`levels <@ array[all 7 levels]`), added `not valid`-free (no existing row may violate: run a read-only pre-check through the Management API first and report the count; expected 0 — the 9 demo tutors only use academic values). RLS, grants and policies are untouched. A unit test parses the migration file and asserts its literals equal `SUBJECTS + MUSIC_SUBJECTS` and `LEVELS + MUSIC_LEVELS` (so SQL and domain.ts cannot drift).
5. Browse (`index.tsx`): new chip row "תחום" (הכל / לימודים / מוזיקה) before the others. The subject chips ("מקצוע") show the selected domain's subjects (all of both when none); the level chips ("שלב") likewise. Picking a domain clears a selected subject or level that is outside it. TutorCard and tutor.tsx need no change except label wording if needed ("מקצועות"/"שלבים" stay).
6. Edit form (`become-tutor.tsx`): keep "מקצועות" and "שלבים" for academic, and add two `MultiSelect` groups "כלי נגינה" and "רמות נגינה". Save is blocked with `subjectLevelError`'s message. Editing an existing tutor loads music values into the right groups.
7. Seed: 4 new fake music demo tutors (e.g. a guitar+ukulele teacher, a piano+music theory teacher, a drums+bass teacher, a voice+violin teacher), names with the existing "(דמו)" suffix, fake contacts in the existing `+97250000000n` / `demo-tutor-n@example.com` pattern, regions, lesson types and weekly hours like the others, no real people. `npm run seed` is idempotent; the second run changes nothing.
8. RLS tests (`tests/rls/rls.test.mjs`): a tutor can insert/update subjects and levels with music values; an unknown subject or level, or a music value mixed with garbage, is rejected with 23514; anon filtering with `subjects=ov.{...}` returns the music demo tutors and not the academic ones; a pending music tutor stays invisible to anon; another user cannot change a tutor's subjects (RLS unchanged). Throwaway users are cleaned in `after()`.
9. Unit tests: vocabulary sizes (10 instruments, 3 music levels), `tutorDomains`, `subjectLevelError` (all branches), domain filter output (music, academic, combined with others), migration/vocabulary parity.
10. Screenshots (390x844 via `scripts/screenshots.mjs`): browse with the "תחום" row and music selected showing music cards, and the edit form showing the instrument groups. Add targets/fixtures only as needed; fixtures contain the music demos.
11. AGENTS.md (domain section, one line about vocabulary constraint) and README updated.

## 3. Files
**New:** `supabase/migrations/0009_subject_level_vocabulary.sql`.
**Changed:** `src/lib/domain.ts`, `src/lib/api.ts` (only if the filter type needs it), `src/app/index.tsx`, `src/app/become-tutor.tsx`, `scripts/seed-demo.mjs`, `scripts/screenshots.mjs`, `tests/unit/domain.test.ts`, `tests/rls/rls.test.mjs`, `AGENTS.md`, `README.md`. Touch nothing else.

## 4. Verification
```bash
npx tsc --noEmit && npx expo lint && npm test
# pre-check (read-only): count tutors with subjects/levels outside the vocabulary
export SUPABASE_ACCESS_TOKEN=$(cat ~/.config/supabase-coach/access-token)
npm run db:apply && npm run db:apply   # second: nothing to apply
npm run seed && npm run seed
npm run test:rls
npm run build:web && npm run check-secrets && bash scripts/check-secrets.sh --self-test
```

## 5. Risks
1. The constraint rejects any future vocabulary addition until a new migration; accepted (same as AGENTS.md rule for new migrations).
2. A mixed-domain tutor sees both level groups; `subjectLevelError` keeps them consistent.
