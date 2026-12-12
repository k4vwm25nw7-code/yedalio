import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  runOnUI,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Avatar } from '@/components/Avatar';
import { Badge } from '@/components/Badge';
import { BottomSheet } from '@/components/BottomSheet';
import { Chip } from '@/components/Chip';
import { clearExpandOrigin, flightBetween, peekExpandOrigin, rectOf } from '@/components/expand';
import { Glass } from '@/components/Glass';
import {
  COLLAPSE_DISTANCE,
  COLLAPSED_TITLE_SCALE,
  crossfade,
  expand,
  PARALLAX,
  quick,
} from '@/components/motion';
import { NavMenu } from '@/components/NavMenu';
import { PressableScale } from '@/components/PressableScale';
import { ReviewList } from '@/components/ReviewList';
import { SlotPicker } from '@/components/SlotPicker';
import { EmptyState, LoadingState } from '@/components/States';
import { modeLabel } from '@/components/TutorCard';
import { colors, fonts, heroGradient, radius, shadow, space, type, ui } from '@/components/theme';
import { getCalendar, getTutor, listReviews, type Calendar, type Review } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { tutorShareUrl, type Tutor } from '@/lib/domain';

const HERO_HEIGHT = 272;
const HERO_AVATAR = 104;
const BAR_HEIGHT = 56;
const CTA_BAR = 56 + space.md * 2;
const webScrollHide = { scrollbarWidth: 'none' };

function animateExpandIn(progress: SharedValue<number>, reduce: boolean) {
  'worklet';
  progress.value = reduce ? withTiming(1, crossfade) : withSpring(1, expand);
}

function animateExpandOut(progress: SharedValue<number>, reduce: boolean, onDone: () => void) {
  'worklet';
  const done = (finished?: boolean) => {
    'worklet';
    if (finished) scheduleOnRN(onDone);
  };
  progress.value = reduce ? withTiming(0, crossfade, done) : withSpring(0, expand, done);
}

function heroSubjectLabels(subjects: string[]): string[] {
  if (subjects.length <= 3) return subjects;
  return [...subjects.slice(0, 3), `+${subjects.length - 3}`];
}

function HeroSubjects({ subjects }: { subjects: string[] }) {
  const labels = heroSubjectLabels(subjects);
  if (labels.length === 0) return null;
  return (
    <View style={styles.heroChipRow}>
      {labels.map((label) => (
        <Badge key={label} label={label} tone="onBrand" clip={false} />
      ))}
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailValue}>{value}</Text>
      <Text style={styles.detailLabel}>{label}</Text>
    </View>
  );
}

function ProfileDetails({ tutor }: { tutor: Tutor }) {
  const mode = modeLabel(tutor);
  const levels = tutor.levels.join(' · ');
  const regions =
    tutor.regions.length === 0
      ? ''
      : tutor.regions.length === 1
        ? tutor.regions[0]
        : `${tutor.regions[0]} · +${tutor.regions.length - 1}`;
  const rows = [
    { label: 'רמות', value: levels },
    { label: 'אזורים', value: regions },
    { label: 'אופן לימוד', value: mode },
  ].filter((r) => r.value);
  if (rows.length === 0) return null;
  return (
    <View style={styles.detailsCard}>
      <Text style={styles.sectionHeading}>פרטים</Text>
      {rows.map((row, i) => (
        <View key={row.label}>
          {i > 0 ? <View style={styles.hairline} /> : null}
          <DetailRow label={row.label} value={row.value} />
        </View>
      ))}
    </View>
  );
}

export default function TutorProfileScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  return <TutorProfile key={`${userId ?? ''}:${id ?? ''}`} id={id} />;
}

function BookingHint() {
  const { session, role, roleLoading, loading } = useAuth();
  if (loading || roleLoading) return null;
  if (!session) return <Text style={ui.muted}>כדי להזמין שיעור יש להתחבר.</Text>;
  if (role !== 'student') return <Text style={ui.muted}>הזמנת שיעורים זמינה לחשבונות תלמיד בלבד.</Text>;
  return null;
}

function CopyLink({ tutorId }: { tutorId: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  async function copy() {
    const url = tutorShareUrl(window.location.origin, process.env.EXPO_BASE_URL ?? '', tutorId);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <View style={styles.copy}>
      <PressableScale accessibilityRole="button" onPress={copy} style={styles.copyButton}>
        <Text style={styles.copyLabel}>העתקת קישור לעמוד</Text>
      </PressableScale>
      {copied === true ? <Text style={ui.success}>הקישור הועתק</Text> : null}
      {copied === false ? <Text style={ui.error}>ההעתקה נכשלה</Text> : null}
    </View>
  );
}

type Loaded = { tutor: Tutor; calendar: Calendar; reviews: Review[] };

function TutorProfile({ id }: { id?: string }) {
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [typeId, setTypeId] = useState<string | null>(null);

  const expandOrigin = useMemo(() => (id ? peekExpandOrigin(id) : null), [id]);
  const reduce = useReducedMotion();
  const hasExpand = expandOrigin !== null;
  const expandProgress = useSharedValue(hasExpand ? 0 : 1);
  const nameAvDx = useSharedValue(0);
  const nameAvDy = useSharedValue(0);
  const nameScale = useSharedValue(1);
  const avatarDx = useSharedValue(0);
  const avatarDy = useSharedValue(0);
  const avatarScale = useSharedValue(1);

  const avatarRef = useRef<ComponentRef<typeof View>>(null);
  const nameRef = useRef<ComponentRef<typeof Text>>(null);
  const heroLaidOut = useRef(false);
  const layoutPending = useRef({ avatar: false, name: false });
  const flightReady = useSharedValue(hasExpand ? 0 : 1);

  const { top, bottom } = useSafeAreaInsets();
  const scrollY = useSharedValue(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const tutor = id ? await getTutor(id) : null;
      if (!tutor) return null;
      const [calendar, reviews] = await Promise.all([getCalendar(tutor.id), listReviews(tutor.id)]);
      return { tutor, calendar, reviews };
    })().then(
      (loaded) => active && setData(loaded),
      () => active && setData(null),
    );
    return () => {
      active = false;
    };
  }, [id]);

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const finishBack = useCallback(() => {
    clearExpandOrigin();
    router.back();
  }, []);

  function onHeroPieceLayout(part: 'avatar' | 'name') {
    layoutPending.current[part] = true;
    tryExpand();
  }

  function tryExpand() {
    if (!expandOrigin || heroLaidOut.current) return;
    if (!layoutPending.current.avatar || !layoutPending.current.name) return;
    const avatarRect = rectOf(avatarRef.current);
    const nameRect = rectOf(nameRef.current);
    if (!avatarRect || !nameRect) return;
    heroLaidOut.current = true;
    const av = flightBetween(expandOrigin.avatar, avatarRect);
    const nm = flightBetween(expandOrigin.name, nameRect);
    avatarDx.value = av.dx;
    avatarDy.value = av.dy;
    avatarScale.value = av.scale;
    nameAvDx.value = nm.dx;
    nameAvDy.value = nm.dy;
    nameScale.value = nm.scale;
    flightReady.value = reduce ? 1 : withTiming(1, quick);
    runOnUI(animateExpandIn)(expandProgress, reduce);
  }

  const stageStyle = useAnimatedStyle(() => {
    const y = scrollY.value;
    const backdropOpacity = reduce
      ? expandProgress.value
      : interpolate(expandProgress.value, [0, 1], [0, 1], Extrapolation.CLAMP);
    if (reduce) return { opacity: backdropOpacity };
    return {
      opacity: backdropOpacity,
      transform: [{ translateY: y > 0 ? y * PARALLAX : y / 2 }],
    };
  });
  const heroMountStyle = useAnimatedStyle(() => ({
    opacity: flightReady.value,
  }));
  const heroTitleStyle = useAnimatedStyle(() => {
    const y = Math.max(scrollY.value, 0);
    const opacity = interpolate(y, [0, COLLAPSE_DISTANCE * 0.85], [1, 0], Extrapolation.CLAMP);
    if (reduce) return { opacity };
    return {
      opacity,
      transform: [
        { translateY: y * PARALLAX * 0.5 },
        { scale: interpolate(y, [0, COLLAPSE_DISTANCE], [1, COLLAPSED_TITLE_SCALE], Extrapolation.CLAMP) },
      ],
    };
  });
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [COLLAPSE_DISTANCE * 0.5, COLLAPSE_DISTANCE], [0, 1], Extrapolation.CLAMP),
  }));
  const compactNameStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [COLLAPSE_DISTANCE * 0.55, COLLAPSE_DISTANCE], [0, 1], Extrapolation.CLAMP),
  }));

  const avatarFlight = useAnimatedStyle(() => {
    const p = expandProgress.value;
    if (reduce) return { opacity: p };
    return {
      transform: [
        { translateX: avatarDx.value * (1 - p) },
        { translateY: avatarDy.value * (1 - p) },
        { scale: avatarScale.value + (1 - avatarScale.value) * p },
      ],
    };
  });
  const nameFlight = useAnimatedStyle(() => {
    const p = expandProgress.value;
    if (reduce) return { opacity: p };
    return {
      transform: [
        { translateX: nameAvDx.value * (1 - p) },
        { translateY: nameAvDy.value * (1 - p) },
        { scale: nameScale.value + (1 - nameScale.value) * p },
      ],
    };
  });
  const bodyFade = useAnimatedStyle(() => ({
    opacity: reduce
      ? expandProgress.value
      : interpolate(expandProgress.value, [0, 0.45, 1], [0, 0, 1], Extrapolation.CLAMP),
  }));

  function goBack() {
    if (hasExpand) {
      runOnUI(animateExpandOut)(expandProgress, reduce, finishBack);
      return;
    }
    finishBack();
  }

  if (data === null) {
    return (
      <View style={styles.screen}>
        <View style={[styles.topBar, { paddingTop: top, height: top + BAR_HEIGHT }]}>
          <PressableScale accessibilityRole="button" accessibilityLabel="חזרה" onPress={() => router.back()} style={styles.back}>
            <Text style={styles.backGlyph}>›</Text>
          </PressableScale>
          <NavMenu />
        </View>
        <View style={[ui.screen, { paddingTop: top + BAR_HEIGHT }]}>
          <EmptyState title="המורה לא נמצא/ה." />
        </View>
      </View>
    );
  }
  if (data === undefined) return <LoadingState />;

  const { tutor, calendar, reviews } = data;
  const lessonType = calendar.lessonTypes.find((t) => t.id === typeId) ?? calendar.lessonTypes[0];
  const canBook = tutor.status === 'approved' && lessonType;
  const priceLabel = tutor.price_ils !== null ? `₪${tutor.price_ils}` : null;

  return (
    <View style={styles.screen}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        style={Platform.OS === 'web' ? (webScrollHide as object) : undefined}
        contentContainerStyle={{ paddingBottom: bottom + CTA_BAR + space.xxl }}>
        <View style={[styles.hero, { height: HERO_HEIGHT + top }]}>
          <Animated.View style={[styles.stage, stageStyle]} />
          <Animated.View
            style={[
              styles.heroInner,
              { paddingTop: top + BAR_HEIGHT + space.md, paddingBottom: radius.xl + space.md },
              heroTitleStyle,
              heroMountStyle,
            ]}>
            <Animated.View style={avatarFlight}>
              <View ref={avatarRef} onLayout={() => onHeroPieceLayout('avatar')}>
                <Avatar tutor={tutor} size={HERO_AVATAR} />
              </View>
            </Animated.View>
            <Animated.Text
              ref={nameRef}
              role="heading"
              style={[styles.heroName, nameFlight]}
              onLayout={() => onHeroPieceLayout('name')}>
              {tutor.display_name}
            </Animated.Text>
            <HeroSubjects subjects={tutor.subjects} />
          </Animated.View>
        </View>

        <Animated.View style={[styles.body, bodyFade]}>
          {tutor.bio ? (
            <View style={styles.about}>
              <Text style={styles.sectionHeading}>אודות</Text>
              <Text style={styles.bioText}>{tutor.bio}</Text>
            </View>
          ) : null}
          <ProfileDetails tutor={tutor} />
          <CopyLink tutorId={tutor.id} />
          {tutor.status !== 'approved' ? (
            <Text style={ui.muted}>הפרופיל ממתין לאישור מנהל ואינו מוצג לציבור.</Text>
          ) : null}
          <ReviewList reviews={reviews} />
        </Animated.View>
      </Animated.ScrollView>

      <View style={[styles.topBar, { paddingTop: top, height: top + BAR_HEIGHT }]} pointerEvents="box-none">
        <Animated.View style={[StyleSheet.absoluteFill, barStyle]} pointerEvents="none">
          <Glass tone="deep" style={StyleSheet.absoluteFill} />
        </Animated.View>
        <View style={styles.barRow}>
          <PressableScale accessibilityRole="button" accessibilityLabel="חזרה" onPress={goBack} style={styles.back}>
            <Text style={styles.backGlyph}>›</Text>
          </PressableScale>
          <Animated.Text style={[styles.compactName, compactNameStyle]} numberOfLines={1}>
            {tutor.display_name}
          </Animated.Text>
          <NavMenu />
        </View>
      </View>

      {canBook && priceLabel ? (
        <View style={[styles.cta, { paddingBottom: bottom + space.md }]}>
          <Glass tone="light" style={StyleSheet.absoluteFill} />
          <PressableScale accessibilityRole="button" onPress={() => setBookingOpen(true)} style={styles.ctaButton}>
            <View>
              <Text style={styles.ctaTitle}>הזמנת שיעור</Text>
              <Text style={styles.ctaSub}>בחירת סוג שיעור ומועד</Text>
            </View>
            <View style={styles.ctaPriceCol}>
              <Text style={styles.ctaPriceCaption}>החל מ-</Text>
              <Text style={styles.ctaPrice}>{priceLabel}</Text>
            </View>
          </PressableScale>
        </View>
      ) : null}

      <BottomSheet open={bookingOpen} onClose={() => setBookingOpen(false)} title="בחירת מועד">
        {!lessonType ? (
          <EmptyState title="המורה עדיין לא הגדיר/ה סוגי שיעורים." />
        ) : (
          <>
            <View style={ui.row}>
              {calendar.lessonTypes.map((t) => (
                <Chip
                  key={t.id}
                  label={`${t.name} · ${t.minutes} דק׳ · ₪${t.price_ils}`}
                  selected={t.id === lessonType.id}
                  onPress={() => setTypeId(t.id)}
                />
              ))}
            </View>
            <BookingHint />
            <SlotPicker
              tutorId={tutor.id}
              settings={tutor}
              lessonType={lessonType}
              rules={calendar.rules}
              timeOff={calendar.timeOff}
              onSelect={(start) => {
                setBookingOpen(false);
                router.push({ pathname: '/book', params: { type: lessonType.id, start } });
              }}
            />
            <Text style={ui.muted}>
              {tutor.auto_confirm ? 'השיעור נקבע מיד עם ההזמנה.' : 'המורה מאשר/ת כל הזמנה.'} ביטול עד{' '}
              {tutor.cancel_window_hours} שעות לפני השיעור. פרטי התשלום ויצירת הקשר יוצגו לאחר אישור השיעור.
            </Text>
          </>
        )}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  hero: { overflow: 'hidden', backgroundColor: colors.brandDeep },
  stage: { ...StyleSheet.absoluteFill, backgroundColor: colors.brandDeep, backgroundImage: heroGradient },
  heroInner: { alignItems: 'center', paddingHorizontal: space.lg, gap: space.sm, transformOrigin: 'center top' },
  heroName: { ...type.title, color: colors.onPrimary, textAlign: 'center' },
  heroChipRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    justifyContent: 'center',
    gap: space.sm,
    maxWidth: '100%',
    marginTop: space.xs,
  },
  body: {
    ...ui.screen,
    marginTop: -radius.xl,
    paddingTop: space.xl,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.background,
    gap: space.xl,
    minHeight: 480,
  },
  about: { gap: space.sm },
  sectionHeading: { ...type.label, color: colors.muted },
  bioText: { ...type.body, color: colors.text },
  detailsCard: { ...ui.card, gap: 0, paddingVertical: space.md },
  hairline: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: space.lg },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
  },
  detailLabel: { ...type.caption, color: colors.muted, flexShrink: 0 },
  detailValue: { ...type.small, color: colors.text, flex: 1, textAlign: 'left' },
  copy: { gap: space.xs, alignItems: 'flex-start' },
  copyButton: { paddingVertical: space.xs },
  copyLabel: { ...type.small, color: colors.primary, fontWeight: fonts.medium },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0 },
  barRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    gap: space.sm,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.onBrandFill,
    borderWidth: 1,
    borderColor: colors.onBrandBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backGlyph: { fontFamily: fonts.family, fontSize: 22, lineHeight: 26, color: colors.onPrimary, fontWeight: fonts.bold },
  compactName: { ...type.label, flex: 1, color: colors.onPrimary, textAlign: 'center', opacity: 0 },
  cta: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    boxShadow: shadow.float,
  },
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.xl,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 640,
    alignSelf: 'center',
    width: '100%',
    boxShadow: shadow.lifted,
  },
  ctaTitle: { ...type.heading, color: colors.text },
  ctaSub: { ...type.caption, color: colors.muted },
  ctaPriceCol: { alignItems: 'flex-end' },
  ctaPriceCaption: { ...type.caption, color: colors.muted },
  ctaPrice: { ...type.price, color: colors.text },
});