import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Platform, StyleSheet, Text, View } from 'react-native';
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
import { ContactBlock } from '@/components/ContactBlock';
import {
  clearExpandOrigin,
  flightAvatar,
  flightName,
  isRealRect,
  peekExpandOrigin,
  rectOf,
  type Flight,
  type Rect,
} from '@/components/expand';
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
import { Skeleton, useShimmer } from '@/components/Skeleton';
import { EmptyState } from '@/components/States';
import { modeLabel } from '@/components/TutorCard';
import { colors, fonts, heroGradient, radius, shadow, space, type, ui } from '@/components/theme';
import { getCalendar, getTutor, listReviews, type Calendar, type Review } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { tutorShareUrl, type Tutor } from '@/lib/domain';

const HERO_HEIGHT = 272;
const HERO_AVATAR = 104;
const HERO_NAME_HEIGHT = 34; // lineHeight of type.title
const BAR_HEIGHT = 56;
const CTA_BAR = 56 + space.md * 2;
const webScrollHide = { scrollbarWidth: 'none' };

function estimateHeroDest(topInset: number, width: number, nameWidth: number): { avatar: Rect; name: Rect } {
  const centerX = width / 2;
  const avatarTop = topInset + BAR_HEIGHT + space.md;
  const avatar: Rect = {
    x: centerX - HERO_AVATAR / 2,
    y: avatarTop,
    width: HERO_AVATAR,
    height: HERO_AVATAR,
  };
  const nameTop = avatarTop + HERO_AVATAR + space.sm;
  const nw = Math.min(Math.max(nameWidth, 48), width - space.lg * 2);
  const name: Rect = {
    x: centerX - nw / 2,
    y: nameTop,
    width: nw,
    height: HERO_NAME_HEIGHT,
  };
  return { avatar, name };
}

function applyFlight(
  flight: Flight,
  target: {
    dx: SharedValue<number>;
    dy: SharedValue<number>;
    scale: SharedValue<number>;
  },
) {
  target.dx.value = flight.dx;
  target.dy.value = flight.dy;
  target.scale.value = flight.scale;
}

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
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function ProfileDetails({ tutor }: { tutor: Tutor }) {
  const mode = modeLabel(tutor);
  const levels = tutor.levels.join(', ');
  const regions = tutor.regions.join(', ');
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

function HeroSkeleton({ shimmer, topInset }: { shimmer: SharedValue<number>; topInset: number }) {
  return (
    <View
      style={[
        styles.heroInner,
        { paddingTop: topInset + BAR_HEIGHT + space.md, paddingBottom: radius.xl + space.md },
      ]}>
      <Skeleton shimmer={shimmer} onBrand style={styles.heroSkeletonAvatar} />
      <Skeleton shimmer={shimmer} onBrand style={styles.heroSkeletonName} />
      <View style={styles.heroChipRow}>
        <Skeleton shimmer={shimmer} onBrand style={styles.heroSkeletonChip} />
        <Skeleton shimmer={shimmer} onBrand style={styles.heroSkeletonChip} />
      </View>
      <Skeleton shimmer={shimmer} onBrand style={styles.heroSkeletonPrice} />
    </View>
  );
}

function ProfileBodySkeleton({ shimmer }: { shimmer: SharedValue<number> }) {
  return (
    <>
      <View style={styles.about}>
        <Skeleton shimmer={shimmer} style={styles.skeletonSectionTitle} />
        <Skeleton shimmer={shimmer} style={styles.skeletonBioLine} />
        <Skeleton shimmer={shimmer} style={styles.skeletonBioLineShort} />
      </View>
      <View style={styles.detailsCard}>
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <Skeleton shimmer={shimmer} style={styles.skeletonSectionTitle} />
        </View>
        {Array.from({ length: 3 }, (_, i) => (
          <View key={i}>
            {i > 0 ? <View style={styles.hairline} /> : null}
            <View style={styles.detailRow}>
              <Skeleton shimmer={shimmer} style={styles.skeletonDetailLabel} />
              <Skeleton shimmer={shimmer} style={styles.skeletonDetailValue} />
            </View>
          </View>
        ))}
      </View>
      <View style={{ gap: space.sm }}>
        <Skeleton shimmer={shimmer} style={styles.skeletonSectionTitle} />
        <Skeleton shimmer={shimmer} style={styles.skeletonReview} />
        <Skeleton shimmer={shimmer} style={styles.skeletonReview} />
      </View>
    </>
  );
}

function CtaSkeleton({ shimmer, bottomInset }: { shimmer: SharedValue<number>; bottomInset: number }) {
  return (
    <View style={[styles.cta, { paddingBottom: bottomInset + space.md }]} pointerEvents="none">
      <Glass tone="light" style={StyleSheet.absoluteFill} />
      <View style={[styles.ctaButton, styles.ctaSkeletonButton]}>
        <View style={styles.ctaSkeletonCopy}>
          <Skeleton shimmer={shimmer} style={styles.skeletonCtaTitle} />
          <Skeleton shimmer={shimmer} style={styles.skeletonCtaSub} />
        </View>
        <Skeleton shimmer={shimmer} style={styles.skeletonCtaPrice} />
      </View>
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

  const [expandOrigin] = useState(() => {
    if (!id) return null;
    const captured = peekExpandOrigin(id);
    clearExpandOrigin();
    return captured;
  });
  const reduce = useReducedMotion();
  const hasExpand = expandOrigin !== null;
  const { top, bottom } = useSafeAreaInsets();
  const shimmer = useShimmer();

  const initialFlight = useMemo(() => {
    if (!expandOrigin) return null;
    const dest = estimateHeroDest(top, Dimensions.get('window').width, expandOrigin.name.width);
    return {
      av: flightAvatar(expandOrigin.avatar, dest.avatar),
      nm: flightName(expandOrigin.name, dest.name),
    };
  }, [expandOrigin, top]);

  const expandProgress = useSharedValue(hasExpand ? 0 : 1);
  const stageReveal = useSharedValue(hasExpand ? 0 : 1);
  const nameAvDx = useSharedValue(initialFlight?.nm.dx ?? 0);
  const nameAvDy = useSharedValue(initialFlight?.nm.dy ?? 0);
  const nameScale = useSharedValue(initialFlight?.nm.scale ?? 1);
  const avatarDx = useSharedValue(initialFlight?.av.dx ?? 0);
  const avatarDy = useSharedValue(initialFlight?.av.dy ?? 0);
  const avatarScale = useSharedValue(initialFlight?.av.scale ?? 1);
  const fetchFade = useSharedValue(0);

  const avatarRef = useRef<ComponentRef<typeof View>>(null);
  const nameRef = useRef<ComponentRef<typeof View>>(null);
  const layoutSynced = useRef(!hasExpand);
  const expandStarted = useRef(!hasExpand);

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

  function trySyncHeroFlight(): boolean {
    if (!expandOrigin || layoutSynced.current) return false;
    const avatarRect = rectOf(avatarRef.current);
    const nameRect = rectOf(nameRef.current);
    if (!isRealRect(avatarRect) || !isRealRect(nameRect)) return false;
    layoutSynced.current = true;
    applyFlight(flightAvatar(expandOrigin.avatar, avatarRect), {
      dx: avatarDx,
      dy: avatarDy,
      scale: avatarScale,
    });
    applyFlight(flightName(expandOrigin.name, nameRect), {
      dx: nameAvDx,
      dy: nameAvDy,
      scale: nameScale,
    });
    return true;
  }

  function startExpandAnimation() {
    if (expandStarted.current) return;
    expandStarted.current = true;
    stageReveal.value = reduce ? 1 : withTiming(1, quick);
    runOnUI(animateExpandIn)(expandProgress, reduce);
  }

  useLayoutEffect(() => {
    if (!hasExpand || !expandOrigin) return;
    if (trySyncHeroFlight()) startExpandAnimation();
    // trySyncHeroFlight / startExpandAnimation read refs and shared values once per expand open.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional single-shot layout sync
  }, [hasExpand, expandOrigin, reduce, expandProgress, stageReveal, avatarDx, avatarDy, avatarScale, nameAvDx, nameAvDy, nameScale]);

  useLayoutEffect(() => {
    if (data !== undefined && data !== null) {
      fetchFade.value = reduce ? 1 : withTiming(1, crossfade);
    } else {
      fetchFade.value = 0;
    }
  }, [data, reduce, fetchFade]);

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const finishBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  function onHeroPieceLayout() {
    if (trySyncHeroFlight()) startExpandAnimation();
  }

  const stageStyle = useAnimatedStyle(() => {
    const y = scrollY.value;
    const backdropOpacity = stageReveal.value;
    if (reduce) return { opacity: backdropOpacity };
    return {
      opacity: backdropOpacity,
      transform: [{ translateY: y > 0 ? y * PARALLAX : y / 2 }],
    };
  });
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
      transformOrigin: p >= 1 ? 'center center' : 'right center',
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
  const loadedFade = useAnimatedStyle(() => ({ opacity: fetchFade.value }));
  const heroExtraFade = useAnimatedStyle(() => ({
    opacity: reduce
      ? expandProgress.value
      : interpolate(expandProgress.value, [0.25, 0.75], [0, 1], Extrapolation.CLAMP),
  }));

  function goBack() {
    if (hasExpand) {
      const scrolled = scrollY.value > 0;
      runOnUI(animateExpandOut)(expandProgress, reduce || scrolled, finishBack);
      return;
    }
    finishBack();
  }

  if (data === null) {
    return (
      <View style={styles.screen}>
        <View style={[styles.topBar, { paddingTop: top, height: top + BAR_HEIGHT }]}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="חזרה"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={styles.back}>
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

  const loading = data === undefined;
  const heroTutor = data?.tutor ?? expandOrigin?.tutor ?? null;
  const displayName = heroTutor?.display_name ?? '';
  const heroPriceLabel =
    heroTutor?.price_ils !== null && heroTutor?.price_ils !== undefined ? `₪${heroTutor.price_ils}` : null;

  const calendar = data?.calendar;
  const lessonType = calendar?.lessonTypes.find((t) => t.id === typeId) ?? calendar?.lessonTypes[0];
  const canBook = data ? data.tutor.status === 'approved' && !!lessonType : false;
  const priceLabel = data && data.tutor.price_ils !== null ? `₪${data.tutor.price_ils}` : null;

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
          {heroTutor ? (
            <View
              style={[
                styles.heroInner,
                { paddingTop: top + BAR_HEIGHT + space.md, paddingBottom: radius.xl + space.md },
              ]}>
              <View
                ref={avatarRef}
                onLayout={onHeroPieceLayout}
                collapsable={false}
                style={styles.heroAvatarSlot}>
                <Animated.View style={[styles.heroFlightAvatar, avatarFlight]}>
                  <Avatar name={heroTutor.display_name} uri={heroTutor.photo_url} seed={heroTutor.id} size={HERO_AVATAR} />
                </Animated.View>
              </View>
              <Animated.View style={heroTitleStyle}>
                <View
                  ref={nameRef}
                  style={styles.heroNameWrap}
                  collapsable={false}
                  onLayout={onHeroPieceLayout}>
                  <Animated.View style={nameFlight}>
                    <Text role="heading" style={styles.heroName}>
                      {displayName}
                    </Text>
                  </Animated.View>
                </View>
                <Animated.View style={heroExtraFade}>
                  <HeroSubjects subjects={heroTutor.subjects} />
                  {heroPriceLabel ? (
                    <View style={styles.heroPriceCol}>
                      <Text style={styles.heroPriceCaption}>החל מ-</Text>
                      <Text style={styles.heroPrice}>{heroPriceLabel}</Text>
                    </View>
                  ) : null}
                </Animated.View>
              </Animated.View>
            </View>
          ) : (
            <HeroSkeleton shimmer={shimmer} topInset={top} />
          )}
        </View>

        <Animated.View style={[styles.body, bodyFade]}>
          {loading ? <ProfileBodySkeleton shimmer={shimmer} /> : null}
          {data ? (
            <Animated.View style={[styles.loadedBody, loadedFade]} pointerEvents={loading ? 'none' : 'auto'}>
              {data.tutor.bio ? (
                <View style={styles.about}>
                  <Text style={styles.sectionHeading}>אודות</Text>
                  <Text style={styles.bioText}>{data.tutor.bio}</Text>
                </View>
              ) : null}
              <ProfileDetails tutor={data.tutor} />
              <ContactBlock contact={data.tutor} />
              <CopyLink tutorId={data.tutor.id} />
              {data.tutor.status !== 'approved' ? (
                <Text style={ui.muted}>הפרופיל ממתין לאישור מנהל ואינו מוצג לציבור.</Text>
              ) : null}
              <ReviewList reviews={data.reviews} />
            </Animated.View>
          ) : null}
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
            {displayName}
          </Animated.Text>
          <NavMenu />
        </View>
      </View>

      {loading ? <CtaSkeleton shimmer={shimmer} bottomInset={bottom} /> : null}
      {!loading && canBook && priceLabel ? (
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

      {data ? (
        <BottomSheet open={bookingOpen} onClose={() => setBookingOpen(false)} title="בחירת מועד">
          {!lessonType ? (
            <EmptyState title="המורה עדיין לא הגדיר/ה סוגי שיעורים." />
          ) : (
            <>
              <View style={ui.row}>
                {data.calendar.lessonTypes.map((t) => (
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
                tutorId={data.tutor.id}
                settings={data.tutor}
                lessonType={lessonType}
                rules={data.calendar.rules}
                timeOff={data.calendar.timeOff}
                onSelect={(start) => {
                  setBookingOpen(false);
                  router.push({ pathname: '/book', params: { type: lessonType.id, start } });
                }}
              />
              <Text style={ui.muted}>
                {data.tutor.auto_confirm ? 'השיעור נקבע מיד עם ההזמנה.' : 'המורה מאשר/ת כל הזמנה.'} ביטול עד{' '}
                {data.tutor.cancel_window_hours} שעות לפני השיעור. פרטי התשלום יוצגו לאחר אישור השיעור.
              </Text>
            </>
          )}
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  hero: { overflow: 'hidden', backgroundColor: colors.background },
  stage: { ...StyleSheet.absoluteFill, backgroundColor: colors.brandDeep, backgroundImage: heroGradient },
  heroInner: { alignItems: 'center', paddingHorizontal: space.lg, gap: space.sm, transformOrigin: 'center top' },
  heroAvatarSlot: { width: HERO_AVATAR, height: HERO_AVATAR },
  heroFlightAvatar: { transformOrigin: 'center center' },
  heroNameWrap: { alignSelf: 'center', maxWidth: '100%' },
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
  detailValue: { ...type.small, color: colors.text, flex: 1, textAlign: 'right' },
  loadedBody: { gap: space.xl },
  heroPriceCol: { alignItems: 'center', marginTop: space.xs, gap: 2 },
  heroPriceCaption: { ...type.caption, color: colors.onBrandMuted },
  heroPrice: { ...type.price, color: colors.onPrimary },
  heroSkeletonAvatar: { width: HERO_AVATAR, height: HERO_AVATAR, borderRadius: HERO_AVATAR / 2 },
  heroSkeletonName: { width: '50%', height: 28, borderRadius: radius.sm },
  heroSkeletonChip: { width: 72, height: 24, borderRadius: radius.pill },
  heroSkeletonPrice: { width: 88, height: 32, borderRadius: radius.md, marginTop: space.xs },
  skeletonSectionTitle: { width: 72, height: 14 },
  skeletonBioLine: { width: '100%', height: 14 },
  skeletonBioLineShort: { width: '72%', height: 14 },
  skeletonDetailLabel: { width: 56, height: 12 },
  skeletonDetailValue: { flex: 1, height: 14, maxWidth: '70%' },
  skeletonReview: { width: '100%', height: 72, borderRadius: radius.lg },
  ctaSkeletonButton: { backgroundColor: colors.background },
  ctaSkeletonCopy: { flex: 1, gap: space.xs },
  skeletonCtaTitle: { width: 120, height: 18 },
  skeletonCtaSub: { width: 160, height: 12 },
  skeletonCtaPrice: { width: 56, height: 36, borderRadius: radius.md },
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
