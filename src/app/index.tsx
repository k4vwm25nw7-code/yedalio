import { useEffect, useMemo, useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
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

import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { Glass } from '@/components/Glass';
import { COLLAPSE_DISTANCE, COLLAPSED_TITLE_SCALE, PARALLAX } from '@/components/motion';
import { NavMenu } from '@/components/NavMenu';
import { PressableScale } from '@/components/PressableScale';
import { EmptyState, ErrorState } from '@/components/States';
import { TutorCard, TutorCardSkeleton } from '@/components/TutorCard';
import { colors, fonts, heroGradient, radius, space, type, ui } from '@/components/theme';
import { availableOn, listApprovedTutors } from '@/lib/api';
import {
  addDays,
  DOMAINS,
  LEVELS,
  levelsOf,
  MUSIC_LEVELS,
  MUSIC_SUBJECTS,
  parseMaxPrice,
  REGIONS,
  SUBJECTS,
  subjectsOf,
  type Domain,
  type Tutor,
  type TutorFilters,
} from '@/lib/domain';
import { formatDayLabel, formatShortDay } from '@/lib/format';
import { useToday } from '@/lib/useToday';

const logo = require('@/assets/images/logo.png');

const asOptions = (list: readonly string[]) => list.map((v) => ({ value: v, label: v }));
const DOMAIN_OPTIONS = [
  { value: 'all', label: 'הכל' },
  { value: 'academic', label: DOMAINS.academic },
  { value: 'music', label: DOMAINS.music },
] as const;
const MODES = [
  { value: 'online', label: 'אונליין' },
  { value: 'in_person', label: 'פרונטלי' },
] as const;

const DATE_CHIPS = 7;
const HERO_HEIGHT = 260;
const BAR_HEIGHT = 60;
const SKELETON_CARDS = 4;
const webScrollHide = { scrollbarWidth: 'none' };

type Query = TutorFilters & { day?: string };

// "היום", "מחר", then "יום שלישי 14/1"-style labels.
function dayOptions(today: string) {
  return Array.from({ length: DATE_CHIPS }, (_, i) => {
    const day = addDays(today, i);
    const label = i === 0 ? `היום ${formatShortDay(day)}` : i === 1 ? `מחר ${formatShortDay(day)}` : formatDayLabel(day);
    return { value: day, label };
  });
}

function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | undefined;
  onChange: (v: T | undefined) => void;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupLabel}>{label}</Text>
      <View style={styles.wrap}>
        {options.map((o) => (
          <Chip
            key={o.value}
            label={o.label}
            selected={value === o.value}
            onPress={() => onChange(value === o.value ? undefined : o.value)}
          />
        ))}
      </View>
    </View>
  );
}

// "סינון" with a sliders glyph and the number of active filters.
function FilterButton({ count, onPress, onBrand }: { count: number; onPress: () => void; onBrand?: boolean }) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `סינון, ${count} פעילים` : 'סינון'}
      onPress={onPress}
      style={[styles.filterButton, onBrand && styles.filterButtonOnBrand]}>
      <View style={styles.sliders}>
        <View style={[styles.slider, { width: 14 }]} />
        <View style={[styles.slider, { width: 10 }]} />
        <View style={[styles.slider, { width: 6 }]} />
      </View>
      <Text style={styles.filterLabel}>סינון</Text>
      {count > 0 ? (
        <View style={styles.count}>
          <Text style={styles.countText}>{count}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

export default function Browse() {
  const [filters, setFilters] = useState<TutorFilters>({});
  const [day, setDay] = useState<string | undefined>(undefined);
  // Dates depend on the current day, so they appear only after hydration.
  const today = useToday();
  const [maxPrice, setMaxPrice] = useState('');
  const price = parseMaxPrice(maxPrice);
  const query = useMemo<Query>(() => ({ ...filters, maxPrice: price, day }), [filters, price, day]);
  // Results are tagged with the query they answer; anything else counts as loading.
  const [result, setResult] = useState<{ query: Query; tutors?: Tutor[] } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);

  const current = result?.query === query ? result : null;
  const tutors = current?.tutors ?? null;
  const error = current && !tutors ? 'לא הצלחנו לטעון את רשימת המורים' : null;

  // Refetches when the filters change (price after a short pause in typing)
  // or on retry; a superseded request's result is discarded.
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

  const set = <K extends keyof TutorFilters>(key: K) => (v: TutorFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: v }));
  const activeCount = [filters.domain, filters.region, filters.level, filters.subject, filters.mode, day, price].filter(
    (v) => v !== undefined,
  ).length;
  const clearAll = () => {
    setFilters({});
    setDay(undefined);
    setMaxPrice('');
  };
  const retry = () => {
    setResult(null);
    setAttempt((n) => n + 1);
  };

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
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [COLLAPSE_DISTANCE * 0.55, COLLAPSE_DISTANCE], [0, 1], Extrapolation.CLAMP),
  }));

  // "הכל" is no domain. A subject or level outside the new domain is cleared.
  const setDomain = (next: Domain | undefined) =>
    setFilters((f) => ({
      ...f,
      domain: next,
      subject: !next || (f.subject !== undefined && subjectsOf(next).some((s) => s === f.subject)) ? f.subject : undefined,
      level: !next || (f.level !== undefined && levelsOf(next).some((l) => l === f.level)) ? f.level : undefined,
    }));

  const subjectList = filters.domain ? subjectsOf(filters.domain) : [...SUBJECTS, ...MUSIC_SUBJECTS];
  const levelList = filters.domain ? levelsOf(filters.domain) : [...LEVELS, ...MUSIC_LEVELS];

  return (
    <View style={styles.screen}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        style={Platform.OS === 'web' ? (webScrollHide as object) : undefined}>
        <View style={[styles.hero, { height: HERO_HEIGHT + top }]}>
          <Animated.View style={[styles.stage, stageStyle]} />
          <Animated.View style={[styles.heroText, { paddingTop: top + BAR_HEIGHT + space.lg }, titleStyle]}>
            <Text role="heading" style={styles.headline}>
              מוצאים מורה פרטי
            </Text>
            <Text style={styles.subline}>בוחרים מורה, רואים מועדים פנויים וקובעים שיעור בכמה הקשות.</Text>
          </Animated.View>
        </View>

        <View style={styles.body}>
          <View style={styles.column}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>
              <FilterButton count={activeCount} onPress={() => setSheetOpen(true)} />
              {subjectList.map((s) => (
                <Chip
                  key={s}
                  label={s}
                  selected={filters.subject === s}
                  onPress={() => set('subject')(filters.subject === s ? undefined : s)}
                />
              ))}
            </ScrollView>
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
              <FilterButton count={activeCount} onPress={() => setSheetOpen(true)} onBrand />
            </Animated.View>
            <NavMenu />
          </View>
        </View>
      </View>

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="סינון"
        footer={
          <View style={styles.footer}>
            <Button title="ניקוי הכל" variant="ghost" onPress={clearAll} disabled={activeCount === 0} />
            <View style={styles.footerMain}>
              <Button
                title={tutors ? `הצגת ${tutors.length} מורים` : 'הצגת תוצאות'}
                onPress={() => setSheetOpen(false)}
              />
            </View>
          </View>
        }>
        <ChipGroup
          label="תחום"
          options={DOMAIN_OPTIONS}
          value={filters.domain ?? 'all'}
          onChange={(v) => setDomain(v === 'academic' || v === 'music' ? v : undefined)}
        />
        <ChipGroup label="אזור" options={asOptions(REGIONS)} value={filters.region} onChange={set('region')} />
        <ChipGroup label="שלב" options={asOptions(levelList)} value={filters.level} onChange={set('level')} />
        <ChipGroup label="מקצוע" options={asOptions(subjectList)} value={filters.subject} onChange={set('subject')} />
        <ChipGroup label="אופן הלימוד" options={MODES} value={filters.mode} onChange={set('mode')} />
        {today ? <ChipGroup label="פנוי בתאריך" options={dayOptions(today)} value={day} onChange={setDay} /> : null}
        <Field
          label="מחיר מקסימלי לשיעור (₪)"
          value={maxPrice}
          onChangeText={setMaxPrice}
          inputMode="numeric"
          placeholder="ללא הגבלה"
        />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  hero: { overflow: 'hidden', backgroundColor: colors.brandDeep },
  stage: { ...StyleSheet.absoluteFill, backgroundColor: colors.brandDeep, backgroundImage: heroGradient },
  heroText: {
    paddingHorizontal: space.xl,
    gap: space.sm,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    transformOrigin: 'right top',
  },
  headline: { ...type.display, color: colors.onPrimary },
  subline: { ...type.body, color: colors.onBrandMuted, maxWidth: 340 },
  body: {
    marginTop: -radius.xl,
    paddingTop: space.lg + 4,
    paddingBottom: space.xxl,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.background,
  },
  column: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.lg },
  quickRow: { gap: space.sm, paddingHorizontal: space.lg, alignItems: 'center' },
  results: { paddingHorizontal: space.lg, gap: space.md },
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
  filterButton: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.brandDeep,
  },
  filterButtonOnBrand: {
    minHeight: 44,
    backgroundColor: colors.onBrandFill,
    borderWidth: 1,
    borderColor: colors.onBrandBorder,
  },
  sliders: { gap: 3, alignItems: 'center' },
  slider: { height: 2, borderRadius: 1, backgroundColor: colors.onPrimary },
  filterLabel: { ...type.label, color: colors.onPrimary },
  count: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { ...type.caption, fontWeight: fonts.bold, color: colors.brandDeep },
  group: { gap: space.sm },
  groupLabel: { ...type.label, color: colors.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  footerMain: { flex: 1 },
});
