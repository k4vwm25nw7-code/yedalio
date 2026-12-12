import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookingCard, BookingCardSkeleton } from '@/components/BookingCard';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { ContactBlock } from '@/components/ContactBlock';
import { Field } from '@/components/Field';
import { NavMenu } from '@/components/NavMenu';
import { PressableScale } from '@/components/PressableScale';
import { Segmented } from '@/components/Segmented';
import { SignInPrompt } from '@/components/SignInPrompt';
import { Skeleton, useShimmer } from '@/components/Skeleton';
import { SlotPicker } from '@/components/SlotPicker';
import { EmptyState, ErrorState } from '@/components/States';
import { colors, fonts, heroGradient, radius, space, type, ui } from '@/components/theme';
import { useEnter } from '@/components/useEnter';
import {
  addReview,
  getCalendar,
  getTutor,
  listBookings,
  listReviewedTutorIds,
  listTutorPrivate,
  setBookingStatus,
  type Booking,
  type Calendar,
  type TutorPrivate,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  ACTIVE_STATUSES,
  canReview,
  canStudentCancel,
  jerusalemDay,
  normalizePaymentUrl,
  REVIEW_MAX,
  type Tutor,
} from '@/lib/domain';
import { formatDayLabel, formatTimeRange } from '@/lib/format';
import { useNow } from '@/lib/useNow';

export default function MyBookings() {
  const { session, loading } = useAuth();
  if (loading) return <Screen />;
  if (!session) {
    return (
      <Screen>
        <SignInPrompt message="כדי לראות את השיעורים שלך יש להתחבר." />
      </Screen>
    );
  }
  // Keyed by user so switching accounts drops the previous user's private data.
  return <StudentBookings key={session.user.id} userId={session.user.id} />;
}

type Data = {
  bookings: Booking[];
  payments: Record<string, TutorPrivate>;
  reviewed: Set<string>;
};

async function fetchData(userId: string): Promise<Data> {
  const [bookings, reviewed] = await Promise.all([listBookings({ studentId: userId }), listReviewedTutorIds()]);
  const confirmedTutors = [...new Set(bookings.filter((b) => b.status === 'confirmed').map((b) => b.tutor_id))];
  const privs = await listTutorPrivate(confirmedTutors);
  return {
    bookings,
    payments: Object.fromEntries(privs.map((p) => [p.tutor_id, p])),
    reviewed: new Set(reviewed),
  };
}

// Payment (confirmed bookings only) and the tutor's public contact, which is
// null once the tutor is no longer listed.
function Contact({ booking, payment }: { booking: Booking; payment?: TutorPrivate }) {
  // Stored links can bypass the form, so only render allow-listed hosts.
  const normalized = payment ? normalizePaymentUrl(payment.payment_url) : null;
  const paymentUrl = normalized && 'url' in normalized ? normalized.url : null;
  const tutor = booking.tutors;
  if (!paymentUrl && !(tutor && (tutor.phone || tutor.email || tutor.whatsapp))) return null;
  return (
    <View style={styles.panel}>
      {paymentUrl ? (
        <View style={styles.start}>
          <Text style={styles.panelTitle}>תשלום</Text>
          <Button title="לתשלום ב-PayBox / Bit" onPress={() => Linking.openURL(paymentUrl)} />
        </View>
      ) : null}
      {tutor ? <ContactBlock contact={tutor} /> : null}
    </View>
  );
}

function ReviewForm({ tutorId, userId, onReviewed }: { tutorId: string; userId: string; onReviewed: () => void }) {
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (rating < 1) {
      setError('יש לבחור דירוג');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await addReview({ tutorId, studentId: userId, rating, body });
    } catch {
      setError('שליחת הביקורת נכשלה.');
      setBusy(false);
      return;
    }
    onReviewed();
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>איך היה השיעור?</Text>
      <View style={ui.row}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Chip key={n} label={`${n} ★`} selected={rating === n} onPress={() => setRating(n)} />
        ))}
      </View>
      <Field
        label="כמה מילים (לא חובה)"
        value={body}
        onChangeText={setBody}
        multiline
        maxLength={REVIEW_MAX}
        hint={`${body.trim().length}/${REVIEW_MAX}`}
      />
      {error ? <Text style={ui.error}>{error}</Text> : null}
      <Button title="שליחת ביקורת" onPress={submit} busy={busy} />
    </View>
  );
}

type Moving = { booking: Booking; tutor: Tutor; calendar: Calendar };
type Tab = 'upcoming' | 'past';

// Cards rise in one after another (the first eight).
function EnterItem({ index, children }: { index: number; children: ReactNode }) {
  const entering = useEnter(index);
  return <Animated.View style={entering}>{children}</Animated.View>;
}

// Headerless like browse and the profile: a compact gradient hero with back
// (to browse), the menu, the title and an optional summary, then the body.
function Screen({ summary, children }: { summary?: ReactNode; children?: ReactNode }) {
  const { top } = useSafeAreaInsets();
  return (
    <ScrollView style={styles.page} showsVerticalScrollIndicator={false}>
      <View style={[styles.hero, { paddingTop: top }]}>
        <View style={styles.heroColumn}>
          <View style={styles.barRow}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="חזרה לחיפוש מורים"
              onPress={() => router.dismissTo('/')}
              style={styles.back}>
              <Text style={styles.backGlyph}>›</Text>
            </PressableScale>
            <NavMenu />
          </View>
          <Text role="heading" style={styles.headline}>
            השיעורים שלי
          </Text>
          {summary}
        </View>
      </View>
      <View style={styles.body}>{children}</View>
    </ScrollView>
  );
}

function NextLessonSkeleton() {
  const shimmer = useShimmer();
  return (
    <View style={styles.next} aria-hidden>
      <View style={styles.nextText}>
        <Skeleton shimmer={shimmer} onBrand style={styles.skeletonNextLabel} />
        <Skeleton shimmer={shimmer} onBrand style={styles.skeletonNextWhen} />
      </View>
    </View>
  );
}

// "השיעור הבא" with its day, time and tutor; tapping opens its card.
function NextLesson({ next, onPress }: { next: Booking | undefined; onPress: () => void }) {
  if (!next) {
    return (
      <View style={styles.next}>
        <Text style={styles.nextWhen}>אין שיעורים קרובים</Text>
      </View>
    );
  }
  const when = formatDayLabel(jerusalemDay(new Date(next.starts_at)));
  return (
    <PressableScale accessibilityRole="button" onPress={onPress} style={styles.next}>
      <View style={styles.nextText}>
        <Text style={styles.nextLabel}>השיעור הבא</Text>
        <Text style={styles.nextWhen} numberOfLines={1}>
          {when} · {formatTimeRange(next.starts_at, next.ends_at)}
        </Text>
        {next.tutors ? (
          <Text style={styles.nextLabel} numberOfLines={1}>
            עם {next.tutors.display_name}
          </Text>
        ) : null}
      </View>
      <Text style={styles.nextChevron}>‹</Text>
    </PressableScale>
  );
}

const browseAction = { title: 'מציאת מורה', onPress: () => router.push('/') };

function StudentBookings({ userId }: { userId: string }) {
  const [data, setData] = useState<Data | null>(null);
  // Fetch failures (retryable via reload) apart from failed actions.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the newest fetch (focus or reload) may update data or the load error.
  const latest = useRef(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const now = useNow();

  // Refetch on every focus, e.g. after booking or rescheduling on /book; an
  // open slot picker closes because its booking may have moved.
  useFocusEffect(
    useCallback(() => {
      const request = ++latest.current;
      setMoving(null);
      fetchData(userId).then(
        (loaded) => {
          if (request !== latest.current) return;
          setData(loaded);
          setLoadError(null);
        },
        () => request === latest.current && setLoadError('לא הצלחנו לטעון את השיעורים'),
      );
      return () => {
        latest.current++;
      };
    }, [userId]),
  );

  async function reload() {
    const request = ++latest.current;
    try {
      const loaded = await fetchData(userId);
      if (request !== latest.current) return;
      setData(loaded);
      setLoadError(null);
    } catch {
      if (request === latest.current) setLoadError('לא הצלחנו לרענן את השיעורים');
    }
  }

  // The review is saved: hide its form at once, then refresh on the side (a
  // failed refresh only shows an error).
  function markReviewed(tutorId: string) {
    setData((d) => d && { ...d, reviewed: new Set(d.reviewed).add(tutorId) });
    void reload();
  }

  async function cancel(id: string) {
    setBusyId(id);
    setError(null);
    setLoadError(null);
    try {
      await setBookingStatus(id, 'cancelled');
      await reload();
    } catch {
      setError('הביטול נכשל. ייתכן שעבר מועד הביטול.');
    } finally {
      setBusyId(null);
    }
  }

  async function startMoving(booking: Booking) {
    if (moving?.booking.id === booking.id) {
      setMoving(null);
      return;
    }
    setBusyId(booking.id);
    try {
      const [tutor, calendar] = await Promise.all([getTutor(booking.tutor_id), getCalendar(booking.tutor_id)]);
      if (tutor) setMoving({ booking, tutor, calendar });
    } catch {
      setError('לא הצלחנו לטעון את המועדים הפנויים');
    } finally {
      setBusyId(null);
    }
  }

  function toggle(id: string) {
    setExpandedId((open) => (open === id ? null : id));
    if (moving?.booking.id === id) setMoving(null);
  }

  const loadErrorState = loadError ? (
    <ErrorState
      message={loadError}
      onRetry={() => {
        setLoadError(null);
        void reload();
      }}
    />
  ) : null;

  if (!data || !now) {
    return (
      <Screen summary={loadErrorState ? undefined : <NextLessonSkeleton />}>
        {loadErrorState ?? (
          <View role="progressbar" aria-label="טוענים את השיעורים" style={styles.list}>
            {[0, 1, 2].map((i) => (
              <BookingCardSkeleton key={i} />
            ))}
          </View>
        )}
      </Screen>
    );
  }

  const { bookings, payments, reviewed } = data;
  const isUpcoming = (b: Booking) => ACTIVE_STATUSES.includes(b.status) && Date.parse(b.ends_at) > now.getTime();
  const upcoming = bookings.filter(isUpcoming);
  const past = bookings.filter((b) => !isUpcoming(b)).reverse();
  // One review per tutor: the form shows on the latest eligible lesson only.
  const reviewFor = new Set<string>();
  const reviewOn = new Set<string>();
  for (const b of past) {
    if (!reviewFor.has(b.tutor_id) && canReview(b, reviewed.has(b.tutor_id), now)) {
      reviewFor.add(b.tutor_id);
      reviewOn.add(b.id);
    }
  }

  const renderUpcoming = (b: Booking) => {
    const changeable = canStudentCancel(b.starts_at, b.cancel_window_hours, now);
    // The picker shows only while the booking can still be moved (live clock).
    const pickerOpen = changeable && moving?.booking.id === b.id;
    const lessonType = pickerOpen ? moving.calendar.lessonTypes.find((t) => t.id === b.lesson_type_id) : undefined;
    return (
      <BookingCard booking={b} expanded={expandedId === b.id} onToggle={() => toggle(b.id)}>
        {b.status === 'confirmed' ? <Contact booking={b} payment={payments[b.tutor_id]} /> : null}
        <View style={ui.row}>
          {b.lesson_type_id ? (
            <Button
              title={pickerOpen ? 'סגירה' : 'העברה למועד אחר'}
              variant="secondary"
              onPress={() => startMoving(b)}
              disabled={!changeable}
              busy={busyId === b.id}
            />
          ) : null}
          <Button
            title="ביטול השיעור"
            variant="destructive"
            onPress={() => cancel(b.id)}
            disabled={!changeable || busyId === b.id}
          />
        </View>
        {changeable ? null : (
          <Text style={ui.muted}>
            אפשר לבטל או להעביר עד {b.cancel_window_hours} שעות לפני השיעור. לשינוי יש לפנות למורה.
          </Text>
        )}
        {pickerOpen && lessonType ? (
          <SlotPicker
            tutorId={moving.tutor.id}
            settings={moving.tutor}
            lessonType={lessonType}
            rules={moving.calendar.rules}
            timeOff={moving.calendar.timeOff}
            excludeStart={b.starts_at}
            onSelect={(start) => router.push({ pathname: '/book', params: { start, reschedule: b.id } })}
          />
        ) : null}
      </BookingCard>
    );
  };

  // Confirmed lessons keep payment and contact details after they end.
  const renderPast = (b: Booking) => {
    const details = b.status === 'confirmed' || reviewOn.has(b.id);
    return (
      <BookingCard
        booking={b}
        hint={reviewOn.has(b.id) ? 'אפשר לדרג ★' : undefined}
        expanded={details && expandedId === b.id}
        onToggle={details ? () => toggle(b.id) : undefined}>
        {b.status === 'confirmed' ? <Contact booking={b} payment={payments[b.tutor_id]} /> : null}
        {reviewOn.has(b.id) ? (
          <ReviewForm tutorId={b.tutor_id} userId={userId} onReviewed={() => markReviewed(b.tutor_id)} />
        ) : null}
      </BookingCard>
    );
  };

  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <Screen
      summary={
        <NextLesson
          next={upcoming[0]}
          onPress={() => {
            setTab('upcoming');
            setExpandedId(upcoming[0].id);
          }}
        />
      }>
      <Segmented
        label="השיעורים שלי"
        options={[
          {
            value: 'upcoming',
            label: upcoming.length ? `קרובים (${upcoming.length})` : 'קרובים',
          },
          {
            value: 'past',
            label: past.length ? `עברו (${past.length})` : 'עברו',
          },
        ]}
        value={tab}
        onChange={setTab}
      />
      {loadErrorState}
      {error ? <Text style={ui.error}>{error}</Text> : null}
      {list.length === 0 ? (
        tab === 'upcoming' ? (
          <EmptyState
            title="אין שיעורים קרובים."
            hint="בוחרים מורה, רואים מועדים פנויים וקובעים שיעור בכמה הקשות."
            action={browseAction}
          />
        ) : (
          <EmptyState
            title="אין עדיין שיעורים קודמים."
            hint="שיעורים שהסתיימו או בוטלו יופיעו כאן."
            action={browseAction}
          />
        )
      ) : null}
      <View style={styles.list}>
        {list.map((b, i) => (
          <EnterItem key={`${tab}-${b.id}`} index={i}>
            {tab === 'upcoming' ? renderUpcoming(b) : renderPast(b)}
          </EnterItem>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  hero: {
    backgroundColor: colors.brandDeep,
    backgroundImage: heroGradient,
    paddingBottom: radius.sheet + space.lg,
  },
  heroColumn: { ...ui.screen, paddingTop: 0, paddingBottom: 0, gap: space.md },
  barRow: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  backGlyph: {
    fontFamily: fonts.family,
    fontSize: 22,
    lineHeight: 26,
    color: colors.onPrimary,
    fontWeight: fonts.bold,
  },
  headline: {
    ...type.display,
    color: colors.onPrimary,
    paddingHorizontal: space.xs,
  },
  next: {
    minHeight: 72,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.onBrandFill,
    borderWidth: 1,
    borderColor: colors.onBrandBorder,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  nextText: { flex: 1, gap: 2, alignItems: 'flex-start' },
  nextLabel: {
    ...type.small,
    color: colors.onBrandMuted,
    alignSelf: 'stretch',
  },
  nextWhen: {
    ...type.label,
    fontWeight: fonts.bold,
    color: colors.onPrimary,
    alignSelf: 'stretch',
  },
  nextChevron: { ...type.heading, color: colors.onBrandMuted },
  skeletonNextLabel: { width: 80, height: 12 },
  skeletonNextWhen: { width: 200, height: 18, marginTop: space.xs },
  body: {
    ...ui.screen,
    marginTop: -radius.sheet,
    paddingTop: space.xl,
    paddingBottom: space.xxl,
    gap: space.lg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.background,
  },
  list: { gap: space.md },
  panel: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  panelTitle: { ...type.label, fontWeight: fonts.bold, color: colors.text },
  start: { alignItems: 'flex-start', gap: space.sm },
});
