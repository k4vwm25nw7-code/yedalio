import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Chip } from '@/components/Chip';
import {
  activeFilterCount,
  ALL_REGIONS,
  ANY_TIME,
  dayLabel,
  FilterSheet,
  modeFilterLabel,
  priceLabel,
  withDomain,
  type BrowseQuery,
} from '@/components/FilterSheet';
import { Glass } from '@/components/Glass';
import { COLLAPSE_DISTANCE, COLLAPSED_TITLE_SCALE, PARALLAX } from '@/components/motion';
import { NavMenu } from '@/components/NavMenu';
import { PressableScale } from '@/components/PressableScale';
import { Segmented } from '@/components/Segmented';
import { EmptyState, ErrorState } from '@/components/States';
import { TutorCard, TutorCardSkeleton } from '@/components/TutorCard';
import { colors, fonts, heroGradient, radius, shadow, space, type, ui } from '@/components/theme';
import { availableOn, listApprovedTutors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DOMAINS, MUSIC_SUBJECTS, SUBJECTS, subjectsOf, type Tutor } from '@/lib/domain';
import { useToday } from '@/lib/useToday';

const logo = require('@/assets/images/logo.png');

const HERO_HEIGHT = 276;
const BAR_HEIGHT = 60;
const SKELETON_CARDS = 4;
const QUICK_SUBJECTS = 3;
const webScrollHide = { scrollbarWidth: 'none' };

const DOMAIN_SEGMENTS = [
  { value: 'all', label: 'הכל' },
  { value: 'academic', label: DOMAINS.academic },
  { value: 'music', label: DOMAINS.music },
] as const;

// The first subjects of each list are the most asked for. A chosen subject
// that is not among them takes the first place, so it stays visible.
function quickSubjects(q: BrowseQuery): readonly string[] {
  const base = q.domain
    ? subjectsOf(q.domain).slice(0, QUICK_SUBJECTS)
    : [...SUBJECTS.slice(0, QUICK_SUBJECTS - 1), MUSIC_SUBJECTS[0]];
  if (!q.subject || base.includes(q.subject)) return base;
  return [q.subject, ...base.slice(0, QUICK_SUBJECTS - 1)];
}

// Three sliders: the filter glyph.
function SlidersGlyph({ onBrand }: { onBrand?: boolean }) {
  const tone = { backgroundColor: onBrand ? colors.onPrimary : colors.text };
  return (
    <View style={styles.sliders}>
      <View style={[styles.slider, tone, { width: 16 }]} />
      <View style={[styles.slider, tone, { width: 11 }]} />
      <View style={[styles.slider, tone, { width: 6 }]} />
    </View>
  );
}

// Round filter button with the number of applied filters.
function FilterButton({ count, onPress, onBrand }: { count: number; onPress: () => void; onBrand?: boolean }) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `סינון, ${count} פעילים` : 'סינון'}
      onPress={onPress}
      style={[styles.round, onBrand ? styles.roundOnBrand : styles.roundOnPill]}>
      <SlidersGlyph onBrand={onBrand} />
      {count > 0 ? (
        <View style={[styles.count, onBrand && styles.countOnBrand]}>
          <Text style={styles.countText}>{count}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

// Airbnb-style summary of the whole query; opens the filter sheet.
function SummaryPill({ query, today, onPress }: { query: BrowseQuery; today: string | null; onPress: () => void }) {
  const what = query.subject ?? (query.domain ? DOMAINS[query.domain] : 'כל המקצועות');
  const where = query.region ?? ALL_REGIONS;
  const when = query.day ? dayLabel(query.day, today) : ANY_TIME;
  return (
    <PressableScale
      accessibilityRole="search"
      accessibilityLabel={`חיפוש: ${what}, ${where}, ${when}`}
      accessibilityHint="פתיחת הסינון"
      onPress={onPress}
      style={styles.pill}>
      <View style={styles.lens}>
        <View style={styles.lensRing} />
        <View style={styles.lensHandle} />
      </View>
      <View style={styles.pillText}>
        <Text style={styles.pillWhat} numberOfLines={1}>
          {what}
        </Text>
        <Text style={styles.pillRest} numberOfLines={1}>
          {where} · {when}
        </Text>
      </View>
    </PressableScale>
  );
}

// A small calendar glyph linking to the signed-in user's lessons.
function MyLessonsButton() {
  return (
    <Link href="/my-bookings" asChild>
      <PressableScale accessibilityRole="link" accessibilityLabel="השיעורים שלי" style={roundOnBrandStyle}>
        <View style={styles.calendar}>
          <View style={styles.calendarRings}>
            <View style={styles.calendarRing} />
            <View style={styles.calendarRing} />
          </View>
        </View>
      </PressableScale>
    </Link>
  );
}

// An applied filter that is not visible elsewhere; tap to remove it.
function AppliedChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`הסרת הסינון ${label}`}
      onPress={onRemove}
      style={({ pressed }) => [styles.applied, pressed && styles.appliedPressed]}>
      <Text style={styles.appliedLabel}>{label}</Text>
      <Text style={styles.appliedX}>✕</Text>
    </Pressable>
  );
}

export default function Browse() {
  const [query, setQuery] = useState<BrowseQuery>({});
  // Dates depend on the current day, so they appear only after hydration.
  const today = useToday();
  const { session } = useAuth();
  // Results are tagged with the query they answer; anything else counts as loading.
  const [result, setResult] = useState<{ query: BrowseQuery; tutors?: Tutor[] } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);

  const current = result?.query === query ? result : null;
  const tutors = current?.tutors ?? null;
  const error = current && !tutors ? 'לא הצלחנו לטעון את רשימת המורים' : null;

  // Refetches after a short pause whenever the query changes, or on retry; a
  // superseded request's result is discarded. The sheet's live count reads
  // the same result.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      (query.day
        ? availableOn(query.day, signal).then((ids) => listApprovedTutors(query, signal, ids))
        : listApprovedTutors(query, signal)
      ).then(
        (list) => !signal.aborted && setResult({ query, tutors: list }),
        () => !signal.aborted && setResult({ query }),
      );
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, attempt]);

  const set = <K extends keyof BrowseQuery>(key: K, v: BrowseQuery[K]) =>
    setQuery((q) => (Object.is(q[key], v) ? q : { ...q, [key]: v }));
  const activeCount = activeFilterCount(query);
  const clearAll = () => setQuery({});
  const retry = () => {
    setResult(null);
    setAttempt((n) => n + 1);
  };
  const openSheet = () => setSheetOpen(true);

  // Filters set in the sheet that the quick row does not show.
  const applied = [
    query.region ? { key: 'region', label: query.region, clear: () => set('region', undefined) } : null,
    query.level ? { key: 'level', label: query.level, clear: () => set('level', undefined) } : null,
    query.mode ? { key: 'mode', label: modeFilterLabel(query.mode), clear: () => set('mode', undefined) } : null,
    query.maxPrice !== undefined
      ? { key: 'price', label: priceLabel(query.maxPrice), clear: () => set('maxPrice', undefined) }
      : null,
  ].filter((a) => a !== null);

  // Hero collapse: scroll-linked, on the UI thread. React state only flips
  // once, when the compact bar's filter button becomes tappable.
  const { top } = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const scrollY = useSharedValue(0);
  const [collapsed, setCollapsed] = useState(false);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  useAnimatedReaction(
    () => scrollY.value > COLLAPSE_DISTANCE * 0.75,
    (now, before) => {
      if (now !== before) scheduleOnRN(setCollapsed, now);
    },
  );
  const stageStyle = useAnimatedStyle(() => {
    const y = scrollY.value;
    if (reduce) return { transform: [{ translateY: 0 }, { scale: 1 }] };
    // Moves at half speed while scrolling; stretches on pull-down overscroll.
    return {
      transform: [{ translateY: y > 0 ? y * PARALLAX : y / 2 }, { scale: y < 0 ? 1 - y / HERO_HEIGHT : 1 }],
    };
  });
  const titleStyle = useAnimatedStyle(() => {
    const y = Math.max(scrollY.value, 0);
    const opacity = interpolate(y, [0, COLLAPSE_DISTANCE * 0.8], [1, 0], Extrapolation.CLAMP);
    if (reduce) return { opacity, transform: [{ translateY: 0 }, { scale: 1 }] };
    return {
      opacity,
      transform: [
        { translateY: y * PARALLAX * 0.6 },
        { scale: interpolate(y, [0, COLLAPSE_DISTANCE], [1, COLLAPSED_TITLE_SCALE], Extrapolation.CLAMP) },
      ],
    };
  });
  const pillStyle = useAnimatedStyle(() => {
    const y = Math.max(scrollY.value, 0);
    return {
      opacity: interpolate(y, [COLLAPSE_DISTANCE * 0.3, COLLAPSE_DISTANCE], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: reduce ? 0 : y * PARALLAX * 0.3 }],
    };
  });
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [COLLAPSE_DISTANCE * 0.55, COLLAPSE_DISTANCE], [0, 1], Extrapolation.CLAMP),
  }));

  return (
    <View style={styles.screen}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        style={Platform.OS === 'web' ? (webScrollHide as object) : undefined}>
        <View style={[styles.hero, { height: HERO_HEIGHT + top }]}>
          <Animated.View style={[styles.stage, stageStyle]} />
          <View style={[styles.heroInner, { paddingTop: top + BAR_HEIGHT + space.lg }]}>
            <Animated.View style={[styles.heroText, titleStyle]}>
              <Text role="heading" style={styles.headline}>
                מוצאים מורה פרטי
              </Text>
              <Text style={styles.subline}>רואים מועדים פנויים וקובעים שיעור בכמה הקשות.</Text>
            </Animated.View>
            <Animated.View style={[styles.pillRow, pillStyle]} pointerEvents={collapsed ? 'none' : 'auto'}>
              <SummaryPill query={query} today={today} onPress={openSheet} />
              <FilterButton count={activeCount} onPress={openSheet} />
            </Animated.View>
          </View>
        </View>

        <View style={styles.body}>
          <View style={styles.column}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>
              <Segmented
                label="תחום"
                size="compact"
                options={DOMAIN_SEGMENTS}
                value={query.domain ?? 'all'}
                onChange={(v) => {
                  const next = v === 'all' ? undefined : v;
                  setQuery((q) => (q.domain === next ? q : withDomain(q, next)));
                }}
              />
              <View style={styles.divider} />
              {today ? (
                <Chip
                  label={query.day ? dayLabel(query.day, today) : 'היום'}
                  selected={!!query.day}
                  onPress={() => set('day', query.day ? undefined : today)}
                />
              ) : null}
              {quickSubjects(query).map((s) => (
                <Chip
                  key={s}
                  label={s}
                  selected={query.subject === s}
                  onPress={() => set('subject', query.subject === s ? undefined : s)}
                />
              ))}
            </ScrollView>
            {applied.length > 0 || activeCount > 1 ? (
              <View style={styles.appliedRow}>
                {applied.map((a) => (
                  <AppliedChip key={a.key} label={a.label} onRemove={a.clear} />
                ))}
                {activeCount > 1 ? (
                  <Pressable accessibilityRole="button" onPress={clearAll} style={styles.clearAll}>
                    <Text style={styles.clearAllLabel}>ניקוי הכל</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <View style={styles.results}>
              {error ? <ErrorState message={error} onRetry={retry} /> : null}
              {!tutors && !error
                ? Array.from({ length: SKELETON_CARDS }, (_, i) => <TutorCardSkeleton key={i} />)
                : null}
              {tutors?.length === 0 ? (
                <EmptyState
                  title="לא נמצאו מורים מתאימים."
                  hint={activeCount > 0 ? 'אפשר להרחיב את הסינון ולנסות שוב.' : undefined}
                  action={activeCount > 0 ? { title: 'ניקוי הסינון', onPress: clearAll } : undefined}
                />
              ) : null}
              {tutors?.length ? <Text style={ui.muted}>נמצאו {tutors.length} מורים</Text> : null}
              {tutors?.map((t, i) => (
                <TutorCard key={t.id} tutor={t} index={i} />
              ))}
            </View>
          </View>
        </View>
      </Animated.ScrollView>

      <View style={[styles.bar, { paddingTop: top, height: top + BAR_HEIGHT }]}>
        <Animated.View style={[StyleSheet.absoluteFill, barStyle]} pointerEvents="none">
          <Glass tone="deep" style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={styles.barRow}>
          <View style={styles.brand}>
            <Image source={logo} style={styles.logo} accessibilityIgnoresInvertColors />
            <Text style={styles.wordmark}>מפגש</Text>
          </View>
          <View style={styles.barActions}>
            <Animated.View style={barStyle} pointerEvents={collapsed ? 'auto' : 'none'}>
              <FilterButton count={activeCount} onPress={openSheet} onBrand />
            </Animated.View>
            {session ? <MyLessonsButton /> : null}
            <NavMenu />
          </View>
        </View>
      </View>

      <FilterSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        query={query}
        onChange={setQuery}
        today={today}
        count={tutors?.length ?? null}
        failed={!!error}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  hero: { overflow: 'hidden', backgroundColor: colors.brandDeep },
  stage: { ...StyleSheet.absoluteFill, backgroundColor: colors.brandDeep, backgroundImage: heroGradient },
  heroInner: {
    paddingHorizontal: space.lg,
    gap: space.lg,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  heroText: { gap: space.xs, paddingHorizontal: space.sm, transformOrigin: 'right top' },
  headline: { ...type.display, color: colors.onPrimary },
  subline: { ...type.body, color: colors.onBrandMuted },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pill: {
    flex: 1,
    minHeight: 60,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    boxShadow: shadow.lifted,
  },
  lens: { width: 18, height: 18 },
  lensRing: { width: 13, height: 13, borderRadius: 7, borderWidth: 2, borderColor: colors.text },
  lensHandle: {
    position: 'absolute',
    width: 2,
    height: 7,
    borderRadius: 1,
    backgroundColor: colors.text,
    left: 13,
    top: 10,
    transform: [{ rotate: '-45deg' }],
  },
  pillText: { flex: 1, alignItems: 'flex-start' },
  pillWhat: { ...type.label, fontWeight: fonts.bold, color: colors.text, alignSelf: 'stretch' },
  pillRest: { ...type.caption, fontSize: 13, color: colors.muted, alignSelf: 'stretch' },
  round: { borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  roundOnPill: { width: 60, height: 60, backgroundColor: colors.background, boxShadow: shadow.lifted },
  roundOnBrand: {
    width: 44,
    height: 44,
    backgroundColor: colors.onBrandFill,
    borderWidth: 1,
    borderColor: colors.onBrandBorder,
  },
  sliders: { gap: 4, alignItems: 'center' },
  slider: { height: 2, borderRadius: 1 },
  count: {
    position: 'absolute',
    top: 4,
    end: 4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countOnBrand: { top: -4, end: -4, borderColor: colors.brandDeep },
  countText: { ...type.caption, fontSize: 11, lineHeight: 14, fontWeight: fonts.bold, color: colors.onPrimary },
  calendar: {
    width: 18,
    height: 16,
    borderRadius: 4,
    borderWidth: 2,
    borderTopWidth: 5,
    borderColor: colors.onPrimary,
  },
  calendarRings: {
    position: 'absolute',
    top: -9,
    left: 1,
    right: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  calendarRing: { width: 2, height: 5, borderRadius: 1, backgroundColor: colors.onPrimary },
  body: {
    marginTop: -radius.xl,
    paddingTop: space.lg + 4,
    paddingBottom: space.xxl,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.background,
  },
  column: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.md },
  quickRow: { gap: space.sm, paddingHorizontal: space.lg, alignItems: 'center' },
  divider: { width: 1, height: 24, backgroundColor: colors.border, marginHorizontal: space.xs },
  appliedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  applied: {
    minHeight: 32,
    paddingStart: space.md,
    paddingEnd: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryTint,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  appliedPressed: { opacity: 0.7 },
  appliedLabel: { ...type.caption, fontSize: 13, lineHeight: 18, fontWeight: fonts.medium, color: colors.primary },
  appliedX: { ...type.caption, fontSize: 10, lineHeight: 14, color: colors.primary },
  clearAll: { minHeight: 32, justifyContent: 'center', paddingHorizontal: space.xs },
  clearAllLabel: {
    ...type.caption,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: fonts.medium,
    color: colors.muted,
    textDecorationLine: 'underline',
  },
  results: { paddingHorizontal: space.lg, gap: space.md, marginTop: space.xs },
  bar: { position: 'absolute', top: 0, left: 0, right: 0 },
  barRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  logo: { width: 30, height: 30 },
  wordmark: { ...type.heading, fontSize: 22, lineHeight: 28, color: colors.onPrimary },
  barActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});

// Link asChild merges styles by object spread, so the child needs a flat style.
const roundOnBrandStyle = StyleSheet.flatten([styles.round, styles.roundOnBrand]);
